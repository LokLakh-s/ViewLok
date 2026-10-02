// Shows TMDB and TVDB split otherwise (JellyCrowd 1.8): the request keeps TMDB's numbering, Sonarr gets its own,
// through a mapping matched by air dates (servarr/season-alignment.ts, servarr/series-mapping.ts) - the cases of
// JellyCrowd's ServarrMappedShowTests and SeasonAlignmentTests, against an in-memory Sonarr and TMDB.
//
// Run with: npm test

import { openDb } from '../src/db.js';
import { LibraryIndex } from '../src/library/index.js';
import type { Json, ServarrClient } from '../src/servarr/client.js';
import { familyTerms, parseShowLinks, ServarrDownloadClient, translate, type Dispatch } from '../src/servarr/download-client.js';
import { checkSeason, holds, mapSeasons, parseDay, parseSonarrEpisodes, sameShape, seasonStartsNear, shiftedTogether, startTogether, withinRun } from '../src/servarr/season-alignment.js';
import { SeriesMappingStore, toSonarrScope, type SeriesMapping } from '../src/servarr/series-mapping.js';
import type { Settings } from '../src/settings.js';
import type { CachingTmdbClient } from '../src/tmdb.js';
import { assert, run, test } from './helpers/harness.js';

const DAY = 86_400_000;
const day = (d: string) => parseDay(d)!;
const aired = (...episodes: [number, string][]) => episodes.map(([number, d]) => ({ number, day: day(d) }));

// ---- the season checks

test('air dates: a day is the UTC day; a TVDB series starting more than a month apart is not the TMDB show', () => {
  assert.equal(parseDay('2026-05-15'), Date.UTC(2026, 4, 15));
  assert.equal(parseDay('2026-05-15T21:30:00Z'), Date.UTC(2026, 4, 15));
  assert.equal(parseDay(''), null);
  assert.equal(parseDay('nope'), null);
  assert.ok(startTogether('2023-12-29', '2024-01-20T00:00:00Z'));
  assert.ok(!startTogether('2026-09-17', '2022-09-21T00:00:00Z'), 'Lizzie Borden is not Monster (2022)');
  assert.ok(startTogether(null, '2022-09-21'), 'an unknown date proves nothing');
});

test('air dates: a TMDB season is aligned, held by another Sonarr season, or other days', () => {
  const sonarr = parseSonarrEpisodes([
    { seasonNumber: 1, episodeNumber: 1, airDate: '2023-12-29' }, { seasonNumber: 1, episodeNumber: 2, airDate: '2023-12-29' },
    { seasonNumber: 2, episodeNumber: 1, airDate: '2026-05-15' }, { seasonNumber: 2, episodeNumber: 2, airDate: '2026-05-15' },
    { seasonNumber: 2, episodeNumber: 3, airDate: null },
  ]);
  assert.deepEqual(checkSeason(1, [day('2023-12-30')], sonarr), { verdict: 'aligned', elsewhere: null }, 'a day apart: the same airing');
  assert.deepEqual(checkSeason(1, [day('2026-05-15')], sonarr), { verdict: 'mismatch', elsewhere: 2 });
  assert.deepEqual(checkSeason(1, [day('2020-01-01')], sonarr), { verdict: 'mismatch', elsewhere: null });
  assert.deepEqual(checkSeason(3, [day('2020-01-01')], sonarr), { verdict: 'unknown', elsewhere: null }, 'Sonarr does not list it yet');
  assert.deepEqual(checkSeason(1, [], sonarr), { verdict: 'unknown', elsewhere: null });
});

test('air dates (21/12/2026): the same show aired elsewhere first; TVDB may start later, not earlier', () => {
  assert.ok(startTogether('2026-12-01', '2027-01-06T00:00:00Z'), 'Nourrices: Belgium first, France 2 (TVDB) 36 days later');
  assert.ok(!startTogether('2020-01-01', '2021-06-01'), 'more than a year later: another show');
  const nourrices = ['2026-12-01', '2026-12-01', '2026-12-08', '2026-12-08', '2026-12-15', '2026-12-15'].map(day);
  const swapped = ['2027-01-06', '2027-01-06', '2027-01-13', '2027-01-13', '2027-01-20', '2027-01-20'].map(day);
  assert.ok(shiftedTogether(nourrices, swapped));
  assert.ok(!shiftedTogether(nourrices, [...swapped.slice(0, 5), day('2027-02-20')]), 'one episode moved alone');
  assert.ok(!shiftedTogether([day('2020-01-01')], [day('2021-01-01')]), 'one episode proves nothing');
  const sonarr = parseSonarrEpisodes(swapped.map((d, k) => ({ seasonNumber: 1, episodeNumber: k + 1, airDate: new Date(d).toISOString() })));
  assert.deepEqual(checkSeason(1, nourrices, sonarr), { verdict: 'aligned', elsewhere: null });
  assert.ok(sameShape(new Map([[0, 3], [1, 2]]), new Map([[1, 2]])), 'specials aside');
  assert.ok(!sameShape(new Map([[1, 2]]), new Map([[1, 3]])));
  assert.ok(!sameShape(new Map([[1, 2]]), new Map([[1, 2], [2, 4]])));
  const arte = parseSonarrEpisodes([{ seasonNumber: 1, episodeNumber: 1, airDate: '2023-03-29' }, { seasonNumber: 1, episodeNumber: 2, airDate: '2023-05-30' }]);
  assert.ok(seasonStartsNear([day('2023-03-14'), day('2023-03-15')], arte.get(1)));
  assert.ok(!seasonStartsNear([day('2023-06-01')], arte.get(1)));
});

test('air dates: seasons are mapped one to one, episode numbers kept, or not at all', () => {
  const sonarr = new Map([[1, aired([1, '2022-09-21'], [2, '2022-09-21'])], [4, aired([1, '2026-09-17'], [2, '2026-09-17'])]]);
  assert.deepEqual([...mapSeasons(new Map([[1, aired([1, '2026-09-17'], [2, '2026-09-17'])]]), sonarr)!], [[1, 4]]);
  assert.equal(mapSeasons(new Map([[1, aired([1, '2026-09-17'], [2, '2026-10-01'])]]), sonarr), null, 'episode 2 airs another day there');
  assert.equal(mapSeasons(new Map([[1, []]]), sonarr), null, 'nothing dated: nothing safe');
  assert.equal(mapSeasons(new Map([[1, aired([1, '2030-01-01'])]]), sonarr), null, 'found nowhere');
  const twice = new Map([[1, aired([1, '2026-09-17'])], [2, aired([2, '2026-09-17'])]]);
  assert.equal(mapSeasons(twice, sonarr), null, 'two TMDB seasons in one Sonarr season');
  assert.ok(holds([{ tmdbSeason: 1, sonarrSeason: 4 }], new Map([[1, aired([1, '2026-09-17'])]]), sonarr));
  assert.ok(!holds([{ tmdbSeason: 1, sonarrSeason: 1 }], new Map([[1, aired([1, '2026-09-17'])]]), sonarr), 'TVDB reorganised');
  assert.ok(holds([{ tmdbSeason: 1, sonarrSeason: 9 }], new Map(), sonarr), 'nothing dated proves nothing');
  assert.ok(withinRun(new Map([[1, aired([1, '2026-09-17'])]]), '2022-09-21', '2026-09-17'));
  assert.ok(!withinRun(new Map([[1, aired([1, '2026-09-17'])]]), '2010-01-01', '2012-01-01'), 'ended long before');
  assert.ok(!withinRun(new Map([[1, aired([1, '2026-09-17'])]]), null, null), 'no first air date: not worth adding');
});

test('a show\'s family: the name before a colon, else its first word; creators and TVDB id read', () => {
  const links = parseShowLinks({ name: 'Monster: The Lizzie Borden Story', original_name: 'Monster: The Lizzie Borden Story', created_by: [{ id: 1 }, { id: 'x' }], external_ids: { tvdb_id: null } });
  assert.deepEqual(links, { name: 'Monster: The Lizzie Borden Story', originalName: 'Monster: The Lizzie Borden Story', creatorIds: [1], tvdbId: null });
  assert.deepEqual(familyTerms(links), ['Monster']);
  assert.deepEqual(familyTerms(parseShowLinks({ name: 'Berlin and the Lady with an Ermine', original_name: 'Berlín y la dama del armiño' })), ['Berlin', 'Berlín']);
  assert.deepEqual(familyTerms(parseShowLinks({ name: 'Up', original_name: 'up' })), [], 'too short to search');
});

const BERLIN: SeriesMapping = { tmdbId: 308014, tvdbId: 413033, tvdbTitle: 'Berlin (2023)', seasons: [{ tmdbSeason: 1, sonarrSeason: 2 }], createdAt: '2026-10-07T00:00:00.000Z' };

test('a request in Sonarr\'s numbering: its season mapped, a whole show as each mapped season, kept scopes alike', () => {
  const d: Dispatch = { mediaType: 'tv', tmdbId: 308014, season: null, episode: null, keepScopes: [{ mediaType: 'tv', tmdbId: 308014, season: 1, episode: 3 }] };
  assert.deepEqual(translate(d, BERLIN).map((x) => [x.season, x.episode, x.keepScopes.map((k) => [k.season, k.episode])]), [[2, null, [[2, 3]]]]);
  assert.deepEqual(translate({ ...d, season: 2, keepScopes: [] }, BERLIN), [], 'a season the mapping does not cover: nothing');
  assert.equal(toSonarrScope(BERLIN, null), 2, 'a whole show mapped onto one season is that season');
  assert.equal(toSonarrScope({ ...BERLIN, seasons: [...BERLIN.seasons, { tmdbSeason: 2, sonarrSeason: 3 }] }, null), null);
});

test('the mapping store: set, read, by TVDB series, replaced, removed', () => {
  const store = new SeriesMappingStore(openDb(':memory:'));
  store.set(BERLIN);
  assert.deepEqual(store.get(308014), BERLIN);
  assert.deepEqual(store.forTvdb(413033).map((x) => x.tmdbId), [308014]);
  store.set({ ...BERLIN, seasons: [{ tmdbSeason: 1, sonarrSeason: 3 }] });
  assert.deepEqual(store.get(308014)!.seasons, [{ tmdbSeason: 1, sonarrSeason: 3 }]);
  store.remove(308014);
  assert.equal(store.get(308014), null);
});

// ---- the download client

const SETTINGS = { SonarrUrl: 'http://sonarr', SonarrApiKey: 'k', SonarrRootFolderPath: '/tv', SonarrQualityProfileId: 5, SonarrLanguageProfileId: 0 } as unknown as Settings;

interface Show {
  name: string;
  originalName?: string;
  tvdbId?: number | null;
  imdbId?: string | null;
  firstAirDate?: string;
  creators?: number[];
  /** Air date of each episode, per season. */
  seasons?: Record<number, string[]>;
}

/** TMDB: the shows it knows, what a name search lists; every call recorded. */
function fakeTmdb(shows: Record<number, Show>, searches: Record<string, number[]> = {}) {
  const calls: string[] = [];
  const show = (id: number) => {
    const s = shows[id];
    if (!s) throw new Error(`TMDB 404 ${id}`);
    return s;
  };
  const client = {
    async tvExternalIds(id: number) {
      return { tvdb_id: show(id).tvdbId ?? null };
    },
    async details(_t: string, id: number) {
      const s = show(id);
      return { id, name: s.name, first_air_date: s.firstAirDate ?? null, external_ids: { imdb_id: s.imdbId ?? null } };
    },
    async show(id: number) {
      return { id, name: show(id).name, seasons: Object.entries(show(id).seasons ?? {}).map(([n, dates]) => ({ season_number: Number(n), episode_count: dates.length })) };
    },
    async seasonEpisodes(id: number, season: number) {
      const dates = show(id).seasons?.[season];
      if (!dates) throw new Error(`TMDB 404 ${id} S${season}`);
      return { episodes: dates.map((d, i) => ({ season_number: season, episode_number: i + 1, name: '', air_date: d })) };
    },
    async showLinks(id: number) {
      const s = show(id);
      return { id, name: s.name, original_name: s.originalName ?? s.name, created_by: (s.creators ?? []).map((c) => ({ id: c })), external_ids: { tvdb_id: s.tvdbId ?? null } };
    },
    async searchShows(query: string) {
      calls.push(`SEARCH ${query}`);
      return { results: (searches[query] ?? []).map((id) => ({ id, name: shows[id]?.name ?? '', media_type: 'tv' })) };
    },
  };
  return { calls, client: client as unknown as CachingTmdbClient };
}

const sonarrEpisode = (id: number, season: number, number: number, airDate: string, monitored = false) => ({ id, seasonNumber: season, episodeNumber: number, airDate, monitored, episodeFileId: id * 10 });

/** Sonarr: its series by TVDB id, their episodes by series id, what a lookup finds; every write recorded. */
function fakeSonarr() {
  const calls: string[] = [];
  const state = {
    series: [] as Json[],
    episodes: new Map<number, Json[]>(),
    lookups: new Map<number, Json>(),
    /** What Sonarr's own TMDB link finds. */
    tmdbLink: null as Json | null,
    /** The id a series added for a TVDB id gets. */
    ids: new Map<number, number>(),
    /** Reads still showing Sonarr's post-add (addOptions). */
    postAddReads: 0,
  };
  const seasonsOn = (body: Json) => (body.seasons as Json[] ?? []).filter((s) => s.monitored).map((s) => s.seasonNumber).join(',');
  const client = {
    async seriesByTvdb(_u: string, _k: string, tvdbId: number) {
      const s = state.series.find((x) => x.tvdbId === tvdbId);
      if (!s) return null;
      if (state.postAddReads > 0) {
        state.postAddReads--;
        return structuredClone({ ...s, addOptions: { monitor: 'none' } });
      }
      return structuredClone(s);
    },
    async lookupSeries(_u: string, _k: string, tvdbId: number) {
      return structuredClone(state.lookups.get(tvdbId) ?? null);
    },
    async lookupSeriesByTmdb(_u: string, _k: string, tmdbId: number) {
      calls.push(`LOOKUP tmdb:${tmdbId}`);
      return state.tmdbLink;
    },
    async lookupSeriesByImdb() {
      return null;
    },
    async addSeries(_u: string, _k: string, body: Json) {
      calls.push(`ADD series ${body.tvdbId} seasons=[${seasonsOn(body)}] new=${body.monitorNewItems}`);
      state.series.push({ ...structuredClone(body), id: state.ids.get(body.tvdbId as number) ?? 99 });
    },
    async updateSeries(_u: string, _k: string, id: number, body: Json) {
      calls.push(`PUT series ${id} seasons=[${seasonsOn(body)}]`);
      const s = state.series.find((x) => x.id === id)!;
      Object.assign(s, structuredClone(body));
      delete s.addOptions;
    },
    async episodes(_u: string, _k: string, seriesId: number) {
      return structuredClone(state.episodes.get(seriesId) ?? []);
    },
    async setEpisodesMonitored(_u: string, _k: string, ids: number[], monitored: boolean) {
      calls.push(`MONITOR ${[...ids].sort((a, b) => a - b).join(',')} ${monitored}`);
      for (const list of state.episodes.values()) for (const e of list) if (ids.includes(e.id as number)) e.monitored = monitored;
    },
    async command(_u: string, _k: string, body: Json) {
      calls.push(`COMMAND ${body.name}${body.seasonNumber !== undefined ? ` S${body.seasonNumber}` : ''}${body.episodeIds ? ` ${JSON.stringify(body.episodeIds)}` : ''}`);
    },
    async queue() {
      return { records: [] };
    },
    async deleteQueueItem(_u: string, _k: string, id: number) {
      calls.push(`DELETE queue ${id}`);
    },
    async deleteEpisodeFile(_u: string, _k: string, id: number) {
      calls.push(`DELETE episodefile ${id}`);
    },
    async deleteSeries(_u: string, _k: string, id: number, deleteFiles: boolean) {
      calls.push(`DELETE series ${id} files=${deleteFiles}`);
      state.series = state.series.filter((x) => x.id !== id);
    },
    async moveSeries(_u: string, _k: string, ids: number[], root: string) {
      calls.push(`MOVE series ${ids.join(',')} to ${root}`);
    },
  };
  return { calls, state, client: client as unknown as ServarrClient };
}

// "Berlin (2023)" on TVDB: season 1 from 2023-12-29, season 2 (TMDB's "Berlin and the Lady with an Ermine") on 2026-05-15.
const berlinSeries = (): Json => ({
  id: 7, title: 'Berlin (2023)', tvdbId: 413033, monitored: true,
  seasons: [{ seasonNumber: 1, monitored: false }, { seasonNumber: 2, monitored: false }],
});
const berlinEpisodes = () => [1, 2, 3].map((n) => sonarrEpisode(n, 1, n, '2023-12-29')).concat([1, 2, 3].map((n) => sonarrEpisode(100 + n, 2, n, '2026-05-15')));

const berlinOnTmdb = () => fakeTmdb({
  // No TVDB id, an IMDb id Sonarr does not know, no Sonarr link - but TMDB's "Berlin" (same creators) is TVDB 413033.
  308014: { name: 'Berlin and the Lady with an Ermine', originalName: 'Berlín y la dama del armiño', imdbId: 'tt42178219', firstAirDate: '2026-05-15', creators: [1, 2], seasons: { 1: ['2026-05-15', '2026-05-15', '2026-05-15'] } },
  146176: { name: 'Berlin', tvdbId: 413033, creators: [1] },
  61889: { name: 'Babylon Berlin', tvdbId: 327550, creators: [99] },
}, { Berlin: [308014, 146176, 61889] });

const berlinDispatch = (season: number | null, episode: number | null = null): Dispatch =>
  ({ mediaType: 'tv', tmdbId: 308014, season, episode, keepScopes: [], title: 'Berlin and the Lady with an Ermine' });

/** mappings null: no mapping store (such shows are refused). */
function client(sonarr: ReturnType<typeof fakeSonarr>, tmdb: ReturnType<typeof fakeTmdb>, mappings: SeriesMappingStore | null = new SeriesMappingStore(openDb(':memory:'))) {
  const logged: string[] = [];
  const c = new ServarrDownloadClient({ servarr: sonarr.client, tmdb: tmdb.client, settings: () => SETTINGS, settle: async () => undefined, mappings: mappings ?? undefined, log: (m) => logged.push(m) });
  return { c, mappings, logged };
}

test('Berlin, added by hand: found through its TMDB family, mapped onto season 2, which alone is monitored and searched', async () => {
  const sonarr = fakeSonarr();
  sonarr.state.series = [berlinSeries()];
  sonarr.state.episodes.set(7, berlinEpisodes());
  const { c, mappings, logged } = client(sonarr, berlinOnTmdb());
  await c.dispatch(berlinDispatch(1));
  assert.deepEqual(mappings!.get(308014)!.seasons, [{ tmdbSeason: 1, sonarrSeason: 2 }]);
  assert.equal(mappings!.get(308014)!.tvdbId, 413033);
  assert.deepEqual(sonarr.calls.filter((x) => !x.startsWith('LOOKUP')), ['PUT series 7 seasons=[2]', 'MONITOR 101,102,103 true', 'COMMAND SeasonSearch S2']);
  assert.match(logged[0]!, /TMDB show 308014 .* onto TVDB series 413033 .*1 → 2/);
});

test('a whole-show request of a mapped show is its season, never the whole series', async () => {
  const sonarr = fakeSonarr();
  sonarr.state.series = [berlinSeries()];
  sonarr.state.episodes.set(7, berlinEpisodes());
  const { c } = client(sonarr, berlinOnTmdb());
  await c.dispatch(berlinDispatch(null));
  assert.ok(sonarr.calls.includes('COMMAND SeasonSearch S2'));
  assert.ok(!sonarr.calls.some((x) => x.includes('SeriesSearch') || /seasons=\[1/.test(x)), JSON.stringify(sonarr.calls));
  assert.equal(sonarr.state.series[0]!.monitorNewItems, undefined, 'the host does not follow its new seasons for this show');
});

test('a known mapping is used straight away: an episode is searched in Sonarr\'s numbering, no family looked for', async () => {
  const sonarr = fakeSonarr();
  sonarr.state.series = [berlinSeries()];
  sonarr.state.episodes.set(7, berlinEpisodes());
  const tmdb = berlinOnTmdb();
  const { c, mappings } = client(sonarr, tmdb);
  mappings!.set(BERLIN);
  await c.dispatch(berlinDispatch(1, 2));
  assert.equal(sonarr.calls.at(-1), 'COMMAND EpisodeSearch [102]');
  assert.deepEqual(tmdb.calls, [], 'no TMDB search');
});

test('Monster: The Lizzie Borden Story: Sonarr\'s TMDB link, added inert, checked by air dates, then season 4 alone requested', async () => {
  const sonarr = fakeSonarr();
  const lookup = { title: 'Monster (2022)', tvdbId: 389492, firstAired: '2022-09-21T00:00:00Z', lastAired: '2026-09-17T00:00:00Z', seasons: [{ seasonNumber: 1 }, { seasonNumber: 4 }] };
  sonarr.state.tmdbLink = lookup;
  sonarr.state.lookups.set(389492, lookup);
  sonarr.state.ids.set(389492, 50);
  sonarr.state.postAddReads = 1;
  sonarr.state.episodes.set(50, [sonarrEpisode(1, 1, 1, '2022-09-21'), sonarrEpisode(2, 1, 2, '2022-09-21'), sonarrEpisode(41, 4, 1, '2026-09-17'), sonarrEpisode(42, 4, 2, '2026-09-17')]);
  const tmdb = fakeTmdb({ 299939: { name: 'Monster: The Lizzie Borden Story', firstAirDate: '2026-09-17', seasons: { 1: ['2026-09-17', '2026-09-17'] } } });
  const { c, mappings } = client(sonarr, tmdb);
  await c.dispatch({ mediaType: 'tv', tmdbId: 299939, season: 1, episode: null, keepScopes: [], title: 'Monster: The Lizzie Borden Story' });
  assert.equal(sonarr.calls.find((x) => x.startsWith('ADD')), 'ADD series 389492 seasons=[] new=none', 'inert: nothing monitored, no new season followed');
  assert.deepEqual(mappings!.get(299939)!.seasons, [{ tmdbSeason: 1, sonarrSeason: 4 }]);
  assert.ok(sonarr.calls.includes('MONITOR 41,42 true'));
  assert.equal(sonarr.calls.at(-1), 'COMMAND SeasonSearch S4');
  assert.ok(!sonarr.calls.some((x) => x.startsWith('DELETE')), 'kept');
});

test('a candidate whose episodes do not match is removed again and the request refused, nothing searched nor mapped', async () => {
  const sonarr = fakeSonarr();
  sonarr.state.lookups.set(413033, { title: 'Berlin (2023)', tvdbId: 413033, firstAired: '2023-12-29T00:00:00Z', seasons: [] });
  sonarr.state.ids.set(413033, 7);
  // Only season 1 listed: nothing airs on 2026-05-15.
  sonarr.state.episodes.set(7, [sonarrEpisode(1, 1, 1, '2023-12-29')]);
  const { c, mappings } = client(sonarr, berlinOnTmdb());
  await assert.rejects(c.dispatch(berlinDispatch(1)), /by hand/);
  assert.ok(sonarr.calls.includes('DELETE series 7 files=false'));
  assert.ok(!sonarr.calls.some((x) => x.startsWith('COMMAND')));
  assert.equal(mappings!.get(308014), null);
});

test('the series TMDB links to, with other seasons: refused without a mapping store, mapped with one', async () => {
  const tmdbOf = () => fakeTmdb({ 308014: { name: 'Berlin and the Lady with an Ermine', tvdbId: 413033, firstAirDate: '2026-05-15', seasons: { 1: ['2026-05-15', '2026-05-15', '2026-05-15'] } } });
  const bare = fakeSonarr();
  bare.state.series = [berlinSeries()];
  bare.state.episodes.set(7, berlinEpisodes());
  await assert.rejects(client(bare, tmdbOf(), null).c.dispatch(berlinDispatch(1)), /TMDB season 1 of "Berlin and the Lady with an Ermine" is season 2 of "Berlin \(2023\)"/);
  assert.ok(!bare.calls.some((x) => x.startsWith('PUT') || x.startsWith('COMMAND')), 'nothing touched');
  const mapped = fakeSonarr();
  mapped.state.series = [berlinSeries()];
  mapped.state.episodes.set(7, berlinEpisodes());
  const { c, mappings } = client(mapped, tmdbOf());
  await c.dispatch(berlinDispatch(1));
  assert.equal(mappings!.get(308014)!.seasons[0]!.sonarrSeason, 2);
  assert.equal(mapped.calls.at(-1), 'COMMAND SeasonSearch S2');
});

test('a TVDB series about to be added that starts apart is not the show: refused without a mapping store, nothing added', async () => {
  const sonarr = fakeSonarr();
  sonarr.state.lookups.set(389492, { title: 'Monster (2022)', tvdbId: 389492, firstAired: '2022-09-21T00:00:00Z', seasons: [] });
  const tmdb = fakeTmdb({ 299939: { name: 'Monster: The Lizzie Borden Story', tvdbId: 389492, firstAirDate: '2026-09-17', seasons: { 1: ['2026-09-17'] } } });
  await assert.rejects(client(sonarr, tmdb, null).c.dispatch({ mediaType: 'tv', tmdbId: 299939, season: 1, episode: null, keepScopes: [], title: 'Lizzie' }), /first aired 2026-09-17.*first aired 2022-09-21/);
  assert.ok(!sonarr.calls.some((x) => x.startsWith('ADD')));
});

test('a fresh add whose episodes turn out to be other seasons is removed again before any search', async () => {
  const sonarr = fakeSonarr();
  sonarr.state.lookups.set(500, { title: 'Show', tvdbId: 500, firstAired: '2020-01-10T00:00:00Z', seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }] });
  sonarr.state.ids.set(500, 9);
  sonarr.state.episodes.set(9, [sonarrEpisode(1, 1, 1, '2020-01-10'), sonarrEpisode(2, 2, 1, '2021-01-10')]);
  const tmdb = fakeTmdb({ 3: { name: 'Show', tvdbId: 500, firstAirDate: '2020-01-10', seasons: { 1: ['2020-01-10'], 2: ['2023-06-01'] } } });
  await assert.rejects(client(sonarr, tmdb, null).c.dispatch({ mediaType: 'tv', tmdbId: 3, season: 2, episode: null, keepScopes: [] }), /TMDB season 2 .*\(other air dates\)/);
  assert.ok(sonarr.calls.includes('DELETE series 9 files=false'));
  assert.ok(!sonarr.calls.some((x) => x.startsWith('COMMAND')));
});

test('21/12/2026: a TVDB series starting a month after TMDB\'s show is added and searched (Nourrices)', async () => {
  const sonarr = fakeSonarr();
  sonarr.state.lookups.set(482710, { title: 'Swapped', tvdbId: 482710, firstAired: '2027-01-06T00:00:00Z', seasons: [{ seasonNumber: 1 }] });
  sonarr.state.ids.set(482710, 12);
  sonarr.state.episodes.set(12, ['2027-01-06', '2027-01-06', '2027-01-13'].map((d, k) => sonarrEpisode(120 + k, 1, k + 1, d)));
  const tmdb = fakeTmdb({ 300923: { name: 'Nourrices', tvdbId: 482710, firstAirDate: '2026-12-01', seasons: { 1: ['2026-12-01', '2026-12-01', '2026-12-08'] } } });
  await client(sonarr, tmdb, null).c.dispatch({ mediaType: 'tv', tmdbId: 300923, season: 1, episode: null, keepScopes: [], title: 'Nourrices' });
  assert.ok(sonarr.calls.some((x) => x.startsWith('ADD series 482710')));
  assert.equal(sonarr.calls.at(-1), 'COMMAND SeasonSearch S1');
});

test('21/12/2026: a season on other days but the same shape and start is that season (Au nom du maintien de l\'ordre); another start is not', async () => {
  const world = (tmdbDates: string[]) => {
    const sonarr = fakeSonarr();
    sonarr.state.series = [{ id: 8, title: 'In the name of law and order', tvdbId: 433180, monitored: true, seasons: [{ seasonNumber: 1, monitored: false }] }];
    sonarr.state.episodes.set(8, [sonarrEpisode(81, 1, 1, '2023-03-29'), sonarrEpisode(82, 1, 2, '2023-05-30')]);
    const tmdb = fakeTmdb({ 223289: { name: 'Au nom du maintien de l\'ordre', tvdbId: 433180, firstAirDate: tmdbDates[0], seasons: { 1: tmdbDates } } });
    return { sonarr, run: () => client(sonarr, tmdb, null).c.dispatch({ mediaType: 'tv', tmdbId: 223289, season: 1, episode: null, keepScopes: [], title: 'Au nom' }) };
  };
  const same = world(['2023-03-14', '2023-03-15']);
  await same.run();
  assert.equal(same.sonarr.calls.at(-1), 'COMMAND SeasonSearch S1');
  const apart = world(['2021-01-10', '2021-01-11']);
  await assert.rejects(apart.run(), /\(other air dates\)/);
  assert.ok(!apart.sonarr.calls.some((x) => x.startsWith('COMMAND')));
});

test('purging a mapped whole show takes its season only: its files go, the host series and its other seasons stay', async () => {
  const sonarr = fakeSonarr();
  sonarr.state.series = [{ ...berlinSeries(), seasons: [{ seasonNumber: 1, monitored: true }, { seasonNumber: 2, monitored: true }] }];
  sonarr.state.episodes.set(7, berlinEpisodes());
  const { c, mappings } = client(sonarr, berlinOnTmdb());
  mappings!.set(BERLIN);
  assert.ok(await c.purge(berlinDispatch(null)));
  assert.ok(!sonarr.calls.some((x) => x.startsWith('DELETE series')), JSON.stringify(sonarr.calls));
  assert.deepEqual(sonarr.calls.filter((x) => x.startsWith('DELETE episodefile')), ['DELETE episodefile 1010', 'DELETE episodefile 1020', 'DELETE episodefile 1030']);
  assert.deepEqual((sonarr.state.series[0]!.seasons as Json[]).map((s) => [s.seasonNumber, s.monitored]), [[1, true], [2, false]]);
});

test('cancelling a mapped season releases that season only, files kept; a rescan goes to the host series', async () => {
  const sonarr = fakeSonarr();
  sonarr.state.series = [{ ...berlinSeries(), seasons: [{ seasonNumber: 1, monitored: true }, { seasonNumber: 2, monitored: true }] }];
  sonarr.state.episodes.set(7, berlinEpisodes().map((e) => ({ ...e, monitored: true })));
  const { c, mappings } = client(sonarr, berlinOnTmdb());
  mappings!.set(BERLIN);
  await c.cancel(berlinDispatch(1));
  assert.deepEqual((sonarr.state.series[0]!.seasons as Json[]).map((s) => [s.seasonNumber, s.monitored]), [[1, true], [2, false]]);
  assert.ok(!sonarr.calls.some((x) => x.startsWith('DELETE')), 'a cancellation deletes nothing');
  await c.rescan(berlinDispatch(1));
  assert.equal(sonarr.calls.at(-1), 'COMMAND RescanSeries');
});

test('the status and the stalled recovery read a mapped show in its host series, in Sonarr\'s numbering', async () => {
  const { c, mappings } = client(fakeSonarr(), berlinOnTmdb());
  assert.equal(await c.sonarrScopeOf({ mediaType: 'tv', tmdbId: 308014, season: 1, episode: null }), null, 'not mapped, no TVDB id at TMDB');
  mappings!.set(BERLIN);
  assert.deepEqual(await c.sonarrScopeOf({ mediaType: 'tv', tmdbId: 308014, season: 1, episode: 2 }), { tvdbId: 413033, season: 2 });
  assert.deepEqual(await c.sonarrScopeOf({ mediaType: 'tv', tmdbId: 308014, season: null, episode: null }), { tvdbId: 413033, season: 2 });
  assert.equal(await c.sonarrScopeOf({ mediaType: 'tv', tmdbId: 308014, season: 5, episode: null }), null, 'a season it does not map');
});

// ---- the library, as the members see it

test('the library: a mapped show is its season of the host series; the host does not count it as its own', () => {
  const db = openDb(':memory:');
  const mappings = new SeriesMappingStore(db);
  const index = new LibraryIndex(db, mappings);
  const at = new Date('2026-10-07T00:00:00Z');
  const entry = (itemId: string, type: 'Series' | 'Season' | 'Episode', f: { tmdbId?: number; tvdbId?: number; season?: number; episode?: number; size?: number } = {}) => ({
    itemId, type, name: itemId, tmdbId: f.tmdbId ?? null, tvdbId: f.tvdbId ?? null, seriesId: type === 'Series' ? null : 's', seasonId: type === 'Episode' ? `s${f.season}` : null,
    seasonNumber: f.season ?? null, episodeNumber: f.episode ?? null, sizeBytes: f.size ?? null,
  });
  index.upsert([
    entry('s', 'Series', { tmdbId: 146176, tvdbId: 413033 }),
    entry('s1', 'Season', { season: 1 }), entry('s2', 'Season', { season: 2 }),
    entry('e11', 'Episode', { season: 1, episode: 1, size: 100 }), entry('e21', 'Episode', { season: 2, episode: 1, size: 7 }), entry('e22', 'Episode', { season: 2, episode: 2, size: 3 }),
  ], at);
  assert.equal(index.findItemId('tv', 308014), null, 'not mapped yet');
  mappings.set(BERLIN);
  assert.equal(index.findItemId('tv', 308014), 's2', 'the season, never the whole series');
  assert.equal(index.findEpisodeItemId(308014, 1, 2), 'e22');
  assert.equal(index.getSizeBytes('tv', 308014), 10);
  assert.equal(index.getSizeBytes('tv', 146176), 100, 'the host keeps its own seasons only');
  assert.deepEqual(index.listEpisodeKeys(308014), [{ season: 1, episode: 1 }, { season: 1, episode: 2 }]);
  assert.deepEqual(index.listEpisodeKeys(146176), [{ season: 1, episode: 1 }]);
  assert.deepEqual(index.listLibraryMedia().map((x) => [x.jellyfinItemId, x.tmdbId, x.season]), [['s1', 146176, 1], ['s2', 308014, 1]]);
});

await run();
