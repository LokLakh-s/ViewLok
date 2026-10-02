// The Radarr/Sonarr download backend ("servarr", the only one ViewLok keeps: decided 02/10), call
// for call as JellyCrowd's ServarrDownloadClient (JC/Services/ServarrDownloadClient.cs, line
// references below). ViewLok only registers titles; Radarr and Sonarr search and download.
//
//   - dispatch and retry: the same idempotent "make sure it is requested" (:65-76, :124-225);
//   - cancel: a movie leaves Radarr when nobody else wants it; a show stays in Sonarr, only what
//     nobody else wants stops being monitored and leaves the queue (:427-445);
//   - purge (a deletion): the scope leaves Sonarr/Radarr, files included, never more (:448-529);
//   - rescan: an import hint when a file was placed by hand (:79-118).
//
// A show TMDB and TVDB split otherwise (JellyCrowd 1.8: "Monster: The Lizzie Borden Story" is season 4 of "Monster"
// on TVDB) is mapped onto the Sonarr series and season holding the same episodes, matched by their air dates
// (season-alignment.ts), and the mapping is kept (series-mapping.ts) for every later exchange; a season whose air
// dates are not Sonarr's is refused rather than download the wrong one.
//
// ViewLok's own (decided 02/10): a title wanted for a child goes to the Enfants library's root folder
// (RadarrChildRootFolderPath, SonarrChildRootFolderPath), even when an adult wants it too; one already stored
// elsewhere is moved there by Radarr/Sonarr when it is requested for a child. It is never moved back.
// And a movie added for an adult may go to a folder a brick chooses from Radarr's lookup (hooks.ts, movieFolder); one in
// Radarr already stays where it is. Shows always go to Sonarr's usual folder.

import { parseDetails, parseEpisodes, parseResults, parseSeasons } from '../catalog/parse.js';
import type { Scope } from '../requests/model.js';
import type { Settings } from '../settings.js';
import type { CachingTmdbClient } from '../tmdb.js';
import { ServarrError, type Json, type ServarrClient } from './client.js';
import {
  areSeasonsMonitored, buildInertSeriesAdd, buildMovieAdd, buildReleasePlan, buildSeriesAdd, ensureSeasonsMonitored, ensureSeriesMonitored, episodeIdsToMonitor,
  findEpisode, idOf, intOf, isPostAddComplete, monitoredSeasons, movieQueueRecordIds, parseSonarrEpisodes, selectEpisodes, seriesDownloadsOf,
  searchFromCinema, seriesDownloadsWithin, seriesQueueRecordIds, setFollowsNewSeasons, switchProfile, unmonitorSeason,
} from './parse.js';
import { dismissLiars, lacksOriginal } from './original-language.js';
import { checkSeason, holds, mapSeasons, parseDay, parseSonarrEpisodes as parseAiredSeasons, sameShape, seasonStartsNear, startTogether, withinRun, type AiredSeasons } from './season-alignment.js';
import { toSonarr, toSonarrScope, type SeasonLink, type SeriesMapping, type SeriesMappingStore } from './series-mapping.js';

/** What a backend operation gets of a request (JC/Models/DownloadDispatch.cs, the fields read here). */
export interface Dispatch extends Scope {
  /** What the title's other active requests still want (RequestScope.StillWantedByOthers). */
  keepScopes: Scope[];
  /** A child account wants the title (an active request of theirs): it belongs in the Enfants folder. */
  forChild?: boolean;
  /**
   * Jellyfin deletes the files right after (a deletion of the library item): a movie or a whole series then
   * leaves Radarr/Sonarr without its files, so that two deleters never work on the same folder at once
   * (JellyCrowd 1.7: Radarr's own deletion failed half-way, "Task Error").
   */
  keepFiles?: boolean;
  /** The request's title, for the reasons a show cannot be sent. */
  title?: string;
}

/** Sonarr's post-add settles asynchronously: re-apply and re-check up to this many times (:25-26). */
export const MONITOR_CONFIRM_ATTEMPTS = 10;
export const SETTLE_DELAY_MS = 1000;
/** How many TMDB search results per name are looked at for a show's family (candidates). */
export const FAMILY_SEARCH_DEPTH = 8;
// TMDB episode lists are read in one language everywhere, so the season checks share the cached lists.
const TMDB_EPISODE_LANGUAGE = 'en-US';

const str = (s: Settings, k: string) => (typeof s[k] === 'string' ? (s[k] as string) : '');
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A language of Radarr's or Sonarr's ({ id, name }): French (Sonarr and Radarr both number it 2). */
export const isFrench = (l: unknown) => isObject(l) && (l.name === 'French' || l.id === 2);
/** Whether a file of theirs (or a download of their queue) has a French track among its languages. */
export const hasFrench = (file: Json) => Array.isArray(file.languages) && file.languages.some(isFrench);
/** The files of these episodes without the original language, each with its episodes (dismissLiars). */
export function liarsAmong(episodes: readonly Json[], fileOf: (e: Json) => Json | null, original: unknown): { fileId: number; episodeIds: number[] }[] {
  const found = new Map<number, number[]>();
  for (const e of episodes) {
    const file = fileOf(e);
    const [fileId, id] = [intOf(e.episodeFileId), idOf(e)];
    if (file && fileId !== null && id !== null && lacksOriginal(file, original)) found.set(fileId, [...(found.get(fileId) ?? []), id]);
  }
  return [...found].map(([fileId, episodeIds]) => ({ fileId, episodeIds }));
}
const blank = (v: string) => !v.trim();

/** RadarrConfigured (:676-680): URL, key, root folder, a profile. */
export const radarrConfigured = (s: Settings) => !blank(str(s, 'RadarrUrl')) && !blank(str(s, 'RadarrApiKey')) && !blank(str(s, 'RadarrRootFolderPath')) && (s.RadarrQualityProfileId as number) > 0;
/** SonarrConfigured (:682-686). */
export const sonarrConfigured = (s: Settings) => !blank(str(s, 'SonarrUrl')) && !blank(str(s, 'SonarrApiKey')) && !blank(str(s, 'SonarrRootFolderPath')) && (s.SonarrQualityProfileId as number) > 0;

/**
 * The root folder a title is added to: the Enfants one when a child wants it and it is set; else, for a movie, the
 * folder a brick chose (movieFolder) when there is one; else the usual one.
 */
export function rootFolderFor(s: Settings, app: 'Radarr' | 'Sonarr', forChild: boolean, chosen: string | null = null): string {
  const child = str(s, `${app}ChildRootFolderPath`).trim();
  if (forChild && child) return child;
  const elsewhere = app === 'Radarr' ? (chosen ?? '').trim() : '';
  return elsewhere || str(s, `${app}RootFolderPath`);
}

const trimSlashes = (p: string) => p.replace(/[\\/]+$/, '');

/** Whether Radarr/Sonarr stores the item under that root folder (its path, else its rootFolderPath). */
export function storedUnder(item: Json, root: string): boolean {
  const base = trimSlashes(root);
  const path = typeof item.path === 'string' ? item.path : typeof item.rootFolderPath === 'string' ? item.rootFolderPath : '';
  const here = trimSlashes(path);
  return here === base || here.startsWith(`${base}/`) || here.startsWith(`${base}\\`);
}

/** TmdbResponseParser.ParseTvdbId (JC/Services/TmdbResponseParser.cs:139-153). */
export function parseTvdbId(json: unknown): number | null {
  const v = typeof json === 'object' && json !== null ? (json as Json).tvdb_id : undefined;
  const id = intOf(v);
  return id !== null && id > 0 ? id : null;
}

/** A show's names, creators and TVDB id (JellyCrowd 1.8's ShowLinks). */
export interface ShowLinks {
  name: string;
  originalName: string | null;
  creatorIds: number[];
  tvdbId: number | null;
}

/** TmdbResponseParser.ParseShowLinks (JellyCrowd 1.8): /tv/{id} with external_ids. */
export function parseShowLinks(json: unknown): ShowLinks {
  const o = typeof json === 'object' && json !== null ? (json as Json) : {};
  const creators = Array.isArray(o.created_by) ? o.created_by.flatMap((c) => {
    const id = typeof c === 'object' && c !== null ? intOf((c as Json).id) : null;
    return id === null ? [] : [id];
  }) : [];
  return {
    name: typeof o.name === 'string' ? o.name : '',
    originalName: typeof o.original_name === 'string' ? o.original_name : null,
    creatorIds: creators,
    tvdbId: parseTvdbId(o.external_ids),
  };
}

/**
 * The name a show's family shares: what comes before a colon ("Monster: The Lizzie Borden Story"), else the first
 * word ("Berlin and the Lady with an Ermine"), from both its name and its original name (JellyCrowd 1.8's FamilyTerms).
 */
export function familyTerms(links: ShowLinks): string[] {
  const terms = [links.name, links.originalName]
    .filter((n): n is string => typeof n === 'string' && n.trim() !== '')
    .map((n) => {
      const colon = n.indexOf(':');
      return (colon > 0 ? n.slice(0, colon) : n.trim().split(/\s+/)[0]!).trim();
    })
    .filter((t) => t.length >= 3);
  const distinct = new Map<string, string>();
  for (const t of terms) if (!distinct.has(t.toLowerCase())) distinct.set(t.toLowerCase(), t);
  return [...distinct.values()];
}

/** A request's scope in Sonarr's numbering: its season mapped (none when the mapping does not cover it), a whole show as each mapped season, and what the other requests still cover likewise (Translate). */
export function translate(d: Dispatch, m: SeriesMapping): Dispatch[] {
  const keepScopes = d.keepScopes.flatMap((k) => sonarrSeasons(k.season, m).map((season) => ({ ...k, season })));
  return sonarrSeasons(d.season, m).map((season) => ({ ...d, season, keepScopes }));
}

function sonarrSeasons(tmdbSeason: number | null, m: SeriesMapping): number[] {
  if (tmdbSeason === null) return m.seasons.map((l) => l.sonarrSeason);
  const mapped = toSonarr(m, tmdbSeason);
  return mapped === null ? [] : [mapped];
}

/** A series in Sonarr, and whether it was added here (and may be removed again if it turns out not to fit). */
interface Located {
  series: Json;
  seriesId: number;
  addedHere: boolean;
}

/** Where a request's scope lives in Sonarr (resolveTarget). */
interface SonarrTarget {
  tvdbId: number;
  scopes: Dispatch[];
  mapped: boolean;
}

const seriesTitle = (series: Json) => (typeof series.title === 'string' ? series.title : '?');
const dayOf = (date: unknown) => {
  const day = parseDay(date);
  return day === null ? '?' : new Date(day).toISOString().slice(0, 10);
};
const tvdbIdOf = (lookup: Json | null) => {
  const id = lookup ? intOf(lookup.tvdbId) : null;
  return id !== null && id > 0 ? id : null;
};

export interface ServarrDownloadClientOptions {
  servarr: ServarrClient;
  tmdb: CachingTmdbClient;
  settings: () => Settings;
  /** The profile a title is due from its requesters' preferences (servarr/profile.ts); null: no say. */
  profiles?: (mediaType: string, tmdbId: number) => Promise<number | null>;
  /** Waited between monitor-confirm attempts (default one second; tests pass a no-op). */
  settle?: () => Promise<void>;
  /** Where Sonarr files the TMDB shows TMDB splits otherwise; absent: those are refused instead of mapped. */
  mappings?: SeriesMappingStore;
  /** Told when a show is mapped. */
  log?: (message: string) => void;
  now?: () => Date;
  /** The folder a brick puts a movie in, from Radarr's lookup (hooks.ts); null or absent: the usual one. */
  movieFolder?: (lookup: Json, settings: Settings) => string | null;
}

export class ServarrDownloadClient {
  readonly backend = 'servarr';

  constructor(private readonly o: ServarrDownloadClientOptions) {}

  private get s(): Settings {
    return this.o.settings();
  }

  /** IsConfigured (:58-62). */
  isConfigured(s: Settings): boolean {
    return radarrConfigured(s) || sonarrConfigured(s);
  }

  dispatch(d: Dispatch): Promise<void> {
    return this.ensureRequested(d);
  }

  retry(d: Dispatch): Promise<void> {
    return this.ensureRequested(d);
  }

  /** TMDB's TVDB id alone (ITmdbClient.GetTvdbIdAsync). */
  async resolveTvdbIdFromTmdb(tmdbId: number): Promise<number | null> {
    return parseTvdbId(await this.o.tmdb.tvExternalIds(tmdbId));
  }

  /**
   * Where the status and the stalled recovery read a show request in Sonarr: the series TMDB links it to, in the
   * request's season; a mapped show in its host series, its season in Sonarr's numbering (a whole show mapped onto
   * several seasons cannot be read as one: null). JellyCrowd 1.8's ServarrStatusService / ServarrStalledRecovery.
   */
  async sonarrScopeOf(r: Scope): Promise<{ tvdbId: number; season: number | null } | null> {
    const mapping = this.o.mappings?.get(r.tmdbId) ?? null;
    if (mapping) {
      const season = toSonarrScope(mapping, r.season);
      return season === null ? null : { tvdbId: mapping.tvdbId, season };
    }
    const tvdbId = await this.resolveTvdbIdFromTmdb(r.tmdbId);
    return tvdbId === null ? null : { tvdbId, season: r.season };
  }

  /**
   * Whether a request's scope has a download in Radarr's or Sonarr's queue, in any state: on its way, or done and held
   * back at import. ViewLok's own: searching it again would only grab the same release once more (JellyCrowd's retry
   * of "Monster: The Lizzie Borden Story", every 6 h for days, its pack blocked at import).
   */
  async hasQueuedDownload(r: Scope): Promise<boolean> {
    const s = this.s;
    if (r.mediaType === 'movie') {
      if (!radarrConfigured(s)) return false;
      return movieQueueRecordIds(await this.o.servarr.queue(str(s, 'RadarrUrl'), str(s, 'RadarrApiKey'), false), r.tmdbId).length > 0;
    }
    if (!sonarrConfigured(s)) return false;
    const at = await this.sonarrScopeOf(r);
    if (at === null) return false;
    const queue = await this.o.servarr.queue(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), true);
    return seriesQueueRecordIds(queue, at.tvdbId, at.season, r.episode).length > 0;
  }

  /**
   * ViewLok's own (26/10/2026, « priorité au MULTI VFF »; the original too since 25/12/2026, « toujours la VO et la VF »):
   * the request's files kept without a French track, or without the title's original language, are searched for again
   * (Radarr's MoviesSearch, Sonarr's EpisodeSearch), so that a MULTi or VFF release found since replaces them (the
   * profile scores both far above any quality). A release that promised the original and lacks it is marked failed first
   * (original-language.ts). A title whose original language is French has nothing to look for. Answers how many files
   * were searched for.
   */
  async searchLacking(r: Scope): Promise<number> {
    const s = this.s;
    if (r.mediaType === 'movie') {
      if (!radarrConfigured(s)) return 0;
      const at = { url: str(s, 'RadarrUrl'), key: str(s, 'RadarrApiKey') };
      const movie = await this.o.servarr.movieByTmdb(at.url, at.key, r.tmdbId);
      const id = idOf(movie);
      if (id === null || !movie || isFrench(movie.originalLanguage) || !isObject(movie.movieFile)) return 0;
      const file = movie.movieFile;
      if (lacksOriginal(file, movie.originalLanguage)) {
        const fileId = idOf(file) ?? -1;
        const pass = await dismissLiars(this.o.servarr, at, false, id, movie.originalLanguage, [{ fileId, episodeIds: [] }]);
        if (pass.dismissed.has(fileId)) return 1;
        if (pass.settled.has(fileId) && hasFrench(file)) return 0;
      } else if (hasFrench(file)) return 0;
      await this.o.servarr.command(at.url, at.key, { name: 'MoviesSearch', movieIds: [id] });
      return 1;
    }
    if (!sonarrConfigured(s)) return 0;
    const at = await this.sonarrScopeOf(r);
    if (at === null) return 0;
    const [url, key] = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')];
    const series = await this.o.servarr.seriesByTvdb(url, key, at.tvdbId);
    const seriesId = idOf(series);
    if (seriesId === null || !series || isFrench(series.originalLanguage)) return 0;
    const files = await this.o.servarr.episodeFiles(url, key, seriesId);
    const byId = new Map((Array.isArray(files) ? files : []).filter(isObject).map((f) => [idOf(f), f] as const));
    // The request's episodes in Sonarr's numbering: a mapped show's episode numbers differ, its season is searched whole.
    const episode = this.o.mappings?.get(r.tmdbId) ? null : r.episode;
    const listed = await this.o.servarr.episodes(url, key, seriesId);
    const episodes = (Array.isArray(listed) ? listed : []).filter((e): e is Json => isObject(e)
      && (at.season === null || intOf(e.seasonNumber) === at.season) && (episode === null || intOf(e.episodeNumber) === episode)
      && byId.has(intOf(e.episodeFileId)));
    const fileOf = (e: Json) => byId.get(intOf(e.episodeFileId))!;
    const pass = await dismissLiars(this.o.servarr, { url, key }, true, seriesId, series.originalLanguage, liarsAmong(episodes, fileOf, series.originalLanguage));
    const lacking = episodes.filter((e) => !hasFrench(fileOf(e)) || (lacksOriginal(fileOf(e), series.originalLanguage) && !pass.settled.has(intOf(e.episodeFileId)!)));
    // Those of a release just marked failed: Sonarr searches for them by itself.
    const ids = lacking.filter((e) => !pass.dismissed.has(intOf(e.episodeFileId)!)).map((e) => idOf(e)).filter((x): x is number => x !== null);
    if (ids.length > 0) await this.o.servarr.command(url, key, { name: 'EpisodeSearch', episodeIds: ids });
    return lacking.length;
  }

  /**
   * ResolveTvdbIdAsync (:396-412, JellyCrowd 1.8): the TVDB series TMDB links the show to, else Sonarr's own link
   * to its TMDB id (Monster: The Lizzie Borden Story has neither a TVDB nor an IMDb id). A series found this way is
   * still checked season by season before anything is monitored (misalignment).
   */
  async resolveTvdbId(s: Settings, tmdbId: number): Promise<number | null> {
    const declared = await this.resolveDeclaredTvdbId(s, tmdbId);
    if (declared !== null) return declared;
    return tvdbIdOf(await this.o.servarr.lookupSeriesByTmdb(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), tmdbId));
  }

  /** ResolveDeclaredTvdbIdAsync: TMDB's TVDB id, else the series its IMDb id leads Sonarr to (lesson 8). */
  async resolveDeclaredTvdbId(s: Settings, tmdbId: number): Promise<number | null> {
    const tvdb = await this.resolveTvdbIdFromTmdb(tmdbId);
    if (tvdb !== null) return tvdb;
    const details = parseDetails(await this.o.tmdb.details('tv', tmdbId, 'en-US'), 'tv');
    if (!details?.ImdbId) return null;
    return tvdbIdOf(await this.o.servarr.lookupSeriesByImdb(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), details.ImdbId));
  }

  // ResolveProfileAsync (:230-246): null when nobody has a say or the lookup failed.
  private async profile(mediaType: string, tmdbId: number): Promise<number | null> {
    if (!this.o.profiles) return null;
    try {
      const p = await this.o.profiles(mediaType, tmdbId);
      return p !== null && p > 0 ? p : null;
    } catch {
      return null;
    }
  }

  /**
   * EnsureRequestedAsync (:124-225): a title already in Radarr/Sonarr is searched again, never
   * re-added - re-adding answers 400 and left the dispatch looping on "Blocked" (lesson 1).
   */
  private async ensureRequested(d: Dispatch): Promise<void> {
    const s = this.s;
    const { servarr } = this.o;
    if (d.mediaType === 'movie') {
      if (!radarrConfigured(s)) throw new Error('Radarr is not configured (URL, API key, root folder and quality profile are required).');
      const [url, key] = [str(s, 'RadarrUrl'), str(s, 'RadarrApiKey')];
      const profile = await this.profile('movie', d.tmdbId);
      const movie = await servarr.movieByTmdb(url, key, d.tmdbId);
      const movieId = idOf(movie);
      if (movieId !== null) {
        // A requester with another preference may have changed the profile it is due (lesson 12).
        // Searched from its cinema release since 21/12/2026: a movie added before is moved over when asked again.
        const changed = switchProfile(movie!, profile);
        if (searchFromCinema(movie!) || changed) await servarr.updateMovie(url, key, movieId, movie!);
        await this.moveForChild(s, 'Radarr', movie!, movieId, d);
        await this.searchMovie(s, movieId);
        return;
      }
      const lookup = await servarr.lookupMovie(url, key, d.tmdbId);
      if (!lookup) throw new Error(`Radarr could not find TMDB movie ${d.tmdbId}.`);
      const body = buildMovieAdd(lookup, profile ?? (s.RadarrQualityProfileId as number), rootFolderFor(s, 'Radarr', d.forChild === true, this.o.movieFolder?.(lookup, s) ?? null));
      try {
        await servarr.addMovie(url, key, body);
      } catch (err) {
        // A concurrent add (400 "already exists"): read it again, then search it (:154-170, lesson 2).
        if (!(err instanceof ServarrError && err.isHttpRequestException)) throw err;
        const added = idOf(await servarr.movieByTmdb(url, key, d.tmdbId));
        if (added === null) throw err;
        await this.searchMovie(s, added);
      }
      return;
    }
    if (d.mediaType === 'tv') {
      if (!sonarrConfigured(s)) throw new Error('Sonarr is not configured (URL, API key, root folder and quality profile are required).');
      await this.ensureShowRequested(s, d);
      return;
    }
    throw new Error(`Unsupported media type '${d.mediaType}'.`);
  }

  // ---------- shows (JellyCrowd 1.8's EnsureShowRequestedAsync and what it calls) ----------

  /**
   * A show TMDB and TVDB split alike takes the usual path, through the TVDB series TMDB links it to. One they split
   * otherwise is mapped onto the Sonarr series and season holding the same episodes, and the mapping kept. Without a
   * mapping store, such a show is refused with what to do instead.
   */
  private async ensureShowRequested(s: Settings, d: Dispatch): Promise<void> {
    const profile = await this.profile('tv', d.tmdbId);
    const mappings = this.o.mappings;

    // 1. A show already mapped onto where Sonarr files it.
    const known = mappings?.get(d.tmdbId) ?? null;
    if (mappings && known) {
      const requested = await this.requestedEpisodes(d);
      if ([...requested.keys()].every((n) => toSonarr(known, n) !== null)) {
        const at = await this.locate(s, d, known.tvdbId, requested, profile, false);
        if (at) {
          if (holds(known.seasons, requested, await this.sonarrEpisodes(s, at.seriesId))) {
            await this.requestMapped(s, d, known, at, profile);
            return;
          }
          if (at.addedHere) await this.o.servarr.deleteSeries(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), at.seriesId, false);
        }
      }
      // A season not mapped yet, or a series TVDB has reorganised since: that series is looked at again first.
      if ((await this.tryCandidate(s, d, known.tvdbId, requested, profile, false, known)) === null) return;
      mappings.remove(d.tmdbId);
    }

    // 2. The TVDB series TMDB itself links to (or its IMDb id does). Without a mapping store, Sonarr's own link to the
    // TMDB id counts too, and a series whose seasons do not line up is refused.
    let why: string | null = null;
    const declared = mappings ? await this.resolveDeclaredTvdbId(s, d.tmdbId) : await this.resolveTvdbId(s, d.tmdbId);
    if (declared !== null) {
      why = await this.requestDeclared(s, d, declared, profile);
      if (why === null) return;
    }
    if (!mappings) throw new Error(why ?? noTvdbMessage(d));

    // 3. Another series holding it: Sonarr's own link to the TMDB id, then the shows TMDB lists as its family.
    const requested = await this.requestedEpisodes(d);
    for (const candidate of await this.candidates(s, d)) {
      if (candidate === declared) continue;
      const reason = await this.tryCandidate(s, d, candidate, requested, profile, true, null);
      if (reason === null) return;
      if (reason) why ??= reason;
    }
    throw new Error(why ?? noTvdbMessage(d));
  }

  /** The usual path. Null once requested, else why it could not be (with a mapping store, after trying to map the show onto that series). */
  private async requestDeclared(s: Settings, d: Dispatch, tvdbId: number, profile: number | null): Promise<string | null> {
    const { servarr } = this.o;
    const [url, key] = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')];
    const series = await servarr.seriesByTvdb(url, key, tvdbId);
    const seriesId = idOf(series);
    if (series && seriesId !== null) {
      // TMDB's seasons must be Sonarr's seasons, or the wrong one would be downloaded.
      const misaligned = await this.misalignment(s, d, series, seriesId);
      if (misaligned !== null) {
        if (!this.o.mappings) return misaligned;
        const requested = await this.requestedEpisodes(d);
        return (await this.mapOnto(s, d, { series, seriesId, addedHere: false }, tvdbId, requested, profile, null)) === null ? null : misaligned;
      }
      // One profile per show in Sonarr.
      if (switchProfile(series, profile)) await servarr.updateSeries(url, key, seriesId, series);
      if (await this.moveForChild(s, 'Sonarr', series, seriesId, d)) {
        // The editor rewrote the show: monitor from its new state.
        const moved = await servarr.seriesByTvdb(url, key, tvdbId);
        await this.searchSeries(s, moved ?? series, seriesId, d);
        return null;
      }
      await this.searchSeries(s, series, seriesId, d);
      return null;
    }
    const lookup = await servarr.lookupSeries(url, key, tvdbId);
    if (!lookup) throw new Error(`Sonarr could not find TVDB series ${tvdbId}.`);
    // Before adding anything: a TVDB series that started long before (or after) the TMDB show is not that show.
    const apart = await this.startMismatch(d, lookup);
    if (apart !== null) {
      if (!this.o.mappings) return apart;
      const requested = await this.requestedEpisodes(d);
      return (await this.tryCandidate(s, d, tvdbId, requested, profile, false, null)) === null ? null : apart;
    }
    const body = buildSeriesAdd(lookup, profile ?? (s.SonarrQualityProfileId as number), s.SonarrLanguageProfileId as number, rootFolderFor(s, 'Sonarr', d.forChild === true), d.season);
    let addedHere = true;
    try {
      await servarr.addSeries(url, key, body);
    } catch (err) {
      // A concurrent add (two seasons grabbed at once): fine, the fetch below decides (:202-207, lesson 2).
      if (!(err instanceof ServarrError && err.isHttpRequestException)) throw err;
      addedHere = false;
    }
    const added = await servarr.seriesByTvdb(url, key, tvdbId);
    const addedId = idOf(added);
    if (!added || addedId === null) throw new Error(`Sonarr did not accept the series for TVDB ${tvdbId}.`);
    // Added by someone else meanwhile: not ours to change unless its seasons are the request's.
    if (!addedHere) {
      const theirs = await this.misalignment(s, d, added, addedId);
      if (theirs !== null) throw new Error(theirs);
    }
    await this.confirmMonitorThenSearch(s, added, addedId, tvdbId, d, addedHere, true);
    return null;
  }

  /**
   * TryCandidateAsync: a TVDB series as the one holding the request, in Sonarr already or added inert, then mapped by
   * air dates. Null once requested, '' when the series was not even looked at, else why its seasons did not match (a
   * series added for the check goes again).
   */
  private async tryCandidate(s: Settings, d: Dispatch, tvdbId: number, requested: AiredSeasons, profile: number | null, prefilter: boolean, merge: SeriesMapping | null): Promise<string | null> {
    const at = await this.locate(s, d, tvdbId, requested, profile, prefilter);
    if (!at) return '';
    const reason = await this.mapOnto(s, d, at, tvdbId, requested, profile, merge);
    if (reason !== null && at.addedHere) await this.o.servarr.deleteSeries(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), at.seriesId, false);
    return reason;
  }

  /** MapOntoAsync: maps the request onto a series by its episodes' air dates, keeps the mapping and requests it; null once requested, else why not. */
  private async mapOnto(s: Settings, d: Dispatch, at: Located, tvdbId: number, requested: AiredSeasons, profile: number | null, merge: SeriesMapping | null): Promise<string | null> {
    const map = mapSeasons(requested, await this.sonarrEpisodes(s, at.seriesId));
    if (!map || !this.o.mappings) {
      return (await this.misalignment(s, d, at.series, at.seriesId))
        ?? `The episodes of "${titleOf(d)}" on TMDB do not air on the same days as a season of "${seriesTitle(at.series)}" on TVDB, which Sonarr follows: add them in Sonarr by hand.`;
    }
    const seasons: SeasonLink[] = [...map.entries()].sort(([a], [b]) => a - b).map(([tmdbSeason, sonarrSeason]) => ({ tmdbSeason, sonarrSeason }));
    // Seasons mapped earlier onto the same series stay, unless this match now puts another one there.
    if (merge && merge.tvdbId === tvdbId) {
      const taken = new Set(map.values());
      seasons.push(...merge.seasons.filter((l) => !map.has(l.tmdbSeason) && !taken.has(l.sonarrSeason)));
    }
    const mapping: SeriesMapping = { tmdbId: d.tmdbId, tvdbId, tvdbTitle: seriesTitle(at.series), seasons, createdAt: (this.o.now?.() ?? new Date()).toISOString() };
    this.o.mappings.set(mapping);
    this.o.log?.(`Mapped TMDB show ${d.tmdbId} ("${titleOf(d)}") onto TVDB series ${tvdbId} ("${mapping.tvdbTitle}"): TMDB season(s) ${seasons.map((l) => `${l.tmdbSeason} → ${l.sonarrSeason}`).join(', ')}.`);
    await this.requestMapped(s, d, mapping, at, profile);
    return null;
  }

  /** RequestMappedAsync: monitors and searches a mapped request, in Sonarr's numbering (each mapped season of a whole show in turn). */
  private async requestMapped(s: Settings, d: Dispatch, mapping: SeriesMapping, at: Located, profile: number | null): Promise<void> {
    const [url, key] = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')];
    let series = at.series;
    if (switchProfile(series, profile)) await this.o.servarr.updateSeries(url, key, at.seriesId, series);
    // A series added for this request is already in the right folder (locate).
    if (!at.addedHere) await this.moveForChild(s, 'Sonarr', series, at.seriesId, d);
    for (const scope of translate(d, mapping)) {
      // Each season's monitoring is written over the series as Sonarr now has it.
      series = (await this.o.servarr.seriesByTvdb(url, key, mapping.tvdbId)) ?? series;
      if (at.addedHere) await this.confirmMonitorThenSearch(s, series, at.seriesId, mapping.tvdbId, scope, true, false);
      else await this.searchSeries(s, series, at.seriesId, scope);
    }
  }

  /**
   * LocateAsync: a series in Sonarr, found there or added inert (nothing monitored) and waited for until Sonarr has
   * listed its episodes. Null when Sonarr does not know it, or - with the prefilter - when its run cannot hold the
   * requested episodes (no point adding it to compare).
   */
  private async locate(s: Settings, d: Dispatch, tvdbId: number, requested: AiredSeasons, profile: number | null, prefilter: boolean): Promise<Located | null> {
    const { servarr } = this.o;
    const [url, key] = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')];
    const series = await servarr.seriesByTvdb(url, key, tvdbId);
    const seriesId = idOf(series);
    if (series && seriesId !== null) return { series, seriesId, addedHere: false };
    const lookup = await servarr.lookupSeries(url, key, tvdbId);
    if (!lookup || (prefilter && !withinRun(requested, lookup.firstAired, lookup.lastAired))) return null;
    const body = buildInertSeriesAdd(lookup, profile ?? (s.SonarrQualityProfileId as number), s.SonarrLanguageProfileId as number, rootFolderFor(s, 'Sonarr', d.forChild === true));
    let addedHere = true;
    try {
      await servarr.addSeries(url, key, body);
    } catch (err) {
      if (!(err instanceof ServarrError && err.isHttpRequestException)) throw err;
      addedHere = false; // added meanwhile by someone else: it is not ours to remove.
    }
    let current = await servarr.seriesByTvdb(url, key, tvdbId);
    const addedId = idOf(current);
    if (!current || addedId === null) return null;
    for (let attempt = 0; attempt < MONITOR_CONFIRM_ATTEMPTS && !isPostAddComplete(current); attempt++) {
      await this.settle();
      current = (await servarr.seriesByTvdb(url, key, tvdbId)) ?? current;
    }
    return { series: current, seriesId: addedId, addedHere };
  }

  /** RequestedEpisodesAsync: TMDB's dated episodes for the request - its season, or every season of a whole show TMDB has dated. */
  private async requestedEpisodes(d: Dispatch): Promise<AiredSeasons> {
    const result: AiredSeasons = new Map();
    const seasons = await this.tmdbSeasons(d);
    if (seasons === null) return result;
    for (const season of seasons) {
      try {
        const dated = parseEpisodes(await this.o.tmdb.seasonEpisodes(d.tmdbId, season, TMDB_EPISODE_LANGUAGE)).flatMap((e) => {
          const day = parseDay(e.AirDate);
          return day === null ? [] : [{ number: e.EpisodeNumber, day }];
        });
        if (dated.length > 0 || d.season !== null) result.set(season, dated);
      } catch {
        // This season stays out of the comparison.
      }
    }
    return result;
  }

  // The TMDB seasons a request covers: its own, or every real season of the show; null when TMDB cannot tell.
  private async tmdbSeasons(d: Dispatch): Promise<number[] | null> {
    if (d.season !== null) return [d.season];
    try {
      return parseSeasons(await this.o.tmdb.show(d.tmdbId, TMDB_EPISODE_LANGUAGE)).map((x) => x.SeasonNumber).filter((n) => n > 0);
    } catch {
      return null;
    }
  }

  private async sonarrEpisodes(s: Settings, seriesId: number): Promise<AiredSeasons> {
    return parseAiredSeasons(await this.o.servarr.episodes(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), seriesId));
  }

  /**
   * CandidatesAsync: TVDB series that may hold a show TMDB links to none - Sonarr's own link to its TMDB id, then the
   * shows TMDB lists under the same name with a creator in common (a spin-off season listed as a show of its own,
   * like "Berlin and the Lady with an Ermine" next to "Berlin"). Each is still matched by air dates.
   */
  private async candidates(s: Settings, d: Dispatch): Promise<number[]> {
    const found: number[] = [];
    try {
      const linked = tvdbIdOf(await this.o.servarr.lookupSeriesByTmdb(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), d.tmdbId));
      if (linked !== null) found.push(linked);
    } catch (err) {
      // Sonarr's metadata unreachable: the TMDB family below may still tell.
      if (!(err instanceof ServarrError && err.isHttpRequestException)) throw err;
    }
    try {
      const links = parseShowLinks(await this.o.tmdb.showLinks(d.tmdbId));
      if (links.creatorIds.length > 0) {
        for (const term of familyTerms(links)) {
          const hits = parseResults(await this.o.tmdb.searchShows(term), 'tv').filter((h) => h.TmdbId !== d.tmdbId).slice(0, FAMILY_SEARCH_DEPTH);
          for (const hit of hits) {
            const other = parseShowLinks(await this.o.tmdb.showLinks(hit.TmdbId));
            if (other.tvdbId !== null && other.creatorIds.some((c) => links.creatorIds.includes(c))) found.push(other.tvdbId);
          }
        }
      }
    } catch {
      // TMDB unreachable: no family to look at.
    }
    return [...new Set(found)];
  }

  /**
   * MisalignmentAsync: why the request's seasons are not this Sonarr series' seasons, or null when they are (or
   * nothing tells) - each TMDB season's air dates against Sonarr's; a whole show checks every season TMDB lists.
   */
  private async misalignment(s: Settings, d: Dispatch, series: Json, seriesId: number): Promise<string | null> {
    const seasons = await this.tmdbSeasons(d);
    if (seasons === null) return null; // TMDB unreachable: the numbering is trusted.
    // TMDB's air dates first: with none to compare (seasons not dated yet), Sonarr need not be asked.
    const tmdbDays = new Map<number, number[]>();
    for (const season of seasons) {
      try {
        const days = parseEpisodes(await this.o.tmdb.seasonEpisodes(d.tmdbId, season, TMDB_EPISODE_LANGUAGE)).flatMap((e) => parseDay(e.AirDate) ?? []);
        if (days.length > 0) tmdbDays.set(season, days);
      } catch {
        // This season stays unchecked.
      }
    }
    if (tmdbDays.size === 0) return null;
    const sonarr = await this.sonarrEpisodes(s, seriesId);
    let shape: boolean | null = null;
    for (const [season, days] of tmdbDays) {
      const { verdict, elsewhere } = checkSeason(season, days, sonarr);
      if (verdict !== 'mismatch') continue;
      // Other days, but the same seasons of as many episodes on both sides: the same show, aired elsewhere first.
      if (elsewhere === null && seasonStartsNear(days, sonarr.get(season)) && (shape ??= await this.sameShapeAs(d, sonarr))) continue;
      return elsewhere !== null
        ? `TMDB season ${season} of "${titleOf(d)}" is season ${elsewhere} of "${seriesTitle(series)}" on TVDB, which Sonarr follows, and their episodes could not be matched: add that season in Sonarr by hand.`
        : `TMDB season ${season} of "${titleOf(d)}" is not season ${season} of "${seriesTitle(series)}" on TVDB, which Sonarr follows (other air dates): add it in Sonarr by hand.`;
    }
    return null;
  }

  /** Whether TMDB's seasons are Sonarr's, each with as many episodes (season-alignment.ts, sameShape); false when TMDB cannot tell. */
  private async sameShapeAs(d: Dispatch, sonarr: AiredSeasons): Promise<boolean> {
    try {
      const tmdb = new Map(parseSeasons(await this.o.tmdb.show(d.tmdbId, TMDB_EPISODE_LANGUAGE)).map((x) => [x.SeasonNumber, x.EpisodeCount ?? 0] as const));
      return sameShape(tmdb, new Map([...sonarr].map(([season, episodes]) => [season, episodes.length] as const)));
    } catch {
      return false;
    }
  }

  /** StartMismatchAsync: why a TVDB series about to be added is not the TMDB show (season-alignment.ts, startTogether), or null. */
  private async startMismatch(d: Dispatch, lookup: Json): Promise<string | null> {
    let tmdbStart: string | null;
    try {
      tmdbStart = parseDetails(await this.o.tmdb.details('tv', d.tmdbId, TMDB_EPISODE_LANGUAGE), 'tv')?.ReleaseDate ?? null;
    } catch {
      return null;
    }
    if (startTogether(tmdbStart, lookup.firstAired)) return null;
    return `"${titleOf(d)}" on TMDB (first aired ${dayOf(tmdbStart)}) does not start with "${seriesTitle(lookup)}" on TVDB, which Sonarr follows (first aired ${dayOf(lookup.firstAired)}): it is likely a season of it there. Add it in Sonarr by hand.`;
  }

  /** ResolveTargetAsync: the TVDB series of a request's scope, in Sonarr's numbering (one scope per Sonarr season for a whole mapped show); null when out of Sonarr's reach. */
  private async resolveTarget(s: Settings, d: Dispatch): Promise<SonarrTarget | null> {
    const mapping = this.o.mappings?.get(d.tmdbId);
    if (mapping) return { tvdbId: mapping.tvdbId, scopes: translate(d, mapping), mapped: true };
    const tvdbId = await this.resolveTvdbId(s, d.tmdbId);
    return tvdbId === null ? null : { tvdbId, scopes: [d], mapped: false };
  }

  private settle(): Promise<void> {
    return (this.o.settle ?? (() => new Promise<void>((r) => setTimeout(r, SETTLE_DELAY_MS))))();
  }

  /**
   * Where a title wanted for a child stands, for the changeover's one-off tidy-up (cli/kids-folders.ts): absent
   * from Radarr/Sonarr, in the Enfants folder already, or elsewhere - moved there with `apply`. Nothing is searched
   * nor monitored differently. 'off': no Enfants folder set for that kind of title, or its backend not configured.
   */
  async placeForChild(mediaType: string, tmdbId: number, apply: boolean): Promise<'off' | 'absent' | 'in-place' | 'to-move' | 'moved'> {
    const s = this.s;
    const app = mediaType === 'movie' ? 'Radarr' : 'Sonarr';
    const configured = app === 'Radarr' ? radarrConfigured(s) : sonarrConfigured(s);
    if (!configured || !str(s, `${app}ChildRootFolderPath`).trim()) return 'off';
    const [url, key] = [str(s, `${app}Url`), str(s, `${app}ApiKey`)];
    let item: Json | null;
    if (app === 'Radarr') item = await this.o.servarr.movieByTmdb(url, key, tmdbId);
    else {
      const tvdbId = this.o.mappings?.get(tmdbId)?.tvdbId ?? (await this.resolveTvdbId(s, tmdbId));
      item = tvdbId === null ? null : await this.o.servarr.seriesByTvdb(url, key, tvdbId);
    }
    const id = item ? idOf(item) : null;
    if (!item || id === null) return 'absent';
    if (storedUnder(item, str(s, `${app}ChildRootFolderPath`).trim())) return 'in-place';
    if (!apply) return 'to-move';
    await this.moveForChild(s, app, item, id, { mediaType, tmdbId, season: null, episode: null, keepScopes: [], forChild: true });
    return 'moved';
  }

  /**
   * A title wanted for a child but stored outside the Enfants folder: moved there, files included (Radarr's
   * or Sonarr's editor). True when it was moved.
   */
  private async moveForChild(s: Settings, app: 'Radarr' | 'Sonarr', item: Json, id: number, d: Dispatch): Promise<boolean> {
    const child = str(s, `${app}ChildRootFolderPath`).trim();
    if (d.forChild !== true || !child || storedUnder(item, child)) return false;
    const [url, key] = [str(s, `${app}Url`), str(s, `${app}ApiKey`)];
    if (app === 'Radarr') await this.o.servarr.moveMovies(url, key, [id], child);
    else await this.o.servarr.moveSeries(url, key, [id], child);
    return true;
  }

  // SearchMovieAsync (:262-266).
  private searchMovie(s: Settings, movieId: number) {
    return this.o.servarr.command(str(s, 'RadarrUrl'), str(s, 'RadarrApiKey'), { name: 'MoviesSearch', movieIds: [movieId] });
  }

  // SearchSeriesAsync (:270-274): a series already there has no post-add to race: once is enough.
  private async searchSeries(s: Settings, series: Json, seriesId: number, d: Dispatch): Promise<void> {
    const episodes = await this.applyMonitoring(s, series, seriesId, d);
    await this.searchScope(s, seriesId, d, episodes);
  }

  /**
   * ConfirmMonitorThenSearchSeriesAsync (:282-307): right after an inert add, Sonarr unmonitors
   * everything a moment later; apply, wait, re-read, until its post-add is done (no addOptions
   * left) and the monitoring held, ten times at most, then search (lesson 3). With `checkSeasons`,
   * once Sonarr has listed the episodes their air dates are checked against TMDB's before any
   * search (JellyCrowd 1.8): on a mismatch, a series added for this request alone goes again.
   */
  private async confirmMonitorThenSearch(s: Settings, series: Json, seriesId: number, tvdbId: number, d: Dispatch, addedHere: boolean, checkSeasons: boolean): Promise<void> {
    let current = series;
    let episodes: unknown = null;
    for (let attempt = 0; attempt < MONITOR_CONFIRM_ATTEMPTS; attempt++) {
      episodes = await this.applyMonitoring(s, current, seriesId, d);
      await this.settle();
      const refreshed = await this.o.servarr.seriesByTvdb(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), tvdbId);
      if (!refreshed) break;
      current = refreshed;
      if (isPostAddComplete(current) && (await this.monitoringInPlace(s, current, seriesId, d))) break;
    }
    if (checkSeasons) {
      const misaligned = await this.misalignment(s, d, current, seriesId);
      if (misaligned !== null) {
        if (addedHere) await this.o.servarr.deleteSeries(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), seriesId, false);
        throw new Error(misaligned);
      }
    }
    await this.searchScope(s, seriesId, d, episodes);
  }

  /**
   * ApplyMonitoringAsync (:316-344): never wider than the request. An episode turns the series
   * flag on only, never its season's (lesson 5); a season or series turns its seasons on; a
   * whole series also follows new seasons. Then the scope's episodes are monitored one by one
   * (lesson 6). Resolves with the episode list as read.
   */
  private async applyMonitoring(s: Settings, series: Json, seriesId: number, d: Dispatch): Promise<unknown> {
    const [url, key] = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')];
    let changed = isEpisodeScope(d) ? ensureSeriesMonitored(series) : ensureSeasonsMonitored(series, d.season);
    if (d.season === null && setFollowsNewSeasons(series, true)) changed = true;
    if (changed) await this.o.servarr.updateSeries(url, key, seriesId, series);
    const episodes = await this.o.servarr.episodes(url, key, seriesId);
    if (episodes !== null) {
      const ids = episodeIdsToMonitor(episodes, d.season, d.episode);
      if (ids.length > 0) await this.o.servarr.setEpisodesMonitored(url, key, ids, true);
    }
    return episodes;
  }

  // IsMonitoringInPlaceAsync (:348-363).
  private async monitoringInPlace(s: Settings, series: Json, seriesId: number, d: Dispatch): Promise<boolean> {
    if (!isEpisodeScope(d)) return areSeasonsMonitored(series, d.season);
    if (series.monitored !== true) return false;
    const episodes = await this.o.servarr.episodes(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), seriesId);
    const listed = episodes === null ? null : findEpisode(episodes, d.season!, d.episode!);
    return !(listed !== null && !listed.monitored);
  }

  /**
   * SearchScopeAsync (:368-389): EpisodeSearch for one episode (not searched while Sonarr does
   * not list it, lesson 7), SeasonSearch for a season - packs only, no episode fallback
   * (1-demandes §7.3) - SeriesSearch for a series.
   */
  private async searchScope(s: Settings, seriesId: number, d: Dispatch, episodes: unknown): Promise<void> {
    let command: Json;
    if (isEpisodeScope(d)) {
      const listed = episodes === null ? null : findEpisode(episodes, d.season!, d.episode!);
      if (!listed) return;
      command = { name: 'EpisodeSearch', episodeIds: [listed.id] };
    } else {
      command = d.season !== null ? { name: 'SeasonSearch', seriesId, seasonNumber: d.season } : { name: 'SeriesSearch', seriesId };
    }
    await this.o.servarr.command(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), command);
  }

  /** RescanAsync (:79-118). */
  async rescan(d: Dispatch): Promise<void> {
    const s = this.s;
    if (d.mediaType === 'movie') {
      if (!radarrConfigured(s)) return;
      const id = idOf(await this.o.servarr.movieByTmdb(str(s, 'RadarrUrl'), str(s, 'RadarrApiKey'), d.tmdbId));
      if (id !== null) await this.o.servarr.command(str(s, 'RadarrUrl'), str(s, 'RadarrApiKey'), { name: 'RescanMovie', movieId: id });
    } else if (d.mediaType === 'tv') {
      if (!sonarrConfigured(s)) return;
      const target = await this.resolveTarget(s, d);
      if (target === null) return;
      const id = idOf(await this.o.servarr.seriesByTvdb(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), target.tvdbId));
      if (id !== null) await this.o.servarr.command(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), { name: 'RescanSeries', seriesId: id });
    }
  }

  /**
   * CancelAsync (:427-445): a movie leaves Radarr unless another active request wants it (and may
   * then delete its files: deleteFiles=true, 1-demandes §20 C 20); a show stays in Sonarr, files
   * and all, released of what nobody else wants.
   */
  async cancel(d: Dispatch): Promise<void> {
    const s = this.s;
    if (d.mediaType === 'movie') {
      if (radarrConfigured(s) && d.keepScopes.length === 0) await this.removeMovie(s, d.tmdbId);
      return;
    }
    if (d.mediaType === 'tv' && sonarrConfigured(s)) await this.release(s, d, false);
  }

  /**
   * PurgeAsync (:448-529): never throws, false on failure. A movie leaves Radarr with its files;
   * a show is purged scope by scope in Sonarr's numbering (purgeScope). Seasons that are not
   * TMDB's own there (another show's, a season added by hand) were never sent for this request.
   */
  async purge(d: Dispatch): Promise<boolean> {
    const s = this.s;
    try {
      if (d.mediaType === 'movie') {
        if (radarrConfigured(s)) await this.removeMovie(s, d.tmdbId, !d.keepFiles);
        return true;
      }
      if (d.mediaType !== 'tv' || !sonarrConfigured(s)) return true;
      const located = await this.locateTarget(s, d);
      if (!located) return true;
      for (const scope of located.target.scopes) await this.purgeScope(s, located.target.tvdbId, located.series, located.seriesId, scope);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * PurgeScopeAsync: one scope out of the series. Partly wanted by another request, or one episode: released (its
   * season goes off when nothing holds it); else the season off and its files deleted, or the whole (unmapped)
   * series deleted with its files - after removing the scope's downloads from the queue.
   */
  private async purgeScope(s: Settings, tvdbId: number, series: Json, seriesId: number, d: Dispatch): Promise<void> {
    if (isEpisodeScope(d) || d.keepScopes.some((k) => overlapsScope(d, k))) {
      await this.releaseScope(s, tvdbId, series, seriesId, d, true);
      return;
    }
    const [url, key] = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')];
    await this.removeSeriesQueue(s, tvdbId, d.season, d.episode);
    if (d.season !== null) {
      const { fileIds } = selectEpisodes(await this.o.servarr.episodes(url, key, seriesId), d.season, null);
      if (unmonitorSeason(series, d.season)) await this.o.servarr.updateSeries(url, key, seriesId, series);
      for (const fileId of fileIds) await this.o.servarr.deleteEpisodeFile(url, key, fileId);
      return;
    }
    await this.o.servarr.deleteSeries(url, key, seriesId, !d.keepFiles);
  }

  // The request's series in Sonarr, unless it is not there or its seasons are not the request's (an unmapped show
  // whose air dates differ): then nothing of it was sent from here.
  private async locateTarget(s: Settings, d: Dispatch): Promise<{ target: SonarrTarget; series: Json; seriesId: number } | null> {
    const target = await this.resolveTarget(s, d);
    if (!target) return null;
    const series = await this.o.servarr.seriesByTvdb(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), target.tvdbId);
    const seriesId = idOf(series);
    if (!series || seriesId === null) return null;
    if (!target.mapped && (await this.misalignment(s, d, series, seriesId)) !== null) return null;
    return { target, series, seriesId };
  }

  /**
   * ReleaseAsync (:535-604): withdraws a scope without touching what the title's other requests
   * want (SonarrReleasePlan), files removed on deletion only.
   */
  private async release(s: Settings, d: Dispatch, deleteFiles: boolean): Promise<void> {
    const located = await this.locateTarget(s, d);
    if (!located) return;
    for (const scope of located.target.scopes) await this.releaseScope(s, located.target.tvdbId, located.series, located.seriesId, scope, deleteFiles);
  }

  // ReleaseScopeAsync: one scope, in Sonarr's numbering.
  private async releaseScope(s: Settings, tvdbId: number, series: Json, seriesId: number, d: Dispatch, deleteFiles: boolean): Promise<void> {
    const [url, key] = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')];
    const episodesJson = await this.o.servarr.episodes(url, key, seriesId);
    const plan = buildReleasePlan(d.season, d.episode, d.keepScopes, monitoredSeasons(series), episodesJson === null ? [] : parseSonarrEpisodes(episodesJson));
    let changed = false;
    for (const season of plan.seasonsToTurnOff) changed = unmonitorSeason(series, season) || changed;
    if (plan.stopFollowingNewSeasons) changed = setFollowsNewSeasons(series, false) || changed;
    if (changed) await this.o.servarr.updateSeries(url, key, seriesId, series);
    if (plan.episodesToRemonitor.length > 0) await this.o.servarr.setEpisodesMonitored(url, key, plan.episodesToRemonitor, true);
    if (plan.episodesToUnmonitor.length > 0) await this.o.servarr.setEpisodesMonitored(url, key, plan.episodesToUnmonitor, false);
    if (plan.released.size > 0) {
      try {
        const queue = await this.o.servarr.queue(url, key, true);
        for (const id of seriesDownloadsOf(queue, tvdbId, plan.released)) await this.o.servarr.deleteQueueItem(url, key, id, true, false);
      } catch {
        // Best-effort: the monitoring above already stops new grabs.
      }
    }
    if (deleteFiles) for (const fileId of plan.filesToDelete) await this.o.servarr.deleteEpisodeFile(url, key, fileId);
  }

  /** RemoveMovieAsync (:606-630): the queue first - deleting the movie alone leaves the grab running (lesson 9). */
  private async removeMovie(s: Settings, tmdbId: number, deleteFiles = true): Promise<void> {
    const [url, key] = [str(s, 'RadarrUrl'), str(s, 'RadarrApiKey')];
    try {
      const queue = await this.o.servarr.queue(url, key, false);
      for (const id of movieQueueRecordIds(queue, tmdbId)) await this.o.servarr.deleteQueueItem(url, key, id, true, false);
    } catch {
      // Best-effort: the movie is deleted below anyway.
    }
    const id = idOf(await this.o.servarr.movieByTmdb(url, key, tmdbId));
    if (id !== null) await this.o.servarr.deleteMovie(url, key, id, deleteFiles);
  }

  // RemoveSeriesQueueAsync (:634-650): only the downloads entirely within the scope (lesson 10).
  private async removeSeriesQueue(s: Settings, tvdbId: number, season: number | null, episode: number | null): Promise<void> {
    const [url, key] = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')];
    try {
      const queue = await this.o.servarr.queue(url, key, true);
      for (const id of seriesDownloadsWithin(queue, tvdbId, season, episode)) await this.o.servarr.deleteQueueItem(url, key, id, true, false);
    } catch {
      // Best-effort.
    }
  }

  /** TestAsync (:653-674). */
  async test(): Promise<void> {
    const s = this.s;
    let tested = false;
    if (radarrConfigured(s)) {
      await this.o.servarr.test(str(s, 'RadarrUrl'), str(s, 'RadarrApiKey'));
      tested = true;
    }
    if (sonarrConfigured(s)) {
      await this.o.servarr.test(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'));
      tested = true;
    }
    if (!tested) throw new Error('Configure Radarr and/or Sonarr (URL, API key, root folder and quality profile).');
  }
}

const isEpisodeScope = (d: Dispatch) => d.season !== null && d.episode !== null;

const titleOf = (d: Dispatch) => d.title ?? `TMDB ${d.tmdbId}`;

const noTvdbMessage = (d: Dispatch) =>
  `No TVDB series found for TMDB show ${d.tmdbId} ("${titleOf(d)}"): neither TMDB nor Sonarr links them (TVDB, IMDb or TMDB id), and no series of its family on TMDB airs the same episodes. Add it in Sonarr by hand.`;

// MediaScope.Overlaps of the dispatch's scope and a kept one.
const overlapsScope = (d: Dispatch, k: Scope) => {
  if (d.season === null || k.season === null) return true;
  if (d.season !== k.season) return false;
  return d.episode === null || k.episode === null || d.episode === k.episode;
};
