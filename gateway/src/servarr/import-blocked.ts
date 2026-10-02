// Downloads Sonarr or Radarr hold back at import, done and going nowhere, that ViewLok can import itself.
//
// 1. Numbered as TMDB numbers them (ViewLok's own numbering, decided 10/10/2026): "Monster: The Lizzie Borden Story"
//    is a show of its own on TMDB, season 4 of "Monster" on TVDB, which Sonarr follows. Its pack, grabbed for Monster
//    S04, names its files S01E01…S01E08: Sonarr reads Monster S01 (another story) and refuses ("Episode 1x01 was not
//    found in the grabbed release"). When the series mapping (series-mapping.ts) says which TMDB season the grabbed
//    Sonarr season stands for, and every file is numbered in that TMDB season, the files are imported as the same
//    episodes of the grabbed season.
// 2. Named after something else than the title Sonarr or Radarr know (15/11/2026, asked: Les Combattantes held back six
//    days): a French title ("Les Combattantes" for "Women at War"), or no title at all ("Saison 1"). They found the
//    title through the grab itself, by its ids, and will not import on that alone ("release was matched to series by
//    ID"), though file by file their proposal reads each episode, or the film, without a fault. When every file is
//    what was grabbed (an episode of the grab, the film of the grab), none twice and none refused, it is imported as
//    proposed: what an administrator did by hand.
// 3. Since 09/12/2026 (asked, after Monster S04 was imported by hand a third time): a download held back for its name
//    whose files are also numbered as TMDB numbers them goes on to (1) when (2) fails, rather than waiting for a person;
//    Sonarr's other reasons are no longer required to be "matched by ID" only (Supernatural S04, 06/12: files without a
//    release group, in a folder named "Saison 04"), the proposal itself deciding: every file an episode grabbed, none
//    refused. A file without a release group gets "Unknown", as the administrator did by hand. Nothing is ever imported
//    into an episode that was not grabbed.
// 4. Since 12/12/2026 (asked: every season of Supernatural held back, S06 the latest): a season folder Sonarr cannot
//    read ("Saison 06"), its files read as that season's episodes, refused only as "unexpected considering the folder
//    name". The folder names nothing but the season the files already give, so that refusal is set aside; every other
//    check of (2) still holds.
//
// 5. Since 21/12/2026: a download done with what was grabbed. ViewLok hands Sonarr an episode out of a season pack
//    (pack-fallback.ts) under the episode's name, but the torrent client keeps the pack's name, from which Sonarr expects
//    the whole season: once the grabbed episode is imported, it waits for the others for ever ("No files found are
//    eligible for import"), listed as on their way. A finished download whose grabbed episodes are fewer than those it
//    lists, and all have a file, is removed from the queue and the client (its files are in the library), never
//    blocklisted.
// 6. Since 22/12/2026 (Channel Zero S04, taken six times and never imported): files whose names Sonarr reads
//    as the whole season ("[S04.E404] …", the season written again before the episode), each refused as "Single episode
//    file contains all episodes in seasons". Their episode is read from the name (packs.ts, seasonEpisodes); every other
//    check of (2) still holds.
//
// Anything else is left alone; still held back an hour after it was first seen, it rings every administrator's bell,
// once.

import type { FastifyBaseLogger } from 'fastify';
import type { Translate } from '../notify/strings.js';
import type { Settings } from '../settings.js';
import type { Json, ServarrClient } from './client.js';
import { seasonEpisodes } from './packs.js';
import { findEpisode, intOf } from './parse.js';
import { toTmdb, type SeriesMappingStore } from './series-mapping.js';

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Sonarr's reason when a file's episode is not one of those grabbed. */
const NOT_IN_GRAB = /not found in the grabbed release/i;
/** Sonarr's and Radarr's reason when the release's name did not give the title: only the grab did, by its ids. */
const MATCHED_BY_ID = /matched to (?:series|movie) by ID/i;
/** What a file without a release group is imported as (the administrator's choice, 09/12/2026). */
export const UNKNOWN_RELEASE_GROUP = 'Unknown';
const groupOf = (item: Json) => (typeof item.releaseGroup === 'string' && item.releaseGroup.trim() ? item.releaseGroup : UNKNOWN_RELEASE_GROUP);
/** A file the proposal refuses as a sample: left out, never in the way. */
const SAMPLE = /^sample$/i;
/** Sonarr's refusal of a file whose episode its folder's name did not lead it to expect. */
const UNEXPECTED_FOR_FOLDER = /^Episode (\d+)x\d+ was unexpected considering the (.+) folder name$/i;
/** Sonarr's refusal of a file whose name it reads as a whole season. */
const WHOLE_SEASON = /^Single episode file contains all episodes in seasons/i;
/** A folder named after a season and nothing else ("Saison 06", "Season 6", "Staffel 2", "S06"): its number. */
const SEASON_FOLDER = /^(?:saison|season|series|staffel|temporada|stagione|seizoen|s)[\s._-]*0*(\d{1,3})$/i;
/** A download looked at and left alone is looked at again after this long (its mapping may have come since). */
export const IMPORT_BLOCKED_RETRY_MS = 6 * 3600_000;
/** A download held back this long, and still there, rings the administrators' bell. */
export const IMPORT_BLOCKED_ALERT_MS = 3600_000;
/** The bell key of that alert (the app opens Demandes › Torrents). */
export const IMPORT_BLOCKED_EVENT = 'ImportBlocked';

const str = (s: Settings, k: string) => (typeof s[k] === 'string' ? (s[k] as string) : '');

export interface ImportBlockedOptions {
  servarr: ServarrClient;
  mappings: SeriesMappingStore;
  settings: () => Settings;
  log: FastifyBaseLogger;
  now?: () => Date;
  /** The administrators to tell of a download left held back; none: nobody is told. */
  admins?: () => Promise<string[]>;
  /** A bell notice unless that member's bell already has one of that event and reference. */
  bellOnce?: (userId: string, event: string, build: (t: Translate) => { title: string; message: string }, refId: string) => void;
}

interface Blocked {
  downloadId: string;
  /** The download's name, as the client gives it. */
  title: string;
  /** The series' or the film's title, as Sonarr or Radarr know it. */
  name: string;
  /** Sonarr's or Radarr's reasons, file by file. */
  messages: string[];
}

export interface BlockedEpisodes extends Blocked {
  tvdbId: number;
  seriesId: number;
  /** The Sonarr seasons of the episodes grabbed. */
  seasons: Set<number>;
  /** The Sonarr ids of the episodes grabbed. */
  episodeIds: Set<number>;
}

export interface BlockedMovie extends Blocked {
  movieId: number;
}

const recordsOf = (queue: unknown): Json[] =>
  (isObject(queue) && Array.isArray(queue.records) ? (queue.records as unknown[]) : []).filter(isObject).filter((r) => r.trackedDownloadState === 'importBlocked' && typeof r.downloadId === 'string');

const messagesOf = (r: Json): string[] =>
  (Array.isArray(r.statusMessages) ? r.statusMessages : []).filter(isObject)
    .flatMap((m) => (Array.isArray(m.messages) ? m.messages : [])).filter((x): x is string => typeof x === 'string');

const addMessages = (to: string[], more: string[]) => { for (const m of more) if (!to.includes(m)) to.push(m); };

/** A finished download Sonarr still waits on (5. in the header): its first queue id, its series, the episodes it lists. */
export interface Lingering {
  downloadId: string;
  queueId: number;
  seriesId: number;
  title: string;
  episodeIds: Set<number>;
}

/** Sonarr's finished downloads waiting at import, one per download. Pure. */
export function lingeringDownloads(queue: unknown): Lingering[] {
  const byId = new Map<string, Lingering>();
  const records = (isObject(queue) && Array.isArray(queue.records) ? (queue.records as unknown[]) : []).filter(isObject);
  for (const r of records) {
    if (r.status !== 'completed' || (r.trackedDownloadState !== 'importPending' && r.trackedDownloadState !== 'importBlocked') || typeof r.downloadId !== 'string') continue;
    const queueId = intOf(r.id);
    const seriesId = intOf(r.seriesId) ?? (isObject(r.series) ? intOf(r.series.id) : null);
    const episodeId = intOf(r.episodeId) ?? (isObject(r.episode) ? intOf(r.episode.id) : null);
    if (queueId === null || seriesId === null) continue;
    const entry = byId.get(r.downloadId) ?? { downloadId: r.downloadId, queueId, seriesId, title: typeof r.title === 'string' ? r.title : '?', episodeIds: new Set<number>() };
    if (episodeId !== null) entry.episodeIds.add(episodeId);
    byId.set(r.downloadId, entry);
  }
  return [...byId.values()];
}

/** The downloads Sonarr holds back at import, one per download. Pure. */
export function blockedDownloads(queue: unknown): BlockedEpisodes[] {
  const byId = new Map<string, BlockedEpisodes>();
  for (const r of recordsOf(queue)) {
    if (!isObject(r.series)) continue;
    const tvdbId = intOf(r.series.tvdbId);
    const seriesId = intOf(r.seriesId) ?? intOf(r.series.id);
    if (tvdbId === null || seriesId === null) continue;
    const id = r.downloadId as string;
    const blocked = byId.get(id) ?? {
      downloadId: id, title: typeof r.title === 'string' ? r.title : '?', name: typeof r.series.title === 'string' ? r.series.title : '?',
      messages: [], tvdbId, seriesId, seasons: new Set<number>(), episodeIds: new Set<number>(),
    };
    const season = isObject(r.episode) ? intOf(r.episode.seasonNumber) : null;
    if (season !== null) blocked.seasons.add(season);
    const episodeId = intOf(r.episodeId) ?? (isObject(r.episode) ? intOf(r.episode.id) : null);
    if (episodeId !== null) blocked.episodeIds.add(episodeId);
    addMessages(blocked.messages, messagesOf(r));
    byId.set(id, blocked);
  }
  return [...byId.values()];
}

/** The downloads Radarr holds back at import, one per download. Pure. */
export function blockedMovies(queue: unknown): BlockedMovie[] {
  const byId = new Map<string, BlockedMovie>();
  for (const r of recordsOf(queue)) {
    const movieId = intOf(r.movieId) ?? (isObject(r.movie) ? intOf(r.movie.id) : null);
    if (movieId === null) continue;
    const id = r.downloadId as string;
    const blocked = byId.get(id) ?? {
      downloadId: id, title: typeof r.title === 'string' ? r.title : '?', name: isObject(r.movie) && typeof r.movie.title === 'string' ? r.movie.title : '?',
      messages: [], movieId,
    };
    addMessages(blocked.messages, messagesOf(r));
    byId.set(id, blocked);
  }
  return [...byId.values()];
}

/** Whether Sonarr or Radarr hold it back only for having found its title by the grab's ids. */
export const matchedById = (blocked: Blocked) => blocked.messages.length > 0 && blocked.messages.every((m) => MATCHED_BY_ID.test(m));

/** Why a proposed file is refused, reason by reason. */
const faults = (item: Json): string[] =>
  (Array.isArray(item.rejections) ? item.rejections : []).filter(isObject).map((x) => (typeof x.reason === 'string' ? x.reason : '?'));
/** A file refused as a sample: left out, whatever it is read as. */
const isSample = (item: Json) => faults(item).some((reason) => SAMPLE.test(reason));

const where = (item: Json) => String(item.relativePath ?? item.path);

/**
 * Whether a refusal says only that a season folder (that Sonarr could not read) did not lead it to expect the file's
 * episode, the folder naming the very season the file is read in. Pure.
 */
export function onlySeasonFolder(reason: string, read: Json[]): boolean {
  const m = UNEXPECTED_FOR_FOLDER.exec(reason.trim());
  const folder = m ? SEASON_FOLDER.exec(m[2]!.trim()) : null;
  if (!m || !folder) return false;
  const season = Number(folder[1]);
  return Number(m[1]) === season && read.length > 0 && read.every((e) => intOf(e.seasonNumber) === season);
}

/**
 * The ManualImport files of a blocked download renumbered into its grabbed season, or a reason to leave it. Pure:
 * `items` are Sonarr's manual import proposal, `episodes` the series' episodes.
 */
export function renumbered(blocked: BlockedEpisodes, tmdbSeason: number, sonarrSeason: number, items: unknown, episodes: unknown): { files: Json[] } | { reason: string } {
  const list = Array.isArray(items) ? items.filter(isObject) : [];
  if (!list.some((i) => Array.isArray(i.rejections) && i.rejections.some((x) => isObject(x) && typeof x.reason === 'string' && NOT_IN_GRAB.test(x.reason)))) {
    return { reason: 'not held back for its numbering' };
  }
  const files: Json[] = [];
  const taken = new Set<number>();
  for (const item of list) {
    const read = Array.isArray(item.episodes) ? item.episodes.filter(isObject) : [];
    if (read.length === 0 || isSample(item)) continue; // a sample, an extra: not an episode
    // Refused for anything but its numbering (already there, not an upgrade…): a person decides.
    const other = faults(item).filter((reason) => !NOT_IN_GRAB.test(reason));
    if (other.length > 0) return { reason: `${where(item)}: ${other.join('; ')}` };
    if (isObject(item.series) && intOf(item.series.id) !== null && intOf(item.series.id) !== blocked.seriesId) return { reason: `${where(item)} is read as another series` };
    const ids: number[] = [];
    for (const e of read) {
      if (intOf(e.seasonNumber) !== tmdbSeason) return { reason: `${where(item)} is not numbered in TMDB's season ${tmdbSeason}` };
      const number = intOf(e.episodeNumber);
      const target = number === null ? null : findEpisode(episodes, sonarrSeason, number);
      if (!target) return { reason: `Sonarr's season ${sonarrSeason} has no episode ${String(number)}` };
      if (blocked.episodeIds.size > 0 && !blocked.episodeIds.has(target.id)) return { reason: `${where(item)} would be an episode that was not grabbed` };
      if (taken.has(target.id)) return { reason: `two files for one episode (${where(item)})` };
      taken.add(target.id);
      ids.push(target.id);
    }
    files.push({
      path: item.path, seriesId: blocked.seriesId, episodeIds: ids, quality: item.quality, languages: item.languages,
      releaseGroup: groupOf(item), downloadId: blocked.downloadId,
    });
  }
  return files.length > 0 ? { files } : { reason: 'no episode file' };
}

/**
 * The ManualImport files of a download Sonarr holds back for its name, as it proposes them, or a reason to leave it.
 * Every file read as episodes must be of the grabbed series, each episode one grabbed and none twice, and none refused;
 * samples and files read as no episode (an extra) are left out. Pure.
 */
export function episodesAsGrabbed(blocked: BlockedEpisodes, items: unknown): { files: Json[] } | { reason: string } {
  const files: Json[] = [];
  const taken = new Set<number>();
  for (const item of Array.isArray(items) ? items.filter(isObject) : []) {
    const read = Array.isArray(item.episodes) ? item.episodes.filter(isObject) : [];
    if (read.length === 0 || isSample(item)) continue;
    const refused = faults(item).filter((reason) => !onlySeasonFolder(reason, read));
    if (refused.length > 0) return { reason: `${where(item)}: ${refused.join('; ')}` };
    if (!isObject(item.series) || intOf(item.series.id) !== blocked.seriesId) return { reason: `${where(item)} is read as another series` };
    const ids: number[] = [];
    for (const e of read) {
      const id = intOf(e.id);
      if (id === null || !blocked.episodeIds.has(id)) return { reason: `${where(item)} holds an episode that was not grabbed` };
      if (taken.has(id)) return { reason: `two files for one episode (${where(item)})` };
      taken.add(id);
      ids.push(id);
    }
    files.push({
      path: item.path, seriesId: blocked.seriesId, episodeIds: ids, quality: item.quality, languages: item.languages,
      releaseGroup: groupOf(item), downloadId: blocked.downloadId,
    });
  }
  return files.length > 0 ? { files } : { reason: 'no episode file' };
}

/** Whether Sonarr reads a file's name as a whole season. */
const readAsSeason = (item: Json) => faults(item).some((reason) => WHOLE_SEASON.test(reason));

/**
 * The ManualImport files of a download some of whose files Sonarr reads as the whole season, their episode read from
 * their names instead, or a reason to leave it. Pure: `items` are Sonarr's proposal, `episodes` the series' episodes.
 */
export function episodesFromNames(blocked: BlockedEpisodes, items: unknown, episodes: unknown): { files: Json[] } | { reason: string } {
  const all = Array.isArray(episodes) ? episodes.filter(isObject) : [];
  const read: Json[] = [];
  for (const item of Array.isArray(items) ? items.filter(isObject) : []) {
    if (!readAsSeason(item) || isSample(item)) {
      read.push(item);
      continue;
    }
    const seasons = new Set((Array.isArray(item.episodes) ? item.episodes : []).filter(isObject).map((e) => intOf(e.seasonNumber)));
    const [season] = [...seasons];
    if (seasons.size !== 1 || season === null || season === undefined) return { reason: `${where(item)} is not read as one season` };
    const listed = all.filter((e) => intOf(e.seasonNumber) === season);
    const numbers = seasonEpisodes(String(item.path), season, listed.flatMap((e) => intOf(e.episodeNumber) ?? []));
    const found = numbers.flatMap((n) => listed.find((e) => intOf(e.episodeNumber) === n) ?? []);
    if (found.length === 0 || found.length !== numbers.length) return { reason: `${where(item)} does not name an episode of season ${season}` };
    read.push({ ...item, episodes: found, rejections: (item.rejections as unknown[]).filter((x) => !(isObject(x) && typeof x.reason === 'string' && WHOLE_SEASON.test(x.reason))) });
  }
  return episodesAsGrabbed(blocked, read);
}

/**
 * The ManualImport file of a download Radarr holds back for its name, as it proposes it, or a reason to leave it:
 * exactly one file read as the grabbed film, not refused; samples are left out. Pure.
 */
export function movieAsGrabbed(blocked: BlockedMovie, items: unknown): { files: Json[] } | { reason: string } {
  const read = (Array.isArray(items) ? items.filter(isObject) : []).filter((i) => isObject(i.movie) && !isSample(i));
  const files: Json[] = [];
  for (const item of read) {
    const refused = faults(item);
    if (refused.length > 0) return { reason: `${where(item)}: ${refused.join('; ')}` };
    if (intOf((item.movie as Json).id) !== blocked.movieId) return { reason: `${where(item)} is read as another film` };
    files.push({
      path: item.path, movieId: blocked.movieId, quality: item.quality, languages: item.languages, releaseGroup: groupOf(item),
      downloadId: blocked.downloadId,
    });
  }
  if (files.length !== 1) return { reason: files.length === 0 ? 'no film file' : `${files.length} files for one film` };
  return { files };
}

export class ImportBlockedRecovery {
  /** Downloads looked at (imported, or left alone), and when: not again before IMPORT_BLOCKED_RETRY_MS. */
  private readonly seen = new Map<string, number>();
  /** When each download was first found held back (since the start), and why it was last left alone. */
  private readonly since = new Map<string, number>();
  private readonly reasons = new Map<string, string>();
  /** The downloads the administrators were told of. */
  private readonly told = new Set<string>();

  constructor(private readonly o: ImportBlockedOptions) {}

  /** Never throws. */
  async recover(): Promise<void> {
    const s = this.o.settings();
    if (s.DownloadBackend !== 'servarr') return;
    const now = (this.o.now ?? (() => new Date()))().getTime();
    const still = new Set<string>();
    let unread = false;
    const sonarr = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')] as const;
    if (sonarr[0].trim() && sonarr[1].trim()) {
      try {
        const queue = await this.o.servarr.queue(sonarr[0], sonarr[1], true);
        const done = await this.finishPartialGrabs(sonarr[0], sonarr[1], queue);
        for (const blocked of blockedDownloads(queue)) {
          if (done.has(blocked.downloadId)) continue;
          still.add(blocked.downloadId);
          await this.consider(blocked, now, 'Sonarr', () => this.unblockEpisodes(sonarr[0], sonarr[1], blocked));
        }
      } catch (err) {
        unread = true;
        this.o.log.warn({ err: (err as Error).message, arr: 'sonarr' }, 'import-blocked recovery failed');
      }
    }
    const radarr = [str(s, 'RadarrUrl'), str(s, 'RadarrApiKey')] as const;
    if (radarr[0].trim() && radarr[1].trim()) {
      try {
        for (const blocked of blockedMovies(await this.o.servarr.queue(radarr[0], radarr[1], false))) {
          still.add(blocked.downloadId);
          await this.consider(blocked, now, 'Radarr', () => this.unblockMovie(radarr[0], radarr[1], blocked));
        }
      } catch (err) {
        unread = true;
        this.o.log.warn({ err: (err as Error).message, arr: 'radarr' }, 'import-blocked recovery failed');
      }
    }
    // Gone from the queues (imported, removed): forgotten; not when a queue went unread.
    if (unread) return;
    for (const id of [...this.since.keys()]) if (!still.has(id)) { this.since.delete(id); this.reasons.delete(id); this.seen.delete(id); this.told.delete(id); }
  }

  /** 5. in the header: the downloads removed, by their id. Never throws for one download. */
  private async finishPartialGrabs(url: string, key: string, queue: unknown): Promise<Set<string>> {
    const done = new Set<string>();
    for (const d of lingeringDownloads(queue)) {
      try {
        const grabs = await this.o.servarr.grabsOf(url, key, d.downloadId);
        const grabbed = new Set((isObject(grabs) && Array.isArray(grabs.records) ? (grabs.records as unknown[]) : []).filter(isObject).flatMap((g) => {
          const id = intOf(g.episodeId);
          return id === null ? [] : [id];
        }));
        if (grabbed.size === 0 || grabbed.size >= d.episodeIds.size || ![...grabbed].every((id) => d.episodeIds.has(id))) continue;
        const episodes = await this.o.servarr.episodes(url, key, d.seriesId);
        const withFile = new Set((Array.isArray(episodes) ? episodes : []).filter(isObject).filter((e) => e.hasFile === true).flatMap((e) => {
          const id = intOf(e.id);
          return id === null ? [] : [id];
        }));
        if (![...grabbed].every((id) => withFile.has(id))) continue;
        await this.o.servarr.deleteQueueItem(url, key, d.queueId, true, false);
        done.add(d.downloadId);
        this.o.log.info({ download: d.title, grabbed: grabbed.size, listed: d.episodeIds.size }, 'download done with what was grabbed: removed from the queue');
      } catch (err) {
        this.o.log.warn({ download: d.title, err: (err as Error).message }, 'a download done with what was grabbed could not be removed');
      }
    }
    return done;
  }

  /** One held-back download: tried (once per IMPORT_BLOCKED_RETRY_MS), then told of once it has waited too long. */
  private async consider(blocked: Blocked, now: number, arr: 'Sonarr' | 'Radarr', unblock: () => Promise<string | null>): Promise<void> {
    if (!this.since.has(blocked.downloadId)) this.since.set(blocked.downloadId, now);
    const seenAt = this.seen.get(blocked.downloadId);
    if (seenAt === undefined || now - seenAt >= IMPORT_BLOCKED_RETRY_MS) {
      this.seen.set(blocked.downloadId, now);
      const outcome = await unblock().catch((err: Error) => `could not be imported: ${err.message}`);
      if (outcome) {
        this.reasons.set(blocked.downloadId, outcome);
        this.o.log.info({ download: blocked.title, reason: outcome }, 'download held back at import: left for a person');
      }
    }
    if (now - this.since.get(blocked.downloadId)! >= IMPORT_BLOCKED_ALERT_MS) await this.tell(blocked, arr);
  }

  /** Every administrator's bell, once per download: its title, and why it waits. */
  private async tell(blocked: Blocked, arr: 'Sonarr' | 'Radarr'): Promise<void> {
    if (this.told.has(blocked.downloadId) || !this.o.admins || !this.o.bellOnce) return;
    this.told.add(blocked.downloadId);
    const reason = this.reasons.get(blocked.downloadId) ?? blocked.messages[0] ?? '?';
    for (const id of await this.o.admins().catch(() => [] as string[])) {
      this.o.bellOnce(id, IMPORT_BLOCKED_EVENT, (t) => ({
        title: blocked.name,
        message: t('notif_import_blocked_body').replaceAll('{arr}', arr).replaceAll('{download}', blocked.title).replaceAll('{reason}', reason),
      }), `${arr.toLowerCase()}:${blocked.downloadId}`);
    }
    this.o.log.info({ download: blocked.title, reason }, 'download held back at import: administrators told');
  }

  /** Imports a download Sonarr holds back, as grabbed, by its files' names or renumbered; else why not. */
  private async unblockEpisodes(url: string, key: string, blocked: BlockedEpisodes): Promise<string | null> {
    const items = await this.o.servarr.manualImport(url, key, blocked.downloadId);
    const asGrabbed = episodesAsGrabbed(blocked, items);
    if ('files' in asGrabbed) {
      await this.o.servarr.command(url, key, { name: 'ManualImport', importMode: 'auto', files: asGrabbed.files });
      this.o.log.info({ download: blocked.title, files: asGrabbed.files.length }, 'download held back at import: imported as grabbed');
      return null;
    }
    if (Array.isArray(items) && items.filter(isObject).some(readAsSeason)) {
      const named = episodesFromNames(blocked, items, await this.o.servarr.episodes(url, key, blocked.seriesId));
      if ('reason' in named) return named.reason;
      await this.o.servarr.command(url, key, { name: 'ManualImport', importMode: 'auto', files: named.files });
      this.o.log.info({ download: blocked.title, files: named.files.length }, 'download held back at import: imported by the episodes its files name');
      return null;
    }
    // Not as grabbed: numbered as TMDB numbers a show mapped onto the grabbed season, maybe.
    if (blocked.seasons.size !== 1) return blocked.seasons.size === 0 ? asGrabbed.reason : 'its grab spans several seasons';
    const [sonarrSeason] = [...blocked.seasons] as [number];
    const mapping = this.o.mappings.forTvdb(blocked.tvdbId).find((m) => toTmdb(m, sonarrSeason) !== null);
    if (!mapping) return asGrabbed.reason;
    const tmdbSeason = toTmdb(mapping, sonarrSeason)!;
    const episodes = await this.o.servarr.episodes(url, key, blocked.seriesId);
    const plan = renumbered(blocked, tmdbSeason, sonarrSeason, items, episodes);
    if ('reason' in plan) return plan.reason;
    await this.o.servarr.command(url, key, { name: 'ManualImport', importMode: 'auto', files: plan.files });
    this.o.log.info({ download: blocked.title, files: plan.files.length, tmdbSeason, sonarrSeason }, 'download held back at import: imported in its mapped season');
    return null;
  }

  /** Imports a film Radarr holds back for its name; else why not. */
  private async unblockMovie(url: string, key: string, blocked: BlockedMovie): Promise<string | null> {
    if (!matchedById(blocked)) return blocked.messages[0] ?? 'held back';
    const plan = movieAsGrabbed(blocked, await this.o.servarr.manualImport(url, key, blocked.downloadId));
    if ('reason' in plan) return plan.reason;
    await this.o.servarr.command(url, key, { name: 'ManualImport', importMode: 'auto', files: plan.files });
    this.o.log.info({ download: blocked.title }, 'download held back at import: imported as grabbed');
    return null;
  }
}
