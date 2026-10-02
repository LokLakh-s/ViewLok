// Pure builders and readers of Radarr's and Sonarr's JSON, ported from JellyCrowd 1.6.0.0:
//   - ServarrPayload.cs: the add bodies and the monitoring edits of a series resource;
//   - ServarrEpisodeParser.cs, ServarrSeriesParser.cs: Sonarr's episodes and seasons;
//   - ServarrQueueParser.cs: the download queue, its progress and the downloads of a scope;
//   - ServarrItemState.cs: missing, unreleased or completed, outside the queue;
//   - SonarrReleasePlan.cs: what withdrawing a request changes in Sonarr.
// .NET's JsonValue.TryGetValue<int> reads a number that is an Int32 only, <bool> true or false
// only, <string> a string only: the helpers below read the same way.

import type { Episode, Season } from '../catalog/parse.js';
import type { Scope } from '../requests/model.js';
import { episodeKey, type EpisodeKey } from '../requests/scope.js';
import type { Json } from './client.js';

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export const intOf = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= -(2 ** 31) && v < 2 ** 31 ? v : null);
const boolOf = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const strOf = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const isTrue = (o: Json, k: string) => boolOf(o[k]) === true;

/** An Radarr/Sonarr resource's id when it is an added item (id > 0), else null (TryGetId). */
export function idOf(o: Json | null): number | null {
  const id = o ? intOf(o.id) : null;
  return id !== null && id > 0 ? id : null;
}

// ---- add bodies (ServarrPayload.cs)

/**
 * The availability movies are added with (21/12/2026, asked: « chercher dès la sortie cinéma »): Radarr takes a release
 * from the cinema release on, its quality profile still refusing CAM, TS and screeners (requests/movie-release.ts).
 * "released" until then: the digital or physical release, else the cinema release plus 90 days.
 */
export const MOVIE_AVAILABILITY = 'inCinemas';

/** BuildMovieAdd (:21-32): the lookup, plus the profile, the root folder, monitored, search on add. */
export function buildMovieAdd(lookup: Json, qualityProfileId: number, rootFolderPath: string): Json {
  const body = structuredClone(lookup);
  body.qualityProfileId = qualityProfileId;
  body.rootFolderPath = rootFolderPath;
  body.monitored = true;
  body.minimumAvailability = MOVIE_AVAILABILITY;
  body.addOptions = { searchForMovie: true };
  return body;
}

/**
 * BuildSeriesAdd (:44-89): monitorNewItems "all" for a whole series only, "none" otherwise
 * (lesson 4); the seasons array flagged for the scope; added INERT - addOptions.monitor "none"
 * and no search - because addOptions.monitor always re-derives monitoring and defaults to "all"
 * (:78-82, lesson 3).
 */
export function buildSeriesAdd(lookup: Json, qualityProfileId: number, languageProfileId: number, rootFolderPath: string, season: number | null, inert = false): Json {
  const body = structuredClone(lookup);
  body.qualityProfileId = qualityProfileId;
  if (languageProfileId > 0) body.languageProfileId = languageProfileId;
  body.rootFolderPath = rootFolderPath;
  body.monitored = true;
  body.seasonFolder = true;
  body.monitorNewItems = season === null && !inert ? 'all' : 'none';
  if (Array.isArray(body.seasons)) {
    for (const s of body.seasons) {
      const n = isObject(s) ? intOf(s.seasonNumber) : null;
      if (isObject(s) && n !== null) s.monitored = !inert && n > 0 && (season === null || n === season);
    }
  }
  body.addOptions = { monitor: 'none', searchForMissingEpisodes: false };
  return body;
}

/**
 * BuildInertSeriesAdd (JellyCrowd 1.8): a series added monitoring nothing, only so its episodes can be compared with
 * TMDB's (season-alignment.ts) before anything of it is monitored.
 */
export const buildInertSeriesAdd = (lookup: Json, qualityProfileId: number, languageProfileId: number, rootFolderPath: string) =>
  buildSeriesAdd(lookup, qualityProfileId, languageProfileId, rootFolderPath, null, true);

/** EnsureSeasonsMonitored (:100-134): the series and the scope's real seasons on; whether anything changed. */
export function ensureSeasonsMonitored(series: Json, season: number | null): boolean {
  let changed = false;
  if (boolOf(series.monitored) !== true) {
    series.monitored = true;
    changed = true;
  }
  if (Array.isArray(series.seasons)) {
    for (const s of series.seasons) {
      if (!isObject(s)) continue;
      const n = intOf(s.seasonNumber);
      if (n === null || n <= 0 || (season !== null && n !== season)) continue;
      if (boolOf(s.monitored) !== true) {
        s.monitored = true;
        changed = true;
      }
    }
  }
  return changed;
}

/** EnsureSeriesMonitored (:144-154): the series flag only, for an episode (lesson 5). */
export function ensureSeriesMonitored(series: Json): boolean {
  if (boolOf(series.monitored) === true) return false;
  series.monitored = true;
  return true;
}

/** SetFollowsNewSeasons (:163-175): monitorNewItems "all" or "none" (compared without regard to case). */
export function setFollowsNewSeasons(series: Json, follow: boolean): boolean {
  const wanted = follow ? 'all' : 'none';
  const current = strOf(series.monitorNewItems);
  if (current !== null && current.toLowerCase() === wanted) return false;
  series.monitorNewItems = wanted;
  return true;
}

/** MonitoredSeasons (:182-201). */
export function monitoredSeasons(series: Json): number[] {
  if (!Array.isArray(series.seasons)) return [];
  return series.seasons.flatMap((s) => {
    const n = isObject(s) ? intOf(s.seasonNumber) : null;
    return isObject(s) && n !== null && boolOf(s.monitored) === true ? [n] : [];
  });
}

/** IsPostAddComplete (:210-214): Sonarr cleared the add options (lesson 3). */
export const isPostAddComplete = (series: Json) => !isObject(series.addOptions);

/** AreSeasonsMonitored (:225-256): the series and the scope's real seasons are monitored. */
export function areSeasonsMonitored(series: Json, season: number | null): boolean {
  if (boolOf(series.monitored) !== true) return false;
  if (Array.isArray(series.seasons)) {
    for (const s of series.seasons) {
      if (!isObject(s)) continue;
      const n = intOf(s.seasonNumber);
      if (n === null || n <= 0 || (season !== null && n !== season)) continue;
      if (boolOf(s.monitored) !== true) return false;
    }
  }
  return true;
}

/** UnmonitorSeason (:266-288): the season off; whether it was on (a missing flag counts as on). */
export function unmonitorSeason(series: Json, season: number): boolean {
  if (!Array.isArray(series.seasons)) return false;
  for (const s of series.seasons) {
    if (isObject(s) && intOf(s.seasonNumber) === season) {
      const was = boolOf(s.monitored) !== false;
      s.monitored = false;
      return was;
    }
  }
  return false;
}

/** SwitchProfile (ServarrDownloadClient.cs:249-259): sets the profile; whether it changed. */
/** A movie added before 21/12/2026 waits for its home release: from its cinema release now (MOVIE_AVAILABILITY). Whether it changed. */
export function searchFromCinema(movie: Json): boolean {
  if (movie.minimumAvailability !== 'released') return false;
  movie.minimumAvailability = MOVIE_AVAILABILITY;
  return true;
}

export function switchProfile(item: Json, profile: number | null): boolean {
  if (profile === null || profile <= 0 || intOf(item.qualityProfileId) === profile) return false;
  item.qualityProfileId = profile;
  return true;
}

// ---- episodes (ServarrEpisodeParser.cs)

/** JC/Models/SonarrEpisode.cs */
export interface SonarrEpisode {
  id: number;
  season: number;
  number: number;
  monitored: boolean;
  /** 0 when the episode has no file. */
  fileId: number;
}

const objects = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);

/** Select (:20-59): the episode ids and the distinct, non-zero file ids of a season (or one episode). */
export function selectEpisodes(json: unknown, season: number, episode: number | null): { episodeIds: number[]; fileIds: number[] } {
  const episodeIds: number[] = [];
  const fileIds: number[] = [];
  for (const e of objects(json)) {
    if (intOf(e.seasonNumber) !== season) continue;
    if (episode !== null && intOf(e.episodeNumber) !== episode) continue;
    const id = intOf(e.id);
    if (id !== null) episodeIds.push(id);
    const file = intOf(e.episodeFileId);
    if (file !== null && file > 0 && !fileIds.includes(file)) fileIds.push(file);
  }
  return { episodeIds, fileIds };
}

/**
 * EpisodeIdsToMonitor (:73-104): one episode, a season's episodes, or every real episode of the
 * series (specials left out) - re-monitored one by one, a deletion having unmonitored them (lesson 6).
 */
export function episodeIdsToMonitor(json: unknown, season: number | null, episode: number | null = null): number[] {
  const ids: number[] = [];
  for (const e of objects(json)) {
    const s = intOf(e.seasonNumber);
    if (s === null) continue;
    let wanted = season !== null ? s === season : s > 0;
    if (wanted && season !== null && episode !== null) wanted = intOf(e.episodeNumber) === episode;
    const id = intOf(e.id);
    if (wanted && id !== null) ids.push(id);
  }
  return ids;
}

/** ParseEpisodes (:111-135). */
export function parseSonarrEpisodes(json: unknown): SonarrEpisode[] {
  return objects(json).flatMap((e) => {
    const id = intOf(e.id);
    const season = intOf(e.seasonNumber);
    const number = intOf(e.episodeNumber);
    if (id === null || season === null || number === null) return [];
    const file = intOf(e.episodeFileId);
    return [{ id, season, number, monitored: e.monitored === true, fileId: file !== null && file > 0 ? file : 0 }];
  });
}

/** FindEpisode (:144-166): its id and monitored flag, or null when Sonarr does not list it (yet). */
export function findEpisode(json: unknown, season: number, episode: number): { id: number; monitored: boolean } | null {
  for (const e of objects(json)) {
    const id = intOf(e.id);
    if (intOf(e.seasonNumber) === season && intOf(e.episodeNumber) === episode && id !== null) return { id, monitored: e.monitored === true };
  }
  return null;
}

// ---- seasons (ServarrSeriesParser.cs)

/** ParseSeasons (:22-49): numbers, and the episode count of an added series (null on a lookup). */
export function parseSonarrSeasons(series: Json): Season[] {
  if (!Array.isArray(series.seasons)) return [];
  return series.seasons.flatMap((s) => {
    const n = isObject(s) ? intOf(s.seasonNumber) : null;
    if (!isObject(s) || n === null) return [];
    const stats = isObject(s.statistics) ? s.statistics : null;
    return [{ SeasonNumber: n, Name: '', EpisodeCount: stats ? intOf(stats.totalEpisodeCount) : null }];
  });
}

/** ParseEpisodes (:70-101): a season's episodes, by number. */
export function parseSonarrSeasonEpisodes(json: unknown, season: number): Episode[] {
  const out: Episode[] = [];
  for (const e of objects(json)) {
    const number = intOf(e.episodeNumber);
    if (intOf(e.seasonNumber) !== season || number === null) continue;
    out.push({ SeasonNumber: season, EpisodeNumber: number, Name: strOf(e.title) ?? '', AirDate: strOf(e.airDate), StillPath: null });
  }
  return out.sort((a, b) => a.EpisodeNumber - b.EpisodeNumber);
}

// ---- the queue (ServarrQueueParser.cs)

/** JC/Models/QueueProgress.cs */
export interface QueueProgress {
  State: string;
  Percent: number;
  TimeLeft: string | null;
  SizeBytes: number;
}

/** JC/Models/SeriesQueueItem.cs */
export interface SeriesQueueItem {
  tvdbId: number;
  season: number | null;
  episode: number | null;
  progress: QueueProgress;
}

// Records (:212-232): the "records" of a page, or the array itself.
function records(json: unknown): Json[] {
  const root = isObject(json) && 'records' in json ? json.records : json;
  return objects(root);
}

const num = (o: Json, k: string) => (typeof o[k] === 'number' && Number.isFinite(o[k]) ? (o[k] as number) : 0);
const text = (o: Json, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : '');
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** MapState (:259-287). */
export function mapState(status: string, trackedState: string, trackedStatus: string): string {
  if (same(trackedStatus, 'warning') || same(trackedStatus, 'error')) return 'warning';
  if (same(trackedState, 'importing') || same(trackedState, 'importPending')) return 'importing';
  if (same(trackedState, 'imported')) return 'completed';
  if (same(status, 'downloading')) return 'downloading';
  if (same(status, 'completed')) return 'importing';
  return 'queued';
}

/** Math.Round(double): to the nearest integer, a midpoint to the even one. */
function roundEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;
}

/** BuildProgress (:234-256): (size − sizeleft) / size, clamped and rounded. */
export function buildProgress(record: Json): QueueProgress {
  const size = num(record, 'size');
  const left = num(record, 'sizeleft');
  let percent = size > 0 ? ((size - left) / size) * 100 : 0;
  percent = Math.min(100, Math.max(0, percent));
  const timeLeft = text(record, 'timeleft');
  return {
    State: mapState(text(record, 'status'), text(record, 'trackedDownloadState'), text(record, 'trackedDownloadStatus')),
    Percent: roundEven(percent),
    TimeLeft: timeLeft.trim() ? timeLeft : null,
    SizeBytes: size > 0 ? Math.trunc(size) : 0,
  };
}

/** ParseMovieQueue (:22-39): by TMDB id, the first record of an id wins. */
export function parseMovieQueue(json: unknown): Map<number, QueueProgress> {
  const map = new Map<number, QueueProgress>();
  for (const r of records(json)) {
    const tmdb = isObject(r.movie) ? intOf(r.movie.tmdbId) : null;
    if (tmdb !== null && !map.has(tmdb)) map.set(tmdb, buildProgress(r));
  }
  return map;
}

/** ParseMovieQueueRecordIds (:48-66): the queue records of one movie (lesson 9). */
export function movieQueueRecordIds(json: unknown, tmdbId: number): number[] {
  return records(json).flatMap((r) => (isObject(r.movie) && intOf(r.movie.tmdbId) === tmdbId && intOf(r.id) !== null ? [intOf(r.id)!] : []));
}

interface SeriesRecord {
  id: number;
  downloadId: string | null;
  season: number | null;
  episode: number | null;
}

// SeriesRecords (:138-166).
function seriesRecords(json: unknown, tvdbId: number): SeriesRecord[] {
  return records(json).flatMap((r) => {
    if (!isObject(r.series) || intOf(r.series.tvdbId) !== tvdbId) return [];
    const id = intOf(r.id);
    if (id === null) return [];
    const e = isObject(r.episode) ? r.episode : null;
    const downloadId = text(r, 'downloadId');
    return [{ id, downloadId: downloadId ? downloadId : null, season: e ? intOf(e.seasonNumber) : null, episode: e ? intOf(e.episodeNumber) : null }];
  });
}

// InScope (:169-171): a record without episode details only matches the whole series.
const inScope = (r: SeriesRecord, season: number | null, episode: number | null) =>
  season === null || (r.season === season && (episode === null || r.episode === episode));

/** ParseSeriesQueueRecordIds (:77-90): the records of a series touching a scope. */
export function seriesQueueRecordIds(json: unknown, tvdbId: number, season: number | null = null, episode: number | null = null): number[] {
  return seriesRecords(json, tvdbId).filter((r) => inScope(r, season, episode)).map((r) => r.id);
}

// DownloadsWhere (:124-136): one record id per download (grouped by downloadId), when all of it qualifies.
function downloadsWhere(json: unknown, tvdbId: number, withdrawn: (r: SeriesRecord) => boolean): number[] {
  const groups = new Map<string, SeriesRecord[]>();
  for (const r of seriesRecords(json, tvdbId)) {
    const key = r.downloadId ?? `#${r.id}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].filter((g) => g.every(withdrawn)).map((g) => g[0]!.id);
}

/** ParseSeriesDownloadsWithin (:103-107): downloads lying entirely within a scope (lesson 10). */
export function seriesDownloadsWithin(json: unknown, tvdbId: number, season: number | null, episode: number | null): number[] {
  return downloadsWhere(json, tvdbId, (r) => inScope(r, season, episode));
}

/** ParseSeriesDownloadsWithin (:117-122): downloads made only of these episodes. */
export function seriesDownloadsOf(json: unknown, tvdbId: number, episodes: ReadonlySet<string>): number[] {
  return downloadsWhere(json, tvdbId, (r) => r.season !== null && r.episode !== null && episodes.has(episodeKey({ season: r.season, episode: r.episode })));
}

/** ParseSeriesQueue (:178-210). */
export function parseSeriesQueue(json: unknown): SeriesQueueItem[] {
  return records(json).flatMap((r) => {
    const tvdb = isObject(r.series) ? intOf(r.series.tvdbId) : null;
    if (tvdb === null) return [];
    const e = isObject(r.episode) ? r.episode : null;
    return [{ tvdbId: tvdb, season: e ? intOf(e.seasonNumber) : null, episode: e ? intOf(e.episodeNumber) : null, progress: buildProgress(r) }];
  });
}

// ---- outside the queue (ServarrItemState.cs)

/**
 * Movie (:22-35): hasFile → completed; isAvailable → missing; else unreleased. Since 21/12/2026 a movie is available
 * from its cinema release (MOVIE_AVAILABILITY): not out at home yet (its digital or physical release, else its cinema
 * release plus 90 days, Radarr's rule), it is still "unreleased" rather than "not found for now".
 */
export function movieState(movie: Json | null, now = Date.now()): string | null {
  if (!movie) return null;
  if (isTrue(movie, 'hasFile')) return 'completed';
  if (!isTrue(movie, 'isAvailable')) return 'unreleased';
  const day = (k: string) => (typeof movie[k] === 'string' && !Number.isNaN(Date.parse(movie[k] as string)) ? Date.parse(movie[k] as string) : null);
  const [digital, physical, cinema] = [day('digitalRelease'), day('physicalRelease'), day('inCinemas')];
  const home = digital !== null || physical !== null ? Math.min(...[digital, physical].filter((d): d is number => d !== null)) : cinema !== null ? cinema + 90 * 86_400_000 : null;
  return home !== null && home > now ? 'unreleased' : 'missing';
}

/**
 * Episodes (:45-81): all with a file → completed; else among the episodes without a file (only
 * the monitored ones for a season or series) one aired → missing, else unreleased.
 */
export function episodesState(json: unknown, season: number | null, episode: number | null, now: Date): string | null {
  if (!Array.isArray(json)) return null;
  const n = (o: Json, k: string) => intOf(o[k]) ?? -1;
  const matched = objects(json).filter((o) => (season === null ? n(o, 'seasonNumber') > 0 : n(o, 'seasonNumber') === season)
    && (episode === null || n(o, 'episodeNumber') === episode));
  if (matched.length === 0) return null;
  if (matched.every((o) => isTrue(o, 'hasFile'))) return 'completed';
  const requireMonitored = episode === null;
  const pending = matched.filter((o) => !isTrue(o, 'hasFile') && (!requireMonitored || isTrue(o, 'monitored')));
  if (pending.length === 0) return null;
  const aired = (o: Json) => {
    const air = strOf(o.airDateUtc);
    const t = air && air.trim() ? Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(air) ? air : `${air}Z`) : NaN;
    return !Number.isNaN(t) && t <= now.getTime();
  };
  return pending.some(aired) ? 'missing' : 'unreleased';
}

// ---- withdrawing a request (SonarrReleasePlan.cs)

export interface ReleasePlan {
  seasonsToTurnOff: number[];
  episodesToRemonitor: number[];
  episodesToUnmonitor: number[];
  filesToDelete: number[];
  /** "season:episode" keys of the released episodes. */
  released: Set<string>;
  stopFollowingNewSeasons: boolean;
}

/**
 * Build (:74-107): what nobody else wants is released; season flags go off where no season or
 * series request still holds them - an episode's season too (JellyCrowd 1.10: a season left monitored for
 * nobody keeps fetching episodes nobody owns); turning a season off makes Sonarr unmonitor its episodes, so
 * those another request wants (and were monitored) are monitored again; a file goes only when every episode
 * in it is released (lesson 11).
 */
export function buildReleasePlan(season: number | null, episode: number | null, keep: readonly Scope[], seasonsOn: readonly number[], episodes: readonly SonarrEpisode[]): ReleasePlan {
  const inScopeE = (e: SonarrEpisode) => (season !== null ? e.season === season && (episode === null || e.number === episode) : e.season > 0);
  const kept = (e: SonarrEpisode) => keep.some((k) => k.season === null || (k.season === e.season && (k.episode === null || k.episode === e.number)));
  const seasonHeld = (s: number) => keep.some((k) => k.season === null || (k.season === s && k.episode === null));
  const key = (e: SonarrEpisode) => episodeKey({ season: e.season, episode: e.number });

  const released = episodes.filter((e) => inScopeE(e) && !kept(e));
  const releasedKeys = new Set(released.map(key));
  const seasonsToTurnOff = seasonsOn.filter((s) => s > 0 && (season === null || s === season) && !seasonHeld(s)).sort((a, b) => a - b);
  const off = new Set(seasonsToTurnOff);
  const remonitor = episodes.filter((e) => off.has(e.season) && e.monitored && kept(e)).map((e) => e.id);
  const unmonitor = released.filter((e) => e.monitored && !off.has(e.season)).map((e) => e.id);
  const byFile = new Map<number, SonarrEpisode[]>();
  for (const e of episodes) if (e.fileId > 0) byFile.set(e.fileId, [...(byFile.get(e.fileId) ?? []), e]);
  const files = [...byFile.entries()].filter(([, eps]) => eps.every((e) => releasedKeys.has(key(e)))).map(([id]) => id).sort((a, b) => a - b);
  const stop = season === null && !keep.some((k) => k.season === null);
  return { seasonsToTurnOff, episodesToRemonitor: remonitor, episodesToUnmonitor: unmonitor, filesToDelete: files, released: releasedKeys, stopFollowingNewSeasons: stop };
}

export type { EpisodeKey };
