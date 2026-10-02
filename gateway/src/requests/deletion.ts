// Deleting media: the scheduled task JellyCrowd runs (JC/Tasks/DeletionTask.cs, line references
// below), with Jellyfin's API instead of its internals (DELETE /Items/{id}, deleting the files):
//   1. requests flagged for deletion past the retention: purged from Radarr/Sonarr, then the live
//      library item deleted (a season's Season item, never a stored episode id: lessons 27, 28),
//      or, for a show partly wanted by others, only the episodes nobody else covers; a failed
//      purge keeps the request flagged and retries, until retention + 7 days (lesson 29);
//   2. owners are told ExpiryWarningDays before their ownership lapses (ViewLok's own, decided 03/10);
//   3. ownerships past their expiry lapse (adults: their own time for films or series, keep.ts; children: ChildMediaExpiryDays);
//   4. what nobody owns any more, in the libraries the administrator listed, is deleted everywhere
//      (ViewLok's own, decided 02/10: unowned.ts); elsewhere the file stays, as in JellyCrowd;
//   5. empty series (0 episodes), old enough and wanted by no active request, are deleted with
//      their files (RemoveEmptySeries, lesson 30);
//   6. held requests are resumed, space having been freed.
// Nothing is deleted while Jellyfin scans the library (JellyCrowd 1.10): a scan that listed a folder before it
// went puts the item back, as an empty shell. Ownerships still lapse, and Sonarr stops following a lapsed
// show's scope that nobody else wants (the files stay; the unowned cleanup deletes them when it covers them).

import type { FastifyBaseLogger } from 'fastify';
import { JellyfinError, normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import { parseProviderId } from '../library/sync.js';
import type { NotificationService } from '../notify/service.js';
import type { SeriesMappingStore } from '../servarr/series-mapping.js';
import type { SettingsStore } from '../settings.js';
import type { DownloadDispatcher } from './dispatcher.js';
import type { ExpiryWarnings } from './expiry-warnings.js';
import { expiryAt, notBefore, type KeepKind, type KeepPolicy } from './keep.js';
import type { RequestRecord } from './model.js';
import type { RequestPolicy } from './policy.js';
import type { QuotaHoldPromoter } from './promoter.js';
import { contains, stillWantedByOthers } from './scope.js';
import type { RequestStore } from './store.js';
import type { UnownedSweep } from './unowned.js';

const DAY_MS = 86_400_000;

/** A failed purge is retried this long past the retention before deleting locally anyway (:19-21). */
export const PURGE_RETRY_GRACE_MS = 7 * 86_400_000;

/**
 * Deletes a library item and its files (MediaDeleter.Delete, JC/Services/MediaDeleter.cs:27-44):
 * DELETE /Items/{id} with the API key. False when the id is not a GUID or Jellyfin has no such item.
 */
export async function deleteLibraryItem(jellyfin: JellyfinClient, log: FastifyBaseLogger, itemId: string): Promise<boolean> {
  const id = normalizeId(itemId);
  if (!id) return false;
  try {
    await jellyfin.deleteItem(id);
    log.info({ itemId: id }, 'library item deleted');
    return true;
  } catch (err) {
    if (err instanceof JellyfinError && err.status === 404) {
      log.warn({ itemId: id }, 'deletion: library item not found');
      return false;
    }
    throw err;
  }
}

/** EmptySeriesPolicy.ShouldRemove (JC/Services/EmptySeriesPolicy.cs:25-45). */
export function shouldRemoveEmptySeries(episodeCount: number, addedAt: number, now: number, minAgeMs: number, seriesTmdbId: number | null, wanted: ReadonlySet<number>): boolean {
  if (episodeCount > 0) return false;
  if (now - addedAt < minAgeMs) return false;
  if (seriesTmdbId !== null && wanted.has(seriesTmdbId)) return false;
  return true;
}

export interface DeletionDeps {
  store: RequestStore;
  index: LibraryIndex;
  jellyfin: JellyfinClient;
  dispatcher: DownloadDispatcher;
  notifications: NotificationService;
  promoter: QuotaHoldPromoter;
  policy: RequestPolicy;
  settings: SettingsStore;
  log: FastifyBaseLogger;
  /** The notices before a lapse (none: never told). */
  warnings?: ExpiryWarnings;
  /** The deletion of what nobody owns (none: never). */
  unowned?: UnownedSweep;
  /** Where Sonarr files the TMDB shows TMDB splits otherwise: a host series is wanted while a show mapped onto it is. */
  mappings?: SeriesMappingStore;
  /** Each member's time (keep.ts); none: everyone the general time, children the children's. */
  keep?: Pick<KeepPolicy, 'daysOf'>;
  now?: () => Date;
}

export class DeletionTask {
  private readonly now: () => Date;

  constructor(private readonly d: DeletionDeps) {
    this.now = d.now ?? (() => new Date());
  }

  /** ExecuteAsync (:71-179). */
  async run(): Promise<void> {
    const s = this.d.settings.all();
    const retentionHours = Math.max(0, s.DeletionRetentionHours as number);
    const cutoff = new Date(this.now().getTime() - retentionHours * 3600_000);
    const scanning = await this.scanRunning();
    if (scanning) this.d.log.info('deletion: Jellyfin is scanning the library; deletions wait for the next run');
    let deleted = 0;
    for (const r of scanning ? [] : this.d.store.dueForDeletion(cutoff)) {
      // Removed from disk only when no other active request overlaps the scope (:91-94).
      const shared = this.d.store.anyActiveReference(r.id, r.tmdbId, r.mediaType, r.season, r.episode);
      if (!shared) {
        const itemId = this.deletionItemId(r);
        const purged = await this.d.dispatcher.purge(r, itemId !== null && this.d.index.get(itemId) !== null);
        if (!purged && !this.purgeGraceElapsed(r, retentionHours)) {
          this.d.log.warn({ title: r.title }, 'deletion: backend purge failed; left flagged to retry');
          continue;
        }
        if (itemId) {
          // Jellyfin failing (not a missing item): kept flagged, retried next run, as JellyCrowd's
          // failing DeleteItem aborted its run.
          if (!(await this.tryDelete(itemId))) continue;
        } else {
          this.d.log.warn({ title: r.title }, 'deletion: could not resolve the library item; its files may remain');
        }
      } else if (r.mediaType === 'tv' && !(await this.deleteUnsharedEpisodes(r, retentionHours))) {
        continue;
      }
      this.d.store.delete(r.id);
      deleted++;
    }
    if (deleted > 0) this.d.log.info({ count: deleted }, 'deletion: flagged items removed');

    // Ownerships lapse (:141-152), each member's after their own time (keep.ts, 20/10/2026), children's after the
    // children's; their owners were told before.
    const windows = this.windows(s);
    for (const [days, include] of windows) await this.warn(days, include);
    for (const [days, include] of windows) await this.lapse(days, include);

    if (this.d.unowned && !scanning) {
      try {
        await this.d.unowned.run();
      } catch (err) {
        this.d.log.warn({ err: (err as Error).message }, 'unowned cleanup failed; tried again next run');
      }
    }

    if (!scanning && this.d.settings.get('RemoveEmptySeries') === true) {
      const wanted = new Set(this.d.store.all().filter((r) => r.status === 'Pending' || r.status === 'Approved').map((r) => r.tmdbId));
      const ghosts = await this.removeEmptySeries(this.d.settings.get('EmptySeriesMinAgeHours') as number, wanted);
      if (ghosts > 0) this.d.log.info({ count: ghosts }, 'deletion: empty series removed');
    }

    await this.d.promoter.promote();
  }

  /** The members by time: one window per time, and who it is for. */
  private windows(s: Record<string, unknown>): [number, ((r: RequestRecord) => boolean) | null][] {
    const keep = this.d.keep;
    if (!keep) {
      return this.d.policy.hasChildAccounts()
        ? [[s.MediaExpiryDays as number, (r) => !this.d.policy.isChild(r.userId)], [s.ChildMediaExpiryDays as number, (r) => this.d.policy.isChild(r.userId)]]
        : [[s.MediaExpiryDays as number, null]];
    }
    // By member and kind: films and series each have their time (11/12/2026).
    const kindOf = (r: RequestRecord): KeepKind => (r.mediaType === 'tv' ? 'tv' : 'movie');
    const byDays = new Map<number, Set<string>>();
    for (const r of this.d.store.all()) {
      if (r.status !== 'Available') continue;
      const days = keep.daysOf(r.userId, kindOf(r));
      byDays.set(days, (byDays.get(days) ?? new Set()).add(`${r.userId}|${kindOf(r)}`));
    }
    return [...byDays].map(([days, keys]) => [days, (r: RequestRecord) => keys.has(`${r.userId}|${kindOf(r)}`)]);
  }

  // A failed check reads as no scan: Jellyfin down fails the deletions themselves, which are retried.
  private async scanRunning(): Promise<boolean> {
    try {
      return await this.d.jellyfin.libraryScanRunning();
    } catch {
      return false;
    }
  }

  // PurgeGraceElapsed (:243-251).
  private purgeGraceElapsed(r: RequestRecord, retentionHours: number): boolean {
    if (r.deletionRequestedAt === null) return true;
    return this.now().getTime() - Date.parse(r.deletionRequestedAt) > retentionHours * 3600_000 + PURGE_RETRY_GRACE_MS;
  }

  /**
   * DeleteUnsharedEpisodesAsync (:184-216): nothing when another request contains the whole scope;
   * else the partial purge, then each episode of the scope nobody else covers (specials left out
   * of a whole series). False when the purge failed and should be retried.
   */
  private async deleteUnsharedEpisodes(r: RequestRecord, retentionHours: number): Promise<boolean> {
    const others = stillWantedByOthers(this.d.store.all(), r);
    if (others.some((o) => contains(o, r))) return true;
    const purged = await this.d.dispatcher.purge(r);
    if (!purged && !this.purgeGraceElapsed(r, retentionHours)) {
      this.d.log.warn({ title: r.title }, 'deletion: backend purge failed; left flagged to retry');
      return false;
    }
    const keys = this.d.index.listEpisodeKeys(r.tmdbId, r.season);
    const itemOf = (key: { season: number; episode: number }) => this.d.index.findEpisodeItemId(r.tmdbId, key.season, key.episode);
    const wantedElsewhere = (key: { season: number; episode: number }) =>
      others.some((o) => contains(o, { mediaType: r.mediaType, tmdbId: r.tmdbId, season: key.season, episode: key.episode }));
    // A file of several episodes (S01E01-E02) stays while another member wants any of them; it is deleted once.
    const kept = new Set(keys.filter(wantedElsewhere).map(itemOf));
    const deleted = new Set<string>();
    for (const key of keys) {
      const inScope = r.season === null ? key.season > 0 : r.episode === null || key.episode === r.episode;
      if (!inScope) continue;
      const itemId = itemOf(key);
      if (!itemId || kept.has(itemId) || deleted.has(itemId)) continue;
      if (!(await this.tryDelete(itemId))) return false;
      deleted.add(itemId);
    }
    return true;
  }

  // Deletes an item; false (logged) when Jellyfin fails, true when done or already gone.
  private async tryDelete(itemId: string): Promise<boolean> {
    try {
      await deleteLibraryItem(this.d.jellyfin, this.d.log, itemId);
      return true;
    } catch (err) {
      this.d.log.warn({ itemId, err: (err as Error).message }, 'deletion: Jellyfin could not delete the item; left flagged to retry');
      return false;
    }
  }

  /**
   * ResolveDeletionItemId (:221-241): an episode's item; a season's Season item, resolved live
   * (never the stored episode id: it would delete one episode and orphan the rest); a movie or a
   * series resolved live, else the stored id.
   */
  deletionItemId(r: RequestRecord): string | null {
    if (r.mediaType === 'tv' && r.season !== null) {
      if (r.episode !== null) return this.d.index.findEpisodeItemId(r.tmdbId, r.season, r.episode) ?? r.jellyfinItemId;
      return this.d.index.findSeasonItemId(r.tmdbId, r.season);
    }
    return this.d.index.findItemId(r.mediaType, r.tmdbId) ?? r.jellyfinItemId;
  }

  /**
   * The owners whose ownership lapses within ExpiryWarningDays are told once per period (ViewLok's own): when,
   * how to keep it, and that it is then deleted from the server if nobody else has it (when the unowned cleanup
   * is on).
   */
  private async warn(expiryDays: number, include: ((r: RequestRecord) => boolean) | null): Promise<void> {
    const warnings = this.d.warnings;
    const warnDays = this.d.settings.get('ExpiryWarningDays') as number;
    if (!warnings || expiryDays <= 0 || warnDays <= 0) return;
    warnings.prune();
    const now = this.now().getTime();
    const deleted = (this.d.unowned?.libraryIds().length ?? 0) > 0;
    for (const r of this.d.store.all()) {
      if ((include && !include(r)) || r.status !== 'Available' || r.deletionRequestedAt !== null || r.availableAt === null) continue;
      const expiry = expiryAt(this.d.settings, r.availableAt, expiryDays) ?? NaN;
      if (Number.isNaN(expiry) || now < expiry - warnDays * DAY_MS || now >= expiry || warnings.told(r.id, r.availableAt)) continue;
      const days = Math.max(1, Math.ceil((expiry - now) / DAY_MS));
      warnings.record(r.id, r.availableAt);
      await this.d.notifications.personal(r.userId, 'QuotaExpiry', (t) => ({
        title: r.title, subject: t('notif_expiring_subject'),
        body: t(deleted ? 'notif_expiring_body_deleted' : 'notif_expiring_body').replaceAll('{title}', r.title)
          .replaceAll('{when}', days === 1 ? t('notif_expiring_when_one') : t('notif_expiring_when_other').replaceAll('{days}', String(days))),
      }), r.posterPath).catch(() => undefined);
    }
  }

  // LapseAsync (:268-300): a window of 0 never lapses; each owner is told.
  private async lapse(expiryDays: number, include: ((r: RequestRecord) => boolean) | null): Promise<void> {
    if (expiryDays <= 0) return;
    // Nothing lapses before ExpiryNotBefore (the move from 90 to 30 days, keep.ts).
    const floor = notBefore(this.d.settings);
    if (floor !== null && this.now().getTime() < floor) return;
    const cutoff = new Date(this.now().getTime() - expiryDays * 86_400_000);
    const lapsed = this.d.store.expireOwnerships(cutoff, include ?? undefined);
    if (lapsed.length === 0) return;
    this.d.log.info({ count: lapsed.length }, 'expiry: ownerships lapsed');
    for (const r of lapsed) {
      // Not a movie: cancelling one removes it from Radarr with its files, and a lapse never deletes a file.
      if (r.mediaType === 'tv') await this.d.dispatcher.cancel(r);
      await this.d.notifications.personal(r.userId, 'QuotaExpiry', (t) => ({
        title: r.title, subject: t('notif_expired_subject'),
        body: t('notif_expired_body').replaceAll('{title}', r.title).replaceAll('{days}', String(expiryDays)),
      }), r.posterPath).catch(() => undefined);
    }
  }

  /**
   * EmptyLibraryCleaner.RemoveEmptySeries (JC/Services/EmptyLibraryCleaner.cs:32-77): every series
   * Jellyfin lists, its episodes counted (one is enough to keep it); a failed deletion does not
   * stop the sweep.
   */
  private async removeEmptySeries(minAgeHours: number, wanted: ReadonlySet<number>): Promise<number> {
    const minAgeMs = Math.max(0, minAgeHours) * 3600_000;
    const now = this.now().getTime();
    const series = await this.d.jellyfin.allItems(new URLSearchParams({ includeItemTypes: 'Series', recursive: 'true', fields: 'ProviderIds,DateCreated' }));
    let removed = 0;
    for (const candidate of series) {
      const episodes = await this.d.jellyfin.items(new URLSearchParams({ parentId: candidate.Id, includeItemTypes: 'Episode', recursive: 'true', limit: '1' }));
      const added = typeof candidate.DateCreated === 'string' ? Date.parse(candidate.DateCreated) : NaN;
      const tmdb = readTmdb(candidate.ProviderIds);
      if (!shouldRemoveEmptySeries(episodes.total, Number.isNaN(added) ? 0 : added, now, minAgeMs, tmdb, wanted)) continue;
      // A series another TMDB show is mapped onto is wanted while that show is: its season may still be on its way.
      const tvdb = parseProviderId(candidate.ProviderIds, 'tvdb');
      if (tvdb !== null && this.d.mappings?.forTvdb(tvdb).some((m) => wanted.has(m.tmdbId))) continue;
      try {
        await this.d.jellyfin.deleteItem(candidate.Id);
        removed++;
        this.d.log.info({ series: candidate.Name, itemId: candidate.Id }, 'empty series removed');
      } catch (err) {
        this.d.log.warn({ itemId: candidate.Id, err: (err as Error).message }, 'an empty series could not be removed');
      }
    }
    return removed;
  }
}

// ParseTmdb (EmptyLibraryCleaner.cs:79-83).
function readTmdb(providerIds: unknown): number | null {
  if (typeof providerIds !== 'object' || providerIds === null) return null;
  const v = Object.entries(providerIds).find(([k]) => k.toLowerCase() === 'tmdb')?.[1];
  return typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v) ? Number(v) : null;
}
