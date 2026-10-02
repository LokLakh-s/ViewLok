// Radarr and Sonarr (step 3): the payloads and plans of servarr/parse.ts, and the download client's
// flows against an in-memory Radarr/Sonarr - each rule from JellyCrowd 1.6.0.0 with its lesson
// number (docs/sortie-jellycrowd/1-demandes-telechargement.md §18). The real calls are checked
// against throwaway instances by e2e/requests_e2e.py.
//
// Run with: npm test

import { ServarrClient, ServarrError, type Json } from '../src/servarr/client.js';
import { rootFolderFor, ServarrDownloadClient, storedUnder, type Dispatch } from '../src/servarr/download-client.js';
import {
  buildMovieAdd, buildReleasePlan, buildSeriesAdd, ensureSeriesMonitored, episodeIdsToMonitor, findEpisode, isPostAddComplete, movieQueueRecordIds,
  movieState, parseSonarrEpisodes, searchFromCinema, seriesDownloadsWithin, switchProfile,
} from '../src/servarr/parse.js';
import type { Settings } from '../src/settings.js';
import type { CachingTmdbClient } from '../src/tmdb.js';
import { assert, run, test } from './helpers/harness.js';
import { openDb } from '../src/db.js';
import { KeyedLock } from '../src/requests/locks.js';
import { blockedDownloads, ImportBlockedRecovery, lingeringDownloads, onlySeasonFolder, renumbered } from '../src/servarr/import-blocked.js';
import { SeriesMappingStore } from '../src/servarr/series-mapping.js';
import { StalledRecovery } from '../src/servarr/stalled.js';
import { MovieShelves, tmdbShelf } from '../src/catalog/shelves.js';

const ep = (id: number, season: number, number: number, monitored = false, episodeFileId = 0) => ({ id, seasonNumber: season, episodeNumber: number, monitored, episodeFileId });

// ---- payloads

test('a movie is added monitored, available from its cinema release (21/12/2026), and searched', () => {
  const body = buildMovieAdd({ title: 'Inception', tmdbId: 27205, qualityProfileId: 1 }, 4, '/movies');
  assert.equal(body.qualityProfileId, 4);
  assert.equal(body.rootFolderPath, '/movies');
  assert.equal(body.monitored, true);
  assert.equal(body.minimumAvailability, 'inCinemas');
  assert.deepEqual(body.addOptions, { searchForMovie: true });
  const old = { minimumAvailability: 'released' };
  assert.ok(searchFromCinema(old));
  assert.equal(old.minimumAvailability, 'inCinemas');
  assert.ok(!searchFromCinema(old), 'once');
  assert.ok(!searchFromCinema({ minimumAvailability: 'announced' }), 'an earlier one is left as it is');
});

test('a movie in cinemas without a file is not out yet until its home release, then not found for now (21/12/2026)', () => {
  const now = Date.parse('2026-12-21T00:00:00Z');
  const dune = { hasFile: false, isAvailable: true, inCinemas: '2026-12-15T00:00:00Z' };
  assert.equal(movieState(dune, now), 'unreleased', 'cinema + 90 days still ahead');
  assert.equal(movieState({ ...dune, digitalRelease: '2026-12-20T00:00:00Z' }, now), 'missing', 'out on digital');
  assert.equal(movieState({ ...dune, inCinemas: '2026-09-01T00:00:00Z' }, now), 'missing', '90 days passed');
  assert.equal(movieState({ ...dune, physicalRelease: '2027-02-01T00:00:00Z' }, now), 'unreleased');
  assert.equal(movieState({ hasFile: false, isAvailable: false }, now), 'unreleased');
  assert.equal(movieState({ ...dune, hasFile: true }, now), 'completed');
});

test('lessons 3-4: a series is added inert; new seasons followed only for a whole series', () => {
  const lookup = { title: 'Severance', seasons: [{ seasonNumber: 0, monitored: true }, { seasonNumber: 1, monitored: true }, { seasonNumber: 2, monitored: true }] };
  const season = buildSeriesAdd(lookup, 5, 1, '/tv', 1);
  assert.deepEqual(season.addOptions, { monitor: 'none', searchForMissingEpisodes: false }, 'inert: monitor would re-derive everything');
  assert.equal(season.monitorNewItems, 'none');
  assert.deepEqual((season.seasons as Json[]).map((s) => [s.seasonNumber, s.monitored]), [[0, false], [1, true], [2, false]]);
  const whole = buildSeriesAdd(lookup, 5, 1, '/tv', null);
  assert.equal(whole.monitorNewItems, 'all');
  assert.deepEqual((whole.seasons as Json[]).map((s) => s.monitored), [false, true, true], 'specials never');
  assert.equal(buildSeriesAdd(lookup, 5, 0, '/tv', 1).languageProfileId, undefined, 'no language profile when none is set (Sonarr v4)');
  assert.ok(!isPostAddComplete(season) && isPostAddComplete({ title: 'x' }), 'the post-add is over once addOptions is gone');
});

test('lessons 5-7: an episode turns on its series only; episodes monitored one by one; an unlisted one is not searched', () => {
  const series: Json = { monitored: false, seasons: [{ seasonNumber: 2, monitored: false }] };
  assert.ok(ensureSeriesMonitored(series));
  assert.equal((series.seasons as Json[])[0]!.monitored, false, 'never the season of an episode');
  const eps = [ep(1, 1, 1), ep(2, 1, 2), ep(3, 2, 1), ep(4, 0, 1)];
  assert.deepEqual(episodeIdsToMonitor(eps, 1), [1, 2]);
  assert.deepEqual(episodeIdsToMonitor(eps, 2, 1), [3]);
  assert.deepEqual(episodeIdsToMonitor(eps, null), [1, 2, 3], 'a whole series: specials left out');
  assert.equal(findEpisode(eps, 3, 1), null);
});

test('lesson 9: a movie\'s downloads are found in the queue (to remove before the movie)', () => {
  const queue = { records: [{ id: 10, movie: { tmdbId: 27205 } }, { id: 11, movie: { tmdbId: 1 } }, { id: 12, movie: { tmdbId: 27205 } }] };
  assert.deepEqual(movieQueueRecordIds(queue, 27205), [10, 12]);
});

test('lesson 10: only downloads lying entirely within the scope leave the queue', () => {
  const rec = (id: number, downloadId: string, season: number, episode: number) => ({ id, downloadId, series: { tvdbId: 7 }, episode: { seasonNumber: season, episodeNumber: episode } });
  const queue = { records: [rec(1, 'packS1', 1, 1), rec(2, 'packS1', 1, 2), rec(3, 'multi', 1, 3), rec(4, 'multi', 2, 1), rec(5, 'single', 2, 2)] };
  assert.deepEqual(seriesDownloadsWithin(queue, 7, 1, null), [1], 'the season 1 pack, once; not the download spanning two seasons');
  assert.deepEqual(seriesDownloadsWithin(queue, 7, 2, 2), [5]);
  assert.deepEqual(seriesDownloadsWithin(queue, 8, null, null), [], 'another series');
});

test('lesson 11: releasing a scope never touches what another request wants', () => {
  const eps = parseSonarrEpisodes([ep(1, 1, 1, true, 100), ep(2, 1, 2, true, 101), ep(3, 1, 3, true, 101), ep(4, 2, 3, true, 0)]);
  // Cancelling S2E3 while someone wants season 1: only that episode.
  const one = buildReleasePlan(2, 3, [{ mediaType: 'tv', tmdbId: 9, season: 1, episode: null }], [1], eps);
  assert.deepEqual(one.episodesToUnmonitor, [4]);
  assert.deepEqual(one.seasonsToTurnOff, []);
  // Deleting season 1 while someone owns S1E2: the season off, S1E2 monitored again, and the file
  // holding S1E2 and S1E3 kept (one of its episodes is still wanted).
  const season = buildReleasePlan(1, null, [{ mediaType: 'tv', tmdbId: 9, season: 1, episode: 2 }], [1], eps);
  assert.deepEqual(season.seasonsToTurnOff, [1]);
  assert.deepEqual(season.episodesToRemonitor, [2]);
  assert.deepEqual(season.filesToDelete, [100]);
  assert.equal(season.stopFollowingNewSeasons, false, 'only a whole series stops following new seasons');
  assert.equal(buildReleasePlan(null, null, [], [1, 2], eps).stopFollowingNewSeasons, true);
});

test('JellyCrowd 1.10: an episode withdrawn turns its season off when nothing holds it; only what others want is monitored again', () => {
  const eps = parseSonarrEpisodes([ep(1, 1, 1, true, 100), ep(2, 1, 2, true, 101), ep(3, 1, 3, true, 102), ep(4, 2, 1, true, 0)]);
  // Nobody else in season 1: it goes off (a season left monitored for nobody keeps fetching its new episodes);
  // Sonarr's cascade unmonitors its episodes, none monitored again.
  const alone = buildReleasePlan(1, 1, [], [1, 2], eps);
  assert.deepEqual(alone.seasonsToTurnOff, [1]);
  assert.deepEqual(alone.episodesToRemonitor, []);
  assert.deepEqual(alone.episodesToUnmonitor, []);
  assert.deepEqual(alone.filesToDelete, [100]);
  // Someone owns S1E2: the season off all the same, S1E2 monitored again, S1E3 (monitored for nobody) left off.
  const shared = buildReleasePlan(1, 1, [{ mediaType: 'tv', tmdbId: 9, season: 1, episode: 2 }], [1, 2], eps);
  assert.deepEqual(shared.seasonsToTurnOff, [1]);
  assert.deepEqual(shared.episodesToRemonitor, [2]);
  // A season request holds it: the flag stays, only the episode is unmonitored.
  const held = buildReleasePlan(1, 1, [{ mediaType: 'tv', tmdbId: 9, season: 1, episode: null }], [1, 2], eps);
  assert.deepEqual(held.seasonsToTurnOff, []);
  assert.deepEqual(held.released.size, 0, 'and the episode itself is wanted');
});

test('lesson 12: without a preference, a title\'s profile is never touched', () => {
  const movie: Json = { qualityProfileId: 4 };
  assert.ok(!switchProfile(movie, null) && !switchProfile(movie, 0) && !switchProfile(movie, 4));
  assert.ok(switchProfile(movie, 7));
  assert.equal(movie.qualityProfileId, 7);
});

// ---- the download client against an in-memory Radarr/Sonarr

const SETTINGS = {
  RadarrUrl: 'http://radarr', RadarrApiKey: 'k', RadarrRootFolderPath: '/movies', RadarrQualityProfileId: 4,
  SonarrUrl: 'http://sonarr', SonarrApiKey: 'k', SonarrRootFolderPath: '/tv', SonarrQualityProfileId: 5, SonarrLanguageProfileId: 1,
} as unknown as Settings;

/** An in-memory Radarr/Sonarr recording every call. */
function fakeServarr() {
  const calls: string[] = [];
  const state = {
    movies: [] as Json[],
    series: [] as Json[],
    episodes: [] as Json[],
    files: [] as Json[],
    history: [] as Json[],
    queue: { records: [] as Json[] },
    /** Before each add: what a concurrent request does (adds it first). */
    concurrentAdd: false,
    /** Sonarr's post-add: how many reads still show addOptions, and the monitoring it then undoes. */
    postAddReads: 0,
    imdbLookup: null as Json | null,
    tmdbLookup: null as Json | null,
    /** What Radarr's lookup adds for a movie: TMDB's genres and keywords. */
    lookups: {} as Record<number, Json>,
  };
  const http = (message: string) => new ServarrError(message, 'http', 400);
  const client = {
    async movieByTmdb(_u: string, _k: string, tmdbId: number) {
      calls.push(`GET movie ${tmdbId}`);
      return state.movies.find((m) => m.tmdbId === tmdbId) ?? null;
    },
    async lookupMovie(_u: string, _k: string, tmdbId: number) {
      return { title: `Movie ${tmdbId}`, tmdbId, ...state.lookups[tmdbId] };
    },
    async addMovie(_u: string, _k: string, body: Json) {
      calls.push(`ADD movie ${body.tmdbId}`);
      if (state.concurrentAdd) {
        state.movies.push({ ...body, id: 1 });
        throw http('movie already exists');
      }
      state.movies.push({ ...body, id: state.movies.length + 1 });
    },
    async updateMovie(_u: string, _k: string, id: number, body: Json) {
      calls.push(`PUT movie ${id} profile ${body.qualityProfileId}`);
    },
    async seriesByTvdb(_u: string, _k: string, tvdbId: number) {
      const s = state.series.find((x) => x.tvdbId === tvdbId);
      if (!s) return null;
      if (state.postAddReads > 0) {
        state.postAddReads--;
        // Sonarr's post-add: still running, and it unmonitors what was set meanwhile.
        for (const season of s.seasons as Json[]) season.monitored = false;
        return structuredClone({ ...s, addOptions: { monitor: 'none' } });
      }
      return structuredClone(s);
    },
    async lookupSeries(_u: string, _k: string, tvdbId: number) {
      return { title: 'Show', tvdbId, seasons: [{ seasonNumber: 1, monitored: true }, { seasonNumber: 2, monitored: true }] };
    },
    async lookupSeriesByImdb() {
      calls.push('LOOKUP imdb');
      return state.imdbLookup;
    },
    async lookupSeriesByTmdb() {
      calls.push('LOOKUP tmdb');
      return state.tmdbLookup;
    },
    async addSeries(_u: string, _k: string, body: Json) {
      calls.push(`ADD series ${body.tvdbId}`);
      state.series.push({ ...body, id: 9 });
    },
    async updateSeries(_u: string, _k: string, id: number, body: Json) {
      calls.push(`PUT series ${id}`);
      const s = state.series.find((x) => x.id === id)!;
      Object.assign(s, structuredClone(body));
      delete s.addOptions;
    },
    async episodes() {
      return structuredClone(state.episodes);
    },
    async episodeFiles() {
      return structuredClone(state.files);
    },
    async historyOf() {
      calls.push('GET history');
      return structuredClone(state.history);
    },
    async markFailed(_u: string, _k: string, id: number) {
      calls.push(`FAILED ${id}`);
      const grab = state.history.find((h) => h.id === id)!;
      state.history.push({ ...grab, id: id + 1000, eventType: 'downloadFailed' });
    },
    async setEpisodesMonitored(_u: string, _k: string, ids: number[], monitored: boolean) {
      calls.push(`MONITOR ${ids.join(',')} ${monitored}`);
      for (const e of state.episodes) if (ids.includes(e.id as number)) e.monitored = monitored;
    },
    async command(_u: string, _k: string, body: Json) {
      calls.push(`COMMAND ${body.name}${body.movieIds ? ` ${JSON.stringify(body.movieIds)}` : ''}${body.seasonNumber !== undefined ? ` S${body.seasonNumber}` : ''}${body.episodeIds ? ` ${JSON.stringify(body.episodeIds)}` : ''}`);
    },
    async queue() {
      calls.push('GET queue');
      return state.queue;
    },
    async deleteQueueItem(_u: string, _k: string, id: number) {
      calls.push(`DELETE queue ${id}`);
    },
    async moveMovies(_u: string, _k: string, ids: number[], root: string) {
      calls.push(`MOVE movies ${ids.join(',')} to ${root}`);
      for (const m of state.movies) if (ids.includes(m.id as number)) Object.assign(m, { rootFolderPath: root, path: `${root}/${String(m.path ?? '').split('/').pop()}` });
    },
    async moveSeries(_u: string, _k: string, ids: number[], root: string) {
      calls.push(`MOVE series ${ids.join(',')} to ${root}`);
      for (const x of state.series) if (ids.includes(x.id as number)) Object.assign(x, { rootFolderPath: root, path: `${root}/${String(x.path ?? '').split('/').pop()}` });
    },
    async deleteEpisodeFile(_u: string, _k: string, id: number) {
      calls.push(`DELETE episodefile ${id}`);
    },
    async deleteSeries(_u: string, _k: string, id: number, deleteFiles: boolean) {
      calls.push(`DELETE series ${id} files=${deleteFiles}`);
      state.series = state.series.filter((x) => x.id !== id);
    },
    async deleteMovie(_u: string, _k: string, id: number, deleteFiles: boolean) {
      calls.push(`DELETE movie ${id} files=${deleteFiles}`);
      state.movies = state.movies.filter((m) => m.id !== id);
    },
  };
  return { calls, state, client: client as unknown as ServarrClient };
}

const tmdb = (tvdbId: number | null, imdbId: string | null = null) => ({
  async tvExternalIds() {
    return { tvdb_id: tvdbId };
  },
  async details() {
    return { id: 1, name: 'Show', external_ids: { imdb_id: imdbId } };
  },
}) as unknown as CachingTmdbClient;

const movieDispatch = (tmdbId: number, keepScopes: Dispatch['keepScopes'] = []): Dispatch => ({ mediaType: 'movie', tmdbId, season: null, episode: null, keepScopes });

test('21/12/2026: Sonarr\'s TMDB link is the series naming that TMDB id, never the TVDB series of the same number', async () => {
  const real = globalThis.fetch;
  const answers: Record<string, unknown> = {
    'tmdb:300923': [{ tvdbId: 482710, tmdbId: 300923, title: 'Swapped' }, { tvdbId: 300923, tmdbId: 0, title: 'Trafikmagasinet' }],
    'tmdb:337533': [{ tvdbId: 337533, tmdbId: 111450, title: 'The Secret Garden' }],
  };
  globalThis.fetch = (async (url: URL) => new Response(JSON.stringify(answers[url.searchParams.get('term') ?? ''] ?? []))) as typeof fetch;
  try {
    const c = new ServarrClient();
    assert.equal((await c.lookupSeriesByTmdb('http://sonarr', 'k', 300923))?.tvdbId, 482710);
    assert.equal(await c.lookupSeriesByTmdb('http://sonarr', 'k', 337533), null, 'Vagabond is not The Secret Garden');
  } finally {
    globalThis.fetch = real;
  }
});

test('a new movie is added; an existing one searched again with its due profile (lessons 1, 12)', async () => {
  const f = fakeServarr();
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(null), settings: () => SETTINGS, profiles: async () => 7 });
  await c.dispatch(movieDispatch(1));
  assert.equal(f.state.movies[0]!.qualityProfileId, 7, 'the profile due from the preferences');
  f.calls.length = 0;
  f.state.movies[0]!.qualityProfileId = 4;
  await c.dispatch(movieDispatch(1));
  assert.deepEqual(f.calls, ['GET movie 1', 'PUT movie 1 profile 7', 'COMMAND MoviesSearch [1]'], 'never added twice');
});

test('lesson 2: a concurrent add (400) is read again and searched instead of failing', async () => {
  const f = fakeServarr();
  f.state.concurrentAdd = true;
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(null), settings: () => SETTINGS });
  await c.dispatch(movieDispatch(2));
  assert.deepEqual(f.calls, ['GET movie 2', 'ADD movie 2', 'GET movie 2', 'COMMAND MoviesSearch [1]']);
});

test('lesson 3: after an inert add, the monitoring is applied again until Sonarr\'s post-add is over, then searched', async () => {
  const f = fakeServarr();
  f.state.episodes = [ep(11, 1, 1), ep(12, 1, 2), ep(21, 2, 1)];
  f.state.postAddReads = 2;
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(500), settings: () => SETTINGS, settle: async () => undefined });
  await c.dispatch({ mediaType: 'tv', tmdbId: 3, season: 1, episode: null, keepScopes: [] });
  const s = f.state.series[0]!;
  assert.deepEqual((s.seasons as Json[]).map((x) => [x.seasonNumber, x.monitored]), [[1, true], [2, false]], 'season 1 held after the post-add');
  assert.ok(f.calls.filter((x) => x === 'PUT series 9').length >= 2, 'applied again');
  assert.deepEqual(f.state.episodes.filter((e) => e.monitored).map((e) => e.id), [11, 12]);
  assert.equal(f.calls.at(-1), 'COMMAND SeasonSearch S1', 'packs only: no episode fallback');
});

test('lesson 7: an episode Sonarr does not list yet is monitored at series level but not searched', async () => {
  const f = fakeServarr();
  f.state.series = [{ id: 9, tvdbId: 500, monitored: false, seasons: [{ seasonNumber: 1, monitored: false }] }];
  f.state.episodes = [ep(11, 1, 1)];
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(500), settings: () => SETTINGS });
  await c.dispatch({ mediaType: 'tv', tmdbId: 3, season: 1, episode: 5, keepScopes: [] });
  assert.equal(f.state.series[0]!.monitored, true);
  assert.ok(!f.calls.some((x) => x.startsWith('COMMAND')), JSON.stringify(f.calls));
});

test('lesson 8: without a TVDB id at TMDB, the IMDb id is looked up in Sonarr, then (JellyCrowd 1.8) Sonarr\'s own TMDB link', async () => {
  const f = fakeServarr();
  f.state.imdbLookup = { tvdbId: 600 };
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(null, 'tt42'), settings: () => SETTINGS });
  assert.equal(await c.resolveTvdbId(SETTINGS, 3), 600);
  f.state.imdbLookup = null;
  f.state.tmdbLookup = { tvdbId: 700 };
  assert.equal(await c.resolveTvdbId(SETTINGS, 3), 700);
  assert.equal(await c.resolveDeclaredTvdbId(SETTINGS, 3), null, 'TMDB itself links it to none');
  f.state.tmdbLookup = null;
  assert.equal(await c.resolveTvdbId(SETTINGS, 3), null);
});

test('lesson 9: removing a movie empties its queue first, then deletes it with its files; kept while wanted', async () => {
  const f = fakeServarr();
  f.state.movies = [{ id: 3, tmdbId: 30 }];
  f.state.queue = { records: [{ id: 77, movie: { tmdbId: 30 } }] };
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(null), settings: () => SETTINGS });
  await c.cancel(movieDispatch(30, [{ mediaType: 'movie', tmdbId: 30, season: null, episode: null }]));
  assert.equal(f.state.movies.length, 1, 'another request still wants it');
  assert.ok(await c.purge(movieDispatch(30)));
  assert.deepEqual(f.calls.slice(-3), ['DELETE queue 77', 'GET movie 30', 'DELETE movie 3 files=true']);
});

test('JellyCrowd 1.7: Jellyfin deleting the files, a movie or a whole series leaves Radarr/Sonarr without them (one deleter per folder)', async () => {
  const f = fakeServarr();
  f.state.movies = [{ id: 3, tmdbId: 30 }];
  f.state.series = [{ id: 9, tvdbId: 900, seasons: [{ seasonNumber: 1, monitored: true }] }];
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(900), settings: () => SETTINGS });
  assert.ok(await c.purge({ ...movieDispatch(30), keepFiles: true }));
  assert.equal(f.calls.at(-1), 'DELETE movie 3 files=false');
  assert.ok(await c.purge({ mediaType: 'tv', tmdbId: 90, season: null, episode: null, keepScopes: [], keepFiles: true }));
  assert.equal(f.calls.at(-1), 'DELETE series 9 files=false');
});

test('JellyCrowd 1.10: purging one episode nobody else wants turns its season off and deletes its file', async () => {
  const f = fakeServarr();
  f.state.series = [{ id: 9, tvdbId: 900, monitored: true, seasons: [{ seasonNumber: 1, monitored: true }, { seasonNumber: 2, monitored: true }] }];
  f.state.episodes = [ep(11, 1, 1, true, 101), ep(12, 1, 2, true, 102), ep(21, 2, 1, true, 201)];
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(900), settings: () => SETTINGS });
  assert.ok(await c.purge({ mediaType: 'tv', tmdbId: 90, season: 1, episode: 2, keepScopes: [] }));
  const s = f.state.series[0]!;
  assert.deepEqual((s.seasons as Json[]).map((x) => [x.seasonNumber, x.monitored]), [[1, false], [2, true]], 'season 1 off, season 2 untouched');
  assert.ok(f.calls.includes('DELETE episodefile 102'));
  assert.ok(!f.calls.includes('DELETE episodefile 101'), 'only the purged episode\'s file');
});

test('26/10/2026: the files kept without French are searched again, never those with it nor a French original', async () => {
  const f = fakeServarr();
  const fr = { id: 2, name: 'French' };
  const en = { id: 1, name: 'English' };
  f.state.movies = [{ id: 3, tmdbId: 30, movieFile: { languages: [en] } }, { id: 4, tmdbId: 40, movieFile: { languages: [fr, en] } },
    { id: 5, tmdbId: 50, originalLanguage: fr, movieFile: { languages: [fr] } }, { id: 6, tmdbId: 60 }];
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(900), settings: () => SETTINGS });
  for (const id of [30, 40, 50, 60]) await c.searchLacking(movieDispatch(id));
  assert.deepEqual(f.calls.filter((x) => x.startsWith('COMMAND')), ['COMMAND MoviesSearch [3]']);
  f.calls.length = 0;
  f.state.series = [{ id: 9, tvdbId: 900, originalLanguage: en, seasons: [] }];
  f.state.episodes = [ep(11, 1, 1, true, 101), ep(12, 1, 2, true, 102), ep(13, 1, 3), ep(21, 2, 1, true, 201)];
  f.state.files = [{ id: 101, languages: [en] }, { id: 102, languages: [fr, en] }, { id: 201, languages: [en] }];
  assert.equal(await c.searchLacking({ mediaType: 'tv', tmdbId: 90, season: 1, episode: null }), 1);
  assert.equal(await c.searchLacking({ mediaType: 'tv', tmdbId: 90, season: 1, episode: 2 }), 0, 'that episode has French');
  assert.deepEqual(f.calls.filter((x) => x.startsWith('COMMAND')), ['COMMAND EpisodeSearch [11]'], 'season 2 is not the request\'s');
});

test('25/12/2026: a file without the original language its release promised: that release marked failed once, then searched for, three at most', async () => {
  const [fr, en, es] = [{ id: 2, name: 'French' }, { id: 1, name: 'English' }, { id: 3, name: 'Spanish' }];
  const f = fakeServarr();
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(900), settings: () => SETTINGS });
  const grab = (id: number, downloadId: string, languages: Json[], more: Json = {}) => ({ id, eventType: 'grabbed', downloadId, languages, date: `2026-12-2${id % 10}T00:00:00Z`, ...more });
  const brought = (id: number, downloadId: string, fileId: number, more: Json = {}) => ({ id, eventType: 'downloadFolderImported', downloadId, data: { fileId: String(fileId) }, date: `2026-12-2${id % 10}T01:00:00Z`, ...more });
  const acts = () => f.calls.filter((x) => /^(COMMAND|FAILED)/.test(x));

  // A pack of two episodes, French and Spanish by its name, French and English in fact.
  f.state.series = [{ id: 9, tvdbId: 900, originalLanguage: es, seasons: [] }];
  f.state.episodes = [ep(11, 1, 1, true, 101), ep(12, 1, 2, true, 102), ep(13, 1, 3, true, 103)];
  f.state.files = [{ id: 101, languages: [fr, en] }, { id: 102, languages: [fr, en] }, { id: 103, languages: [fr, { id: 34, name: 'Spanish (Latino)' }] }];
  f.state.history = [11, 12].flatMap((e, i) => [grab(1 + i, 'LIAR', [fr, es], { episodeId: e }), brought(3 + i, 'LIAR', 101 + i, { episodeId: e })]);
  assert.equal(await c.searchLacking({ mediaType: 'tv', tmdbId: 90, season: 1, episode: null }), 2, 'Spanish (Latino) is Spanish');
  assert.equal(acts().length, 1, 'one mark for the pack, Sonarr searches by itself');
  assert.match(acts()[0]!, /^FAILED [12]$/);
  f.calls.length = 0;
  assert.equal(await c.searchLacking({ mediaType: 'tv', tmdbId: 90, season: 1, episode: 2 }), 1);
  assert.deepEqual(acts(), ['COMMAND EpisodeSearch [12]'], 'already marked: only searched for');
  f.calls.length = 0;
  f.state.history.push(grab(5, 'B', [fr, es], { episodeId: 12 }), grab(6, 'C', [fr, es], { episodeId: 12 }));
  assert.equal(await c.searchLacking({ mediaType: 'tv', tmdbId: 90, season: 1, episode: null }), 1);
  assert.deepEqual(acts(), ['COMMAND EpisodeSearch [11]'], 'three releases taken for episode 2: left as it is');

  // Movies: a liar; one that promised nothing; a language unknown says nothing.
  f.calls.length = 0;
  f.state.movies = [{ id: 3, tmdbId: 30, originalLanguage: es, movieFile: { id: 201, languages: [fr, en] } }, { id: 4, tmdbId: 40, originalLanguage: es, movieFile: { id: 202, languages: [fr, { id: 0, name: 'Unknown' }] } }];
  f.state.history = [grab(1, 'M', [fr, es]), brought(2, 'M', 201)];
  assert.equal(await c.searchLacking(movieDispatch(30)), 1);
  assert.equal(await c.searchLacking(movieDispatch(40)), 0, 'not sure: nothing');
  assert.deepEqual(acts(), ['FAILED 1']);
  f.calls.length = 0;
  f.state.history = [grab(1, 'M', [fr]), brought(2, 'M', 201)];
  assert.equal(await c.searchLacking(movieDispatch(30)), 1);
  assert.deepEqual(acts(), ['COMMAND MoviesSearch [3]'], 'a release that promised French alone is not marked');
  f.calls.length = 0;
  f.state.history = ['A', 'B', 'C'].map((d, i) => grab(i + 1, d, [fr, es]));
  assert.equal(await c.searchLacking(movieDispatch(30)), 0, 'three releases taken: left as it is');
  assert.deepEqual(acts(), []);
});

// ---- the Enfants folder (ViewLok's own, decided 02/10)

const KIDS = { ...SETTINGS, RadarrChildRootFolderPath: '/kids/movies', SonarrChildRootFolderPath: '/kids/tv/' } as unknown as Settings;

test('the Enfants folder: a title wanted for a child is added there; without it set, or for adults, the usual folder', () => {
  assert.equal(rootFolderFor(KIDS, 'Radarr', true), '/kids/movies');
  assert.equal(rootFolderFor(KIDS, 'Radarr', false), '/movies');
  assert.equal(rootFolderFor(SETTINGS, 'Sonarr', true), '/tv', 'not set: the usual folder');
  assert.ok(storedUnder({ path: '/kids/tv/Bluey (2018)' }, '/kids/tv/'));
  assert.ok(storedUnder({ rootFolderPath: '/kids/movies/' }, '/kids/movies'), 'no path: the root folder');
  assert.ok(!storedUnder({ path: '/kids/movies-old/Up (2009)' }, '/kids/movies'), 'a folder that only starts the same');
  assert.ok(!storedUnder({}, '/kids/movies'));
});

// A folder a brick chooses for a movie (hooks.ts, movieFolder; the administrator's Documentaires and Humoristes, 27/10/2026).
const OTHER = { ...KIDS } as unknown as Settings;

test('a folder chosen for a movie: used when given; a child\'s title to the Enfants folder first; never for a show', () => {
  assert.equal(rootFolderFor(OTHER, 'Radarr', false, '/docus'), '/docus');
  assert.equal(rootFolderFor(OTHER, 'Radarr', true, '/docus'), '/kids/movies');
  assert.equal(rootFolderFor(OTHER, 'Radarr', false, null), '/movies');
  assert.equal(rootFolderFor(OTHER, 'Radarr', false, '  '), '/movies', 'blank: the usual folder');
  assert.equal(rootFolderFor(OTHER, 'Sonarr', false, '/docus'), '/tv', 'shows: the usual folder');
});

test('ViewLok\'s own (15/11/2026): a film\'s shelf from TMDB\'s own answers, told only when a brick files it there', async () => {
  assert.equal(tmdbShelf({ genres: [{ id: 99, name: 'Documentaire' }], keywords: { keywords: [{ id: 1, name: 'nature' }] } }), 'documentary');
  assert.equal(tmdbShelf({ genres: [{ id: 99 }], keywords: { keywords: [{ id: 9716, name: 'stand-up comedy' }] } }), 'standup', 'its keywords first');
  assert.equal(tmdbShelf({ genres: [{ id: 35 }], keywords: { keywords: [{ id: 6656, name: 'one-man show' }] } }), 'standup');
  assert.equal(tmdbShelf({ genre_ids: [18, 99] }), 'documentary', 'a list\'s genre ids');
  assert.equal(tmdbShelf({ genre_ids: [35] }), null);
  assert.equal(tmdbShelf(null), null);
  // The requests' shelves: TMDB asked once a film, in the background; a failure asked again later.
  let calls = 0;
  let fail = true;
  const shelves = new MovieShelves({ details: async (_t: string, id: number) => {
    calls++;
    if (id === 2 && fail) throw new Error('TMDB down');
    return { id, genres: [{ id: 99 }] };
  } } as never, (shelf) => shelf ?? null);
  assert.equal(shelves.of(1), null, 'not known yet');
  assert.equal(await shelves.load(1), 'documentary');
  assert.equal(shelves.of(1), 'documentary');
  assert.equal(await shelves.load(2), null, 'TMDB out of reach');
  fail = false;
  assert.equal(await shelves.load(2), 'documentary', 'asked again');
  assert.equal(calls, 3, 'film 1 once (the load waits for its background lookup), film 2 twice');
});

test('a folder chosen for a movie: a new one is added there; one in Radarr already stays where it is', async () => {
  const f = fakeServarr();
  f.state.lookups[50] = { genres: ['Documentary'], keywords: [] };
  const movieFolder = (lookup: Record<string, unknown>) => (Array.isArray(lookup.genres) && lookup.genres.includes('Documentary') ? '/docus' : null);
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(null), settings: () => OTHER, movieFolder });
  await c.dispatch(movieDispatch(50));
  await c.dispatch(movieDispatch(52));
  f.state.lookups[54] = { genres: ['Animation'], keywords: [], runtime: 14 };
  await c.dispatch(movieDispatch(54));
  assert.deepEqual(f.state.movies.map((m) => [m.tmdbId, m.rootFolderPath]), [[50, '/docus'], [52, '/movies'], [54, '/movies']], 'no folder chosen: the usual one');
  f.state.lookups[53] = { genres: ['Documentary'] };
  f.state.movies.push({ id: 9, tmdbId: 53, qualityProfileId: 4, rootFolderPath: '/movies', path: '/movies/Free Solo (2018)' });
  await c.dispatch(movieDispatch(53));
  assert.equal(f.state.movies.find((m) => m.tmdbId === 53)!.path, '/movies/Free Solo (2018)');
});

test('the Enfants folder: a new movie for a child goes there; one stored elsewhere is moved, then searched; never for adults', async () => {
  const f = fakeServarr();
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(null), settings: () => KIDS });
  await c.dispatch({ ...movieDispatch(40), forChild: true });
  assert.equal(f.state.movies[0]!.rootFolderPath, '/kids/movies');
  f.state.movies.push({ id: 2, tmdbId: 41, qualityProfileId: 4, rootFolderPath: '/movies', path: '/movies/Up (2009)' });
  await c.dispatch(movieDispatch(41));
  assert.ok(!f.calls.some((x) => x.startsWith('MOVE')), 'an adult\'s request moves nothing');
  f.calls.length = 0;
  await c.dispatch({ ...movieDispatch(41), forChild: true });
  assert.deepEqual(f.calls, ['GET movie 41', 'MOVE movies 2 to /kids/movies', 'COMMAND MoviesSearch [2]']);
  assert.equal(f.state.movies[1]!.path, '/kids/movies/Up (2009)');
  f.calls.length = 0;
  await c.dispatch({ ...movieDispatch(41), forChild: true });
  assert.ok(!f.calls.some((x) => x.startsWith('MOVE')), 'already there');
  const plain = fakeServarr();
  plain.state.movies.push({ id: 3, tmdbId: 42, qualityProfileId: 4, path: '/movies/Cars (2006)' });
  await new ServarrDownloadClient({ servarr: plain.client, tmdb: tmdb(null), settings: () => SETTINGS }).dispatch({ ...movieDispatch(42), forChild: true });
  assert.ok(!plain.calls.some((x) => x.startsWith('MOVE')), 'no Enfants folder set: nothing moved');
});

test('the Enfants folder: a show stored elsewhere is moved for a child, then monitored and searched from its new state', async () => {
  const f = fakeServarr();
  f.state.series = [{ id: 9, tvdbId: 500, monitored: true, path: '/tv/Bluey', rootFolderPath: '/tv', seasons: [{ seasonNumber: 1, monitored: false }] }];
  f.state.episodes = [ep(11, 1, 1)];
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(500), settings: () => KIDS });
  await c.dispatch({ mediaType: 'tv', tmdbId: 3, season: 1, episode: null, keepScopes: [], forChild: true });
  assert.equal(f.calls[0], 'MOVE series 9 to /kids/tv/');
  assert.ok(storedUnder(f.state.series[0]!, '/kids/tv/'), 'stored under the Enfants folder');
  assert.equal((f.state.series[0]!.seasons as Json[])[0]!.monitored, true, 'monitored after the move');
  assert.equal(f.calls.at(-1), 'COMMAND SeasonSearch S1');
});

test('the changeover\'s tidy-up: a title wanted for a child, absent, in place, or moved with --apply only; off without an Enfants folder', async () => {
  const f = fakeServarr();
  f.state.movies.push({ id: 5, tmdbId: 50, path: '/movies/Up (2009)' }, { id: 6, tmdbId: 60, path: '/kids/movies/Cars (2006)' });
  f.state.series = [{ id: 9, tvdbId: 500, path: '/tv/Bluey', seasons: [] }];
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(500), settings: () => KIDS });
  assert.equal(await c.placeForChild('movie', 70, false), 'absent');
  assert.equal(await c.placeForChild('movie', 60, false), 'in-place');
  assert.equal(await c.placeForChild('movie', 50, false), 'to-move');
  assert.ok(!f.calls.some((x) => x.startsWith('MOVE')), 'nothing moved without --apply');
  assert.equal(await c.placeForChild('movie', 50, true), 'moved');
  assert.equal(await c.placeForChild('tv', 3, true), 'moved');
  assert.deepEqual(f.calls.filter((x) => x.startsWith('MOVE') || x.startsWith('COMMAND')), ['MOVE movies 5 to /kids/movies', 'MOVE series 9 to /kids/tv/'], 'moved, never searched');
  assert.equal(await new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(500), settings: () => SETTINGS }).placeForChild('movie', 50, true), 'off');
});

// ---- ViewLok's own: downloads already in the queue, and those held back at import for their numbering

const monsterMapping = () => {
  const mappings = new SeriesMappingStore(openDb(':memory:'));
  // "Monster: The Lizzie Borden Story" (TMDB, one season) is "Monster" S4 on TVDB.
  mappings.set({ tmdbId: 77, tvdbId: 900, tvdbTitle: 'Monster', seasons: [{ tmdbSeason: 1, sonarrSeason: 4 }], createdAt: '2026-10-10T00:00:00.000Z' });
  return mappings;
};

test("a request's download in the queue, in any state: a movie, a show's season, a mapped show in its host series", async () => {
  const f = fakeServarr();
  const c = new ServarrDownloadClient({ servarr: f.client, tmdb: tmdb(500), settings: () => SETTINGS, mappings: monsterMapping() });
  f.state.queue.records = [
    { id: 1, movie: { tmdbId: 50 }, downloadId: 'M' },
    { id: 2, series: { tvdbId: 500 }, episode: { seasonNumber: 1, episodeNumber: 3 }, downloadId: 'S', trackedDownloadState: 'downloading' },
    { id: 3, series: { tvdbId: 900 }, episode: { seasonNumber: 4, episodeNumber: 1 }, downloadId: 'B', trackedDownloadState: 'importBlocked' },
  ];
  const scope = (mediaType: string, tmdbId: number, season: number | null = null) => ({ mediaType, tmdbId, season, episode: null });
  assert.equal(await c.hasQueuedDownload(scope('movie', 50)), true);
  assert.equal(await c.hasQueuedDownload(scope('movie', 51)), false);
  assert.equal(await c.hasQueuedDownload(scope('tv', 1, 1)), true);
  assert.equal(await c.hasQueuedDownload(scope('tv', 1, 2)), false, 'another season');
  assert.equal(await c.hasQueuedDownload(scope('tv', 77, 1)), true, 'TMDB season 1 waits in Monster S4');
});

/** Sonarr with one download held back: Monster S04 grabbed, its files named S01E01, S01E02 and a sample. */
function blockedSonarr(fileSeason = 1) {
  const commands: Json[] = [];
  const asked: string[] = [];
  const queue = {
    records: [1, 2].map((n) => ({
      id: n, title: 'Monster.S04.The.Lizzie.Borden.Story.Complete', downloadId: 'D1', trackedDownloadState: 'importBlocked',
      seriesId: 9, series: { id: 9, tvdbId: 900, title: 'Monster' }, episode: { seasonNumber: 4, episodeNumber: n },
    })),
  };
  const items = [
    ...[1, 2].map((n) => ({
      path: `/data/downloads/monster/S0${fileSeason}E0${n}.mkv`, relativePath: `S0${fileSeason}E0${n}.mkv`,
      episodes: [{ seasonNumber: fileSeason, episodeNumber: n }], quality: { quality: { id: 9 } }, languages: [{ id: 1 }], releaseGroup: 'NeoNoir',
      rejections: [{ reason: `Episode ${fileSeason}x0${n} was not found in the grabbed release: Monster.S04.The.Lizzie.Borden.Story.Complete`, type: 'permanent' }],
    })),
    { path: '/data/downloads/monster/sample.mkv', relativePath: 'sample.mkv', episodes: [], rejections: [{ reason: 'Sample', type: 'permanent' }] },
  ];
  const episodes = [
    { id: 11, seasonNumber: 1, episodeNumber: 1 }, { id: 12, seasonNumber: 1, episodeNumber: 2 },
    { id: 41, seasonNumber: 4, episodeNumber: 1 }, { id: 42, seasonNumber: 4, episodeNumber: 2 },
  ];
  const client = {
    async queue() { asked.push('queue'); return queue; },
    async manualImport(_u: string, _k: string, id: string) { asked.push(`manualimport ${id}`); return items; },
    async episodes() { return episodes; },
    async command(_u: string, _k: string, body: Json) { commands.push(body); },
  } as unknown as ServarrClient;
  return { client, commands, asked, queue };
}

const quiet = () => {
  const lines: string[] = [];
  const log = { info: (o: unknown, m: string) => lines.push(`${m} ${JSON.stringify(o)}`), warn: (o: unknown, m: string) => lines.push(`WARN ${m} ${JSON.stringify(o)}`), debug: () => undefined };
  return { lines, log: log as never };
};

test('21/12/2026: an episode taken out of a season pack, imported, leaves the queue; a download still short of what it grabbed stays', async () => {
  // Fauda S03E12 pushed out of « Fauda.S03… »: the client keeps the pack's name, Sonarr lists the twelve episodes.
  const queue = (state: string) => ({
    records: Array.from({ length: 12 }, (_, k) => ({
      id: 500 + k, title: 'Fauda.S03.MULTi.1080p.WEB.H265-GL0P', downloadId: 'F3', status: 'completed', trackedDownloadState: state,
      seriesId: 403, series: { id: 403, tvdbId: 291866, title: 'Fauda' }, episodeId: 3001 + k, episode: { id: 3001 + k, seasonNumber: 3, episodeNumber: k + 1 },
    })),
  });
  const world = (o: { state?: string; grabbed?: number[]; withFile?: number[] }) => {
    const removed: [number, boolean, boolean][] = [];
    const client = {
      async queue() { return queue(o.state ?? 'importPending'); },
      async grabsOf() { return { records: (o.grabbed ?? [3012]).map((episodeId) => ({ episodeId })) }; },
      async episodes() { return Array.from({ length: 12 }, (_, k) => ({ id: 3001 + k, hasFile: (o.withFile ?? [3012]).includes(3001 + k) })); },
      async deleteQueueItem(_u: string, _k: string, id: number, fromClient: boolean, blocklist: boolean) { removed.push([id, fromClient, blocklist]); },
      async manualImport() { return []; },
    } as unknown as ServarrClient;
    const q = quiet();
    return { removed, lines: q.lines, recovery: new ImportBlockedRecovery({ servarr: client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: () => ({ ...SETTINGS, DownloadBackend: 'servarr' }) as Settings, log: q.log }) };
  };
  assert.deepEqual(lingeringDownloads(queue('importPending')).map((d) => [d.downloadId, d.queueId, d.seriesId, d.episodeIds.size]), [['F3', 500, 403, 12]]);
  const done = world({});
  await done.recovery.recover();
  assert.deepEqual(done.removed, [[500, true, false]], 'removed with its torrent, never blocklisted');
  const blocked = world({ state: 'importBlocked' });
  await blocked.recovery.recover();
  assert.equal(blocked.removed.length, 1, 'held back as well');
  const waiting = world({ withFile: [] });
  await waiting.recovery.recover();
  assert.equal(waiting.removed.length, 0, 'the grabbed episode not imported yet');
  const whole = world({ grabbed: Array.from({ length: 12 }, (_, k) => 3001 + k), withFile: [3012] });
  await whole.recovery.recover();
  assert.equal(whole.removed.length, 0, 'the whole season grabbed: Sonarr\'s own business');
});

test('a pack held back for its numbering is imported in its grabbed season, by the mapping; once', async () => {
  const sonarr = blockedSonarr();
  assert.deepEqual(blockedDownloads(sonarr.queue).map((b) => [b.downloadId, b.tvdbId, b.seriesId, [...b.seasons]]), [['D1', 900, 9, [4]]], 'one download, its two records');
  const { lines, log } = quiet();
  const recovery = new ImportBlockedRecovery({ servarr: sonarr.client, mappings: monsterMapping(), settings: () => ({ ...SETTINGS, DownloadBackend: 'servarr' }) as Settings, log });
  await recovery.recover();
  await recovery.recover();
  assert.equal(sonarr.commands.length, 1, 'still listed right after (Sonarr imports in the background): not sent twice');
  assert.deepEqual(sonarr.commands[0], {
    name: 'ManualImport', importMode: 'auto', files: [1, 2].map((n) => ({
      path: `/data/downloads/monster/S01E0${n}.mkv`, seriesId: 9, episodeIds: [40 + n], quality: { quality: { id: 9 } }, languages: [{ id: 1 }],
      releaseGroup: 'NeoNoir', downloadId: 'D1',
    })),
  }, "S01E01-02 imported as Monster S04E01-02, the sample left out");
  assert.ok(lines.some((l) => l.startsWith('download held back at import: imported in its mapped season')));
});

test('a held-back download is left for a person when nothing says how to renumber it, and not looked at again for 6 h', async () => {
  const settings = () => ({ ...SETTINGS, DownloadBackend: 'servarr' }) as Settings;
  // No mapping for that series.
  let sonarr = blockedSonarr();
  let q = quiet();
  let clock = new Date('2026-10-10T20:00:00Z');
  const recovery = new ImportBlockedRecovery({ servarr: sonarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings, log: q.log, now: () => clock });
  await recovery.recover();
  await recovery.recover();
  assert.equal(sonarr.commands.length, 0);
  assert.equal(q.lines.filter((l) => l.includes('left for a person')).length, 1, 'said once');
  assert.ok(q.lines[0]!.includes('S01E01.mkv: Episode 1x01 was not found in the grabbed release'), 'why it was not taken as grabbed');
  clock = new Date(clock.getTime() + 6 * 3600_000);
  await recovery.recover();
  assert.equal(q.lines.filter((l) => l.includes('left for a person')).length, 2, 'looked at again after 6 h');

  // Files numbered in another season than the mapped one: not guessed.
  sonarr = blockedSonarr(2);
  q = quiet();
  await new ImportBlockedRecovery({ servarr: sonarr.client, mappings: monsterMapping(), settings, log: q.log }).recover();
  assert.equal(sonarr.commands.length, 0);
  assert.ok(q.lines.some((l) => l.includes("not numbered in TMDB's season 1")));

  // Not ViewLok's backend: nothing asked.
  sonarr = blockedSonarr();
  await new ImportBlockedRecovery({ servarr: sonarr.client, mappings: monsterMapping(), settings: () => SETTINGS, log: quiet().log }).recover();
  assert.deepEqual(sonarr.asked, []);
});

test('renumbered: an episode the grabbed season does not have stops it all', () => {
  const blocked = { downloadId: 'D', title: 't', name: 'Monster', messages: [], tvdbId: 900, seriesId: 9, seasons: new Set([4]), episodeIds: new Set<number>() };
  const items = [{ path: '/x/S01E09.mkv', episodes: [{ seasonNumber: 1, episodeNumber: 9 }], rejections: [{ reason: 'Episode 1x09 was not found in the grabbed release' }] }];
  assert.deepEqual(renumbered(blocked, 1, 4, items, [{ id: 41, seasonNumber: 4, episodeNumber: 1 }]), { reason: "Sonarr's season 4 has no episode 9" });
  assert.deepEqual(renumbered(blocked, 1, 4, [{ path: '/x/a.mkv', episodes: [{ seasonNumber: 1, episodeNumber: 1 }], rejections: [{ reason: 'Not an upgrade' }] }], []),
    { reason: 'not held back for its numbering' });
  // Refused for something else besides its numbering: a person decides.
  assert.deepEqual(renumbered(blocked, 1, 4, [{ path: '/x/a.mkv', episodes: [{ seasonNumber: 1, episodeNumber: 1 }],
    rejections: [{ reason: 'Episode 1x01 was not found in the grabbed release' }, { reason: 'Not an upgrade' }] }], [{ id: 41, seasonNumber: 4, episodeNumber: 1 }]),
  { reason: '/x/a.mkv: Not an upgrade' });
});

/** The message Sonarr gives a file whose download named nothing it knows: the grab alone found the series. */
const BY_ID = 'Found matching series via grab history, but release was matched to series by ID. Automatic import is not possible. See the FAQ for details.';

/** Sonarr holding back "Saison 1" (Wayward Pines S01, grabbed by its ids): two episodes and a sample read as the first. */
function byIdSonarr(o: { items?: Json[] } = {}) {
  const commands: Json[] = [];
  const queue = {
    records: [1, 2].map((n) => ({
      id: n, title: 'Saison 1', downloadId: 'W1', trackedDownloadState: 'importBlocked', seriesId: 189, episodeId: 100 + n,
      series: { id: 189, tvdbId: 269750, title: 'Wayward Pines' }, episode: { id: 100 + n, seasonNumber: 1, episodeNumber: n },
      statusMessages: [{ title: 'Saison 1', messages: [BY_ID] }],
    })),
  };
  const file = (n: number, extra: Json = {}): Json => ({
    path: `/dl/Saison 1/Wayward.Pines.S01E0${n}.mkv`, relativePath: `Wayward.Pines.S01E0${n}.mkv`, series: { id: 189 },
    episodes: [{ id: 100 + n, seasonNumber: 1, episodeNumber: n }], quality: { quality: { id: 3 } }, languages: [{ id: 2 }, { id: 1 }],
    releaseGroup: 'CHiLL', rejections: [], ...extra,
  });
  const items = o.items ?? [file(1), file(2), file(1, { path: '/dl/Saison 1/sample.mkv', relativePath: 'sample.mkv', rejections: [{ reason: 'Sample' }] })];
  const client = {
    async queue(_u: string, _k: string, sonarr: boolean) { return sonarr ? queue : { records: [] }; },
    async manualImport() { return items; },
    async episodes() { return []; },
    async command(_u: string, _k: string, body: Json) { commands.push(body); },
  } as unknown as ServarrClient;
  return { client, commands, queue, file };
}

const servarrBackend = () => ({ ...SETTINGS, DownloadBackend: 'servarr' }) as Settings;

test('a download Sonarr holds back for its name is imported as proposed when every file is an episode it grabbed', async () => {
  const sonarr = byIdSonarr();
  const { lines, log } = quiet();
  const recovery = new ImportBlockedRecovery({ servarr: sonarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log });
  await recovery.recover();
  await recovery.recover();
  assert.equal(sonarr.commands.length, 1, 'once');
  assert.deepEqual(sonarr.commands[0], {
    name: 'ManualImport', importMode: 'auto', files: [1, 2].map((n) => ({
      path: `/dl/Saison 1/Wayward.Pines.S01E0${n}.mkv`, seriesId: 189, episodeIds: [100 + n], quality: { quality: { id: 3 } }, languages: [{ id: 2 }, { id: 1 }],
      releaseGroup: 'CHiLL', downloadId: 'W1',
    })),
  }, 'both episodes, the sample left out');
  assert.ok(lines.some((l) => l.startsWith('download held back at import: imported as grabbed')));
});

test('held back for its name: a file refused, an episode not grabbed, two files for one, another series leave it for a person', async () => {
  const cases: [string, (f: (n: number, extra?: Json) => Json) => Json[], string][] = [
    ['refused', (f) => [f(1), f(2, { rejections: [{ reason: 'Not an upgrade for existing episode file(s)' }] })], 'Wayward.Pines.S01E02.mkv: Not an upgrade for existing episode file(s)'],
    ['not grabbed', (f) => [f(1), f(3)], 'Wayward.Pines.S01E03.mkv holds an episode that was not grabbed'],
    ['twice', (f) => [f(1), f(1, { path: '/dl/b.mkv', relativePath: 'b.mkv' })], 'two files for one episode (b.mkv)'],
    ['another series', (f) => [f(1, { series: { id: 7 } })], 'Wayward.Pines.S01E01.mkv is read as another series'],
    ['nothing', () => [], 'no episode file'],
  ];
  for (const [name, items, reason] of cases) {
    const base = byIdSonarr();
    const sonarr = byIdSonarr({ items: items(base.file) });
    const q = quiet();
    await new ImportBlockedRecovery({ servarr: sonarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: q.log }).recover();
    assert.equal(sonarr.commands.length, 0, name);
    assert.ok(q.lines.some((l) => l.includes('left for a person') && l.includes(JSON.stringify(reason).slice(1, -1))), `${name}: ${q.lines.join(' | ')}`);
  }
  // Held back for something else besides (09/12/2026): the proposal decides, and it refuses nothing here.
  const mixed = byIdSonarr();
  (mixed.queue.records[1]!.statusMessages[0]!.messages as string[]).push('Unable to parse file');
  await new ImportBlockedRecovery({ servarr: mixed.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: quiet().log }).recover();
  assert.equal(mixed.commands.length, 1);
});

test('held back for its name and numbered as TMDB numbers it (Monster S04, 09/12/2026): renumbered by the mapping, never outside the grab', async () => {
  // Sonarr's queue says "matched by ID" and knows the grabbed episodes; the files read S01E01-02, refused as not grabbed.
  const sonarr = blockedSonarr();
  for (const [i, r] of sonarr.queue.records.entries()) Object.assign(r, { episodeId: 41 + i, statusMessages: [{ title: 'x', messages: [BY_ID] }] });
  const { lines, log } = quiet();
  await new ImportBlockedRecovery({ servarr: sonarr.client, mappings: monsterMapping(), settings: servarrBackend, log }).recover();
  assert.deepEqual((sonarr.commands[0]?.files as Json[] | undefined)?.map((f) => f.episodeIds), [[41], [42]], 'imported as S04E01-02');
  assert.ok(lines.some((l) => l.startsWith('download held back at import: imported in its mapped season')), lines.join(' | '));

  // Only S04E01 was grabbed: S01E02 would be S04E02, which was not.
  const one = blockedSonarr();
  one.queue.records.splice(1);
  Object.assign(one.queue.records[0]!, { episodeId: 41 });
  const q = quiet();
  await new ImportBlockedRecovery({ servarr: one.client, mappings: monsterMapping(), settings: servarrBackend, log: q.log }).recover();
  assert.equal(one.commands.length, 0);
  assert.ok(q.lines.some((l) => l.includes('S01E02.mkv would be an episode that was not grabbed')), q.lines.join(' | '));
});

test('a file without a release group is imported as "Unknown" (Supernatural S04, 06/12/2026)', async () => {
  const base = byIdSonarr();
  const sonarr = byIdSonarr({ items: [base.file(1, { releaseGroup: null }), base.file(2, { releaseGroup: '' })] });
  await new ImportBlockedRecovery({ servarr: sonarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: quiet().log }).recover();
  assert.deepEqual((sonarr.commands[0]?.files as Json[]).map((f) => f.releaseGroup), ['Unknown', 'Unknown']);
  const renumberedOnes = renumbered(
    { downloadId: 'D', title: 't', name: 'Monster', messages: [], tvdbId: 900, seriesId: 9, seasons: new Set([4]), episodeIds: new Set<number>() }, 1, 4,
    [{ path: '/x/S01E01.mkv', episodes: [{ seasonNumber: 1, episodeNumber: 1 }], rejections: [{ reason: 'Episode 1x01 was not found in the grabbed release' }] }],
    [{ id: 41, seasonNumber: 4, episodeNumber: 1 }],
  );
  assert.deepEqual('files' in renumberedOnes ? renumberedOnes.files.map((f) => f.releaseGroup) : renumberedOnes, ['Unknown']);
});

test('a season folder Sonarr cannot read is no reason to hold its episodes back (Supernatural S06, 12/12/2026)', async () => {
  const folder = (n: number) => `Episode 1x0${n} was unexpected considering the Saison 1 folder name`;
  const base = byIdSonarr();
  const sonarr = byIdSonarr({ items: [1, 2].map((n) => base.file(n, { releaseGroup: null, rejections: [{ reason: folder(n) }] })) });
  await new ImportBlockedRecovery({ servarr: sonarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: quiet().log }).recover();
  assert.deepEqual((sonarr.commands[0]?.files as Json[] | undefined)?.map((f) => f.episodeIds), [[101], [102]], 'both imported');

  const s6 = [{ seasonNumber: 6 }];
  assert.ok(onlySeasonFolder('Episode 6x05 was unexpected considering the Saison 06 folder name', s6));
  for (const name of ['Season 6', 'S06', 'staffel.06', 'Temporada 6']) assert.ok(onlySeasonFolder(`Episode 6x01 was unexpected considering the ${name} folder name`, s6), name);
  // A folder naming more than a season, another season, or a file read in another season: still a refusal.
  assert.ok(!onlySeasonFolder('Episode 6x05 was unexpected considering the Supernatural.S06E04 folder name', s6));
  assert.ok(!onlySeasonFolder('Episode 6x05 was unexpected considering the Saison 05 folder name', s6));
  assert.ok(!onlySeasonFolder('Episode 6x05 was unexpected considering the Saison 06 folder name', [{ seasonNumber: 5 }]));
  assert.ok(!onlySeasonFolder('Episode 6x05 was unexpected considering the Saison 06 folder name', []));

  // Set aside, it leaves every other check: an episode not grabbed still waits for a person.
  const notGrabbed = byIdSonarr({ items: [base.file(3, { rejections: [{ reason: 'Episode 1x03 was unexpected considering the Saison 1 folder name' }] })] });
  const q = quiet();
  await new ImportBlockedRecovery({ servarr: notGrabbed.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: q.log }).recover();
  assert.equal(notGrabbed.commands.length, 0);
  assert.ok(q.lines.some((l) => l.includes('holds an episode that was not grabbed')), q.lines.join(' | '));
});

/** Sonarr holding back Channel Zero S04 (22/12/2026): every file read as the whole season, its number being "404". */
function wholeSeasonSonarr(numbers: string[], extra: Json = {}) {
  const commands: Json[] = [];
  const episodes = [1, 2, 3, 4, 5, 6].map((n) => ({ id: 400 + n, seasonNumber: 4, episodeNumber: n }));
  const queue = {
    records: episodes.map((episode, k) => ({
      id: 70 + k, title: 'Channel.Zero.2016.MULTI.S04.1080P', downloadId: 'Z4', trackedDownloadState: 'importBlocked', seriesId: 410, episodeId: episode.id,
      series: { id: 410, tvdbId: 315178, title: 'Channel Zero' }, episode, statusMessages: [{ title: 'x', messages: [WHOLE] }],
    })),
  };
  const items = numbers.map((n) => ({
    path: `/dl/Z4/[S04.E${n}] Channel Zero - The Dream Door.mkv`, relativePath: `[S04.E${n}] Channel Zero - The Dream Door.mkv`, series: { id: 410 },
    episodes, quality: { quality: { id: 3 } }, languages: [{ id: 2 }], releaseGroup: 'REDISDEAD', rejections: [{ reason: WHOLE }], ...extra,
  }));
  const client = {
    async queue(_u: string, _k: string, sonarr: boolean) { return sonarr ? queue : { records: [] }; },
    async manualImport() { return items; },
    async episodes() { return [...episodes, { id: 301, seasonNumber: 3, episodeNumber: 1 }]; },
    async command(_u: string, _k: string, body: Json) { commands.push(body); },
  } as unknown as ServarrClient;
  return { client, commands, queue };
}
const WHOLE = 'Single episode file contains all episodes in seasons. Review file name or manually import';

test('files Sonarr reads as the whole season are imported as the episodes their names give (Channel Zero S04, 22/12/2026)', async () => {
  const recover = async (sonarr: ReturnType<typeof wholeSeasonSonarr>) => {
    const { lines, log } = quiet();
    await new ImportBlockedRecovery({ servarr: sonarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log }).recover();
    return { ids: (sonarr.commands[0]?.files as Json[] | undefined)?.map((f) => f.episodeIds), lines: lines.join(' | ') };
  };
  const all = await recover(wholeSeasonSonarr(['404', '402', '403', '401', '405', '406']));
  assert.deepEqual(all.ids, [[404], [402], [403], [401], [405], [406]]);
  assert.ok(all.lines.includes('imported by the episodes its files name'), all.lines);

  // Left for a person: a name without an episode of the season, two files for one, another refusal, one not grabbed.
  for (const [sonarr, reason] of [
    [wholeSeasonSonarr(['401', '409']), 'does not name an episode of season 4'],
    [wholeSeasonSonarr(['401', '01']), 'two files for one episode'],
    [wholeSeasonSonarr(['401'], { rejections: [{ reason: WHOLE }, { reason: 'Not an upgrade for existing episode file(s)' }] }), 'Not an upgrade'],
  ] as const) {
    const left = await recover(sonarr);
    assert.equal(left.ids, undefined, reason);
    assert.ok(left.lines.includes(reason), left.lines);
  }
  const one = wholeSeasonSonarr(['401', '402']);
  one.queue.records.splice(1);
  const left = await recover(one);
  assert.equal(left.ids, undefined);
  assert.ok(left.lines.includes('holds an episode that was not grabbed'), left.lines);
});

test('a stalled pack: a queue record already gone with the pack leaves the sweep going (22/12/2026)', async () => {
  const world = (status: number) => {
    const commands: Json[] = [];
    const gone = new Set<number>();
    const records = [1, 2].map((n) => ({
      id: 80 + n, downloadId: 'P1', size: 100, sizeleft: 100, status: 'downloading', series: { tvdbId: 315178 }, episode: { seasonNumber: 4, episodeNumber: n },
    }));
    const servarr = {
      async queue() { return { records }; },
      async deleteQueueItem(_u: string, _k: string, id: number) {
        if (gone.size > 0) throw new ServarrError(`Response status code does not indicate success: ${status}.`, 'http', status);
        gone.add(id);
      },
      async seriesByTvdb() { return { id: 410 }; },
      async episodes() { return [1, 2].map((n) => ({ id: 400 + n, seasonNumber: 4, episodeNumber: n })); },
      async command(_u: string, _k: string, body: Json) { commands.push(body); },
    } as unknown as ServarrClient;
    const requests = [1, 2].map((episode) => ({ id: `r${episode}`, mediaType: 'tv', tmdbId: 67752, title: 'Channel Zero', season: 4, episode, status: 'Approved' }));
    let now = 0;
    const { lines, log } = quiet();
    const recovery = new StalledRecovery({
      servarr, client: { async sonarrScopeOf() { return { tvdbId: 315178, season: 4 }; } } as never,
      store: { all: () => requests, get: (id: string) => requests.find((r) => r.id === id) } as never,
      settings: () => ({ ...servarrBackend(), RecoverStalledDownloads: true, StalledRecoveryMinutes: 30 }) as Settings, titles: new KeyedLock(), log, now: () => new Date(now),
    });
    return { commands, lines, sweep: async () => { await recovery.recover(); now += 31 * 60_000; await recovery.recover(); } };
  };
  const pack = world(404);
  await pack.sweep();
  assert.deepEqual(pack.commands.map((c) => c.episodeIds), [[401], [402]], 'both episodes searched again');
  const down = world(500);
  await down.sweep();
  assert.equal(down.commands.length, 1);
  assert.ok(down.lines.some((l) => l.startsWith('WARN stalled-download recovery failed')), 'any other failure is one');
});

/** Radarr holding back a French-named film grabbed by its ids, with the given proposal. */
function byIdRadarr(items: Json[], messages = ['Found matching movie via grab history, but release was matched to movie by ID. Manual Import required.']) {
  const commands: Json[] = [];
  const queue = { records: [{ id: 1, title: 'Le.Film.FRENCH.1080p', downloadId: 'F1', trackedDownloadState: 'importBlocked', movieId: 42, movie: { id: 42, title: 'The Film' }, statusMessages: [{ title: 'x', messages }] }] };
  const client = {
    async queue(_u: string, _k: string, sonarr: boolean) { return sonarr ? { records: [] } : queue; },
    async manualImport() { return items; },
    async command(_u: string, _k: string, body: Json) { commands.push(body); },
  } as unknown as ServarrClient;
  return { client, commands };
}

test('a film Radarr holds back for its name: imported when one file is the grabbed film, else left for a person', async () => {
  const film = (extra: Json = {}): Json => ({ path: '/dl/Le.Film.mkv', relativePath: 'Le.Film.mkv', movie: { id: 42 }, quality: { quality: { id: 7 } }, languages: [{ id: 2 }], releaseGroup: 'G', rejections: [], ...extra });
  const sample = film({ path: '/dl/sample.mkv', relativePath: 'sample.mkv', rejections: [{ reason: 'Sample' }] });
  let radarr = byIdRadarr([film(), sample]);
  await new ImportBlockedRecovery({ servarr: radarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: quiet().log }).recover();
  assert.deepEqual(radarr.commands, [{
    name: 'ManualImport', importMode: 'auto',
    files: [{ path: '/dl/Le.Film.mkv', movieId: 42, quality: { quality: { id: 7 } }, languages: [{ id: 2 }], releaseGroup: 'G', downloadId: 'F1' }],
  }]);
  for (const [items, reason] of [
    [[film(), film({ path: '/dl/b.mkv', relativePath: 'b.mkv' })], '2 files for one film'],
    [[film({ movie: { id: 43 } })], 'Le.Film.mkv is read as another film'],
    [[film({ rejections: [{ reason: 'Not an upgrade' }] })], 'Le.Film.mkv: Not an upgrade'],
  ] as [Json[], string][]) {
    radarr = byIdRadarr(items);
    const q = quiet();
    await new ImportBlockedRecovery({ servarr: radarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: q.log }).recover();
    assert.equal(radarr.commands.length, 0, reason);
    assert.ok(q.lines.some((l) => l.includes(reason)), reason);
  }
  // Held back for another reason: never imported.
  radarr = byIdRadarr([film()], ['Not an upgrade for existing movie file']);
  await new ImportBlockedRecovery({ servarr: radarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: quiet().log }).recover();
  assert.equal(radarr.commands.length, 0);
});

test('a download left held back rings every administrator once, an hour after it was first seen; one imported rings nobody', async () => {
  const told: string[] = [];
  const bellOnce = (userId: string, event: string, build: (t: (k: string) => string) => { title: string; message: string }, refId: string) => {
    const { title, message } = build((k) => (k === 'notif_import_blocked_body' ? '{arr} | {download} | {reason}' : k));
    told.push(`${userId} ${event} ${refId} ${title}: ${message}`);
  };
  let clock = new Date('2026-11-15T20:00:00Z');
  const base = byIdSonarr();
  const sonarr = byIdSonarr({ items: [base.file(1), base.file(3)] });
  const recovery = new ImportBlockedRecovery({
    servarr: sonarr.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: quiet().log, now: () => clock,
    admins: async () => ['a1', 'a2'], bellOnce,
  });
  await recovery.recover();
  clock = new Date(clock.getTime() + 59 * 60_000);
  await recovery.recover();
  assert.deepEqual(told, [], 'not before an hour');
  clock = new Date(clock.getTime() + 60_000);
  await recovery.recover();
  await recovery.recover();
  const why = 'Wayward.Pines.S01E03.mkv holds an episode that was not grabbed';
  assert.deepEqual(told, ['a1', 'a2'].map((a) => `${a} ImportBlocked sonarr:W1 Wayward Pines: Sonarr | Saison 1 | ${why}`), 'each administrator, once');

  // Imported at once: nobody told, even an hour later.
  told.length = 0;
  const fine = byIdSonarr();
  clock = new Date('2026-11-15T20:00:00Z');
  const quietOne = new ImportBlockedRecovery({
    servarr: fine.client, mappings: new SeriesMappingStore(openDb(':memory:')), settings: servarrBackend, log: quiet().log, now: () => clock,
    admins: async () => ['a1'], bellOnce,
  });
  await quietOne.recover();
  fine.queue.records.length = 0; // Sonarr imported it: gone from the queue
  clock = new Date(clock.getTime() + 2 * 3600_000);
  await quietOne.recover();
  assert.deepEqual(told, []);
  assert.equal(fine.commands.length, 1);
});

await run();
