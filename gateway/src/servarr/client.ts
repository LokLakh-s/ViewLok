// Radarr's and Sonarr's v3 REST API, call for call as JellyCrowd's ServarrClient makes them
// (JC/Services/ServarrClient.cs, line references below):
//   - {base without trailing /}/api/v3{path}, the key in the X-Api-Key header (:238-245);
//   - 20 s per call (JC/Services/UpstreamTimeout.cs:31);
//   - any non-2xx answer is an error (EnsureSuccessStatusCode), whose message is .NET's;
//   - an answer that is an array stands for its first element (:227-236).
// The key never appears in an address, a message or a log line.

import { STATUS_CODES } from 'node:http';

export const SERVARR_TIMEOUT_MS = 20_000;

export type Json = Record<string, unknown>;

/**
 * A failed call. `http` (an error status) and `network` (no answer) are what .NET throws as
 * HttpRequestException; `timeout` is a TaskCanceledException there, which JellyCrowd's narrow
 * catches let through (ServarrDownloadClient.cs:158, :202).
 */
export class ServarrError extends Error {
  constructor(message: string, readonly kind: 'http' | 'network' | 'timeout' | 'response', readonly status: number | null = null) {
    super(message);
    this.name = 'ServarrError';
  }

  /** What .NET calls an HttpRequestException. */
  get isHttpRequestException(): boolean {
    return this.kind === 'http' || this.kind === 'network';
  }
}

/** A root folder or a profile (JC/Models/ServarrResource.cs). */
export interface ServarrResource {
  Id: number;
  Name: string;
}

/** JC/Models/ServarrResources.cs */
export interface ServarrResources {
  RootFolders: ServarrResource[];
  QualityProfiles: ServarrResource[];
  LanguageProfiles: ServarrResource[];
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** ParseObject (:227-236): an object, or the first element of a non-empty array whose first is an object. */
export function firstObject(value: unknown): Json | null {
  if (isObject(value)) return value;
  if (Array.isArray(value) && value.length > 0 && isObject(value[0])) return value[0];
  return null;
}

/** ServarrResponseParser.ParseResources (JC/Services/ServarrResponseParser.cs:20-48). */
export function parseResources(value: unknown, labelProperty: string): ServarrResource[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((e) => {
    if (!isObject(e) || typeof e.id !== 'number' || !Number.isInteger(e.id)) return [];
    const label = e[labelProperty];
    return [{ Id: e.id, Name: typeof label === 'string' ? label : String(e.id) }];
  });
}

/** ServarrIndexerParser.CountEnabled (JC/Services/ServarrIndexerParser.cs:19-50). */
export function countEnabledIndexers(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  const on = (o: Json, k: string) => o[k] === true;
  return value.filter((o) => isObject(o) && (on(o, 'enableRss') || on(o, 'enableAutomaticSearch') || on(o, 'enableInteractiveSearch') || on(o, 'enable'))).length;
}

export interface ServarrCall {
  method: string;
  path: string;
  body?: unknown;
  /** This call's time limit, when it is not the client's. */
  timeoutMs?: number;
}

/** Sonarr probes every file of a download for its manual import: a season pack takes a while. */
export const MANUAL_IMPORT_TIMEOUT_MS = 180_000;
/** Prowlarr asks each of its indexers, one of them slow. */
export const PROWLARR_SEARCH_TIMEOUT_MS = 120_000;
/** Sonarr fetches a pushed release's torrent before it answers. */
export const PUSH_TIMEOUT_MS = 120_000;

export class ServarrClient {
  constructor(private readonly timeoutMs = SERVARR_TIMEOUT_MS) {}

  /** One call; resolves with the parsed JSON body (null when empty). */
  async request(baseUrl: string, apiKey: string, call: ServarrCall, apiVersion = 'v3'): Promise<unknown> {
    if (!baseUrl || !baseUrl.trim()) throw new ServarrError('The value cannot be an empty string or composed entirely of whitespace. (Parameter \'baseUrl\')', 'response');
    let url: URL;
    try {
      url = new URL(`${baseUrl.replace(/\/+$/, '')}/api/${apiVersion}${call.path}`);
    } catch {
      throw new ServarrError('Invalid URI: The format of the URI could not be determined.', 'response');
    }
    const headers: Record<string, string> = { 'X-Api-Key': apiKey, accept: 'application/json' };
    if (call.body !== undefined) headers['content-type'] = 'application/json; charset=utf-8';
    const timeoutMs = call.timeoutMs ?? this.timeoutMs;
    let response: Response;
    let text: string;
    try {
      response = await fetch(url, {
        method: call.method, headers, body: call.body === undefined ? undefined : JSON.stringify(call.body), signal: AbortSignal.timeout(timeoutMs),
      });
      text = await response.text();
    } catch (err) {
      if ((err as Error).name === 'TimeoutError') {
        throw new ServarrError(`The request was canceled due to the configured HttpClient.Timeout of ${timeoutMs / 1000} seconds elapsing.`, 'timeout');
      }
      const code = (err as { cause?: { code?: string } }).cause?.code;
      const reason = code === 'ECONNREFUSED' ? 'Connection refused' : code === 'ENOTFOUND' || code === 'EAI_AGAIN' ? 'Name or service not known' : (code ?? (err as Error).message);
      throw new ServarrError(`${reason} (${url.host})`, 'network');
    }
    if (!response.ok) {
      throw new ServarrError(`Response status code does not indicate success: ${response.status} (${STATUS_CODES[response.status] ?? 'Unknown'}).`, 'http', response.status);
    }
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new ServarrError('The answer is not JSON.', 'response');
    }
  }

  private get(baseUrl: string, apiKey: string, path: string, apiVersion = 'v3') {
    return this.request(baseUrl, apiKey, { method: 'GET', path }, apiVersion);
  }

  /** TestAsync (:35-38). */
  async test(baseUrl: string, apiKey: string): Promise<void> {
    await this.get(baseUrl, apiKey, '/system/status');
  }

  /** GetResourcesAsync (:41-76): language profiles only for Sonarr v3, their absence tolerated. */
  async resources(baseUrl: string, apiKey: string, includeLanguageProfiles: boolean): Promise<ServarrResources> {
    const out: ServarrResources = { RootFolders: [], QualityProfiles: [], LanguageProfiles: [] };
    out.RootFolders = parseResources(await this.get(baseUrl, apiKey, '/rootfolder'), 'path');
    out.QualityProfiles = parseResources(await this.get(baseUrl, apiKey, '/qualityprofile'), 'name');
    if (includeLanguageProfiles) {
      try {
        out.LanguageProfiles = parseResources(await this.get(baseUrl, apiKey, '/languageprofile'), 'name');
      } catch {
        // Sonarr v4 has none (404).
      }
    }
    return out;
  }

  /** LookupMovieAsync (:79-87). */
  async lookupMovie(baseUrl: string, apiKey: string, tmdbId: number): Promise<Json | null> {
    return firstObject(await this.get(baseUrl, apiKey, `/movie/lookup/tmdb?tmdbId=${tmdbId}`));
  }

  /** LookupSeriesAsync (:90-95): term=tvdb:{id}, escaped. */
  async lookupSeries(baseUrl: string, apiKey: string, tvdbId: number): Promise<Json | null> {
    return firstObject(await this.get(baseUrl, apiKey, `/series/lookup?term=${encodeURIComponent(`tvdb:${tvdbId}`)}`));
  }

  /**
   * LookupSeriesByTmdbAsync (JellyCrowd 1.8): Sonarr's own link from a TMDB id to a TVDB series (SkyHook). Only a series
   * that names that TMDB id: SkyHook also answers with the TVDB series of the same number (21/12/2026: Vagabond, TMDB
   * 337533, came back as « The Secret Garden », TVDB 337533 of 1991, alone).
   */
  async lookupSeriesByTmdb(baseUrl: string, apiKey: string, tmdbId: number): Promise<Json | null> {
    const found = await this.get(baseUrl, apiKey, `/series/lookup?term=${encodeURIComponent(`tmdb:${tmdbId}`)}`);
    const series = Array.isArray(found) ? found.filter((x): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x)) : [];
    return series.find((x) => x.tmdbId === tmdbId) ?? null;
  }

  /** LookupSeriesByImdbAsync (:98-103): the TVDB fallback (lesson 8). */
  async lookupSeriesByImdb(baseUrl: string, apiKey: string, imdbId: string): Promise<Json | null> {
    return firstObject(await this.get(baseUrl, apiKey, `/series/lookup?term=${encodeURIComponent(`imdb:${imdbId}`)}`));
  }

  addMovie(baseUrl: string, apiKey: string, body: Json) {
    return this.request(baseUrl, apiKey, { method: 'POST', path: '/movie', body });
  }

  addSeries(baseUrl: string, apiKey: string, body: Json) {
    return this.request(baseUrl, apiKey, { method: 'POST', path: '/series', body });
  }

  /** UpdateSeriesAsync (:114-115): the whole resource, modified. */
  updateSeries(baseUrl: string, apiKey: string, seriesId: number, body: Json) {
    return this.request(baseUrl, apiKey, { method: 'PUT', path: `/series/${seriesId}`, body });
  }

  /** UpdateMovieAsync (:118-119): the profile switch of 1.6. */
  updateMovie(baseUrl: string, apiKey: string, movieId: number, body: Json) {
    return this.request(baseUrl, apiKey, { method: 'PUT', path: `/movie/${movieId}`, body });
  }

  /**
   * Radarr's movie editor (ViewLok's own): the movies to another root folder, their files moved by Radarr
   * (each keeps its folder name).
   */
  moveMovies(baseUrl: string, apiKey: string, movieIds: number[], rootFolderPath: string) {
    return this.request(baseUrl, apiKey, { method: 'PUT', path: '/movie/editor', body: { movieIds, rootFolderPath, moveFiles: true } });
  }

  /** Sonarr's series editor, the same for shows. */
  moveSeries(baseUrl: string, apiKey: string, seriesIds: number[], rootFolderPath: string) {
    return this.request(baseUrl, apiKey, { method: 'PUT', path: '/series/editor', body: { seriesIds, rootFolderPath, moveFiles: true } });
  }

  /** GetQueueAsync (:122-128): one page of 200 (1-demandes §20 E, 23). */
  queue(baseUrl: string, apiKey: string, forSonarr: boolean): Promise<unknown> {
    return this.get(baseUrl, apiKey, forSonarr ? '/queue?page=1&pageSize=200&includeSeries=true&includeEpisode=true' : '/queue?page=1&pageSize=200&includeMovie=true');
  }

  /** GetMovieByTmdbAsync (:131-135). */
  async movieByTmdb(baseUrl: string, apiKey: string, tmdbId: number): Promise<Json | null> {
    return firstObject(await this.get(baseUrl, apiKey, `/movie?tmdbId=${tmdbId}`));
  }

  /** GetSeriesByTvdbAsync (:138-142). */
  async seriesByTvdb(baseUrl: string, apiKey: string, tvdbId: number): Promise<Json | null> {
    return firstObject(await this.get(baseUrl, apiKey, `/series?tvdbId=${tvdbId}`));
  }

  /** Every series Sonarr has (GET /series): ViewLok's own, for the identity check (library/identity.ts). */
  allSeries(baseUrl: string, apiKey: string): Promise<unknown> {
    return this.get(baseUrl, apiKey, '/series');
  }

  /** Every movie Radarr has (GET /movie): ViewLok's own, for the identity check (library/identity.ts). */
  allMovies(baseUrl: string, apiKey: string): Promise<unknown> {
    return this.get(baseUrl, apiKey, '/movie');
  }

  /** GetEpisodesAsync (:145-146). */
  episodes(baseUrl: string, apiKey: string, seriesId: number): Promise<unknown> {
    return this.get(baseUrl, apiKey, `/episode?seriesId=${seriesId}`);
  }

  /** A series' files as Sonarr knows them (GET /episodefile?seriesId=): ViewLok's own, for the duplicates. */
  episodeFiles(baseUrl: string, apiKey: string, seriesId: number): Promise<unknown> {
    return this.get(baseUrl, apiKey, `/episodefile?seriesId=${seriesId}`);
  }

  /** GetIndexersAsync (:149-150): diagnostics only. */
  indexers(baseUrl: string, apiKey: string): Promise<unknown> {
    return this.get(baseUrl, apiKey, '/indexer');
  }

  /** GetProwlarrIndexersAsync (:153-154): /api/v1, diagnostics only. */
  prowlarrIndexers(baseUrl: string, apiKey: string): Promise<unknown> {
    return this.get(baseUrl, apiKey, '/indexer', 'v1');
  }

  /**
   * The files of a download as Sonarr would import them: the episodes it reads in their names, why each is held back.
   * ViewLok's own (import-blocked.ts); Sonarr probes every file, hence its own time limit.
   */
  manualImport(baseUrl: string, apiKey: string, downloadId: string): Promise<unknown> {
    return this.request(baseUrl, apiKey, {
      method: 'GET', path: `/manualimport?downloadId=${encodeURIComponent(downloadId)}&filterExistingFiles=false`, timeoutMs: MANUAL_IMPORT_TIMEOUT_MS,
    });
  }

  /** A search in all of Prowlarr's indexers (ViewLok's own, pack-fallback.ts): /api/v1, and every indexer answers first. */
  prowlarrSearch(baseUrl: string, apiKey: string, query: string, categories: readonly number[]): Promise<unknown> {
    const params = new URLSearchParams({ query, type: 'search', limit: '100' });
    for (const c of categories) params.append('categories', String(c));
    return this.request(baseUrl, apiKey, { method: 'GET', path: `/search?${params}`, timeoutMs: PROWLARR_SEARCH_TIMEOUT_MS }, 'v1');
  }

  /** An *arr's download clients: Sonarr's, the one the gateway hands a pack's files to; both, the categories they use. */
  downloadClients(baseUrl: string, apiKey: string): Promise<unknown> {
    return this.get(baseUrl, apiKey, '/downloadclient');
  }

  /**
   * A release handed to Sonarr (ViewLok's own, pack-fallback.ts): its decision, and its grab when approved (Sonarr
   * fetches the torrent from Prowlarr first, hence its own time limit).
   */
  pushRelease(baseUrl: string, apiKey: string, body: Json): Promise<unknown> {
    return this.request(baseUrl, apiKey, { method: 'POST', path: '/release/push', body, timeoutMs: PUSH_TIMEOUT_MS });
  }

  /** What Sonarr grabbed under a download id (a torrent's hash): ViewLok's own. */
  grabsOf(baseUrl: string, apiKey: string, downloadId: string): Promise<unknown> {
    return this.get(baseUrl, apiKey, `/history?page=1&pageSize=50&eventType=1&downloadId=${encodeURIComponent(downloadId)}`);
  }

  /**
   * A title's imports, oldest first (ViewLok's own, requests/bad-media.ts): Radarr's of a movie, Sonarr's of a series;
   * each names its file (data.fileId) and its torrent (downloadId).
   */
  importsOf(baseUrl: string, apiKey: string, forSonarr: boolean, id: number): Promise<unknown> {
    return this.get(baseUrl, apiKey, forSonarr ? `/history/series?seriesId=${id}&eventType=3` : `/history/movie?movieId=${id}&eventType=3`);
  }

  /** Everything that befell a title (ViewLok's own, original-language.ts): its grabs, imports and failures. */
  historyOf(baseUrl: string, apiKey: string, forSonarr: boolean, id: number): Promise<unknown> {
    return this.get(baseUrl, apiKey, forSonarr ? `/history/series?seriesId=${id}` : `/history/movie?movieId=${id}`);
  }

  /** A grab marked failed (ViewLok's own): its release blocklisted, and searched again when they are set to (both are). */
  markFailed(baseUrl: string, apiKey: string, historyId: number) {
    return this.request(baseUrl, apiKey, { method: 'POST', path: `/history/failed/${historyId}` });
  }

  /** A movie's file deleted (ViewLok's own: a bad file, requests/bad-media.ts); the movie stays, monitored. */
  deleteMovieFile(baseUrl: string, apiKey: string, movieFileId: number) {
    return this.request(baseUrl, apiKey, { method: 'DELETE', path: `/moviefile/${movieFileId}` });
  }

  /** A title's blocklisted releases (ViewLok's own): Radarr's of a movie, Sonarr's of a series. */
  blocklistOf(baseUrl: string, apiKey: string, forSonarr: boolean, id: number): Promise<unknown> {
    return this.get(baseUrl, apiKey, `/blocklist?page=1&pageSize=100&sortKey=date&sortDirection=descending&${forSonarr ? 'seriesIds' : 'movieIds'}=${id}`);
  }

  /** A release out of the blocklist (ViewLok's own: a bad media's report undone). */
  unblock(baseUrl: string, apiKey: string, blocklistId: number) {
    return this.request(baseUrl, apiKey, { method: 'DELETE', path: `/blocklist/${blocklistId}` });
  }

  /** CommandAsync (:157-158). */
  command(baseUrl: string, apiKey: string, body: Json) {
    return this.request(baseUrl, apiKey, { method: 'POST', path: '/command', body });
  }

  /** DeleteMovieAsync (:161-172). */
  deleteMovie(baseUrl: string, apiKey: string, movieId: number, deleteFiles: boolean) {
    return this.request(baseUrl, apiKey, { method: 'DELETE', path: `/movie/${movieId}?deleteFiles=${deleteFiles}&addImportExclusion=false` });
  }

  /** DeleteSeriesAsync (:175-186). */
  deleteSeries(baseUrl: string, apiKey: string, seriesId: number, deleteFiles: boolean) {
    return this.request(baseUrl, apiKey, { method: 'DELETE', path: `/series/${seriesId}?deleteFiles=${deleteFiles}&addImportListExclusion=false` });
  }

  /** DeleteEpisodeFileAsync (:189-196). */
  deleteEpisodeFile(baseUrl: string, apiKey: string, episodeFileId: number) {
    return this.request(baseUrl, apiKey, { method: 'DELETE', path: `/episodefile/${episodeFileId}` });
  }

  /** SetEpisodesMonitoredAsync (:199-210). */
  setEpisodesMonitored(baseUrl: string, apiKey: string, episodeIds: readonly number[], monitored: boolean) {
    return this.request(baseUrl, apiKey, { method: 'PUT', path: '/episode/monitor', body: { episodeIds: [...episodeIds], monitored } });
  }

  /** DeleteQueueItemAsync (:213-225): blocklist only when recovering a stalled grab. */
  deleteQueueItem(baseUrl: string, apiKey: string, queueItemId: number, removeFromClient: boolean, blocklist: boolean) {
    return this.request(baseUrl, apiKey, { method: 'DELETE', path: `/queue/${queueItemId}?removeFromClient=${removeFromClient}&blocklist=${blocklist}` });
  }
}
