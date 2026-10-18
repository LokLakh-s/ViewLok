// Jellyfin's identification checked against Sonarr's and Radarr's (ViewLok's own, 10/12/2026, after Monster).
//
// Two traps seen on « Monster (2022) [tvdbid-389492] » (a request for the Lizzie Borden season, 09/12/2026):
//   1. Jellyfin took the folder for another title. TMDB has neither the TVDB nor the IMDb id of that series (checked
//      10/12/2026: /find answers nothing for either), so Jellyfin's TMDB provider found it by its name only, and named
//      it « Monster High ». ViewLok trusts Jellyfin's ids: the request never became available, and the unowned cleanup
//      (requests/unowned.ts) deleted « Monster High », which nobody had asked for, several times (14/11, 23/11...).
//   2. Its episodes had no number: the .nfo Jellyfin itself had written next to each file held no <episode>, and
//      Jellyfin reads it before the file's name, even on a full refresh replacing everything.
//
// What this does, every hour:
//   - each title Jellyfin has in a folder Sonarr or Radarr own (the folder's name, unique on both sides) is compared:
//     a series has the same TVDB, IMDb or TMDB id as Sonarr's, a movie the same TMDB or IMDb id as Radarr's;
//   - a title that differs is identified anew (POST /Items/RemoteSearch/Apply) when its TMDB id is certain: Radarr's
//     for a movie; for a series, the one TMDB finds by Sonarr's TVDB or IMDb id, or Sonarr's own once TMDB gives it
//     back that TVDB or IMDb id (Sonarr's alone is not enough: Monster's is Lizzie Borden's show, 299939). Not again
//     before IDENTIFY_RETRY_MS. Otherwise the administrators are told once, to identify it by hand;
//   - meanwhile the title is « suspect »: the unowned cleanup leaves it alone, and waits for this check's first run;
//   - an episode Jellyfin has without a number, in a series Sonarr owns, gets Sonarr's (the file's own episodes) by
//     POST /Items/{id}, which also writes the number into its .nfo (checked on Monster S04E03, 10/12/2026).

import type { FastifyBaseLogger } from 'fastify';
import { normalizeId, type JellyfinClient, type JellyfinItem } from '../jellyfin.js';
import type { ActivityLog } from '../members/activity.js';
import type { Translate } from '../notify/strings.js';
import type { ServarrClient } from '../servarr/client.js';
import type { Settings } from '../settings.js';
import type { TmdbClient } from '../tmdb.js';
import { parseProviderId } from './sync.js';

export const MISIDENTIFIED_EVENT = 'Misidentified';
/** A title identified anew is not identified again before this (Jellyfin may answer the same once more). */
export const IDENTIFY_RETRY_MS = 24 * 3600_000;
/** The most episodes numbered in one run. */
export const MAX_NUMBERED_PER_RUN = 100;

export interface IdentityCheckDeps {
  servarr: Pick<ServarrClient, 'allSeries' | 'allMovies' | 'episodes' | 'episodeFiles'>;
  jellyfin: Pick<JellyfinClient, 'allItems' | 'fullItem' | 'updateItem' | 'applySearchResult'>;
  tmdb: Pick<TmdbClient, 'findByExternalId' | 'tvExternalIds'>;
  settings: () => Settings;
  activity?: Pick<ActivityLog, 'log'>;
  log: FastifyBaseLogger;
  now?: () => Date;
  /** A library item a brick owns, by its ProviderIds (hooks.ts): never Sonarr's or Radarr's. None: no brick. */
  owns?: (providerIds: unknown) => boolean;
  admins: () => Promise<string[]>;
  bellOnce: (userId: string, event: string, build: (t: Translate) => { title: string; message: string }, refId: string) => void;
}

/** A title as Sonarr or Radarr know it. */
export interface ArrTitle {
  arr: 'Sonarr' | 'Radarr';
  id: number;
  title: string;
  year: number | null;
  folder: string;
  tvdbId: number | null;
  tmdbId: number | null;
  imdbId: string | null;
}

export interface Suspect {
  itemId: string;
  name: string;
  arr: ArrTitle;
  /** Identified anew by this check (else left to an administrator). */
  identified: boolean;
}

export interface IdentityRunResult {
  compared: number;
  suspects: Suspect[];
  numbered: number;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (s: Settings, k: string) => (typeof s[k] === 'string' ? (s[k] as string).trim() : '');
const posInt = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);
const intOrNull = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const imdbOf = (v: unknown) => (typeof v === 'string' && /^tt\d+$/i.test(v.trim()) ? v.trim().toLowerCase() : null);

/** A path's last segment (either slash), without a trailing one. */
export const baseName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
const parentName = (path: string) => baseName(path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, ''));

/** Sonarr's series or Radarr's movies, as titles; entries without a folder are left out. */
export function arrTitles(list: unknown, arr: 'Sonarr' | 'Radarr'): ArrTitle[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((x) => {
    if (!isObject(x) || typeof x.path !== 'string' || !posInt(x.id)) return [];
    const folder = baseName(x.path);
    if (!folder) return [];
    return [{
      arr, id: x.id as number, title: typeof x.title === 'string' ? x.title : folder, year: posInt(x.year), folder,
      tvdbId: arr === 'Sonarr' ? posInt(x.tvdbId) : null, tmdbId: posInt(x.tmdbId), imdbId: imdbOf(x.imdbId),
    }];
  });
}

/** The folder a Jellyfin title is in: a series' own, a movie's file's. */
export const folderOf = (item: JellyfinItem): string => {
  const path = typeof item.Path === 'string' ? item.Path : '';
  if (!path) return '';
  return item.Type === 'Series' ? baseName(path) : parentName(path);
};

const imdbOfItem = (providerIds: unknown): string | null => {
  if (!isObject(providerIds)) return null;
  const entry = Object.entries(providerIds).find(([k]) => k.toLowerCase() === 'imdb');
  return imdbOf(entry?.[1]);
};

/** Whether Jellyfin's ids name the title Sonarr or Radarr hold in that folder (one id in common is enough). */
export function sameTitle(item: JellyfinItem, arr: ArrTitle): boolean {
  const ids = item.ProviderIds;
  const tvdb = parseProviderId(ids, 'tvdb');
  const tmdb = parseProviderId(ids, 'tmdb');
  const imdb = imdbOfItem(ids);
  return (arr.tvdbId !== null && tvdb === arr.tvdbId) || (arr.tmdbId !== null && tmdb === arr.tmdbId) || (arr.imdbId !== null && imdb === arr.imdbId);
}

/**
 * Each Jellyfin title paired with the Sonarr or Radarr title of its folder, when that folder's name is unique on both
 * sides. A title a brick put there (`owned`, hooks.ts) is never Sonarr's or Radarr's, even in a folder of the same name.
 */
export function pairByFolder(items: readonly JellyfinItem[], titles: readonly ArrTitle[],
  owned: (providerIds: unknown) => boolean = () => false): { item: JellyfinItem; arr: ArrTitle }[] {
  const count = <T>(xs: readonly T[], key: (x: T) => string) => {
    const m = new Map<string, T[]>();
    for (const x of xs) {
      const k = key(x);
      if (k) m.set(k, [...(m.get(k) ?? []), x]);
    }
    return m;
  };
  const byFolder = count(items.filter((i) => !owned(i.ProviderIds)), folderOf);
  const arrByFolder = count(titles, (t) => `${t.arr === 'Sonarr' ? 'Series' : 'Movie'}:${t.folder}`);
  const out: { item: JellyfinItem; arr: ArrTitle }[] = [];
  for (const [folder, its] of byFolder) {
    if (its.length !== 1) continue;
    const item = its[0]!;
    const arrs = arrByFolder.get(`${item.Type}:${folder}`) ?? [];
    if (arrs.length === 1) out.push({ item, arr: arrs[0]! });
  }
  return out;
}

const tvResults = (found: unknown): number[] =>
  isObject(found) && Array.isArray(found.tv_results) ? found.tv_results.flatMap((r) => (isObject(r) && posInt(r.id) ? [r.id as number] : [])) : [];

export class IdentityCheck {
  private readonly now: () => Date;
  private suspects = new Map<string, Suspect>();
  private ran = false;
  private readonly identifiedAt = new Map<string, number>();
  private readonly told = new Set<string>();

  constructor(private readonly d: IdentityCheckDeps) {
    this.now = d.now ?? (() => new Date());
  }

  /** Whether a first run has compared the libraries (the unowned cleanup waits for it). */
  ready(): boolean {
    return this.ran;
  }

  /** Whether Jellyfin's title (a movie or a series) is held for another one than its folder's. */
  suspect(itemId: string): boolean {
    const id = normalizeId(itemId);
    return id !== null && this.suspects.has(id);
  }

  /** Never throws. */
  async run(): Promise<IdentityRunResult> {
    const result: IdentityRunResult = { compared: 0, suspects: [], numbered: 0 };
    const s = this.d.settings();
    if (s.DownloadBackend !== 'servarr') {
      this.suspects.clear();
      this.ran = true;
      return result;
    }
    let titles: ArrTitle[];
    let items: JellyfinItem[];
    try {
      titles = [];
      const sonarr = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')] as const;
      if (sonarr[0] && sonarr[1]) titles.push(...arrTitles(await this.d.servarr.allSeries(sonarr[0], sonarr[1]), 'Sonarr'));
      const radarr = [str(s, 'RadarrUrl'), str(s, 'RadarrApiKey')] as const;
      if (radarr[0] && radarr[1]) titles.push(...arrTitles(await this.d.servarr.allMovies(radarr[0], radarr[1]), 'Radarr'));
      items = titles.length === 0 ? [] : await this.d.jellyfin.allItems(new URLSearchParams({
        recursive: 'true', includeItemTypes: 'Series,Movie', excludeLocationTypes: 'Virtual', fields: 'Path,ProviderIds',
        enableImages: 'false', enableUserData: 'false',
      }));
    } catch (err) {
      // Suspects stay as they were; a first run not done keeps the unowned cleanup waiting.
      this.d.log.warn({ err: (err as Error).message }, 'identity check: could not read the libraries');
      return result;
    }
    const pairs = pairByFolder(items, titles, this.d.owns);
    result.compared = pairs.length;
    const next = new Map<string, Suspect>();
    for (const { item, arr } of pairs) {
      const id = normalizeId(item.Id);
      if (!id || sameTitle(item, arr)) continue;
      const suspect: Suspect = { itemId: id, name: typeof item.Name === 'string' ? item.Name : '', arr, identified: false };
      suspect.identified = await this.identify(item, id, arr);
      if (!suspect.identified) await this.tell(suspect);
      next.set(id, suspect);
    }
    this.suspects = next;
    this.ran = true;
    result.suspects = [...next.values()];
    result.numbered = await this.number(pairs.filter((p) => p.arr.arr === 'Sonarr' && !next.has(normalizeId(p.item.Id) ?? '')), s);
    return result;
  }

  /** The title's TMDB id when it is certain (see the header); null otherwise. */
  async certainTmdb(arr: ArrTitle): Promise<number | null> {
    if (arr.arr === 'Radarr') return arr.tmdbId;
    const lookups: [string | null, 'tvdb_id' | 'imdb_id'][] = [[arr.tvdbId === null ? null : String(arr.tvdbId), 'tvdb_id'], [arr.imdbId, 'imdb_id']];
    for (const [value, source] of lookups) {
      if (!value) continue;
      const found = [...new Set(tvResults(await this.d.tmdb.findByExternalId(value, source)))];
      if (found.length === 1) return found[0]!;
    }
    if (arr.tmdbId === null) return null;
    const ext = await this.d.tmdb.tvExternalIds(arr.tmdbId);
    const back = isObject(ext) && ((arr.tvdbId !== null && posInt(ext.tvdb_id) === arr.tvdbId) || (arr.imdbId !== null && imdbOf(ext.imdb_id) === arr.imdbId));
    return back ? arr.tmdbId : null;
  }

  /** Identifies the title anew when its TMDB id is certain, at most once per IDENTIFY_RETRY_MS; whether it did. */
  private async identify(item: JellyfinItem, id: string, arr: ArrTitle): Promise<boolean> {
    const last = this.identifiedAt.get(id);
    const now = this.now().getTime();
    // Identified anew by an earlier run, and still not right: left to an administrator until IDENTIFY_RETRY_MS has passed.
    if (last !== undefined && now - last < IDENTIFY_RETRY_MS) return false;
    let tmdbId: number | null;
    try {
      tmdbId = await this.certainTmdb(arr);
    } catch (err) {
      this.d.log.warn({ err: (err as Error).message, title: arr.title }, 'identity check: TMDB could not be asked');
      return false;
    }
    if (tmdbId === null) return false;
    const providerIds: Record<string, string> = { Tmdb: String(tmdbId) };
    if (arr.tvdbId !== null) providerIds.Tvdb = String(arr.tvdbId);
    if (arr.imdbId !== null) providerIds.Imdb = arr.imdbId;
    try {
      await this.d.jellyfin.applySearchResult(id, {
        Name: arr.title, ...(arr.year !== null ? { ProductionYear: arr.year } : {}), ProviderIds: providerIds, SearchProviderName: 'TheMovieDb',
      });
    } catch (err) {
      this.d.log.warn({ err: (err as Error).message, itemId: id, title: arr.title }, 'identity check: Jellyfin could not identify it');
      return false;
    }
    this.identifiedAt.set(id, now);
    this.d.log.info({ itemId: id, was: item.Name, as: arr.title, providerIds }, 'identity check: identified anew as its folder says');
    try {
      this.d.activity?.log('warning', 'download', `Jellyfin had « ${String(item.Name ?? '')} » in the folder of « ${arr.title} » (${arr.arr}): identified anew`);
    } catch {
      // the activity log is best-effort
    }
    return true;
  }

  /** Every administrator's bell, once per title: what Jellyfin took it for, and where to identify it. */
  private async tell(suspect: Suspect): Promise<void> {
    if (this.told.has(suspect.itemId)) return;
    this.told.add(suspect.itemId);
    const ids = [suspect.arr.tvdbId !== null ? `TVDB ${suspect.arr.tvdbId}` : null, suspect.arr.imdbId ? `IMDb ${suspect.arr.imdbId}` : null].filter(Boolean).join(', ');
    for (const adminId of await this.d.admins().catch(() => [] as string[])) {
      this.d.bellOnce(adminId, MISIDENTIFIED_EVENT, (t) => ({
        title: suspect.arr.title,
        message: t('notif_misidentified_body').replaceAll('{jellyfin}', suspect.name).replaceAll('{title}', suspect.arr.title)
          .replaceAll('{arr}', suspect.arr.arr).replaceAll('{ids}', ids || '?'),
      }), suspect.itemId);
    }
    this.d.log.warn({ itemId: suspect.itemId, jellyfin: suspect.name, title: suspect.arr.title }, 'identity check: misidentified, administrators told');
  }

  /** Episodes without a number in the series Sonarr owns: given Sonarr's, from their file. How many. */
  private async number(pairs: readonly { item: JellyfinItem; arr: ArrTitle }[], s: Settings): Promise<number> {
    const bySeries = new Map(pairs.flatMap((p) => { const id = normalizeId(p.item.Id); return id ? [[id, p.arr] as const] : []; }));
    if (bySeries.size === 0) return 0;
    const url = str(s, 'SonarrUrl');
    const key = str(s, 'SonarrApiKey');
    let numbered = 0;
    try {
      const episodes = await this.d.jellyfin.allItems(new URLSearchParams({
        recursive: 'true', includeItemTypes: 'Episode', excludeLocationTypes: 'Virtual', fields: 'Path', enableImages: 'false', enableUserData: 'false',
      }));
      const missing = new Map<string, JellyfinItem[]>();
      for (const e of episodes) {
        const seriesId = normalizeId(String(e.SeriesId ?? ''));
        if (!seriesId || !bySeries.has(seriesId) || (intOrNull(e.IndexNumber) !== null && intOrNull(e.ParentIndexNumber) !== null)) continue;
        missing.set(seriesId, [...(missing.get(seriesId) ?? []), e]);
      }
      let adminId: string | null = null;
      for (const [seriesId, eps] of missing) {
        const arr = bySeries.get(seriesId)!;
        const numbers = sonarrNumbers(await this.d.servarr.episodeFiles(url, key, arr.id), await this.d.servarr.episodes(url, key, arr.id));
        for (const e of eps) {
          if (numbered >= MAX_NUMBERED_PER_RUN) return numbered;
          const known = numbers.get(baseName(typeof e.Path === 'string' ? e.Path : ''));
          if (!known) continue;
          adminId ??= (await this.d.admins())[0] ?? null;
          if (!adminId) return numbered;
          const full = await this.d.jellyfin.fullItem(e.Id, adminId);
          if (!full) continue;
          await this.d.jellyfin.updateItem(e.Id, {
            ...full, ParentIndexNumber: known.season, IndexNumber: known.first, IndexNumberEnd: known.last > known.first ? known.last : null,
          });
          numbered++;
          this.d.log.info({ itemId: e.Id, series: arr.title, season: known.season, episode: known.first }, 'identity check: episode numbered as Sonarr has it');
        }
      }
    } catch (err) {
      this.d.log.warn({ err: (err as Error).message }, 'identity check: episodes could not be numbered');
    }
    return numbered;
  }
}

/** Sonarr's files of a series by their name: the season and the episodes each holds. */
export function sonarrNumbers(files: unknown, episodes: unknown): Map<string, { season: number; first: number; last: number }> {
  const out = new Map<string, { season: number; first: number; last: number }>();
  if (!Array.isArray(files) || !Array.isArray(episodes)) return out;
  for (const f of files) {
    if (!isObject(f) || !posInt(f.id)) continue;
    const path = typeof f.path === 'string' ? f.path : typeof f.relativePath === 'string' ? f.relativePath : '';
    const season = intOrNull(f.seasonNumber);
    const nums = episodes.flatMap((e) => (isObject(e) && e.episodeFileId === f.id && posInt(e.episodeNumber) ? [e.episodeNumber as number] : [])).sort((a, b) => a - b);
    if (!path || season === null || nums.length === 0) continue;
    out.set(baseName(path), { season, first: nums[0]!, last: nums[nums.length - 1]! });
  }
  return out;
}
