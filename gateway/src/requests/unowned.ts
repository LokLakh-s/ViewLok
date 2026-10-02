// A title nobody owns is deleted everywhere (ViewLok's own, decided 02/10/2026): in the libraries the
// administrator lists (UnownedCleanupLibraryIds: Films, Séries and Enfants at the changeover), a movie, a
// series, a season or an episode no request covers (a request of any status but Denied: wanted, on its way,
// owned, or flagged - the deletion task deletes those after the retention) goes through MediaRemoval
// (removal.ts). A whole-series request covers every season; a season request its episodes; an episode request
// that episode only, so the rest of its season goes. A request pointing at the item (its JellyfinItemId)
// covers it too, should the TMDB ids disagree (the item identified anew).
//
// A series other TMDB shows are mapped onto (servarr/series-mapping.ts: "Monster" holds "Monster: The Lizzie Borden
// Story" as its season 4) keeps the seasons their requests want, in its own numbering.
//
// An item goes once it has stayed unowned for DeletionRetentionHours (table unowned_since, as JellyCrowd 1.10): an
// ownership taken away or lapsed leaves time to give it to someone; wanted again, its clock starts over.
//
// What it never deletes:
//   - an item without a TMDB id (nothing could own it): listed, left alone;
//   - a video a brick put in a library (its "url" id; Documentaires and Humoristes, cleaned too since 27/10/2026), even
//     identified by TMDB by mistake: the brick's to delete, at the end of its owner's keeping time; nor a series whose
//     card or one of its episodes' names a brick's address (12/12/2026), even matched to a TMDB series;
//   - an item added less than UNOWNED_MIN_AGE_MS ago (a title placed by hand, a request still being matched);
//   - a movie or a series Jellyfin holds for another title than the one Sonarr or Radarr have in its folder
//     (library/identity.ts: « Monster (2022) » taken for « Monster High », deleted as nobody's, 14/11/2026); and
//     nothing at all before the identity check's first run;
//   - anything at all when more titles than MASS_DELETION_SHARE of those it looked at would go (a lost or
//     partial request store would make everything look unowned): the run stops, says so in the activity log
//     (once, then again only when the count changes or a day later), and waits for an administrator
//     (POST Maintenance/Unowned/Run {"Force": true}). Only the titles nobody let go of count: one ViewLok released
//     itself within RELEASED_MEMORY_MS (an ownership lapsed, deleted, taken away, a request cancelled or denied:
//     table released_titles, requests/store.ts) is expected to be unowned. Since 21/12/2026: on 18/12 the move from
//     90 to 30 days let 52 ownerships lapse at once, and the guard then kept 32 titles for days, deleting nothing.
// Each deletion checks again, under the title's lock, that nobody wants it now (users act fast).

import type { FastifyBaseLogger } from 'fastify';
import { normalizeId, type JellyfinClient, type JellyfinItem } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import { parseProviderId, parseTmdbId } from '../library/sync.js';
import type { Db } from '../db.js';
import type { ActivityLog } from '../members/activity.js';
import { toSonarr, type SeriesMappingStore } from '../servarr/series-mapping.js';
import type { SettingsStore } from '../settings.js';
import type { RequestRecord, Scope } from './model.js';
import { scopeOfItem, type MediaRemoval, type RemovalKind, type RemovalTarget } from './removal.js';
import { overlaps } from './scope.js';
import type { RequestStore } from './store.js';

export const UNOWNED_MIN_AGE_MS = 24 * 3600_000;

/** More titles than this share of those looked at (and more than MASS_DELETION_FLOOR) stop the run. */
export const MASS_DELETION_SHARE = 0.1;
export const MASS_DELETION_FLOOR = 3;
/** How long a title ViewLok released itself stays out of the guard's count. */
export const RELEASED_MEMORY_MS = 30 * 24 * 3600_000;
/** A refusal unchanged is written to the activity log again only after this long (it holds 2 000 lines). */
const REFUSAL_REPEAT_MS = 24 * 3600_000;

export interface UnownedCandidate {
  target: RemovalTarget;
  /** When it goes: unowned since then plus the retention; null until a run has seen it unowned. */
  dueAt: string | null;
  libraryId: string;
  libraryName: string;
  sizeBytes: number;
  addedAt: string | null;
  /** What members still want of the title (left alone in Radarr/Sonarr). */
  keep: Scope[];
  /** A series' (or its season's, episode's) TVDB id: the shows mapped onto it count as wanting it. */
  tvdbId?: number | null;
}

export interface UnownedSkip {
  itemId: string;
  name: string;
  libraryName: string;
  reason: 'no-tmdb' | 'recent' | 'misidentified';
}

export interface UnownedPlan {
  libraries: { id: string; name: string }[];
  /** Movies and series looked at. */
  considered: number;
  candidates: UnownedCandidate[];
  skipped: UnownedSkip[];
  /** Distinct titles among the candidates, and the most a run deletes. */
  titles: number;
  limit: number;
  /** Distinct titles among the candidates that ViewLok did not release itself: the guard counts these. */
  unexplained: number;
}

export interface UnownedRunResult {
  deleted: number;
  failed: number;
  /** Unowned, but not for the retention yet. */
  waiting: number;
  /** Stopped before deleting anything: too many titles. */
  refused: boolean;
}

/** Since when each library item is unowned (table unowned_since). */
export class UnownedClock {
  constructor(private readonly db: Db) {}

  since(itemId: string): string | null {
    const row = this.db.prepare('SELECT since FROM unowned_since WHERE item_id = ?').get(itemId) as { since: string } | undefined;
    return row?.since ?? null;
  }

  /** Starts the clocks of the items not seen before; forgets every other item (wanted again, or gone). */
  observe(itemIds: readonly string[], now: Date): void {
    const keep = new Set(itemIds);
    this.db.transaction(() => {
      const known = (this.db.prepare('SELECT item_id FROM unowned_since').all() as { item_id: string }[]).map((r) => r.item_id);
      const forget = this.db.prepare('DELETE FROM unowned_since WHERE item_id = ?');
      for (const id of known) if (!keep.has(id)) forget.run(id);
      const start = this.db.prepare('INSERT OR IGNORE INTO unowned_since (item_id, since) VALUES (?, ?)');
      for (const id of keep) start.run(id, now.toISOString());
    })();
  }

  forget(itemId: string): void {
    this.db.prepare('DELETE FROM unowned_since WHERE item_id = ?').run(itemId);
  }
}

export interface UnownedDeps {
  jellyfin: JellyfinClient;
  /** Since when each item is unowned (none: at once, as before the retention applied - tests of the plan only). */
  clock?: UnownedClock;
  store: RequestStore;
  index: LibraryIndex;
  settings: SettingsStore;
  /** None: plans only (the CLI). */
  removal?: MediaRemoval;
  /** Where Sonarr files the TMDB shows TMDB splits otherwise (none: no show is mapped). */
  mappings?: SeriesMappingStore;
  activity: ActivityLog;
  log: FastifyBaseLogger;
  now?: () => Date;
  /** A library item a brick owns, by its ProviderIds (hooks.ts): never nobody's. None: no brick. */
  owns?: (providerIds: unknown) => boolean;
  /** The identity check (library/identity.ts); none: every title trusted as Jellyfin identifies it. */
  identity?: { ready(): boolean; suspect(itemId: string): boolean };
}

const intOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const KINDS: Record<string, RemovalKind> = { Movie: 'movie', Series: 'series', Season: 'season', Episode: 'episode' };

/** The most titles a run deletes, of those it looked at. */
export const massLimit = (considered: number) => Math.max(MASS_DELETION_FLOOR, Math.ceil(considered * MASS_DELETION_SHARE));

/** The scopes the requests of a title still cover (any status but Denied). */
const wanting = (all: readonly RequestRecord[]) => all.filter((r) => r.status !== 'Denied');

export class UnownedSweep {
  private readonly now: () => Date;
  /** The last refusal written to the activity log. */
  private lastRefusal: { titles: number; at: number } | null = null;

  /** libraries: in place of the setting (the CLI's preview before the changeover). */
  constructor(private readonly d: UnownedDeps, private readonly libraries: string[] | null = null) {
    this.now = d.now ?? (() => new Date());
  }

  libraryIds(): string[] {
    const ids = this.libraries ?? this.d.settings.get('UnownedCleanupLibraryIds');
    return Array.isArray(ids) ? ids.flatMap((id) => (typeof id === 'string' ? normalizeId(id) ?? [] : [])) : [];
  }

  private retentionMs(): number {
    return Math.max(0, Number(this.d.settings.get('DeletionRetentionHours')) || 0) * 3600_000;
  }

  /** What a run would delete now. */
  async plan(): Promise<UnownedPlan> {
    const ids = this.libraryIds();
    const empty: UnownedPlan = { libraries: [], considered: 0, candidates: [], skipped: [], titles: 0, limit: massLimit(0), unexplained: 0 };
    if (ids.length === 0) return empty;
    const known = await this.d.jellyfin.libraries();
    const libraries = ids.flatMap((id) => {
      const lib = known.find((l) => normalizeId(l.id) === id);
      if (!lib) this.d.log.warn({ libraryId: id }, 'unowned cleanup: no such library');
      return lib ? [{ id, name: lib.name }] : [];
    });
    const requests = wanting(this.d.store.all());
    const now = this.now().getTime();
    const plan: UnownedPlan = { ...empty, libraries };
    for (const lib of libraries) {
      const items = await this.d.jellyfin.allItems(new URLSearchParams({
        parentId: lib.id, recursive: 'true', includeItemTypes: 'Movie,Series,Season,Episode', excludeLocationTypes: 'Virtual',
        fields: 'ProviderIds,DateCreated', enableImages: 'false', enableUserData: 'false',
      }));
      this.sweepLibrary(lib, items.filter((i) => i.LocationType !== 'Virtual'), requests, now, plan);
    }
    const titles = new Set(plan.candidates.map((c) => titleOf(c.target)));
    const released = this.d.store.releasedSince(new Date(now - RELEASED_MEMORY_MS));
    plan.titles = titles.size;
    plan.unexplained = [...titles].filter((t) => !released.has(t)).length;
    plan.limit = massLimit(plan.considered);
    return plan;
  }

  /**
   * What the requests of the shows mapped onto a series want of it, in its numbering: a whole mapped show each of its
   * mapped seasons, a season (or an episode of it) the season it is filed as.
   */
  private hostedWants(tvdbId: number | null, hostTmdbId: number | null, requests: readonly RequestRecord[]): { season: number; episode: number | null }[] {
    if (tvdbId === null || !this.d.mappings) return [];
    return this.d.mappings.forTvdb(tvdbId).filter((m) => m.tmdbId !== hostTmdbId).flatMap((m) =>
      requests.filter((r) => r.mediaType === 'tv' && r.tmdbId === m.tmdbId).flatMap((r) => {
        if (r.season === null) return m.seasons.map((l) => ({ season: l.sonarrSeason, episode: null }));
        const season = toSonarr(m, r.season);
        return season === null ? [] : [{ season, episode: r.episode }];
      }));
  }

  private sweepLibrary(lib: { id: string; name: string }, items: JellyfinItem[], requests: RequestRecord[], now: number, plan: UnownedPlan): void {
    const pointing = new Set(requests.flatMap((r) => (r.jellyfinItemId ? normalizeId(r.jellyfinItemId) ?? [] : [])));
    const byType = (type: string) => items.filter((i) => i.Type === type);
    const seasons = byType('Season');
    const episodes = byType('Episode');
    const recent = (i: JellyfinItem) => {
      const added = typeof i.DateCreated === 'string' ? Date.parse(i.DateCreated) : NaN;
      return !Number.isNaN(added) && now - added < UNOWNED_MIN_AGE_MS;
    };
    const add = (item: JellyfinItem, scope: Scope, seriesName: string | null, keep: Scope[], tvdbId: number | null = null) => {
      const id = normalizeId(item.Id)!;
      const kind = KINDS[item.Type]!;
      const name = typeof item.Name === 'string' ? item.Name : '';
      if (recent(item)) {
        plan.skipped.push({ itemId: id, name: seriesName ? `${seriesName} - ${name}` : name, libraryName: lib.name, reason: 'recent' });
        return;
      }
      const since = this.d.clock?.since(id) ?? null;
      plan.candidates.push({
        target: { itemId: id, kind, name, seriesName, scope }, libraryId: lib.id, libraryName: lib.name,
        dueAt: since === null ? null : new Date(Date.parse(since) + this.retentionMs()).toISOString(),
        sizeBytes: this.d.index.getSizeBytes(scope.mediaType, scope.tmdbId, scope.season, scope.episode),
        addedAt: typeof item.DateCreated === 'string' ? item.DateCreated : null, keep, tvdbId,
      });
    };

    const misidentified = (item: JellyfinItem, id: string) => {
      if (!this.d.identity?.suspect(id)) return false;
      plan.skipped.push({ itemId: id, name: String(item.Name ?? ''), libraryName: lib.name, reason: 'misidentified' });
      return true;
    };

    for (const movie of byType('Movie')) {
      plan.considered++;
      const id = normalizeId(movie.Id);
      if (id && misidentified(movie, id)) continue;
      const tmdbId = parseTmdbId(movie.ProviderIds);
      if (!id || pointing.has(id) || this.d.owns?.(movie.ProviderIds) || (tmdbId !== null && requests.some((r) => r.mediaType === 'movie' && r.tmdbId === tmdbId))) continue;
      if (tmdbId === null) {
        plan.skipped.push({ itemId: id, name: String(movie.Name ?? ''), libraryName: lib.name, reason: 'no-tmdb' });
        continue;
      }
      add(movie, scopeOfItem('movie', tmdbId, null, null)!, null, []);
    }

    for (const series of byType('Series')) {
      plan.considered++;
      const id = normalizeId(series.Id);
      if (!id || misidentified(series, id)) continue;
      const tmdbId = parseTmdbId(series.ProviderIds);
      const own = (i: JellyfinItem) => normalizeId(String(i.SeriesId ?? '')) === id;
      const itsSeasons = seasons.filter(own);
      const itsEpisodes = episodes.filter(own);
      if (this.d.owns?.(series.ProviderIds) || itsEpisodes.some((e) => this.d.owns?.(e.ProviderIds))) continue;
      const itemIds = new Set([id, ...itsSeasons.map((s) => normalizeId(s.Id)), ...itsEpisodes.map((e) => normalizeId(e.Id))]);
      const tvdbId = parseProviderId(series.ProviderIds, 'tvdb');
      // The requests of a show mapped onto this one are in that show's numbering: counted through hostedWants only.
      const hosted = new Set(tvdbId !== null && this.d.mappings ? this.d.mappings.forTvdb(tvdbId).map((m) => m.tmdbId).filter((t) => t !== tmdbId) : []);
      const R = requests.filter((r) => !hosted.has(r.tmdbId) && ((r.mediaType === 'tv' && tmdbId !== null && r.tmdbId === tmdbId)
        || (r.jellyfinItemId !== null && itemIds.has(normalizeId(r.jellyfinItemId)))));
      if (R.some((r) => r.season === null)) continue;
      const wants = [...R.map((r) => ({ season: r.season!, episode: r.episode })), ...this.hostedWants(tvdbId, tmdbId, requests)];
      const name = typeof series.Name === 'string' ? series.Name : '';
      if (tmdbId === null) {
        if (wants.length === 0) plan.skipped.push({ itemId: id, name, libraryName: lib.name, reason: 'no-tmdb' });
        continue;
      }
      const keep = wants.map((w) => ({ mediaType: 'tv', tmdbId, season: w.season, episode: w.episode }));
      if (wants.length === 0) {
        add(series, scopeOfItem('series', tmdbId, null, null)!, null, [], tvdbId);
        continue;
      }
      for (const season of itsSeasons) {
        const number = intOrNull(season.IndexNumber);
        if (number === null || wants.some((w) => w.season === number && w.episode === null)) continue;
        const wanted = wants.filter((w) => w.season === number);
        if (wanted.length === 0) {
          add(season, scopeOfItem('season', tmdbId, number, null)!, name, keep, tvdbId);
          continue;
        }
        for (const episode of itsEpisodes) {
          const e = intOrNull(episode.IndexNumber);
          if (intOrNull(episode.ParentIndexNumber) !== number || e === null || wanted.some((w) => w.episode === e)) continue;
          add(episode, scopeOfItem('episode', tmdbId, number, e)!, name, keep, tvdbId);
        }
      }
    }
  }

  /**
   * Deletes what the plan lists, unless there are too many titles (force: an administrator said so). Each
   * candidate is checked again under the title's lock: a request covering it now (any status but Denied), or
   * pointing at it, keeps it.
   */
  async run(options: { force?: boolean } = {}): Promise<UnownedRunResult> {
    const removal = this.d.removal;
    if (!removal) throw new Error('the unowned cleanup was built to plan only');
    const result: UnownedRunResult = { deleted: 0, failed: 0, waiting: 0, refused: false };
    // Which titles Jellyfin holds for another one is only known once the identity check has run.
    if (this.d.identity && !this.d.identity.ready()) return result;
    const plan = await this.plan();
    const now = this.now();
    // The clocks start for what is newly unowned, and stop for what is wanted again or gone.
    this.d.clock?.observe(plan.candidates.map((c) => c.target.itemId), now);
    this.d.store.forgetReleasedBefore(new Date(now.getTime() - RELEASED_MEMORY_MS));
    if (plan.candidates.length === 0) return result;
    if (plan.unexplained > plan.limit && !options.force) {
      this.d.log.error({ titles: plan.titles, unexplained: plan.unexplained, limit: plan.limit, considered: plan.considered },
        'unowned cleanup stopped: too many titles would be deleted');
      const last = this.lastRefusal;
      if (!last || last.titles !== plan.unexplained || now.getTime() - last.at >= REFUSAL_REPEAT_MS) {
        this.lastRefusal = { titles: plan.unexplained, at: now.getTime() };
        try {
          this.d.activity.log('error', 'deletion',
            `Unowned cleanup stopped: ${plan.unexplained} titles nobody let go of would be deleted (at most ${plan.limit}); nothing was deleted`);
        } catch {
          // the activity log is best-effort
        }
      }
      return { ...result, refused: true };
    }
    this.lastRefusal = null;
    for (const c of plan.candidates) {
      const since = this.d.clock?.since(c.target.itemId) ?? null;
      if (this.d.clock && (since === null || now.getTime() - Date.parse(since) < this.retentionMs())) {
        result.waiting++;
        continue;
      }
      const scope = c.target.scope!;
      const stillWanted = () => {
        const all = wanting(this.d.store.all());
        return all.some((r) => (r.mediaType === scope.mediaType && r.tmdbId === scope.tmdbId
          && overlaps(scope.season, scope.episode, r.season, r.episode)) || (r.jellyfinItemId !== null && normalizeId(r.jellyfinItemId) === c.target.itemId))
          || (scope.mediaType === 'tv' && this.hostedWants(c.tvdbId ?? null, scope.tmdbId, all).some((w) => overlaps(scope.season, scope.episode, w.season, w.episode)));
      };
      const outcome = await removal.remove(c.target, { keep: c.keep, stillWanted, reason: 'Nobody owns it, deleted' });
      if (outcome.done) {
        result.deleted++;
        this.d.clock?.forget(c.target.itemId);
      }
      else if (outcome.failed !== 'skipped') result.failed++;
    }
    if (result.deleted > 0) this.d.log.info({ count: result.deleted }, 'unowned cleanup: titles deleted');
    return result;
  }
}

const titleOf = (t: RemovalTarget) => `${t.scope!.mediaType}:${t.scope!.tmdbId}`;
