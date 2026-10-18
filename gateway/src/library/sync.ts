// Keeps the library index (library/index.ts) in step with Jellyfin, three ways:
//
//   - full sweep: every movie, series, season and (non-virtual) episode; what the index has
//     and Jellyfin no longer lists is removed, but only once a direct lookup by id confirms
//     it is gone, so that a page that shifted during the sweep never "removes" a title;
//   - incremental sweep: what Jellyfin saved since a time (minDateLastSaved), which catches
//     additions and changes but not removals;
//   - LibraryChanged messages (WebSocket): the items added, updated and removed.
//
// Each change of the index is reported as title events (watch/events.ts): what was added or
// removed, with the TMDB id of the movie or of the episode's series.

import type { FastifyBaseLogger } from 'fastify';
import { normalizeId, type JellyfinClient, type JellyfinItem } from '../jellyfin.js';
import type { LibraryEntry, LibraryIndex, LibraryItemType } from './index.js';

const TYPES: readonly LibraryItemType[] = ['Movie', 'Series', 'Season', 'Episode'];
const PAGE_SIZE = 500;
const FIELDS = 'ProviderIds,MediaSources';

/** A title as the rest of ViewLok sees it: what a request can be matched against. */
export interface TitleRef {
  itemId: string;
  type: LibraryItemType;
  name: string;
  mediaType: 'movie' | 'tv';
  /** The movie's TMDB id, or the series' for a series, season or episode; null when unknown. */
  tmdbId: number | null;
  season: number | null;
  episode: number | null;
}

export interface SyncResult {
  added: TitleRef[];
  removed: TitleRef[];
  updated: TitleRef[];
}

/** JellyCrowd reads the TMDB id with int.TryParse (LibraryMatcher.cs:250-256). */
export function parseTmdbId(providerIds: unknown): number | null {
  return parseProviderId(providerIds, 'tmdb');
}

/**
 * Beside a series' TMDB id, the show it is shown as when Sonarr files that show as a season of it (mapped-cards.ts:
 * « Monster », shown as « Monster: The Lizzie Borden Story »).
 */
export const SHOW_ID_KEY = 'ViewLokShow';

/** The TMDB id of the title a member reads: the show a series is shown as, else its own. Never what is deleted or asked of Sonarr. */
export const shownTmdbId = (providerIds: unknown): number | null =>
  parseProviderId(providerIds, SHOW_ID_KEY.toLowerCase()) ?? parseTmdbId(providerIds);

/** A provider's id (Tmdb, Tvdb…) as an int, the key matched without case. */
export function parseProviderId(providerIds: unknown, provider: string): number | null {
  if (typeof providerIds !== 'object' || providerIds === null) return null;
  // The provider key is matched without case, as JellyCrowd's HasAnyProviderId dictionary (OrdinalIgnoreCase).
  const entry = Object.entries(providerIds).find(([k]) => k.toLowerCase() === provider);
  const raw = typeof entry?.[1] === 'string' ? entry[1].trim() : '';
  if (!/^[+-]?\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= -(2 ** 31) && n < 2 ** 31 ? n : null;
}

const asNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const asId = (v: unknown): string | null => (typeof v === 'string' ? normalizeId(v) : null);

/** The index entry of an item; null for virtual items and types the index does not keep. */
export function toEntry(item: JellyfinItem): LibraryEntry | null {
  const type = item.Type as LibraryItemType;
  if (!TYPES.includes(type)) return null;
  if (item.LocationType === 'Virtual') return null;
  const itemId = asId(item.Id);
  if (!itemId) return null;
  const episodeNumber = type === 'Episode' ? asNumber(item.IndexNumber) : null;
  // A file of several episodes (S01E01-E02): IndexNumberEnd is its last one; kept only past its first.
  const end = type === 'Episode' ? asNumber(item.IndexNumberEnd) : null;
  let sizeBytes: number | null = null;
  if (type === 'Movie' || type === 'Episode') {
    // The item's own file: alternate versions are other media sources of the same item.
    const own = (item.MediaSources ?? []).find((m) => asId(m.Id) === itemId);
    sizeBytes = typeof own?.Size === 'number' ? own.Size : null;
  }
  return {
    itemId,
    type,
    name: typeof item.Name === 'string' ? item.Name : '',
    tmdbId: type === 'Movie' || type === 'Series' ? parseTmdbId(item.ProviderIds) : null,
    // Where a show Sonarr files under another series is found (JellyCrowd 1.8: by the series' TVDB id).
    tvdbId: type === 'Series' ? parseProviderId(item.ProviderIds, 'tvdb') : null,
    seriesId: type === 'Season' || type === 'Episode' ? asId(item.SeriesId) : null,
    seasonId: type === 'Episode' ? asId(item.SeasonId) : null,
    seasonNumber: type === 'Season' ? asNumber(item.IndexNumber) : type === 'Episode' ? asNumber(item.ParentIndexNumber) : null,
    episodeNumber,
    episodeNumberEnd: episodeNumber !== null && end !== null && end > episodeNumber ? end : null,
    sizeBytes,
  };
}

export class SweepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SweepError';
  }
}

export interface LibrarySyncOptions {
  jellyfin: JellyfinClient;
  index: LibraryIndex;
  log: FastifyBaseLogger;
  now?: () => Date;
  pageSize?: number;
}

export class LibrarySync {
  private readonly now: () => Date;
  private readonly pageSize: number;
  /** One operation at a time: sweeps and messages write the same rows. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: LibrarySyncOptions) {
    this.now = options.now ?? (() => new Date());
    this.pageSize = options.pageSize ?? PAGE_SIZE;
  }

  private serial<T>(op: () => Promise<T>): Promise<T> {
    const run = this.queue.then(op, op);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Describes entries as titles; the series' TMDB id is read before anything is removed. */
  private titles(entries: readonly LibraryEntry[]): TitleRef[] {
    const { index } = this.options;
    return entries.map((e) => {
      const series = e.type === 'Movie' ? null : (e.type === 'Series' ? e : index.seriesOf(e));
      return {
        itemId: e.itemId,
        type: e.type,
        name: e.name,
        mediaType: e.type === 'Movie' ? 'movie' : 'tv',
        tmdbId: e.type === 'Movie' ? e.tmdbId : (series?.tmdbId ?? null),
        season: e.seasonNumber,
        episode: e.episodeNumber,
      };
    });
  }

  /**
   * Every page of a query, sorted by creation date so that items added meanwhile come last.
   * Throws when the total changes between pages or an id repeats: the list is not reliable.
   */
  private async listAll(query: Record<string, string>): Promise<JellyfinItem[]> {
    const out: JellyfinItem[] = [];
    const seen = new Set<string>();
    let total: number | null = null;
    for (let start = 0; ; start += this.pageSize) {
      const params = new URLSearchParams({
        recursive: 'true', fields: FIELDS, enableImages: 'false', enableUserData: 'false', imageTypeLimit: '0',
        sortBy: 'DateCreated,SortName', sortOrder: 'Ascending', ...query, startIndex: String(start), limit: String(this.pageSize),
      });
      const page = await this.options.jellyfin.items(params);
      if (total !== null && page.total !== total) throw new SweepError('the library changed during the sweep');
      total = page.total;
      for (const item of page.items) {
        if (seen.has(item.Id)) throw new SweepError('an item came twice during the sweep');
        seen.add(item.Id);
        out.push(item);
      }
      if (page.items.length === 0 || start + this.pageSize >= total) break;
    }
    return out;
  }

  private entries(items: readonly JellyfinItem[]): LibraryEntry[] {
    return items.flatMap((i) => toEntry(i) ?? []);
  }

  /** Reads everything; Jellyfin's virtual episodes are excluded by the query and by toEntry. */
  fullSweep(): Promise<SyncResult> {
    return this.serial(async () => {
      const at = this.now();
      const items = await this.listAll({ includeItemTypes: TYPES.join(','), excludeLocationTypes: 'Virtual' });
      const entries = this.entries(items);
      const { index } = this.options;
      const { added, updated } = index.upsert(entries, at);
      const present = new Set(entries.map((e) => e.itemId));
      const missing = [...index.ids()].filter((id) => !present.has(id));
      const gone = await this.confirmGone(missing);
      const removedTitles = this.titles(gone.map((id) => index.get(id)!).filter(Boolean));
      index.remove(gone);
      return { added: this.titles(added), updated: this.titles(updated), removed: removedTitles };
    });
  }

  /** What Jellyfin saved since `since` (minDateLastSaved): additions and changes only. */
  incrementalSweep(since: Date): Promise<SyncResult> {
    return this.serial(async () => {
      const at = this.now();
      const items = await this.listAll({ includeItemTypes: TYPES.join(','), minDateLastSaved: since.toISOString() });
      // A virtual item saved meanwhile is no reason to remove anything here: the full sweep decides.
      const { added, updated } = this.options.index.upsert(this.entries(items), at);
      return { added: this.titles(added), updated: this.titles(updated), removed: [] };
    });
  }

  /**
   * A LibraryChanged message (LibraryUpdateInfo): removed ids leave the index; added and
   * updated ones are read again by id. Ids the index does not track are ignored.
   */
  applyLibraryChanged(info: unknown): Promise<SyncResult> {
    return this.serial(async () => {
      const at = this.now();
      const list = (key: string): string[] => {
        const value = typeof info === 'object' && info !== null ? (info as Record<string, unknown>)[key] : undefined;
        return Array.isArray(value) ? value.flatMap((v) => asId(v) ?? []) : [];
      };
      const removedIds = list('ItemsRemoved');
      const changedIds = [...new Set([...list('ItemsAdded'), ...list('ItemsUpdated')])].filter((id) => !removedIds.includes(id));
      const { index } = this.options;
      const removedTitles = this.titles(removedIds.flatMap((id) => index.get(id) ?? []));
      index.remove(removedIds);

      const fetched = await this.byIds(changedIds);
      const entries = this.entries(fetched);
      const { added, updated } = index.upsert(entries, at);
      // An updated item that became virtual, or changed to a type the index does not keep, leaves it.
      const kept = new Set(entries.map((e) => e.itemId));
      const dropped = fetched.map((i) => asId(i.Id)).filter((id): id is string => !!id && !kept.has(id) && index.get(id) !== null);
      const droppedTitles = this.titles(dropped.map((id) => index.get(id)!));
      index.remove(dropped);
      return { added: this.titles(added), updated: this.titles(updated), removed: [...removedTitles, ...droppedTitles] };
    });
  }

  /** Items by id, in batches; an id Jellyfin no longer has is simply absent. */
  private async byIds(ids: readonly string[]): Promise<JellyfinItem[]> {
    const out: JellyfinItem[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      const params = new URLSearchParams({
        recursive: 'true', fields: FIELDS, enableImages: 'false', enableUserData: 'false', imageTypeLimit: '0', ids: batch.join(','),
      });
      out.push(...(await this.options.jellyfin.items(params)).items);
    }
    return out;
  }

  /** Of ids missing from a sweep, those Jellyfin really no longer has (or now holds as virtual). */
  private async confirmGone(ids: readonly string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const still = new Set(this.entries(await this.byIds(ids)).map((e) => e.itemId));
    return ids.filter((id) => !still.has(id));
  }
}
