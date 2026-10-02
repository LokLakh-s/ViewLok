// The catalogue: TMDB's answers read as JellyCrowd reads them (TmdbResponseParser), the parental
// control (Jellyfin's rating scores, a child's age), and Catalog/… against a fake TMDB: the calls,
// "on the server" from the library index, "requested" from the requests, the 503s.
//
// Run with: npm test

import { findLanguageInfo, ratingScore, threeLetterOf } from '../src/catalog/jellyfin-localization.js';
import { mergeTvGenres, withStandUp, parseCertifications, parseCombinedCredits, parseDetails, parseResults, parseTopPersonId, parseWatchProviders } from '../src/catalog/parse.js';
import { allowedGenres, certificationFor, combine, isAllowed, ratingsFor, restrictionFor, strictest, visibleGenres } from '../src/catalog/restriction.js';
import { searchQueries } from '../src/catalog/queries.js';
import { concerns, cutInParts, partsConcerned, twins } from '../src/catalog/sagas.js';
import { sameFolder } from '../src/catalog/saga-registry.js';
import { aggregateRecommendations, orderByDate, orderUpcoming } from '../src/catalog/service.js';
import { newItem } from '../src/catalog/parse.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers, tmdbPage } from './helpers/members.js';

const movie = (id: number, extra: Record<string, unknown> = {}) => ({ id, media_type: 'movie', title: `Movie ${id}`, release_date: '2026-11-01', vote_average: 7, ...extra });
const show = (id: number, extra: Record<string, unknown> = {}) => ({ id, media_type: 'tv', name: `Show ${id}`, first_air_date: '2026-11-02', vote_average: 8, ...extra });

test('parse: titles by type, people left out, empty strings absent, original title only when it differs', () => {
  const items = parseResults({ results: [movie(1, { original_title: 'Movie 1' }), show(2, { original_name: 'Série 2', overview: '' }), { id: 3, media_type: 'person', name: 'X' }] });
  assert.deepEqual(items.map((i) => [i.MediaType, i.TmdbId, i.Title]), [['movie', 1, 'Movie 1'], ['tv', 2, 'Show 2']]);
  assert.equal(items[0]!.OriginalTitle, null);
  assert.equal(items[1]!.OriginalTitle, 'Série 2');
  assert.equal(items[1]!.Overview, null);
  assert.equal(parseResults({ results: [{ id: 4, title: 'No type' }] }, 'movie')[0]!.Title, 'No type', 'a default type for lists without one');
  assert.deepEqual(Object.keys(items[0]!), ['TmdbId', 'MediaType', 'Title', 'Overview', 'PosterPath', 'BackdropPath', 'ReleaseDate', 'VoteAverage', 'Available',
    'JellyfinItemId', 'Genres', 'Cast', 'Directors', 'Writers', 'OriginalTitle', 'OriginalLanguage', 'Runtime', 'ImdbId', 'CollectionId', 'SeasonNumber',
    'EpisodeNumber', 'EpisodeName', 'Requested'], 'CatalogItem.cs order');
});

test('parse: details with credits (cast by billing order, 15; directors or creators; writers, 3), runtime, IMDb, saga', () => {
  const cast = Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, name: `Actor ${i}`, order: 19 - i, character: `R${i}`, profile_path: i === 19 ? '/p.jpg' : null }));
  const d = parseDetails({
    id: 9, title: 'Nine', runtime: 120, genres: [{ id: 1, name: 'Drame' }], belongs_to_collection: { id: 77 }, external_ids: { imdb_id: 'tt9' },
    credits: { cast, crew: [
      { id: 1, name: 'Dir', job: 'Director' }, { id: 1, name: 'Dir', job: 'Director' }, { id: 2, name: 'W1', department: 'Writing' },
      { id: 3, name: 'W2', job: 'Screenplay' }, { id: 4, name: 'W3', job: 'Story' }, { id: 5, name: 'W4', job: 'Writer' },
    ] },
  }, 'movie')!;
  assert.equal(d.Cast.length, 15);
  assert.equal(d.Cast[0]!.Name, 'Actor 19');
  assert.equal(d.Cast[0]!.ProfilePath, '/p.jpg');
  assert.deepEqual(d.Directors.map((x) => x.Name), ['Dir']);
  assert.deepEqual(d.Writers.map((x) => x.Name), ['W1', 'W2', 'W3']);
  assert.equal(d.Runtime, 120);
  assert.equal(d.ImdbId, 'tt9');
  assert.equal(d.CollectionId, 77);
  assert.deepEqual(d.Genres, ['Drame']);
  const tv = parseDetails({ id: 5, name: 'Five', episode_run_time: [0, 42], created_by: [{ id: 8, name: 'Creator' }] }, 'tv')!;
  assert.equal(tv.Runtime, 42);
  assert.deepEqual(tv.Directors.map((x) => x.Name), ['Creator']);
});

test('parse: a person at the top of a search; a filmography (cast and crew once each, by popularity)', () => {
  assert.equal(parseTopPersonId({ results: [{ id: 31, media_type: 'person' }, movie(1)] }), 31);
  assert.equal(parseTopPersonId({ results: [movie(1), { id: 31, media_type: 'person' }] }), null);
  const f = parseCombinedCredits({ cast: [movie(1, { popularity: 1 }), show(2, { popularity: 9 })], crew: [movie(1, { popularity: 50 }), movie(3, { popularity: 5 })] }, 80);
  assert.deepEqual(f.map((i) => i.TmdbId), [2, 3, 1], 'the first popularity seen for a title counts');
});

test('parse: certifications by country (upper case, duplicates and blanks out), providers by priority, TV genres merged', () => {
  const certs = parseCertifications({ results: [{ iso_3166_1: 'fr', release_dates: [{ certification: '12' }, { certification: ' 12 ' }, { certification: '' }] }, { iso_3166_1: 'US', release_dates: [{ certification: 'PG-13' }] }] }, true);
  assert.deepEqual([...certs.entries()], [['FR', ['12']], ['US', ['PG-13']]]);
  assert.deepEqual([...parseCertifications({ results: [{ iso_3166_1: 'FR', rating: '16' }] }, false).entries()], [['FR', ['16']]]);
  assert.deepEqual(parseWatchProviders({ results: [{ provider_id: 2, provider_name: 'B', display_priority: 5 }, { provider_id: 1, provider_name: 'A', display_priority: 1 }, { provider_id: 3 }] }).map((p) => p.Id), [1, 2]);
  const merged = mergeTvGenres([{ Id: 37, Name: 'Western' }, { Id: 35, Name: 'Comédie' }], [{ Id: 27, Name: 'Horreur' }]);
  assert.deepEqual(merged.map((g) => g.Name), ['Comédie', 'Horreur', 'Thriller', 'Western'], 'Thriller in English without the movie list name');
  // The merged genres' halves apart (20/10/2026), under the films' ids and names; the merged one's halves without them.
  const apart = mergeTvGenres([{ Id: 10765, Name: 'Science-Fiction & Fantastique' }, { Id: 10759, Name: 'Action & Adventure' }, { Id: 18, Name: 'Drame' }],
    [{ Id: 878, Name: 'Science-Fiction' }, { Id: 14, Name: 'Fantastique' }, { Id: 28, Name: 'Action' }, { Id: 12, Name: 'Aventure' }]);
  assert.deepEqual(apart.filter((g) => [878, 14, 28, 12, 10765, 10759].includes(g.Id)).map((g) => g.Name), ['Action', 'Aventure', 'Fantastique', 'Science-Fiction']);
  assert.deepEqual(mergeTvGenres([{ Id: 10765, Name: 'Sci-Fi & Fantasy' }], []).filter((g) => g.Id === 878 || g.Id === 14).map((g) => g.Name), ['Fantasy', 'Sci-Fi']);
  // ViewLok's « Spectacles » (27/10/2026), in its place by name, once.
  const shows = withStandUp([{ Id: 99, Name: 'Documentaire' }, { Id: 10770, Name: 'Téléfilm' }, { Id: 35, Name: 'Comédie' }], 'fr-FR');
  assert.deepEqual(shows.map((g) => g.Name), ['Comédie', 'Documentaire', 'Spectacles', 'Téléfilm']);
  assert.deepEqual(withStandUp(shows, 'fr-FR'), shows);
  assert.equal(withStandUp([], 'en-US')[0]!.Name, 'Stand-up');
});

test("parse: a show's merged genres, the second half with its keywords, the first otherwise, named as the films' genres", () => {
  const show = (keywords: number[], names?: Map<number, string>) => parseDetails({ id: 1, name: 'X', keywords: { results: keywords.map((id) => ({ id, name: String(id) })) },
    genres: [{ id: 10765, name: 'Science-Fiction & Fantastique' }, { id: 10759, name: 'Action & Adventure' }, { id: 18, name: 'Drame' }] }, 'tv', names);
  assert.deepEqual(show([293198])?.Genres, ['Fantastique', 'Action', 'Drame']);
  assert.deepEqual(show([9951, 12988])?.Genres, ['Science-Fiction', 'Adventure', 'Drame'], 'no names: the merged name\'s halves');
  assert.deepEqual(show([12988], new Map([[878, 'Science-Fiction'], [12, 'Aventure']]))?.Genres, ['Science-Fiction', 'Aventure', 'Drame']);
});

test("Jellyfin 12.1's rating scores: country, US, every system, numbers, 'Rated', separators, lists", () => {
  assert.deepEqual(ratingScore('12', 'FR', 'FR'), { score: 12, subScore: null });
  assert.deepEqual(ratingScore('U', 'FR', 'FR'), { score: 0, subScore: null });
  assert.deepEqual(ratingScore('PG-13', 'US', 'FR'), { score: 13, subScore: 0 });
  assert.deepEqual(ratingScore('TV-MA', 'FR', 'FR'), ratingScore('TV-MA', 'US', 'FR'), 'not French: the US system');
  assert.deepEqual(ratingScore('18+', 'FR', 'FR'), { score: 18, subScore: null });
  assert.deepEqual(ratingScore('Rated R', 'US', 'FR'), ratingScore('R', 'US', 'FR'));
  assert.equal(ratingScore('NR', 'US', 'FR'), null, 'unrated');
  assert.deepEqual(ratingScore('FR-12', 'FR', 'FR'), { score: 12, subScore: null }, 'the country prefix');
  assert.deepEqual(ratingScore('US:PG-13', null, 'FR'), { score: 13, subScore: 0 });
  assert.deepEqual(ratingScore('12 / 16', 'FR', 'FR'), { score: 12, subScore: null }, 'the first that resolves in a list');
  assert.equal(threeLetterOf(findLanguageInfo('fr')), 'fra');
  assert.equal(findLanguageInfo('French')?.twoLetter, 'fr');
  assert.equal(threeLetterOf(findLanguageInfo('en')), 'eng');
});

test('restriction: the lowest limit wins, a child blocks unrated titles, the verdict by score then sub-score', () => {
  const r = combine(13, 0, false, false, 10);
  assert.deepEqual(r, { maxScore: 10, maxSubScore: null, blockUnratedMovies: true, blockUnratedShows: true, childMaxAge: 10 });
  assert.equal(combine(8, 1, false, false, 10).maxScore, 8, 'Jellyfin\'s lower limit stays');
  assert.equal(isAllowed(r, 10, 5, true), true);
  assert.equal(isAllowed(r, 12, null, true), false);
  assert.equal(isAllowed(r, null, null, false), false, 'unrated blocked for a child');
  const pg13 = combine(13, 0, false, false, null);
  assert.equal(isAllowed(pg13, 13, 0, true), true);
  assert.equal(isAllowed(pg13, 13, 1, true), false);
  assert.equal(isAllowed(pg13, null, null, true), true);
  assert.deepEqual(ratingsFor(new Map([['US', ['R']], ['DE', ['16']]]), 'FR'), { country: 'US', ratings: ['R'] });
  assert.deepEqual(ratingsFor(new Map(), null), { country: 'US', ratings: [] });
  assert.deepEqual(strictest([{ score: 12, subScore: null }, { score: 16, subScore: 0 }, { score: 16, subScore: 2 }]), { score: 16, subScore: 2 });
  assert.equal(restrictionFor({ IsAdministrator: true }, 10).childMaxAge, null, 'an administrator is never a child');
  assert.equal(restrictionFor({ BlockUnratedItems: ['Series'] }, null).blockUnratedShows, true);
});

test("a child's catalogue: certification ladders rounded up to 0, 10, 12, 16; Horror hidden and left out of the asked genres", () => {
  assert.deepEqual(certificationFor('fr', 3), { country: 'FR', certification: '10' });
  assert.deepEqual(certificationFor(null, 0), { country: 'US', certification: 'G' });
  assert.deepEqual(certificationFor('JP', 14), { country: 'US', certification: 'R' });
  assert.equal(allowedGenres('27,35'), '35');
  assert.equal(allowedGenres('27'), null);
  assert.deepEqual(visibleGenres([{ Id: 27, Name: 'Horreur' }, { Id: 35, Name: 'Comédie' }]).map((g) => g.Id), [35]);
});

test('search in pieces: the typed words, then without the part\'s number, then each piece around « - » or « : »', () => {
  const typed = 'La Révolution française - 2ème partie : Les Années terribles';
  assert.deepEqual(searchQueries(typed), [typed, 'La Révolution française Les Années terribles', 'La Révolution française', 'Les Années terribles']);
  assert.deepEqual(searchQueries('Kill Bill Vol. 2'), ['Kill Bill Vol. 2', 'Kill Bill']);
  assert.deepEqual(searchQueries('Dune: Part Two'), ['Dune: Part Two', 'Dune']);
  assert.deepEqual(searchQueries('Les Misérables, seconde partie'), ['Les Misérables, seconde partie', 'Les Misérables']);
  assert.deepEqual(searchQueries('Le Parrain – IIe partie'), ['Le Parrain – IIe partie', 'Le Parrain']);
  assert.deepEqual(searchQueries('ÉTÉ 85 2e partie'), ['ÉTÉ 85 2e partie', 'ÉTÉ 85']);
  assert.deepEqual(searchQueries('Spider-Man'), ['Spider-Man'], 'a dash without spaces joins a name');
  assert.deepEqual(searchQueries('Partie de campagne'), ['Partie de campagne'], 'a word, not a part');
  assert.deepEqual(searchQueries('Matrix'), ['Matrix']);
  assert.equal(searchQueries('Un - Deux - Trois - Quatre - Cinq').length, 4, 'four searches at most');
});

test('sagas: a series with a film of the same name and year is one; the parts the words concern', () => {
  const film = newItem({ TmdbId: 4228, MediaType: 'movie', Title: 'La Révolution française', ReleaseDate: '1989-05-10' });
  const saga = newItem({ TmdbId: 292496, MediaType: 'tv', Title: 'La Révolution Française', ReleaseDate: '1989-10-25' });
  assert.ok(twins(film, saga), 'the name without accents nor case, the same year');
  assert.ok(!twins(film, { ...saga, ReleaseDate: '1990-01-01' }), 'another year: another title');
  assert.ok(!twins(film, { ...saga, Title: 'Sherlock' }));
  assert.ok(twins(film, { ...saga, Title: 'The French Revolution', OriginalTitle: 'La Révolution française' }), 'by the original name');
  assert.ok(cutInParts(335, 2), '« La Révolution française »: 335 minutes in two parts');
  assert.ok(cutInParts(240, 4), 'an hour a part');
  assert.ok(!cutInParts(240, 8), '« YAGA » (12/11/2026): eight half-hour episodes, whatever the twin\'s length');
  assert.ok(!cutInParts(170, 2), 'a twin under 3 hours');
  assert.ok(!cutInParts(null, 2), 'its length unknown');
  assert.ok(!cutInParts(900, 13), 'more than 12 parts');
  assert.ok(concerns('revolution FRANÇAISE 2ème partie', ['La Révolution française']), 'the part\'s number left aside');
  assert.ok(!concerns('Les Années terribles', ['La Révolution française']));
  const parts = [
    { SeasonNumber: 1, EpisodeNumber: 1, Name: 'Les Années Lumière' },
    { SeasonNumber: 1, EpisodeNumber: 2, Name: 'Les Années Terribles' },
  ];
  const numbers = (q: string) => partsConcerned(q, saga, film, parts).map((p) => p.EpisodeNumber);
  assert.deepEqual(numbers('La Révolution française'), [1, 2], 'the saga named: all its parts');
  assert.deepEqual(numbers('Les Années terribles'), [2]);
  assert.deepEqual(numbers('La Révolution française Les Années terribles'), [2]);
  assert.deepEqual(numbers('Les Années'), [1, 2]);
  assert.deepEqual(numbers('Danton'), []);
});

test('calendar order, recommendations', () => {
  const a = newItem({ TmdbId: 1, MediaType: 'movie', Title: 'a', ReleaseDate: '2026-11-05' });
  const b = newItem({ TmdbId: 2, MediaType: 'movie', Title: 'b', ReleaseDate: '2026-11-01' });
  const old = newItem({ TmdbId: 3, MediaType: 'movie', Title: 'c', ReleaseDate: '2026-09-01' });
  assert.deepEqual(orderUpcoming([a, b, old], new Date('2026-10-02T10:00:00Z')).map((i) => i.TmdbId), [2, 1]);
  assert.deepEqual(orderByDate([a, b, { ...a }]).map((i) => i.TmdbId), [2, 1], 'once per title and episode');
  const rec = aggregateRecommendations([a, b, { ...b }, newItem({ TmdbId: 9, MediaType: 'tv', Title: 'x', VoteAverage: 9 })], new Set(['movie:1']), 20);
  assert.deepEqual(rec.map((i) => i.TmdbId), [2, 9], 'by count, then rating; seeds excluded');
});

// ---- the routes

const m = await startMembers();
const alice = m.member('alice');
const bob = m.member('bob');
const kid = m.member('kid');
const strict = m.member('strict', { MaxParentalRating: 12 });
m.db.prepare('INSERT INTO child_accounts (user_id, max_age) VALUES (?, 10)').run(kid.id);
m.set({ TmdbApiKey: 'tmdb-test-key' });

// The library index: The Matrix (603) as a movie, Breaking Bad (1396) with an episode.
const at = '2026-10-01T00:00:00.000Z';
m.db.prepare("INSERT INTO library_items (item_id, type, name, tmdb_id, synced_at) VALUES ('m603', 'Movie', 'The Matrix', 603, ?)").run(at);
m.db.prepare("INSERT INTO library_items (item_id, type, name, tmdb_id, synced_at) VALUES ('s1396', 'Series', 'Breaking Bad', 1396, ?)").run(at);
m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, synced_at) VALUES ('e1', 'Episode', 'Pilot', 's1396', 1, 1, ?)").run(at);

const lastCall = (path: string) => m.tmdb.calls(path).at(-1)!;

test('Trending: TMDB trending, "on the server" from the index; the key at the end of the address', async () => {
  m.tmdb.on('/trending/all/week', { json: tmdbPage([movie(603), show(1396), movie(1)]) });
  const r = await m.get('/Catalog/Trending?language=fr-FR', alice);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.map((i: any) => [i.TmdbId, i.Available, i.JellyfinItemId ?? null]), [[603, true, 'm603'], [1396, true, 's1396'], [1, false, null]]);
  assert.equal(lastCall('/trending/all/week').query.get('language'), 'fr-FR');
  assert.equal(lastCall('/trending/all/week').query.get('api_key'), 'tmdb-test-key');
  assert.ok(!('Requested' in r.json[0]) || r.json[0].Requested === false);
});

test('"Disponible" as the member sees the library (decided 02/10): a member limited to the shows does not see The Matrix', async () => {
  const [movies, shows] = m.jellyfin.libraries;
  m.jellyfin.addItem({ Id: 'm603', Type: 'Movie', Name: 'The Matrix', LibraryId: movies!.ItemId });
  m.jellyfin.addItem({ Id: 's1396', Type: 'Series', Name: 'Breaking Bad', LibraryId: shows!.ItemId });
  const limited = m.member('limited', { EnableAllFolders: false, EnabledFolders: [shows!.ItemId] });
  m.tmdb.on('/trending/all/week', { json: tmdbPage([movie(603), show(1396), movie(1)]) });
  // Its own language: TMDB's answers are cached by address, another test asks for the default one.
  const r = await m.get('/Catalog/Trending?language=en-GB', limited);
  assert.deepEqual(r.json.map((i: any) => [i.TmdbId, i.Available, i.JellyfinItemId ?? null]), [[603, false, null], [1396, true, 's1396'], [1, false, null]]);
  const all = await m.get('/Catalog/Trending?language=en-GB', alice);
  assert.deepEqual(all.json.map((i: any) => i.Available), [true, true, false], 'a member who sees everything: as the index says');
});

test('Trending for a child: a certified movie discovery in their region', async () => {
  m.tmdb.on('/discover/movie', { json: tmdbPage([movie(5)]) });
  m.tmdb.on(/^\/movie\/5\/release_dates$/, { json: { results: [{ iso_3166_1: 'FR', release_dates: [{ certification: '10' }] }] } });
  const r = await m.get('/Catalog/Trending?language=fr-FR&region=FR', kid);
  assert.deepEqual(r.json.map((i: any) => i.TmdbId), [5]);
  const q = lastCall('/discover/movie').query;
  assert.equal(q.get('certification_country'), 'FR');
  assert.equal(q.get('certification.lte'), '10');
  assert.equal(q.get('sort_by'), 'popularity.desc');
});

test('Search: required query (400), a person gives their filmography, a child gets nothing', async () => {
  assert.equal((await m.get('/Catalog/Search', alice)).status, 400);
  assert.equal((await m.get('/Catalog/Search?query=%20', alice)).json, "The 'query' parameter is required.");
  m.tmdb.on('/search/multi', { json: tmdbPage([{ id: 31, media_type: 'person', name: 'Tom' }, movie(1)]) });
  m.tmdb.on('/person/31/combined_credits', { json: { cast: [movie(7, { popularity: 3 }), movie(8, { popularity: 9 })], crew: [] } });
  let r = await m.get('/Catalog/Search?query=tom&language=fr-FR', alice);
  assert.deepEqual(r.json.map((i: any) => i.TmdbId), [8, 7]);
  r = await m.get('/Catalog/Search?query=tom&page=2', alice);
  assert.deepEqual(r.json, [], 'a filmography is one page');
  m.tmdb.on('/search/multi', { json: tmdbPage([movie(1), { id: 31, media_type: 'person' }]) });
  r = await m.get('/Catalog/Search?query=one', alice);
  assert.deepEqual(r.json.map((i: any) => i.TmdbId), [1]);
  assert.deepEqual((await m.get('/Catalog/Search?query=one', kid)).json, []);
});

test('Search in pieces: words TMDB knows nothing of tried again, each page from the same ones; nothing anywhere: empty', async () => {
  const typed = 'La Révolution française - 2ème partie : Les Années terribles';
  m.tmdb.on('/search/multi', (req) => ({ json: tmdbPage(req.query.get('query') === 'La Révolution française' ? [movie(4228, { title: 'La Révolution française' }), show(292496)] : []) }));
  const before = m.tmdb.calls('/search/multi').length;
  let r = await m.get(`/Catalog/Search?query=${encodeURIComponent(typed)}&language=fr-FR`, alice);
  assert.deepEqual(r.json.map((i: any) => i.TmdbId), [4228, 292496]);
  assert.deepEqual(m.tmdb.calls('/search/multi').slice(before).map((c) => [c.query.get('query'), c.query.get('page')]), [
    [typed, '1'], ['La Révolution française Les Années terribles', '1'], ['La Révolution française', '1'], ['La Révolution française', '1'],
  ], 'the typed words, then the pieces until one finds something (its first page asked twice: once to look, once cached apart)');
  r = await m.get(`/Catalog/Search?query=${encodeURIComponent(typed)}&language=fr-FR&page=2`, alice);
  assert.equal(m.tmdb.calls('/search/multi').at(-1)!.query.get('query'), 'La Révolution française', 'page 2 from the same words');
  assert.equal(m.tmdb.calls('/search/multi').at(-1)!.query.get('page'), '2');
  r = await m.get(`/Catalog/Search?query=${encodeURIComponent('Nulle part - Ailleurs')}&language=fr-FR`, alice);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, []);
});

test('Search, sagas (21/10/2026): each part the words concern after the series\' card; the film alone: its series looked up; a series without a twin: no part; the film on ViewLok through its whole series', async () => {
  const film = movie(4228, { title: 'La Révolution française', release_date: '1989-05-10' });
  const saga = show(292496, { name: 'La Révolution Française', first_air_date: '1989-10-25', poster_path: '/saga.jpg' });
  const byQuery: Record<string, unknown[]> = {
    'La Révolution française': [saga, film],
    'Les Années terribles': [film],
    'Columbo': [show(1001, { name: 'Columbo', first_air_date: '1971-09-15' }), movie(1002, { title: 'Columbo', release_date: '1972-01-01' })],
    'Long': [show(1003, { name: 'Long', first_air_date: '2026-11-02' }), movie(1004, { title: 'Long', release_date: '2026-11-01' })],
    'YAGA': [show(314360, { name: 'YAGA', first_air_date: '2026-10-23' }), movie(1401161, { title: 'Yaga', release_date: '2026-10-23' })],
  };
  byQuery['Yaga'] = byQuery['YAGA']!;
  m.tmdb.on('/search/multi', (req) => { const r = byQuery[req.query.get('query') ?? '']; return r ? { json: tmdbPage(r) } : undefined; });
  m.tmdb.on('/tv/292496', { json: { id: 292496, seasons: [{ season_number: 0, episode_count: 1 }, { season_number: 1, episode_count: 2 }] } });
  m.tmdb.on('/tv/292496/season/1', { json: { episodes: [
    { season_number: 1, episode_number: 1, name: 'Les Années Lumière', air_date: '1989-10-25', still_path: '/part1.jpg' },
    { season_number: 1, episode_number: 2, name: 'Les Années Terribles', air_date: '1989-11-01' },
  ] } });
  m.tmdb.on('/tv/1003', { json: { id: 1003, seasons: [{ season_number: 1, episode_count: 13 }] } });
  m.tmdb.on('/movie/4228', { json: { id: 4228, title: 'La Révolution française', release_date: '1989-05-10', runtime: 335, credits: { cast: [], crew: [] } } });
  // « YAGA » (12/11/2026): eight half-hour episodes, a film of the same name and day as long as all of them.
  m.tmdb.on('/tv/314360', { json: { id: 314360, seasons: [{ season_number: 1, episode_count: 8 }] } });
  m.tmdb.on('/tv/314360/season/1', { json: { episodes: Array.from({ length: 8 }, (_, i) => ({ season_number: 1, episode_number: i + 1, name: `Épisode ${i + 1}` })) } });
  m.tmdb.on('/movie/1401161', { json: { id: 1401161, title: 'Yaga', release_date: '2026-10-23', runtime: 240, credits: { cast: [], crew: [] } } });
  // The library: the saga's series, its second part only.
  m.db.prepare("INSERT INTO library_items (item_id, type, name, tmdb_id, synced_at) VALUES ('s292496', 'Series', 'La Révolution Française', 292496, ?)").run(at);
  m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, synced_at) VALUES ('p2', 'Episode', 'Les Années Terribles', 's292496', 1, 2, ?)").run(at);
  const cards = (json: any[]) => json.map((i) => [i.MediaType, i.TmdbId, i.EpisodeNumber ?? null, i.EpisodeName ?? null]);

  let r = await m.get(`/Catalog/Search?query=${encodeURIComponent('La Révolution française')}&language=fr-BE`, alice);
  assert.deepEqual(cards(r.json), [['tv', 292496, null, null], ['tv', 292496, 1, 'Les Années Lumière'], ['tv', 292496, 2, 'Les Années Terribles'], ['movie', 4228, null, null]]);
  const [, one, two] = r.json;
  assert.equal(one.SagaPart, true);
  assert.equal(one.PosterPath, '/part1.jpg', 'the part\'s picture');
  assert.equal(two.PosterPath, '/saga.jpg', 'none: the series\' poster');
  assert.equal(two.Title, 'La Révolution Française');
  assert.deepEqual([one.Available, one.EpisodeItemId ?? null], [false, null], 'the first part is not in the library (nulls are left out)');
  assert.deepEqual([two.Available, two.EpisodeItemId, two.JellyfinItemId], [true, 'p2', 's292496'], 'the second is');
  assert.equal(r.json[3].Available ?? false, false, 'the film: its series lacks a part');
  // Both parts in the library: the film reads as on ViewLok, and leads to the series (21/10/2026).
  m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, synced_at) VALUES ('p1', 'Episode', 'Les Années Lumière', 's292496', 1, 1, ?)").run(at);
  r = await m.get(`/Catalog/Search?query=${encodeURIComponent('La Révolution française')}&language=fr-BE`, alice);
  assert.deepEqual([r.json[3].TmdbId, r.json[3].Available, r.json[3].JellyfinItemId], [4228, true, 's292496']);
  m.tmdb.on('/movie/1004', { json: { id: 1004, title: 'Long', release_date: '2026-11-01', runtime: 100, credits: { cast: [], crew: [] } } });
  let page = await m.get('/Catalog/Details/movie/4228?language=fr-BE', alice);
  assert.deepEqual([page.json.Available, page.json.JellyfinItemId], [true, 's292496'], 'its page too');
  const searched = m.tmdb.calls('/search/multi').length;
  page = await m.get('/Catalog/Details/movie/1004?language=fr-BE', alice);
  assert.equal(page.json.Available, false);
  assert.equal(m.tmdb.calls('/search/multi').length, searched, 'a film under 3 hours: no series looked for');
  m.db.prepare("DELETE FROM library_items WHERE item_id = 'p1'").run();

  r = await m.get(`/Catalog/Search?query=${encodeURIComponent('Les Années terribles')}&language=fr-BE`, alice);
  assert.deepEqual(cards(r.json), [['movie', 4228, null, null], ['tv', 292496, 2, 'Les Années Terribles']], 'the film found by its part\'s title: that part after it');

  r = await m.get('/Catalog/Search?query=Columbo&language=fr-BE', alice);
  assert.deepEqual(cards(r.json), [['tv', 1001, null, null], ['movie', 1002, null, null]], 'another year: no twin, no part');
  r = await m.get('/Catalog/Search?query=Long&language=fr-BE', alice);
  assert.deepEqual(cards(r.json), [['tv', 1003, null, null], ['movie', 1004, null, null]], 'more than 12 episodes: a series');
  // « YAGA » whole in the library: still a series, and its twin film not on ViewLok through it.
  m.db.prepare("INSERT INTO library_items (item_id, type, name, tmdb_id, synced_at) VALUES ('s314360', 'Series', 'YAGA', 314360, ?)").run(at);
  for (let e = 1; e <= 8; e++) {
    m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, synced_at) VALUES (?, 'Episode', ?, 's314360', 1, ?, ?)").run(`y${e}`, `Épisode ${e}`, e, at);
  }
  r = await m.get('/Catalog/Search?query=YAGA&language=fr-BE', alice);
  assert.deepEqual(cards(r.json), [['tv', 314360, null, null], ['movie', 1401161, null, null]], 'half-hour parts: a series, no part');
  assert.equal(r.json[1].Available ?? false, false);
  page = await m.get('/Catalog/Details/movie/1401161?language=fr-BE', alice);
  assert.equal(page.json.Available ?? false, false, 'its page neither');
  m.db.prepare("DELETE FROM library_items WHERE item_id = 's314360' OR series_id = 's314360'").run();
  m.db.prepare("DELETE FROM library_items WHERE item_id IN ('s292496', 'p2')").run();
});

test('Details: 400 for another type, 404 above the parental control, available from the index', async () => {
  assert.equal((await m.get('/Catalog/Details/book/1', alice)).status, 400);
  assert.equal((await m.get('/Catalog/Details/movie/x', alice)).status, 404);
  m.tmdb.on('/movie/603', { json: { id: 603, title: 'The Matrix', runtime: 136, credits: { cast: [], crew: [] } } });
  m.tmdb.on('/movie/603/release_dates', { json: { results: [{ iso_3166_1: 'FR', release_dates: [{ certification: '16' }] }] } });
  let r = await m.get('/Catalog/Details/movie/603?language=fr-FR', alice);
  assert.equal(r.json.Available, true);
  assert.equal(r.json.JellyfinItemId, 'm603');
  assert.equal(lastCall('/movie/603').query.get('append_to_response'), 'external_ids,credits,videos,keywords');
  assert.equal(lastCall('/movie/603').query.get('include_video_language'), 'fr,en,null');
  assert.equal(r.json.TrailerUrl, undefined, 'no video: no trailer');
  r = await m.get('/Catalog/Details/movie/603', strict);
  assert.equal(r.status, 404, 'rated 16, the member\'s limit is 12');
  assert.equal(r.json.status, 404);
  assert.equal((await m.get('/Catalog/Details/movie/603', kid)).status, 404);
});

test('a film\'s shelf: none without a brick that files films there, even a documentary', async () => {
  m.tmdb.on('/movie/1815462', { json: { id: 1815462, title: 'La vente secrète des juifs de Roumanie', genres: [{ id: 99, name: 'Documentaire' }], keywords: { keywords: [] } } });
  m.tmdb.on('/discover/movie', { json: tmdbPage([movie(1815464, { genre_ids: [99] })]) });
  assert.equal((await m.get('/Catalog/Details/movie/1815462?language=fr-FR', alice)).json.Shelf ?? null, null);
  const list = (await m.get('/Catalog/Discover?mediaType=movie&genres=99', alice)).json as { TmdbId: number; Shelf?: string }[];
  assert.deepEqual(list.map((i) => i.Shelf ?? null), [null]);
});

test('restricted lists: titles above the limit, or whose rating cannot be read, are left out', async () => {
  m.tmdb.on('/trending/all/week', { json: tmdbPage([movie(11), movie(12), movie(13)]) });
  m.tmdb.on('/movie/11/release_dates', { json: { results: [{ iso_3166_1: 'FR', release_dates: [{ certification: '10' }] }] } });
  m.tmdb.on('/movie/12/release_dates', { json: { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'R' }] }] } });
  m.tmdb.on('/movie/13/release_dates', { status: 500 });
  const r = await m.get('/Catalog/Trending', strict);
  assert.deepEqual(r.json.map((i: any) => i.TmdbId), [11]);
});

test('Discover: filters passed through, the season range (400 when invalid, then counted per show), a child\'s certification and genres', async () => {
  m.tmdb.on('/discover/tv', { json: tmdbPage([show(21), show(22), show(23)]) });
  m.tmdb.on('/tv/21', { json: { id: 21, seasons: [{ season_number: 0 }, { season_number: 1 }, { season_number: 2 }] } });
  m.tmdb.on('/tv/22', { json: { id: 22, seasons: [{ season_number: 1 }] } });
  m.tmdb.on('/tv/23', { status: 503 });
  assert.equal((await m.get('/Catalog/Discover?mediaType=tv&minSeasons=3&maxSeasons=2', alice)).status, 400);
  const r = await m.get('/Catalog/Discover?mediaType=tv&genres=27,35&minSeasons=2&sortBy=rating&page=2&withPeople=31&originalLanguage=ko', alice);
  assert.deepEqual(r.json.map((i: any) => i.TmdbId), [21], 'one numbered season too few, a failed lookup left out');
  const q = lastCall('/discover/tv').query;
  assert.equal(q.get('with_genres'), '35');
  assert.equal(q.get('with_keywords'), '315058', 'Horror is a keyword on shows');
  assert.equal(q.get('sort_by'), 'vote_average.desc');
  assert.equal(q.get('page'), '2');
  assert.equal(q.get('with_people'), '31');
  assert.equal(q.get('with_original_language'), 'ko');
  m.tmdb.on('/discover/movie', { json: tmdbPage([]) });
  await m.get('/Catalog/Discover?mediaType=anything&genres=27,35&watchRegion=GB', kid);
  const k = lastCall('/discover/movie').query;
  assert.equal(k.get('with_genres'), '35', 'Horror taken out for a child');
  assert.equal(k.get('certification_country'), 'GB');
  assert.equal(k.get('certification.lte'), 'PG');
});

test('Discover, ViewLok only: a film\'s length, a series\' status (any of them, ended with the cancelled ones); unknown states dropped', async () => {
  m.tmdb.on('/discover/movie', { json: tmdbPage([movie(31)]) });
  m.tmdb.on('/discover/tv', { json: tmdbPage([show(32)]) });
  await m.get('/Catalog/Discover?mediaType=movie&minRuntime=90&maxRuntime=120&seriesStatus=ended', alice);
  const f = lastCall('/discover/movie').query;
  assert.equal(f.get('with_runtime.gte'), '90');
  assert.equal(f.get('with_runtime.lte'), '120');
  assert.equal(f.get('with_status'), null, 'no status on films');
  await m.get('/Catalog/Discover?mediaType=tv&seriesStatus=ended,continuing,whatever&maxRuntime=30', alice);
  const s = lastCall('/discover/tv').query;
  assert.equal(s.get('with_status'), '0|3|4');
  assert.equal(s.get('with_runtime.lte'), null, 'no length on shows');
  await m.get('/Catalog/Discover?mediaType=tv&seriesStatus=upcoming', alice);
  assert.equal(lastCall('/discover/tv').query.get('with_status'), '1|2|5');
  await m.get('/Catalog/Discover?mediaType=tv&seriesStatus=whatever', alice);
  assert.equal(lastCall('/discover/tv').query.get('with_status'), null);
});

test('Genres: TV with the keyword genres and « Spectacles », sorted; a child does not see Horror', async () => {
  m.tmdb.on('/genre/tv/list', { json: { genres: [{ id: 35, name: 'Comédie' }, { id: 18, name: 'Drame' }] } });
  m.tmdb.on('/genre/movie/list', { json: { genres: [{ id: 27, name: 'Horreur' }, { id: 53, name: 'Thriller' }] } });
  let r = await m.get('/Catalog/Genres/tv?language=fr-FR', alice);
  assert.deepEqual(r.json.map((g: any) => g.Name), ['Comédie', 'Drame', 'Horreur', 'Spectacles', 'Thriller']);
  r = await m.get('/Catalog/Genres/tv?language=fr-FR', kid);
  assert.ok(!r.json.some((g: any) => g.Id === 27));
  assert.equal((await m.get('/Catalog/Genres/book', alice)).status, 400);
});

test('Seasons (announced ones without episodes left out), Episodes, Providers (US by default), Collection, Related', async () => {
  m.tmdb.on('/tv/1396', { json: { id: 1396, seasons: [{ season_number: 0, name: 'Spéciaux', episode_count: 3 }, { season_number: 1, name: 'Saison 1', episode_count: 7 }, { season_number: 6, name: 'Saison 6', episode_count: 0 }] } });
  let r = await m.get('/Catalog/Seasons/1396', alice);
  assert.deepEqual(r.json, [{ SeasonNumber: 0, Name: 'Spéciaux', EpisodeCount: 3, PresentEpisodes: 0 }, { SeasonNumber: 1, Name: 'Saison 1', EpisodeCount: 7, PresentEpisodes: 1 }]);
  m.tmdb.on('/tv/1396/season/1', { json: { episodes: [{ season_number: 1, episode_number: 1, name: 'Pilot', air_date: '2008-01-20' }] } });
  r = await m.get('/Catalog/Episodes/1396/1', alice);
  assert.deepEqual(r.json, [{ SeasonNumber: 1, EpisodeNumber: 1, Name: 'Pilot', AirDate: '2008-01-20', Available: true }]);
  m.tmdb.on('/watch/providers/movie', { json: { results: [{ provider_id: 8, provider_name: 'Netflix', display_priority: 2, logo_path: '/n.png' }] } });
  r = await m.get('/Catalog/Providers/movie', alice);
  assert.deepEqual(r.json, [{ Id: 8, Name: 'Netflix', LogoPath: '/n.png', DisplayPriority: 2 }]);
  assert.equal(lastCall('/watch/providers/movie').query.get('watch_region'), 'US');
  m.tmdb.on('/collection/77', { json: { parts: [{ id: 603, title: 'The Matrix' }, { id: 604, title: 'Reloaded' }] } });
  r = await m.get('/Catalog/Collection/77', alice);
  assert.deepEqual(r.json.map((i: any) => [i.TmdbId, i.MediaType, i.Available]), [[603, 'movie', true], [604, 'movie', false]]);
  m.tmdb.on('/movie/603/recommendations', { json: tmdbPage([{ id: 604, title: 'Reloaded' }]) });
  r = await m.get('/Catalog/Related/movie/603', alice);
  assert.deepEqual(r.json.map((i: any) => i.TmdbId), [604]);
});

test('Seasons and Episodes (asked 07/10): what is out, what is in the library, as the member sees it', async () => {
  m.tmdb.on('/tv/1396', { json: { id: 1396, last_episode_to_air: { season_number: 2, episode_number: 4 }, seasons: [
    { season_number: 0, name: 'Spéciaux', episode_count: 3 }, { season_number: 1, name: 'Saison 1', episode_count: 7, air_date: '2008-01-20' },
    { season_number: 2, name: 'Saison 2', episode_count: 13, air_date: '2009-03-08' }, { season_number: 3, name: 'Saison 3', episode_count: 10, air_date: '2027-03-21' },
  ] } });
  const r = await m.get('/Catalog/Seasons/1396?language=de-DE', alice);
  assert.deepEqual(r.json.map((s: any) => [s.SeasonNumber, s.AirDate ?? null, s.AiredEpisodes ?? null, s.PresentEpisodes]),
    [[0, null, null, 0], [1, '2008-01-20', 7, 1], [2, '2009-03-08', 4, 0], [3, '2027-03-21', 0, 0]]);
  const [, shows] = m.jellyfin.libraries;
  const other = m.member('other-shows', { EnableAllFolders: false, EnabledFolders: ['elsewhere'] });
  m.jellyfin.addItem({ Id: 's1396', Type: 'Series', Name: 'Breaking Bad', LibraryId: shows!.ItemId });
  const hidden = await m.get('/Catalog/Seasons/1396?language=de-DE', other);
  assert.deepEqual(hidden.json.map((s: any) => s.PresentEpisodes), [0, 0, 0, 0], 'a series this member does not see: nothing there');
  m.tmdb.on('/tv/1396/season/1', { json: { episodes: [{ season_number: 1, episode_number: 1, name: 'Pilot' }, { season_number: 1, episode_number: 2, name: 'Cat' }] } });
  const e = await m.get('/Catalog/Episodes/1396/1?language=de-DE', other);
  assert.deepEqual(e.json.map((x: any) => x.Available), [false, false]);
  const mine = await m.get('/Catalog/Episodes/1396/1?language=de-DE', alice);
  assert.deepEqual(mine.json.map((x: any) => x.Available), [true, false]);
});

test('the trailer (asked 02/10): a YouTube trailer of the details, official and in the reader\'s language first, else English', async () => {
  const videos = (results: unknown[]) => ({ json: { id: 27205, title: 'Inception', credits: { cast: [], crew: [] }, videos: { results } } });
  m.tmdb.on('/movie/27205', videos([
    { site: 'YouTube', type: 'Teaser', key: 'teaser00001', iso_639_1: 'fr', official: true },
    { site: 'YouTube', type: 'Trailer', key: 'english0001', iso_639_1: 'en', official: true },
    { site: 'Vimeo', type: 'Trailer', key: 'vimeo000001', iso_639_1: 'fr', official: true },
    { site: 'YouTube', type: 'Trailer', key: 'french00001', iso_639_1: 'fr', official: false },
  ]));
  m.tmdb.on('/movie/27205/release_dates', { json: { results: [] } });
  const fr = await m.get('/Catalog/Details/movie/27205?language=fr-FR', alice);
  assert.equal(fr.json.TrailerUrl, 'https://www.youtube.com/watch?v=french00001');
  const en = await m.get('/Catalog/Details/movie/27205?language=en-US', alice);
  assert.equal(en.json.TrailerUrl, 'https://www.youtube.com/watch?v=english0001');
});

test('Popular: by distinct members asking, refused requests left out (decided 02/10), then TMDB id; Requested from pending or approved requests', async () => {
  const req = (id: string, user: string, tmdb: number, status: string, type = 'movie', desired: string | null = null) =>
    m.db.prepare('INSERT INTO requests (id, user_id, tmdb_id, media_type, title, status, requested_at, desired_at, poster_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, user, tmdb, type, `T${tmdb}`, status, '2026-09-01T00:00:00.000Z', desired, '/p.jpg');
  req('r1', alice.id, 100, 'Denied');
  req('r2', bob.id, 100, 'Available');
  req('r3', alice.id, 200, 'Pending');
  req('r4', alice.id, 300, 'Approved', 'movie', '2026-10-20T00:00:00.000Z');
  req('r5', bob.id, 400, 'Denied');
  for (const id of [100, 200, 300, 400]) m.tmdb.on(`/movie/${id}`, { json: { id, title: `Movie ${id}` } });
  const r = await m.get('/Catalog/Popular?limit=50', alice);
  assert.deepEqual(r.json.map((i: any) => [i.TmdbId, i.Requested]), [[300, true], [200, true], [100, false]], 'one member each: by TMDB id; 400, refused only, is not there');
});

test('Calendar with a period: releases in six regions, the followed shows\' latest season, requested dates ahead', async () => {
  m.tmdb.on('/discover/movie', (q) => ({ json: tmdbPage(q.query.get('region') === 'BE' ? [movie(41, { release_date: '2026-10-10' })] : []) }));
  m.db.prepare("INSERT INTO watchlist (id, user_id, tmdb_id, media_type, title, added_at) VALUES ('w1', ?, 1396, 'tv', 'Breaking Bad', ?)").run(alice.id, at);
  m.tmdb.on('/tv/1396', { json: { id: 1396, seasons: [{ season_number: 1 }, { season_number: 2 }] } });
  m.tmdb.on('/tv/1396/season/2', { json: { episodes: [
    { season_number: 2, episode_number: 1, name: 'In', air_date: '2026-10-15' }, { season_number: 2, episode_number: 2, name: 'Out', air_date: '2027-01-01' },
  ] } });
  m.tmdb.requests.length = 0;
  const r = await m.get('/Catalog/Calendar?region=BE&from=2026-10-01&to=2026-10-31&language=fr-FR', alice);
  assert.equal(r.status, 200);
  assert.deepEqual(m.tmdb.calls('/discover/movie').map((c) => c.query.get('region')), ['BE', 'FR', 'ES', 'IT', 'GB', 'US']);
  assert.deepEqual(r.json.map((i: any) => [i.MediaType, i.TmdbId, i.ReleaseDate, i.SeasonNumber ?? null, i.Requested]), [
    ['movie', 41, '2026-10-10', null, false],
    ['tv', 1396, '2026-10-15', 2, false],
    ['movie', 300, '2026-10-20', null, true],
  ]);
  const filtered = await m.get('/Catalog/Calendar?from=2026-10-01&to=2026-10-31&originCountry=KR', alice);
  assert.ok(!filtered.json.some((i: any) => i.MediaType === 'tv'), 'no followed episodes with a country filter');
});

test('Recommendations: seeded by the watchlist then the requests, the seeds left out', async () => {
  m.tmdb.on('/tv/1396/recommendations', { json: tmdbPage([{ id: 60059, name: 'Better Call Saul' }, { id: 1396, name: 'Breaking Bad' }]) });
  m.tmdb.on(/^\/movie\/\d+\/recommendations$/, { json: tmdbPage([{ id: 604, title: 'Reloaded', vote_average: 7 }]) });
  const r = await m.get('/Catalog/Recommendations', alice);
  assert.deepEqual(r.json.map((i: any) => i.TmdbId), [604, 60059], '604 recommended by three seeds');
  assert.deepEqual((await m.get('/Catalog/Recommendations', m.member('nobody'))).json, []);
});

test('TMDB errors are 503 ProblemDetails; no key: no call at all', async () => {
  m.tmdb.on('/trending/all/week', { status: 500 });
  let r = await m.get('/Catalog/Trending?language=de-DE', alice);
  assert.equal(r.status, 503);
  assert.equal(r.json.detail, 'The TMDB service is currently unreachable.');
  m.set({ TmdbApiKey: '' });
  const before = m.tmdb.requests.length;
  r = await m.get('/Catalog/Trending?language=it-IT', alice);
  assert.equal(r.status, 503);
  assert.match(r.json.detail, /TMDB API key is not configured/);
  assert.equal(m.tmdb.requests.length, before);
  m.set({ TmdbApiKey: 'tmdb-test-key' });
});

// Last: the registry checks every series of the library, and TMDB's answers stay cached.
test('Sagas in the library (22/10/2026): a series with a twin film of 3 hours or more, its parts in order; checked once a day; the films library at Radarr\'s folder', async () => {
  const films = m.jellyfin.libraries[0]! as { ItemId: string; Locations?: string[] };
  films.Locations = ['/media/mov'];
  m.set({ RadarrRootFolderPath: '/data/media/mov' });
  m.tmdb.on('/tv/292496', { json: { id: 292496, name: 'La Révolution Française', original_name: 'La Révolution française', first_air_date: '1989-10-25',
    seasons: [{ season_number: 0, episode_count: 1 }, { season_number: 1, episode_count: 2 }] } });
  m.tmdb.on('/tv/292496/season/1', { json: { episodes: [
    { season_number: 1, episode_number: 1, name: 'Les Années Lumière', air_date: '1989-10-25' },
    { season_number: 1, episode_number: 2, name: 'Les Années Terribles', air_date: '1989-11-01' },
  ] } });
  m.tmdb.on('/movie/4228', { json: { id: 4228, title: 'La Révolution française', release_date: '1989-05-10', runtime: 335, credits: { cast: [], crew: [] } } });
  // A twin film under 3 hours: a series.
  m.tmdb.on('/tv/1005', { json: { id: 1005, name: 'Court', first_air_date: '2020-01-01', seasons: [{ season_number: 1, episode_count: 2 }] } });
  m.tmdb.on('/tv/1005/season/1', { json: { episodes: [{ season_number: 1, episode_number: 1, name: 'Un' }, { season_number: 1, episode_number: 2, name: 'Deux' }] } });
  m.tmdb.on('/movie/1006', { json: { id: 1006, title: 'Court', release_date: '2020-03-01', runtime: 95, credits: { cast: [], crew: [] } } });
  // « YAGA » (12/11/2026): a twin as long as its eight half-hour episodes: a series.
  m.tmdb.on('/tv/314360', { json: { id: 314360, name: 'YAGA', first_air_date: '2026-10-23', seasons: [{ season_number: 1, episode_count: 8 }] } });
  m.tmdb.on('/tv/314360/season/1', { json: { episodes: Array.from({ length: 8 }, (_, i) => ({ season_number: 1, episode_number: i + 1, name: `Épisode ${i + 1}` })) } });
  m.tmdb.on('/movie/1401161', { json: { id: 1401161, title: 'Yaga', release_date: '2026-10-23', runtime: 240, credits: { cast: [], crew: [] } } });
  m.tmdb.on('/search/multi', (req) => {
    const q = req.query.get('query');
    if (q === 'YAGA') return { json: tmdbPage([movie(1401161, { title: 'Yaga', release_date: '2026-10-23' })]) };
    if (q === 'La Révolution Française') return { json: tmdbPage([]) };
    if (q === 'La Révolution française') return { json: tmdbPage([movie(4228, { title: 'La Révolution française', release_date: '1989-05-10' })]) };
    if (q === 'Court') return { json: tmdbPage([movie(1006, { title: 'Court', release_date: '2020-03-01' })]) };
    return undefined;
  });
  for (const [id, name, tmdb] of [['s292496', 'La Révolution Française', 292496], ['s1005', 'Court', 1005], ['r314360', 'YAGA', 314360]] as const) {
    m.db.prepare("INSERT INTO library_items (item_id, type, name, tmdb_id, synced_at) VALUES (?, 'Series', ?, ?, ?)").run(id, name, tmdb, at);
  }
  m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, synced_at) VALUES ('p2', 'Episode', 'Les Années Terribles', 's292496', 1, 2, ?)").run(at);
  m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, synced_at) VALUES ('p1', 'Episode', 'Les Années Lumière', 's292496', 1, 1, ?)").run(at);
  m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, synced_at) VALUES ('c1', 'Episode', 'Un', 's1005', 1, 1, ?)").run(at);
  m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, synced_at) VALUES ('ry1', 'Episode', 'Épisode 1', 'r314360', 1, 1, ?)").run(at);

  const r = await m.get('/Catalog/Sagas', alice);
  assert.equal(r.status, 200);
  assert.equal(r.json.FilmsLibraryId, films.ItemId.replace(/-/g, '').toLowerCase());
  assert.deepEqual(r.json.Sagas.filter((s: any) => [292496, 1005, 314360].includes(s.TmdbId)), [{
    SeriesId: 's292496', TmdbId: 292496, FilmTmdbId: 4228, Parts: [
      { ItemId: 'p1', Number: 1, SeasonNumber: 1, EpisodeNumber: 1 }, { ItemId: 'p2', Number: 2, SeasonNumber: 1, EpisodeNumber: 2 },
    ],
  }], 'its original name found the film; « Court »\'s film is too short, « YAGA »\'s parts too');
  const searched = m.tmdb.calls('/search/multi').length;
  await m.get('/Catalog/Sagas', alice);
  assert.equal(m.tmdb.calls('/search/multi').length, searched, 'once a day');

  films.Locations = [];
  m.set({ RadarrRootFolderPath: '' });
  m.db.prepare("DELETE FROM library_items WHERE item_id IN ('s292496', 'p1', 'p2', 's1005', 'c1', 'r314360', 'ry1')").run();
});

test('sameFolder: a folder\'s last names, compared from the end', () => {
  assert.ok(sameFolder('/media/mov', '/data/media/mov'));
  assert.ok(sameFolder('/data/media/mov/', '/media/mov'));
  assert.ok(!sameFolder('/media2/jellyfin/audiobooks', '/data/media/mov'));
  assert.ok(!sameFolder('/media/tv', '/data/media/mov'));
  assert.ok(!sameFolder('/', '/data/media/mov'));
});

await run(() => m.close());
