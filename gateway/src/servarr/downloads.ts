// The site's downloads, for its administrators (asked 29/10/2026): the torrents its Sonarr, Radarr and gateway sent to the
// torrent client (TorrentClientUrl), each tied to what it is for: the *arr's queue item that has it (its downloadId is the
// torrent's hash) and the request it serves. A client shared with other tools shows only the categories Radarr and
// Sonarr use there (their download client at the same address), unless a brick's account sees the site's torrents alone.
// A torrent reads as qBittorrent tells it: one step, the download; a brick's client may tell more (TorrentFields: a
// second step, the copy of the files kept to the storage).
//
// Paused and resumed at the client; deleted through the *arr when one follows it (taken off its queue and the client,
// the release blocklisted: the *arr looks for another), else at the client alone, with its files.

import type { FastifyBaseLogger } from 'fastify';
import type { UserDirectory } from '../members/directory.js';
import type { RequestRecord } from '../requests/model.js';
import type { RequestStore } from '../requests/store.js';
import type { Settings } from '../settings.js';
import type { Json, ServarrClient } from './client.js';
import { intOf } from './parse.js';
import { QbittorrentClient } from './qbittorrent.js';

export type Phase = 'queued' | 'remote' | 'local' | 'done' | 'error';

/** A torrent of the site's, for its administrators (the app's TorrentDto). */
export interface DownloadDto {
  Hash: string;
  Name: string;
  Category: string;
  Phase: Phase;
  Stopped: boolean;
  /** Fetched from no one. */
  Stalled: boolean;
  /** Its files copied to the storage once downloaded, a step of its own (Local*): a brick's client only. */
  Copy: boolean;
  RemoteProgress: number;
  RemoteSpeed: number;
  Seeds: number;
  LocalProgress: number;
  LocalSpeed: number;
  /** Seconds left of the step under way (the copy when there is one); null: unknown. */
  EtaSeconds: number | null;
  SizeBytes: number;
  Files: number;
  FilesTotal: number;
  AddedAt: string;
  Error: string | null;
  /** When the client tries again after a failure; null: not waiting. */
  RetryAt: string | null;
  /** The *arr that follows it (its queue), and what for: the series or film as it names it, the episodes. */
  Arr: 'sonarr' | 'radarr' | null;
  Title: string | null;
  Episodes: string | null;
  Request: { Id: string; Title: string; Season: number | null; Episode: number | null; UserName: string } | null;
}

export interface DownloadsDto {
  /** The torrent client set in the settings. */
  Configured: boolean;
  /** It answered. */
  Reachable: boolean;
  Items: DownloadDto[];
}

export type DownloadAction = 'stop' | 'start';
/** replaced: the *arr dropped it and looks for another; removed: gone from the client with its files. */
export type RemoveOutcome = 'replaced' | 'removed' | 'not-found' | 'not-configured' | 'failed';

/** What the gateway asks of the torrent client here (qbittorrent.ts; the tests' fake). */
export interface DownloadsClient {
  torrents(): Promise<Record<string, unknown>[]>;
  stop(hash: string): Promise<void>;
  start(hash: string): Promise<void>;
  remove(hash: string): Promise<void>;
}

/** A brick's torrent client, with fields of its own (bricks.ts). */
export interface TorrentFields {
  /** Its account sees the site's torrents alone: all are listed, whatever their category. */
  readonly scoped: boolean;
  /** What its fields change in a torrent read the plain way (its steps, its error). */
  read(fields: Record<string, unknown>, plain: DownloadDto): Partial<DownloadDto>;
}

export interface DownloadsOptions {
  servarr: ServarrClient;
  settings: () => Settings;
  store: RequestStore;
  directory: UserDirectory;
  log: FastifyBaseLogger;
  fetchFn?: typeof fetch;
  /** The torrent client at an address (tests: a fake). */
  torrentClient?: (url: string, username: string, password: string) => DownloadsClient;
  /** A brick's client, with fields of its own; none: a plain qBittorrent. */
  fields?: TorrentFields;
  now?: () => number;
}

const str = (s: Settings, k: string) => (typeof s[k] === 'string' ? (s[k] as string) : '');
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const records = (json: unknown): Json[] => {
  const root = isObject(json) && 'records' in json ? json.records : json;
  return Array.isArray(root) ? root.filter(isObject) : [];
};
const num = (o: Record<string, unknown>, k: string) => (typeof o[k] === 'number' && Number.isFinite(o[k]) ? (o[k] as number) : 0);
const text = (o: Record<string, unknown>, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : '');
/** qBittorrent's "unknown" ETA (100 days). */
const UNKNOWN_ETA = 8_640_000;
const HASH = /^[0-9a-f]{40}$/;
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const pad = (n: number) => String(n).padStart(2, '0');
/** How long the *arr's categories are kept before they are read again. */
const CATEGORIES_MS = 60_000;

/** A queue's records by download (the torrent's hash, lowercase). */
interface Follow {
  arr: 'sonarr' | 'radarr';
  ids: number[];
  title: string | null;
  tmdbId: number | null;
  episodes: { season: number; episode: number }[];
}

/** "S05", "S05E01-E22", "S01E03 · S02E01", or null. */
export function episodesLabel(eps: readonly { season: number; episode: number }[]): string | null {
  if (!eps.length) return null;
  const bySeason = new Map<number, number[]>();
  for (const e of eps) bySeason.set(e.season, [...(bySeason.get(e.season) ?? []), e.episode]);
  return [...bySeason.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([season, list]) => {
      const sorted = [...new Set(list)].sort((a, b) => a - b);
      const first = sorted[0]!;
      const last = sorted[sorted.length - 1]!;
      return sorted.length === 1 ? `S${pad(season)}E${pad(first)}` : `S${pad(season)}E${pad(first)}-E${pad(last)}`;
    })
    .join(' · ');
}

/** The *arr queues' records grouped by download (pure). */
export function followers(sonarrQueue: unknown, radarrQueue: unknown): Map<string, Follow> {
  const out = new Map<string, Follow>();
  const add = (arr: 'sonarr' | 'radarr', r: Json) => {
    const hash = text(r, 'downloadId').toLowerCase();
    const id = intOf(r.id);
    if (!HASH.test(hash) || id === null) return;
    const media = isObject(arr === 'sonarr' ? r.series : r.movie) ? ((arr === 'sonarr' ? r.series : r.movie) as Json) : null;
    const f = out.get(hash) ?? { arr, ids: [], title: media ? text(media, 'title') || null : null, tmdbId: media ? intOf(media.tmdbId) : null, episodes: [] };
    f.ids.push(id);
    const e = isObject(r.episode) ? r.episode : null;
    const season = e ? intOf(e.seasonNumber) : null;
    const episode = e ? intOf(e.episodeNumber) : null;
    if (season !== null && episode !== null) f.episodes.push({ season, episode });
    out.set(hash, f);
  };
  for (const r of records(sonarrQueue)) add('sonarr', r);
  for (const r of records(radarrQueue)) add('radarr', r);
  return out;
}

/** The request a download serves: its film, or its show (the season's request rather than the whole show's). */
export function servedRequest(f: Follow, requests: readonly RequestRecord[]): RequestRecord | null {
  if (f.tmdbId === null) return null;
  const type = f.arr === 'sonarr' ? 'tv' : 'movie';
  const live = requests.filter((r) => r.mediaType === type && r.tmdbId === f.tmdbId && r.deletionRequestedAt === null && (r.status === 'Approved' || r.status === 'Available'));
  if (type === 'movie') return live[0] ?? null;
  const seasons = new Set(f.episodes.map((e) => e.season));
  return live.find((r) => r.season !== null && seasons.has(r.season)) ?? live.find((r) => r.season === null) ?? null;
}

/** Where a torrent stands, from qBittorrent's state and progress (v4's paused*, v5's stopped*). */
export function plainPhase(state: string, progress: number): Phase {
  if (state === 'error' || state === 'missingFiles') return 'error';
  if (progress >= 1) return 'done';
  return state === 'queuedDL' ? 'queued' : 'remote';
}

/** A torrent as qBittorrent tells it, with nothing yet of what it is for (pure). */
export function plainTorrent(t: Record<string, unknown>, hash: string): DownloadDto {
  const progress = num(t, 'progress');
  const state = text(t, 'state');
  const phase = plainPhase(state, progress);
  const eta = num(t, 'eta');
  return {
    Hash: hash,
    Name: text(t, 'name'),
    Category: text(t, 'category'),
    Phase: phase,
    Stopped: /^(stopped|paused)(DL|UP)$/.test(state),
    Stalled: state === 'stalledDL',
    Copy: false,
    RemoteProgress: phase === 'done' ? 1 : progress,
    RemoteSpeed: num(t, 'dlspeed'),
    Seeds: num(t, 'num_seeds'),
    LocalProgress: 0,
    LocalSpeed: 0,
    EtaSeconds: eta > 0 && eta < UNKNOWN_ETA ? eta : null,
    SizeBytes: num(t, 'size'),
    Files: 0,
    FilesTotal: 0,
    AddedAt: iso(num(t, 'added_on')),
    Error: null,
    RetryAt: null,
    Arr: null,
    Title: null,
    Episodes: null,
    Request: null,
  };
}

const fieldsOf = (o: Json) => new Map((Array.isArray(o.fields) ? o.fields.filter(isObject) : []).map((f) => [String(f.name), f.value]));

/**
 * The categories an *arr's download clients put their torrents in at that address (pure): the enabled qBittorrent ones
 * whose host and port are the client's, their category (empty: none) and the one after the import (empty: the same);
 * null: none at that address.
 */
export function categoriesAt(clients: unknown, at: URL, [category, imported]: readonly [string, string]): Set<string> | null {
  const port = Number(at.port || (at.protocol === 'https:' ? 443 : 80));
  let found: Set<string> | null = null;
  for (const c of Array.isArray(clients) ? clients.filter(isObject) : []) {
    const f = fieldsOf(c);
    if (c.enable !== true || c.implementation !== 'QBittorrent') continue;
    if (String(f.get('host') ?? '').toLowerCase() !== at.hostname.toLowerCase() || Number(f.get('port')) !== port) continue;
    found ??= new Set();
    const [first, after] = [f.get(category), f.get(imported)];
    found.add(typeof first === 'string' ? first : '');
    if (typeof after === 'string' && after) found.add(after);
  }
  return found;
}

export class DownloadsService {
  private client: { key: string; client: DownloadsClient } | null = null;
  /** The *arr's categories at the client, last read (null: none known), and for which settings. */
  private categories: { key: string; at: number; set: Set<string> | null } | null = null;

  constructor(private readonly o: DownloadsOptions) {}

  private now(): number {
    return this.o.now?.() ?? Date.now();
  }

  /** The torrent client of the settings, kept while they stay (its session); null: not set. */
  private clientOf(s: Settings): DownloadsClient | null {
    const [url, username, password] = [str(s, 'TorrentClientUrl').trim(), str(s, 'TorrentClientUsername'), str(s, 'TorrentClientPassword')];
    if (!url) return null;
    const key = `${url}\n${username}\n${password}`;
    if (this.client?.key !== key) {
      this.client = { key, client: this.o.torrentClient?.(url, username, password) ?? new QbittorrentClient(url, username, password, this.o.fetchFn ?? fetch) };
    }
    return this.client.client;
  }

  /** Sonarr's and Radarr's queues, each empty when unset or unread (best-effort). */
  private async queues(s: Settings): Promise<[unknown, unknown]> {
    const read = async (url: string, key: string, sonarr: boolean) => {
      if (!url.trim() || !key.trim()) return null;
      try {
        return await this.o.servarr.queue(url, key, sonarr);
      } catch (err) {
        this.o.log.warn({ err: (err as Error).message, arr: sonarr ? 'sonarr' : 'radarr' }, 'downloads: queue unread');
        return null;
      }
    };
    return Promise.all([read(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), true), read(str(s, 'RadarrUrl'), str(s, 'RadarrApiKey'), false)]);
  }

  /**
   * The categories the site's torrents are in at the client, read from Radarr's and Sonarr's download clients (kept a
   * minute; the last ones known while neither answers); null: every torrent is the site's (a brick's scoped account, or
   * no *arr's download client at that address).
   */
  private async categoriesOf(s: Settings): Promise<Set<string> | null> {
    if (this.o.fields?.scoped) return null;
    const url = str(s, 'TorrentClientUrl').trim();
    const arrs = [
      { url: str(s, 'RadarrUrl'), key: str(s, 'RadarrApiKey'), names: ['movieCategory', 'movieImportedCategory'] as const },
      { url: str(s, 'SonarrUrl'), key: str(s, 'SonarrApiKey'), names: ['tvCategory', 'tvImportedCategory'] as const },
    ].filter((a) => a.url.trim() && a.key.trim());
    const key = [url, ...arrs.map((a) => `${a.url}\n${a.key}`)].join('\n');
    if (this.categories?.key === key && this.now() - this.categories.at < CATEGORIES_MS) return this.categories.set;
    let at: URL;
    try {
      at = new URL(url);
    } catch {
      return null;
    }
    let read = false;
    let set: Set<string> | null = null;
    for (const a of arrs) {
      try {
        const found = categoriesAt(await this.o.servarr.downloadClients(a.url, a.key), at, a.names);
        read = true;
        if (found) set = new Set([...(set ?? []), ...found]);
      } catch (err) {
        this.o.log.warn({ err: (err as Error).message }, 'downloads: download clients unread');
      }
    }
    if (!read) return this.categories?.key === key ? this.categories.set : null;
    if (!set) this.o.log.warn({ client: at.host }, 'downloads: no download client of Radarr or Sonarr at the torrent client\'s address, every torrent listed');
    this.categories = { key, at: this.now(), set };
    return set;
  }

  /** The client's torrents that are the site's. */
  private async ours(client: DownloadsClient, s: Settings): Promise<Record<string, unknown>[]> {
    const [torrents, categories] = await Promise.all([client.torrents(), this.categoriesOf(s)]);
    return categories ? torrents.filter((t) => categories.has(text(t, 'category'))) : torrents;
  }

  async list(): Promise<DownloadsDto> {
    const s = this.o.settings();
    const client = this.clientOf(s);
    if (!client) return { Configured: false, Reachable: false, Items: [] };
    let torrents: Record<string, unknown>[];
    try {
      torrents = await this.ours(client, s);
    } catch (err) {
      this.o.log.warn({ err: (err as Error).message }, 'downloads: the torrent client did not answer');
      return { Configured: true, Reachable: false, Items: [] };
    }
    const [sonarrQueue, radarrQueue] = await this.queues(s);
    const follows = followers(sonarrQueue, radarrQueue);
    const requests = this.o.store.all();
    const items: DownloadDto[] = [];
    for (const t of torrents) {
      const hash = text(t, 'hash').toLowerCase();
      if (!HASH.test(hash)) continue;
      const plain = plainTorrent(t, hash);
      const read = { ...plain, ...this.o.fields?.read(t, plain), Hash: hash };
      const f = follows.get(hash) ?? null;
      const req = f ? servedRequest(f, requests) : null;
      items.push({
        ...read,
        Arr: f?.arr ?? null,
        Title: f?.title ?? null,
        Episodes: f ? episodesLabel(f.episodes) : null,
        Request: req ? { Id: req.id, Title: req.title, Season: req.season, Episode: req.episode, UserName: await this.o.directory.name(req.userId) } : null,
      });
    }
    items.sort((a, b) => b.AddedAt.localeCompare(a.AddedAt));
    return { Configured: true, Reachable: true, Items: items };
  }

  /** Paused or resumed (a failed one tried again from the start); false: not one of the site's. */
  async act(hash: string, action: DownloadAction): Promise<boolean | 'not-configured'> {
    const s = this.o.settings();
    const client = this.clientOf(s);
    if (!client) return 'not-configured';
    hash = hash.toLowerCase();
    if (!(await this.ours(client, s)).some((t) => text(t, 'hash').toLowerCase() === hash)) return false;
    await (action === 'stop' ? client.stop(hash) : client.start(hash));
    return true;
  }

  /** Deleted: through its *arr (which looks for another), else at the client with its files. */
  async remove(hash: string): Promise<RemoveOutcome> {
    const s = this.o.settings();
    const client = this.clientOf(s);
    if (!client) return 'not-configured';
    hash = hash.toLowerCase();
    try {
      if (!(await this.ours(client, s)).some((t) => text(t, 'hash').toLowerCase() === hash)) return 'not-found';
      const f = followers(...(await this.queues(s))).get(hash);
      if (f) {
        const [url, key] = f.arr === 'sonarr' ? [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')] : [str(s, 'RadarrUrl'), str(s, 'RadarrApiKey')];
        // One record stands for the whole download: the *arr removes it from the client and blocklists the release.
        await this.o.servarr.deleteQueueItem(url, key, f.ids[0]!, true, true);
        this.o.log.info({ hash, arr: f.arr, title: f.title }, 'downloads: deleted through the *arr, another release to come');
        return 'replaced';
      }
      await client.remove(hash);
      this.o.log.info({ hash }, 'downloads: deleted at the client');
      return 'removed';
    } catch (err) {
      this.o.log.warn({ err: (err as Error).message, hash }, 'downloads: delete failed');
      return 'failed';
    }
  }
}

