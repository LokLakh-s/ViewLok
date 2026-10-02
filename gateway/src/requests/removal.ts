// Deleting a title everywhere (ViewLok's own, decided 02/10/2026: « Supprimer » by an administrator = everywhere):
// the Jellyfin item and its files, the title's scope in Radarr or Sonarr (a movie removed with its files; a
// season unmonitored and its files deleted; an episode likewise; a whole series deleted with its files), and the
// requests within that scope, whoever made them. A request broader than the scope (a whole series when one
// season goes) stays: its owner keeps the rest. The unowned sweep (unowned.ts) deletes through the same path.
//
// Under the title's lock (lesson 15): Radarr/Sonarr first, so that nothing is downloaded again, then Jellyfin,
// then the requests. A failed purge stops there, nothing deleted; a failed Jellyfin deletion leaves the requests.

import type { FastifyBaseLogger } from 'fastify';
import { normalizeId, type JellyfinClient, type JellyfinItem } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import { parseTmdbId } from '../library/sync.js';
import type { ActivityLog } from '../members/activity.js';
import { deleteLibraryItem } from './deletion.js';
import type { DownloadDispatcher } from './dispatcher.js';
import { titleKey, type KeyedLock } from './locks.js';
import type { RequestRecord, Scope } from './model.js';
import { contains } from './scope.js';
import type { RequestStore } from './store.js';

export type RemovalKind = 'movie' | 'series' | 'season' | 'episode' | 'other';

/** What an item is, for its deletion: a scope when it is a movie or part of a series with a TMDB id. */
export interface RemovalTarget {
  itemId: string;
  kind: RemovalKind;
  name: string;
  /** Seasons and episodes: their series' name. */
  seriesName: string | null;
  /** Null: no TMDB id (nothing in Radarr/Sonarr nor in the requests to match). */
  scope: Scope | null;
}

export interface RemovalPlan {
  target: RemovalTarget;
  /** The requests within the scope, deleted with it. */
  removed: RequestRecord[];
  /** The broader requests, kept (their owners keep the rest of the title). */
  kept: RequestRecord[];
  /** The backend the scope is purged from, null when none acts. */
  backend: 'radarr' | 'sonarr' | null;
}

export type RemovalOutcome =
  | { done: true; requestsRemoved: number }
  /** purge: Radarr/Sonarr failed (nothing deleted); jellyfin: the item could not be deleted (Radarr/Sonarr done). */
  | { done: false; failed: 'purge' | 'jellyfin'; detail: string }
  /** The check under the lock refused (the unowned sweep: someone wants it now). */
  | { done: false; failed: 'skipped'; detail: string };

export interface RemovalDeps {
  store: RequestStore;
  index: LibraryIndex;
  jellyfin: JellyfinClient;
  dispatcher: DownloadDispatcher;
  titles: KeyedLock;
  activity: ActivityLog;
  log: FastifyBaseLogger;
  /** The item deleted: what else ends with it (a brick's video). */
  onItemDeleted?(itemId: string): Promise<void>;
}

const KINDS: Record<string, RemovalKind> = { Movie: 'movie', Series: 'series', Season: 'season', Episode: 'episode' };
const intOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

/** The scope of an item: a movie or a series by its TMDB id, a season or an episode by its series' and numbers. */
export function scopeOfItem(kind: RemovalKind, tmdbId: number | null, season: number | null, episode: number | null): Scope | null {
  if (tmdbId === null) return null;
  if (kind === 'movie') return { mediaType: 'movie', tmdbId, season: null, episode: null };
  if (kind === 'series') return { mediaType: 'tv', tmdbId, season: null, episode: null };
  if (kind === 'season' && season !== null) return { mediaType: 'tv', tmdbId, season, episode: null };
  if (kind === 'episode' && season !== null && episode !== null) return { mediaType: 'tv', tmdbId, season, episode };
  return null;
}

/** The requests of a scope: those within it go with it, the broader ones stay. */
export function splitRequests(all: readonly RequestRecord[], scope: Scope | null, itemId: string): { removed: RequestRecord[]; kept: RequestRecord[] } {
  if (!scope) return { removed: all.filter((r) => r.jellyfinItemId !== null && normalizeId(r.jellyfinItemId) === itemId), kept: [] };
  const removed: RequestRecord[] = [];
  const kept: RequestRecord[] = [];
  for (const r of all) {
    if (contains(scope, r)) removed.push(r);
    else if (contains(r, scope)) kept.push(r);
  }
  return { removed, kept };
}

export class MediaRemoval {
  constructor(private readonly d: RemovalDeps) {}

  /** What the item is: from the library index, else from Jellyfin. Null when Jellyfin has no such item. */
  async target(itemId: string): Promise<RemovalTarget | null> {
    const id = normalizeId(itemId);
    if (!id) return null;
    const entry = this.d.index.get(id);
    if (entry) {
      const series = this.d.index.seriesOf(entry);
      const kind = KINDS[entry.type] ?? 'other';
      return {
        itemId: id, kind, name: entry.name, seriesName: entry.type === 'Series' ? null : series?.name ?? null,
        scope: scopeOfItem(kind, series?.tmdbId ?? entry.tmdbId, entry.seasonNumber, entry.episodeNumber),
      };
    }
    const item = await this.d.jellyfin.item(id, 'ProviderIds');
    if (!item || normalizeId(item.Id) !== id) return null;
    return this.targetOf(item);
  }

  private async targetOf(item: JellyfinItem): Promise<RemovalTarget> {
    const kind = KINDS[item.Type] ?? 'other';
    const name = typeof item.Name === 'string' ? item.Name : '';
    const id = normalizeId(item.Id)!;
    if (kind === 'movie' || kind === 'series' || kind === 'other') {
      return { itemId: id, kind, name, seriesName: null, scope: kind === 'other' ? null : scopeOfItem(kind, parseTmdbId(item.ProviderIds), null, null) };
    }
    const series = typeof item.SeriesId === 'string' ? await this.d.jellyfin.item(item.SeriesId, 'ProviderIds') : null;
    const season = kind === 'season' ? intOrNull(item.IndexNumber) : intOrNull(item.ParentIndexNumber);
    const episode = kind === 'episode' ? intOrNull(item.IndexNumber) : null;
    return {
      itemId: id, kind, name, seriesName: typeof series?.Name === 'string' ? series.Name : null,
      scope: scopeOfItem(kind, series ? parseTmdbId(series.ProviderIds) : null, season, episode),
    };
  }

  plan(target: RemovalTarget): RemovalPlan {
    const all = this.d.store.all();
    const { removed, kept } = splitRequests(all, target.scope, target.itemId);
    const acting = target.scope !== null && this.d.dispatcher.activeClient() !== null;
    return { target, removed, kept, backend: acting ? (target.scope!.mediaType === 'movie' ? 'radarr' : 'sonarr') : null };
  }

  /**
   * Deletes the target everywhere. keep: scopes of the title Radarr/Sonarr must leave alone (the unowned sweep
   * passes what members still want; an administrator's deletion, none). stillWanted: checked under the lock
   * before anything is done; true stops (the unowned sweep: someone wants it now).
   */
  async remove(target: RemovalTarget, how: { keep?: Scope[]; stillWanted?: () => boolean; reason: string; by?: string | null }): Promise<RemovalOutcome> {
    const key = target.scope ? titleKey(target.scope.mediaType, target.scope.tmdbId) : `item:${target.itemId}`;
    return this.d.titles.run(key, async (): Promise<RemovalOutcome> => {
      if (how.stillWanted?.()) return { done: false, failed: 'skipped', detail: 'wanted again' };
      const label = describe(target);
      const client = target.scope ? this.d.dispatcher.activeClient() : null;
      if (client && target.scope) {
        const purged = await client.purge({ ...target.scope, keepScopes: how.keep ?? [], keepFiles: true });
        if (!purged) {
          this.d.log.warn({ itemId: target.itemId, title: label }, 'removal: the backend purge failed; nothing deleted');
          return { done: false, failed: 'purge', detail: 'Radarr/Sonarr could not remove it' };
        }
      }
      try {
        // Already gone (Radarr/Sonarr deleted the files and Jellyfin noticed): nothing more to do there.
        await deleteLibraryItem(this.d.jellyfin, this.d.log, target.itemId);
        // Gone from the lists at once, rather than when Jellyfin announces it (LibraryIndex.forget).
        this.d.index.forget(target.itemId);
      } catch (err) {
        this.d.log.warn({ itemId: target.itemId, err: (err as Error).message }, 'removal: Jellyfin could not delete the item');
        return { done: false, failed: 'jellyfin', detail: (err as Error).message };
      }
      await this.d.onItemDeleted?.(target.itemId).catch((err: unknown) =>
        this.d.log.warn({ itemId: target.itemId, err: (err as Error).message }, 'removal: what ends with the item could not be ended'));
      const { removed } = splitRequests(this.d.store.all(), target.scope, target.itemId);
      for (const r of removed) this.d.store.delete(r.id);
      this.d.log.info({ itemId: target.itemId, title: label, requests: removed.length, reason: how.reason }, 'removal: deleted everywhere');
      try {
        this.d.activity.log('info', 'deletion', `${how.reason}: ${label}`, how.by ?? null);
      } catch {
        // the activity log is best-effort
      }
      return { done: true, requestsRemoved: removed.length };
    });
  }
}

/** "Series - S2", "Series - S2E5", or the name. */
export function describe(t: RemovalTarget): string {
  const s = t.scope;
  if (t.kind === 'season' && s?.season != null) return `${t.seriesName ?? t.name} - S${s.season}`;
  if (t.kind === 'episode' && s?.season != null && s.episode != null) return `${t.seriesName ?? t.name} - S${s.season}E${s.episode}`;
  return t.name;
}
