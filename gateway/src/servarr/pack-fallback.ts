// Seasons taken out of packs Sonarr will not take (packs.ts; asked 28/10/2026, « automatique + bouton admin »): the
// season's files of an integral or a multi-season pack found in Prowlarr's indexers, handed to Sonarr as a pack of that
// season. Sonarr judges it as any release (languages, quality, size, its delay), grabs and imports it; nothing else of
// the pack is fetched:
//   1. the pack's .torrent is read: every episode wanted must be in it (« S01E01 »… in its files' names);
//   2. it is added to the torrent client Sonarr uses (the torrent client, qBittorrent's API) stopped, the season's files alone chosen;
//   3. it is pushed to Sonarr (POST /release/push) under a season pack's name ("<series> S01 <the release's words>"),
//      with the season's size, its indexer (for MULTi's languages) and that client: Sonarr's grab adds the same torrent,
//      which the client already has and keeps as it is;
//   4. it is started once Sonarr grabbed it, removed when Sonarr refused it.
//
// On its own (`fallback`, every 5 min while PackFallbackEnabled): a requested season, all of it aired, which Sonarr has
// no good file for (none; or none with French, for a show not French at first) and nothing French on its way, 3 min
// after the request was sent (Sonarr's own search first), then every 6 h: an approved request, or one available for less
// than 30 days whose files lack French (french-upgrade.ts's « priorité au MULTI VFF », which Sonarr's search cannot meet
// with a pack). A download without French already on its way gives way to a French pack. By an administrator (`give`):
// a torrent named by its page at the indexer or its hash, for a request's season (a whole show's first season that needs
// it, an episode's file alone), whatever its name says.
//
// Since 21/12/2026 (asked: series found nowhere though out there, « prendre le pack, garder l'épisode » and « les prendre
// si tout le reste colle »), the automatic pass also:
//   - looks for a requested EPISODE (aired, no good file, nothing on its way): its file alone out of a pack holding its
//     season, single-season packs included (Sonarr refuses them for one episode: « Full season pack »), handed to Sonarr
//     as that episode ("<series> S03E12 <words>"); episodes requested next to each other go as one ("S01E07E08", which
//     Sonarr reads as the range). Fauda S03E12 existed only in a French season pack.
//   - takes a single-season pack, or an episode's release, whose name Sonarr does not know but the request's does
//     (« Innocent.2021.S01.MULTi.VFF » for the series Sonarr calls « The Innocent »: « Unknown Series »). One whose name
//     Sonarr knows was already judged by its own search, and is left to it.
//
// Since 25/12/2026 (« toujours la VO et la VF »): a file without the show's original language is no good file either
// (original-language.ts; only a MULTi replaces it), and an available EPISODE's file is replaced too, within the same 30
// days (The Innocent S01E07, French and English for a Spanish show: its other MULTi were season packs).

import type { FastifyBaseLogger } from 'fastify';
import { titleKey, type KeyedLock } from '../requests/locks.js';
import type { RequestRecord } from '../requests/model.js';
import type { RequestStore } from '../requests/store.js';
import type { Settings } from '../settings.js';
import { firstObject, type Json, type ServarrClient } from './client.js';
import { hasFrench, isFrench, liarsAmong, sonarrConfigured } from './download-client.js';
import { dismissLiars, lacksOriginal } from './original-language.js';
import { holdsSeason, packOrder, releaseScope, releaseTokens, rewrittenTitle, selectFiles, speaksBoth, speaksFrench, titleWords, type Episodes, type PackSelection } from './packs.js';
import { idOf, intOf, monitoredSeasons } from './parse.js';
import { QbittorrentClient, type ClientFile } from './qbittorrent.js';
import type { SeriesMappingStore } from './series-mapping.js';
import { magnetHash, torrentFiles, torrentHash } from './torrent-file.js';

/**
 * Sonarr's own search first: it takes seconds (16 s for a season over 4 indexers), 2 min at worst (Prowlarr's timeout).
 * 15 min until 09/11/2026, when a season waited 43 min for its integral (asked: « Raccourcir »).
 */
export const PACK_FALLBACK_AFTER_MS = 3 * 60_000;
/** A season looked for is not looked for again before this. */
export const PACK_RETRY_MS = 6 * 3600_000;
/** An available request's files without French or the original language are replaced for this long, as french-upgrade.ts does. */
export const PACK_FRENCH_DAYS = 30;
/** Packs tried for a season in one pass. */
export const PACK_TRIES = 3;
/** Newznab's TV. */
const TV_CATEGORIES = [5000];
const MAX_TORRENT_BYTES = 20 * 1024 * 1024;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const objects = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);
const str = (s: Settings, k: string) => (typeof s[k] === 'string' ? (s[k] as string) : '');
const text = (v: unknown) => (typeof v === 'string' && v ? v : null);

/** A release of Prowlarr's search. */
export interface IndexerRelease {
  title: string;
  size: number;
  seeders: number;
  leechers: number;
  /** Prowlarr's indexer. */
  indexerId: number;
  downloadUrl: string | null;
  magnetUrl: string | null;
  /** Its page at the indexer (YggReborn's « /torrent/379783 »). */
  infoUrl: string | null;
  guid: string;
  infoHash: string | null;
  publishDate: string | null;
}

/** Prowlarr's search results: torrents only (the client takes no other). */
export function parseReleases(json: unknown): IndexerRelease[] {
  return objects(json).flatMap((r) => {
    if (r.protocol !== 'torrent' || typeof r.title !== 'string' || typeof r.guid !== 'string') return [];
    const hash = typeof r.infoHash === 'string' && /^[0-9a-f]{40}$/i.test(r.infoHash) ? r.infoHash.toLowerCase() : null;
    return [{
      title: r.title, size: typeof r.size === 'number' ? r.size : 0, seeders: intOf(r.seeders) ?? 0, leechers: intOf(r.leechers) ?? 0,
      indexerId: intOf(r.indexerId) ?? 0, downloadUrl: text(r.downloadUrl), magnetUrl: text(r.magnetUrl), infoUrl: text(r.infoUrl), guid: r.guid,
      infoHash: hash ?? (typeof r.magnetUrl === 'string' ? magnetHash(r.magnetUrl) : null), publishDate: text(r.publishDate),
    }];
  });
}

/** A page's address compared loosely: no scheme, no « www. », no trailing slash, any case. */
export function pageKey(link: string): string | null {
  try {
    const u = new URL(link.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
  } catch {
    return null;
  }
}

export type TorrentSource = { hash: string } | { page: string };

/** What an administrator gave: a hash (or a magnet link's), else a page's address; null: neither. */
export function parseSource(source: string): TorrentSource | null {
  const s = source.trim();
  if (/^[0-9a-f]{40}$/i.test(s)) return { hash: s.toLowerCase() };
  if (/^magnet:/i.test(s)) {
    const hash = magnetHash(s);
    return hash ? { hash } : null;
  }
  const page = pageKey(s);
  return page ? { page } : null;
}

export const matchesSource = (r: IndexerRelease, source: TorrentSource) =>
  'hash' in source ? r.infoHash === source.hash : [r.infoUrl, r.guid].some((l) => l !== null && pageKey(l) === source.page);

/** Prowlarr's download link of a release (« …/3/download?apikey=…&link=… ») at another address of Prowlarr's. */
export function rebased(link: string, base: string): string {
  try {
    const u = new URL(link);
    const at = u.pathname.search(/\/\d+\/download$/);
    return at < 0 ? link : `${base.replace(/\/+$/, '')}${u.pathname.slice(at)}${u.search}`;
  } catch {
    return link;
  }
}

export type PackOutcome =
  | { outcome: 'sent'; season: number; episode: number | null; files: number; sizeBytes: number; release: string }
  /** Sonarr, Prowlarr or the torrent client is not set, or Sonarr has no download client at the torrent client's address. */
  | { outcome: 'not-configured' }
  | { outcome: 'not-a-series' }
  /** The show is not in Sonarr (yet). */
  | { outcome: 'not-in-sonarr' }
  /** Every aired episode asked for has a good file. */
  | { outcome: 'nothing-needed' }
  | { outcome: 'bad-source' }
  /** No indexer offers a torrent with that page or hash. */
  | { outcome: 'not-found' }
  /** The indexer gives a magnet link only: its files cannot be read before. */
  | { outcome: 'no-torrent-file' }
  /** The torrent client has that torrent already (another season of it on its way). */
  | { outcome: 'busy' }
  | { outcome: 'not-covering'; season: number; lacking: number[] }
  | { outcome: 'rejected'; reasons: string[] }
  | { outcome: 'failed'; reason: string };

/** What ViewLok asks of the torrent client (qbittorrent.ts; the tests' fake). */
export interface TorrentClient {
  has(hash: string): Promise<boolean>;
  addStopped(torrent: Buffer, category: string): Promise<void>;
  files(hash: string): Promise<ClientFile[]>;
  filePriority(hash: string, indexes: readonly number[], priority: number): Promise<void>;
  start(hash: string): Promise<void>;
  remove(hash: string): Promise<void>;
}

/** Sonarr, Prowlarr and the torrent client, and how Sonarr reaches them. */
interface Wiring {
  sonarr: { url: string; key: string };
  prowlarr: { url: string; key: string };
  torrents: TorrentClient;
  /** Sonarr's download client at the torrent client's address, and the category Sonarr gives series there. */
  downloadClientId: number;
  category: string;
  /** Sonarr's indexers by Prowlarr's id: Sonarr's id and name, and Prowlarr's address as Sonarr reaches it. */
  indexers: Map<number, { id: number; name: string; base: string }>;
}

/** A series as Sonarr has it. */
interface SeriesContext {
  seriesId: number;
  tvdbId: number;
  title: string;
  year: number | null;
  /** French is its original language: any file will do. */
  frenchFirst: boolean;
  /** The names a release may give it. */
  names: string[];
  /** The names Sonarr itself knows it by: a release named so was judged by Sonarr's own search already. */
  sonarrNames: string[];
  /** What to search Prowlarr for. */
  queries: string[];
  series: Json;
  episodes: Json[];
  files: Map<number, Json>;
  /** Its downloads in Sonarr's queue. */
  queue: Json[];
}

const fieldsOf = (o: Json) => new Map(objects(o.fields).map((f) => [String(f.name), f.value]));
const TRAILING_YEAR = /\s*\((?:19|20)\d{2}\)\s*$/;

/** Names once each (case aside). */
function distinct(names: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  return names.flatMap((n) => {
    const name = (n ?? '').trim();
    if (!name || seen.has(name.toLowerCase())) return [];
    seen.add(name.toLowerCase());
    return [name];
  });
}

/**
 * A season's (or an episode's) episodes Sonarr has no good file for, aired; and whether all of the season aired. `lacks`:
 * whether a file is no good for want of the original language.
 */
export function seasonNeeds(episodes: readonly Json[], files: ReadonlyMap<number, Json>, frenchFirst: boolean, season: number, episode: number | null, now: number,
  lacks: (file: Json) => boolean = () => false) {
  const list = episodes.filter((e) => intOf(e.seasonNumber) === season && (intOf(e.episodeNumber) ?? 0) > 0 && (episode === null || intOf(e.episodeNumber) === episode));
  const aired = (e: Json) => typeof e.airDateUtc === 'string' && Date.parse(e.airDateUtc) <= now;
  const fileOf = (e: Json) => ((intOf(e.episodeFileId) ?? 0) > 0 ? files.get(intOf(e.episodeFileId)!) ?? {} : null);
  const good = (e: Json) => {
    const file = fileOf(e);
    return file !== null && (frenchFirst || hasFrench(file)) && !lacks(file);
  };
  return {
    need: list.filter((e) => aired(e) && !good(e)).map((e) => intOf(e.episodeNumber)!),
    allAired: list.length > 0 && list.every(aired),
    good: list.filter(good).length,
    /** Episodes with a file (without French, when they need one). */
    withFile: list.filter((e) => fileOf(e) !== null).length,
    /** Whether one has a file without the original language: only a MULTi will do. */
    lacksOriginal: list.some((e) => fileOf(e) !== null && lacks(fileOf(e)!)),
  };
}

/** The numbers of a season's episodes, as Sonarr lists them. */
const numbersOf = (episodes: readonly Json[], season: number): number[] =>
  episodes.filter((e) => intOf(e.seasonNumber) === season).flatMap((e) => intOf(e.episodeNumber) ?? []);

export interface PackFallbackOptions {
  servarr: ServarrClient;
  /** Where a request lies in Sonarr (ServarrDownloadClient.sonarrScopeOf). */
  scopes: { sonarrScopeOf(r: RequestRecord): Promise<{ tvdbId: number; season: number | null } | null> };
  store: RequestStore;
  settings: () => Settings;
  titles: KeyedLock;
  log: FastifyBaseLogger;
  now: () => Date;
  /** A mapped show's episodes are numbered otherwise in Sonarr: its episode requests are taken as their season. */
  mappings?: SeriesMappingStore;
  fetchFn?: typeof fetch;
  /** The torrent client at an address (tests: a fake). */
  torrentClient?: (url: string, username: string, password: string) => TorrentClient;
}

/** What the automatic pass looks for in a series: seasons (or all), episodes by season, under the requests' titles. */
interface Wanted {
  tmdbId: number;
  seasons: Set<number> | 'all';
  episodes: Map<number, Set<number>>;
  titles: Set<string>;
}

/** Episode numbers in runs of numbers next to each other ([7, 8, 10] → [[7, 8], [10]]). */
export function runsOf(numbers: readonly number[]): number[][] {
  const runs: number[][] = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && n === last[last.length - 1]! + 1) last.push(n);
    else runs.push([n]);
  }
  return runs;
}

export class PackFallback {
  /** Seasons looked for ("<tvdb>:<season>"), and when. */
  private readonly tried = new Map<string, number>();
  private client: { key: string; client: TorrentClient } | null = null;

  constructor(private readonly o: PackFallbackOptions) {}

  private get fetchFn() {
    return this.o.fetchFn ?? fetch;
  }

  /** The torrent client of the settings, kept while they stay (its session with it). */
  private torrentsFor(url: string, username: string, password: string): TorrentClient {
    const key = `${url}\n${username}\n${password}`;
    if (this.client?.key !== key) {
      this.client = { key, client: this.o.torrentClient?.(url, username, password) ?? new QbittorrentClient(url, username, password, this.fetchFn) };
    }
    return this.client.client;
  }

  /** Everything set and found, or null (nothing to do). */
  private async wiring(s: Settings): Promise<Wiring | null> {
    if (s.DownloadBackend !== 'servarr' || !sonarrConfigured(s)) return null;
    const [prowlarrUrl, prowlarrKey] = [str(s, 'ProwlarrUrl').trim(), str(s, 'ProwlarrApiKey').trim()];
    const [clientUrl, username, password] = [str(s, 'TorrentClientUrl').trim(), str(s, 'TorrentClientUsername'), str(s, 'TorrentClientPassword')];
    if (!prowlarrUrl || !prowlarrKey || !clientUrl) return null;
    let at: URL;
    try {
      at = new URL(clientUrl);
    } catch {
      return null;
    }
    const sonarr = { url: str(s, 'SonarrUrl'), key: str(s, 'SonarrApiKey') };
    const port = Number(at.port || (at.protocol === 'https:' ? 443 : 80));
    const match = objects(await this.o.servarr.downloadClients(sonarr.url, sonarr.key)).find((c) => {
      const f = fieldsOf(c);
      return c.enable === true && c.implementation === 'QBittorrent' && String(f.get('host') ?? '').toLowerCase() === at.hostname.toLowerCase() && Number(f.get('port')) === port;
    });
    const downloadClientId = match ? idOf(match) : null;
    if (!match || downloadClientId === null) {
      this.o.log.warn({ client: at.host }, 'packs: Sonarr has no download client at the torrent client\'s address');
      return null;
    }
    const indexers = new Map<number, { id: number; name: string; base: string }>();
    for (const i of objects(await this.o.servarr.indexers(sonarr.url, sonarr.key))) {
      const base = fieldsOf(i).get('baseUrl');
      const m = typeof base === 'string' ? /^(.*)\/(\d+)\/?$/.exec(base) : null;
      const id = idOf(i);
      if (m && id !== null) indexers.set(Number(m[2]), { id, name: typeof i.name === 'string' ? i.name : '', base: m[1]! });
    }
    const category = fieldsOf(match).get('tvCategory');
    return {
      sonarr, prowlarr: { url: prowlarrUrl, key: prowlarrKey }, torrents: this.torrentsFor(clientUrl, username, password), downloadClientId,
      category: typeof category === 'string' ? category : '', indexers,
    };
  }

  private async seriesContext(w: Wiring, tvdbId: number, requestTitles: readonly string[], queue: readonly Json[]): Promise<SeriesContext | null> {
    const { url, key } = w.sonarr;
    const series = await this.o.servarr.seriesByTvdb(url, key, tvdbId);
    const seriesId = idOf(series);
    if (!series || seriesId === null) return null;
    const title = typeof series.title === 'string' ? series.title : '';
    const alternates = objects(series.alternateTitles).map((a) => (typeof a.title === 'string' ? a.title : null));
    const year = intOf(series.year);
    return {
      seriesId, tvdbId, title, year: year && year > 0 ? year : null, frenchFirst: isFrench(series.originalLanguage),
      names: distinct([title, ...alternates, ...requestTitles]),
      sonarrNames: distinct([title, ...alternates]),
      queries: distinct([title, ...requestTitles].map((n) => n.replace(TRAILING_YEAR, ''))).slice(0, 2),
      series,
      episodes: objects(await this.o.servarr.episodes(url, key, seriesId)),
      files: new Map(objects(await this.o.servarr.episodeFiles(url, key, seriesId)).flatMap((f) => (idOf(f) === null ? [] : [[idOf(f)!, f] as const]))),
      queue: queue.filter((r) => intOf(r.seriesId) === seriesId || (isObject(r.series) && intOf(r.series.tvdbId) === tvdbId)),
    };
  }

  /** The show's torrents in Prowlarr's indexers: its names, and its main one with « integrale » and « complete ». */
  private async search(w: Wiring, ctx: SeriesContext): Promise<IndexerRelease[]> {
    const [main] = ctx.queries;
    const queries = distinct([...ctx.queries, ...(main ? [`${main} integrale`, `${main} complete`] : [])]);
    const found = new Map<string, IndexerRelease>();
    await Promise.all(queries.map(async (q) => {
      try {
        for (const r of parseReleases(await this.o.servarr.prowlarrSearch(w.prowlarr.url, w.prowlarr.key, q, TV_CATEGORIES))) found.set(r.infoHash ?? r.guid, r);
      } catch (err) {
        this.o.log.warn({ query: q, err: (err as Error).message }, 'packs: Prowlarr search failed');
      }
    }));
    return [...found.values()];
  }

  /** A release's .torrent, through Prowlarr; null when the indexer gives a magnet link only. */
  private async torrentOf(w: Wiring, r: IndexerRelease): Promise<Buffer | null> {
    if (!r.downloadUrl) return null;
    let url = rebased(r.downloadUrl, w.prowlarr.url);
    for (let hops = 0; hops < 5; hops++) {
      const res = await this.fetchFn(url, { redirect: 'manual', signal: AbortSignal.timeout(60_000) });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location') ?? '';
        if (!location || location.startsWith('magnet:')) return null;
        url = new URL(location, url).toString();
        continue;
      }
      if (!res.ok) throw new Error(`the torrent: HTTP ${res.status}`);
      const body = Buffer.from(await res.arrayBuffer());
      return body.length > MAX_TORRENT_BYTES || body[0] !== 0x64 ? null : body;
    }
    return null;
  }

  /** A release's torrent read, for a season (or an episode) needing these episodes. */
  private async offer(w: Wiring, ctx: SeriesContext, r: IndexerRelease, season: number, episode: Episodes, need: readonly number[]): Promise<PackOutcome> {
    const torrent = await this.torrentOf(w, r);
    if (!torrent) return { outcome: 'no-torrent-file' };
    const selection = selectFiles(torrentFiles(torrent).files, season, episode, need, numbersOf(ctx.episodes, season));
    if (selection.files.length === 0 || selection.lacking.length > 0) return { outcome: 'not-covering', season, lacking: selection.files.length ? selection.lacking : [...need] };
    return this.deliver(w, ctx, r, torrent, selection, season, episode);
  }

  /** Steps 2 to 4 (the header). */
  private async deliver(w: Wiring, ctx: SeriesContext, r: IndexerRelease, torrent: Buffer, selection: PackSelection, season: number, episode: Episodes): Promise<PackOutcome> {
    const hash = torrentHash(torrent);
    if (await w.torrents.has(hash)) return { outcome: 'busy' };
    const { url, key } = w.sonarr;
    const title = rewrittenTitle(ctx.title, r.title, ctx.names, ctx.year, season, episode);
    await w.torrents.addStopped(torrent, w.category);
    try {
      const listed = await w.torrents.files(hash);
      const keep = new Set(selection.files.map((f) => f.path));
      if (!listed.some((f) => keep.has(f.name))) throw new Error('the torrent client lists none of the files chosen');
      await w.torrents.filePriority(hash, listed.filter((f) => !keep.has(f.name)).map((f) => f.index), 0);
      const indexer = w.indexers.get(r.indexerId) ?? null;
      const decision = firstObject(await this.o.servarr.pushRelease(url, key, {
        title, downloadUrl: rebased(r.downloadUrl!, indexer?.base ?? w.prowlarr.url), protocol: 'torrent',
        publishDate: r.publishDate ?? this.o.now().toISOString(), indexerId: indexer?.id ?? 0, ...(indexer ? { indexer: indexer.name } : {}),
        downloadClientId: w.downloadClientId, size: selection.size, seeders: r.seeders, leechers: r.leechers, infoHash: hash, tvdbId: ctx.tvdbId,
      }));
      if (decision?.approved !== true || decision.temporarilyRejected === true) {
        // Held back (Sonarr's delay): it would grab it later, into a torrent left stopped. Neither stays.
        if (decision?.temporarilyRejected === true) await this.dropPending(w, title);
        await w.torrents.remove(hash);
        const reasons = Array.isArray(decision?.rejections) ? decision.rejections.filter((x): x is string => typeof x === 'string') : [];
        return { outcome: 'rejected', reasons };
      }
      const grabs = await this.o.servarr.grabsOf(url, key, hash.toUpperCase());
      if (!isObject(grabs) || !((intOf(grabs.totalRecords) ?? 0) > 0)) throw new Error('Sonarr approved it but did not grab it (its logs say why)');
    } catch (err) {
      await w.torrents.remove(hash).catch(() => undefined);
      return { outcome: 'failed', reason: (err as Error).message };
    }
    // Grabbed: the download is Sonarr's from now on, even if starting it fails here.
    await w.torrents.start(hash).catch((err) => this.o.log.warn({ release: r.title, err: (err as Error).message }, 'packs: torrent grabbed, not started'));
    return { outcome: 'sent', season, episode: typeof episode === 'number' ? episode : episode?.[0] ?? null, files: selection.files.length, sizeBytes: selection.size, release: r.title };
  }

  private async dropPending(w: Wiring, title: string): Promise<void> {
    const queue = await this.o.servarr.queue(w.sonarr.url, w.sonarr.key, true);
    for (const item of objects(isObject(queue) ? queue.records : [])) {
      const id = intOf(item.id);
      if (item.status === 'delay' && item.title === title && id !== null) await this.o.servarr.deleteQueueItem(w.sonarr.url, w.sonarr.key, id, false, false);
    }
  }

  /** The requests the automatic pass looks at. */
  private eligible(r: RequestRecord, now: number): boolean {
    if (r.mediaType !== 'tv' || r.deletionRequestedAt !== null) return false;
    // A mapped show numbers its episodes otherwise in Sonarr: its episodes are left to its season's requests.
    if (r.episode !== null && this.o.mappings?.get(r.tmdbId)) return false;
    if (r.status === 'Approved') return r.dispatchedAt !== null && now - Date.parse(r.dispatchedAt) >= PACK_FALLBACK_AFTER_MS;
    return r.status === 'Available' && r.availableAt !== null && now - Date.parse(r.availableAt) <= PACK_FRENCH_DAYS * 86_400_000;
  }

  /** The automatic pass (the header). Never throws; answers how many seasons were sent. */
  async fallback(): Promise<number> {
    const s = this.o.settings();
    if (s.PackFallbackEnabled !== true) return 0;
    const now = this.o.now().getTime();
    let sent = 0;
    try {
      const w = await this.wiring(s);
      if (!w) return 0;
      const wanted = new Map<number, Wanted>();
      for (const r of this.o.store.all()) {
        if (!this.eligible(r, now)) continue;
        const at = await this.o.scopes.sonarrScopeOf(r).catch(() => null);
        if (!at) continue;
        const entry = wanted.get(at.tvdbId) ?? { tmdbId: r.tmdbId, seasons: new Set<number>(), episodes: new Map<number, Set<number>>(), titles: new Set<string>() };
        if (r.episode !== null) {
          if (at.season !== null) entry.episodes.set(at.season, (entry.episodes.get(at.season) ?? new Set<number>()).add(r.episode));
        } else if (at.season === null) entry.seasons = 'all';
        else if (entry.seasons !== 'all') entry.seasons.add(at.season);
        entry.titles.add(r.title);
        wanted.set(at.tvdbId, entry);
      }
      if (wanted.size === 0) return 0;
      const queue = await this.o.servarr.queue(w.sonarr.url, w.sonarr.key, true);
      const records = objects(isObject(queue) ? queue.records : []);
      for (const [tvdbId, want] of wanted) {
        try {
          sent += await this.o.titles.run(titleKey('tv', want.tmdbId), () => this.fallbackFor(w, tvdbId, want, records, now));
        } catch (err) {
          this.o.log.warn({ tvdbId, err: (err as Error).message }, 'packs: a series could not be looked at');
        }
      }
    } catch (err) {
      this.o.log.warn({ err: (err as Error).message }, 'packs: pass failed');
    }
    return sent;
  }

  private async fallbackFor(w: Wiring, tvdbId: number, want: Wanted, queue: readonly Json[], now: number): Promise<number> {
    const asked = want.seasons;
    const ctx = await this.seriesContext(w, tvdbId, [...want.titles], queue);
    if (!ctx) return 0;
    const seasons = (asked === 'all' ? monitoredSeasons(ctx.series) : [...asked]).filter((n) => n > 0).sort((a, b) => a - b);
    const original = ctx.series.originalLanguage;
    const requested = ctx.episodes.filter((e) => {
      const season = intOf(e.seasonNumber);
      return season !== null && (seasons.includes(season) || (want.episodes.get(season)?.has(intOf(e.episodeNumber) ?? -1) ?? false));
    });
    // A release that promised the original language and lacks it: marked failed. Sonarr searches first; the next pass, here.
    const pass = await dismissLiars(this.o.servarr, w.sonarr, true, ctx.seriesId, original, ctx.frenchFirst ? [] : liarsAmong(requested, (e) => ctx.files.get(intOf(e.episodeFileId) ?? 0) ?? null, original));
    if (pass.dismissed.size > 0) {
      this.o.log.info({ series: ctx.title, files: pass.dismissed.size }, 'packs: a release without the original language it promised, marked failed');
      return 0;
    }
    const lacks = (file: Json) => !ctx.frenchFirst && !pass.settled.has(idOf(file) ?? -1) && lacksOriginal(file, original);
    let releases: IndexerRelease[] | null = null;
    let sent = 0;
    for (const season of seasons) {
      const key = `${tvdbId}:${season}`;
      const triedAt = this.tried.get(key);
      if (triedAt !== undefined && now - triedAt < PACK_RETRY_MS) continue;
      const needs = seasonNeeds(ctx.episodes, ctx.files, ctx.frenchFirst, season, null, now, lacks);
      if (!needs.allAired || needs.good > 0 || needs.need.length === 0) continue;
      const queued = ctx.queue.filter((q) => isObject(q.episode) && intOf(q.episode.seasonNumber) === season);
      // Something on its way that will do: Sonarr's business.
      if (queued.some(hasFrench) || (ctx.frenchFirst && queued.length > 0)) continue;
      const frenchOnly = !ctx.frenchFirst && (queued.length > 0 || needs.withFile > 0);
      this.tried.set(key, now);
      releases ??= await this.search(w, ctx);
      const candidates = releases.filter((r) => this.holds(ctx, r, season, null) && (!frenchOnly || speaksFrench(r.title)) && (!needs.lacksOriginal || speaksBoth(r.title))).sort(packOrder).slice(0, PACK_TRIES);
      for (const r of candidates) {
        let outcome: PackOutcome;
        try {
          outcome = await this.offer(w, ctx, r, season, null, needs.need);
        } catch (err) {
          outcome = { outcome: 'failed', reason: (err as Error).message };
        }
        this.o.log.info({ series: ctx.title, season, release: r.title, ...outcome }, 'packs: a pack tried for a season');
        if (outcome.outcome === 'busy') break;
        if (outcome.outcome !== 'sent') continue;
        sent++;
        await this.dropQueued(w, queued);
        break;
      }
    }
    // Requested episodes, in runs of episodes next to each other, unless their whole season is asked for too.
    for (const [season, numbers] of [...want.episodes].sort(([a], [b]) => a - b)) {
      if (asked === 'all' || asked.has(season)) continue;
      for (const run of runsOf([...numbers].filter((n) => this.episodeNeeded(ctx, season, n, now, lacks)))) {
        const key = `${tvdbId}:${season}:${run.join(',')}`;
        const triedAt = this.tried.get(key);
        if (triedAt !== undefined && now - triedAt < PACK_RETRY_MS) continue;
        this.tried.set(key, now);
        // One already has a file without French (a show not French at first): only French will do.
        const runNeeds = run.map((n) => seasonNeeds(ctx.episodes, ctx.files, ctx.frenchFirst, season, n, now, lacks));
        const frenchOnly = !ctx.frenchFirst && runNeeds.some((x) => x.withFile > 0);
        const bothOnly = runNeeds.some((x) => x.lacksOriginal);
        releases ??= await this.search(w, ctx);
        const candidates = releases.filter((r) => this.holds(ctx, r, season, run) && (!frenchOnly || speaksFrench(r.title)) && (!bothOnly || speaksBoth(r.title))).sort(packOrder).slice(0, PACK_TRIES);
        for (const r of candidates) {
          let outcome: PackOutcome;
          try {
            outcome = await this.offer(w, ctx, r, season, run, run);
          } catch (err) {
            outcome = { outcome: 'failed', reason: (err as Error).message };
          }
          this.o.log.info({ series: ctx.title, season, episodes: run, release: r.title, ...outcome }, 'packs: a release tried for episodes');
          if (outcome.outcome === 'busy') break;
          if (outcome.outcome !== 'sent') continue;
          sent++;
          break;
        }
      }
    }
    return sent;
  }

  /** An episode aired, without a good file, and nothing on its way for it (Sonarr's business then). */
  private episodeNeeded(ctx: SeriesContext, season: number, episode: number, now: number, lacks: (file: Json) => boolean): boolean {
    const needs = seasonNeeds(ctx.episodes, ctx.files, ctx.frenchFirst, season, episode, now, lacks);
    if (!needs.allAired || needs.need.length === 0) return false;
    return !ctx.queue.some((q) => isObject(q.episode) && intOf(q.episode.seasonNumber) === season && intOf(q.episode.episodeNumber) === episode);
  }

  /**
   * Whether a release may hold a season (`episodes` null) or these episodes of it, by its name: the series' (one of its
   * names, its year), then a pack of several seasons holding it; or, when Sonarr does not know that name (its own search
   * judged those), that season alone or those episodes. For episodes, a pack of their season under any of its names
   * too (Sonarr refuses it for an episode). Seeded, with a .torrent link.
   */
  private holds(ctx: SeriesContext, r: IndexerRelease, season: number, episodes: readonly number[] | null): boolean {
    if (r.seeders <= 0 || r.downloadUrl === null) return false;
    const tokens = releaseTokens(r.title);
    const from = titleWords(tokens, ctx.names, ctx.year);
    const scope = from === null ? null : releaseScope(tokens, from);
    if (!scope || !holdsSeason(scope.seasons, season)) return false;
    if (scope.several) return true;
    const unknownToSonarr = titleWords(tokens, ctx.sonarrNames, ctx.year) === null;
    if (episodes === null) return scope.episodes === null && unknownToSonarr;
    if (scope.episodes === null) return true;
    return unknownToSonarr && episodes.every((n) => scope.episodes!.includes(n));
  }

  /** Downloads without French a French pack replaces: removed from Sonarr's queue and the client, not blocklisted. */
  private async dropQueued(w: Wiring, queued: readonly Json[]): Promise<void> {
    const byDownload = new Map<string, number>();
    for (const q of queued) {
      const id = intOf(q.id);
      if (id !== null) byDownload.set(typeof q.downloadId === 'string' ? q.downloadId : `#${id}`, id);
    }
    for (const id of byDownload.values()) {
      await this.o.servarr.deleteQueueItem(w.sonarr.url, w.sonarr.key, id, true, false)
        .catch((err) => this.o.log.warn({ id, err: (err as Error).message }, 'packs: a download without French not removed'));
    }
  }

  /** An administrator's torrent for a request (the header); null: no such request. */
  async give(requestId: string, source: string): Promise<PackOutcome | null> {
    const r = this.o.store.get(requestId);
    if (!r) return null;
    if (r.mediaType !== 'tv') return { outcome: 'not-a-series' };
    const wanted = parseSource(source);
    if (!wanted) return { outcome: 'bad-source' };
    try {
      const w = await this.wiring(this.o.settings());
      if (!w) return { outcome: 'not-configured' };
      const at = await this.o.scopes.sonarrScopeOf(r);
      if (!at) return { outcome: 'not-in-sonarr' };
      const outcome = await this.o.titles.run(titleKey('tv', r.tmdbId), async (): Promise<PackOutcome> => {
        const queue = await this.o.servarr.queue(w.sonarr.url, w.sonarr.key, true);
        const ctx = await this.seriesContext(w, at.tvdbId, [r.title], objects(isObject(queue) ? queue.records : []));
        if (!ctx) return { outcome: 'not-in-sonarr' };
        const release = (await this.search(w, ctx)).find((x) => matchesSource(x, wanted));
        if (!release) return { outcome: 'not-found' };
        const torrent = await this.torrentOf(w, release);
        if (!torrent) return { outcome: 'no-torrent-file' };
        const files = torrentFiles(torrent).files;
        const episode = r.episode !== null && !this.o.mappings?.get(r.tmdbId) ? r.episode : null;
        const seasons = at.season !== null ? [at.season] : monitoredSeasons(ctx.series).filter((n) => n > 0).sort((a, b) => a - b);
        const now = this.o.now().getTime();
        let first: PackOutcome | null = null;
        for (const season of seasons) {
          const needs = seasonNeeds(ctx.episodes, ctx.files, ctx.frenchFirst, season, episode, now, (f) => !ctx.frenchFirst && lacksOriginal(f, ctx.series.originalLanguage));
          if (needs.need.length === 0) continue;
          const selection = selectFiles(files, season, episode, needs.need, numbersOf(ctx.episodes, season));
          if (selection.files.length > 0 && selection.lacking.length === 0) return this.deliver(w, ctx, release, torrent, selection, season, episode);
          first ??= { outcome: 'not-covering', season, lacking: selection.files.length ? selection.lacking : needs.need };
        }
        return first ?? { outcome: 'nothing-needed' };
      });
      this.o.log.info({ request: r.id, title: r.title, ...outcome }, 'packs: a torrent given for a request');
      return outcome;
    } catch (err) {
      return { outcome: 'failed', reason: (err as Error).message };
    }
  }
}

/** An outcome as the API writes it. */
export function packOutcomeDto(o: PackOutcome): Record<string, unknown> {
  switch (o.outcome) {
    case 'sent': return { Outcome: o.outcome, Season: o.season, Episode: o.episode, Files: o.files, SizeBytes: o.sizeBytes, Release: o.release };
    case 'not-covering': return { Outcome: o.outcome, Season: o.season, Lacking: o.lacking };
    case 'rejected': return { Outcome: o.outcome, Reasons: o.reasons };
    case 'failed': return { Outcome: o.outcome, Reason: o.reason };
    default: return { Outcome: o.outcome };
  }
}
