// The TMDB client: JellyCrowd's calls (paths and parameters), its errors, and its cache
// (12 h / 24 h, 1 000 entries, expired entries purged when full, failures never kept).
//
// Run with: npm test

import { createServer } from 'node:http';
import { CACHE_MAX_ENTRIES, CachingTmdbClient, LONG_TTL_MS, MERGED_TV_GENRES, SHORT_TTL_MS, splitTvGenres, takeStandUp, TmdbClient, TmdbError } from '../src/tmdb.js';
import { assert, run, test } from './helpers/harness.js';

const KEY = 'tmdb-test-key';
const calls: string[] = [];
const faults = new Map<string, number | 'hang'>();
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  calls.push(req.url ?? '');
  const fault = faults.get(url.pathname);
  if (fault === 'hang') return; // never answers
  if (typeof fault === 'number') {
    res.statusCode = fault;
    return res.end('{"status_message":"nope"}');
  }
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ path: url.pathname, page: Number(url.searchParams.get('page') ?? 0), results: [] }));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/3`;

let key = KEY;
const client = (timeoutMs = 2000) => new TmdbClient({ apiKey: () => key, baseUrl, timeoutMs });
const last = () => calls[calls.length - 1]!;
const reset = () => {
  calls.length = 0;
  faults.clear();
  key = KEY;
};

test("JellyCrowd's paths and parameters, the key last", async () => {
  reset();
  const c = client();
  await c.trending('fr-FR');
  assert.equal(last(), `/3/trending/all/week?language=fr-FR&api_key=${KEY}`);
  await c.search("l'été (2024)!", 'fr-FR', 0);
  // Uri.EscapeDataString escapes ' ( ) ! too.
  assert.equal(last(), `/3/search/multi?query=l%27%C3%A9t%C3%A9%20%282024%29%21&language=fr-FR&include_adult=false&page=1&api_key=${KEY}`);
  await c.details('tv', 1399, 'en-US');
  assert.equal(last(), `/3/tv/1399?language=en-US&append_to_response=external_ids,credits,videos,keywords&include_video_language=en%2Cen%2Cnull&api_key=${KEY}`);
  await c.certifications('movie', 603);
  assert.equal(last(), `/3/movie/603/release_dates?api_key=${KEY}`);
  await c.certifications('tv', 1399);
  assert.equal(last(), `/3/tv/1399/content_ratings?api_key=${KEY}`);
  await c.upcoming('movie', 'FR', 'fr-FR');
  assert.equal(last(), `/3/movie/upcoming?language=fr-FR&region=FR&page=1&api_key=${KEY}`);
  await c.upcoming('tv', 'FR', 'fr-FR');
  assert.equal(last(), `/3/tv/on_the_air?language=fr-FR&page=1&api_key=${KEY}`);
  await c.releases('movie', '2026-10-01', '2026-10-31', 'FR', 'fr-FR', 'ja', null, 2);
  assert.equal(last(), `/3/discover/movie?language=fr-FR&include_adult=false&sort_by=popularity.desc&primary_release_date.gte=2026-10-01&primary_release_date.lte=2026-10-31&page=2&region=FR&with_original_language=ja&api_key=${KEY}`);
  await c.releases('tv', '2026-10-01', '2026-10-31', 'FR', 'fr-FR', null, 'JP', 1);
  assert.equal(last(), `/3/discover/tv?language=fr-FR&include_adult=false&sort_by=popularity.desc&first_air_date.gte=2026-10-01&first_air_date.lte=2026-10-31&page=1&with_origin_country=JP&api_key=${KEY}`);
  await c.seasonEpisodes(1399, 2, 'fr-FR');
  assert.equal(last(), `/3/tv/1399/season/2?language=fr-FR&api_key=${KEY}`);
  await c.recommendations('movie', 27205, 'fr-FR');
  assert.equal(last(), `/3/movie/27205/recommendations?language=fr-FR&page=1&api_key=${KEY}`);
  await c.watchProviders('tv', 'FR', 'fr-FR');
  assert.equal(last(), `/3/watch/providers/tv?watch_region=FR&language=fr-FR&api_key=${KEY}`);
  await c.tvExternalIds(1399);
  assert.equal(last(), `/3/tv/1399/external_ids?api_key=${KEY}`);
  await c.personCombinedCredits(525, 'fr-FR');
  assert.equal(last(), `/3/person/525/combined_credits?language=fr-FR&api_key=${KEY}`);
  await c.collection(10, 'fr-FR');
  assert.equal(last(), `/3/collection/10?language=fr-FR&api_key=${KEY}`);
  assert.throws(() => c.details('book', 1, 'fr-FR'), TypeError);
  assert.throws(() => c.search('  ', 'fr-FR', 1), TypeError);
});

test('discover: filters as JellyCrowd builds them; on shows Horror and Thriller become keywords; certification on movies only', async () => {
  reset();
  const c = client();
  await c.discover('movie', { genres: '27,35', minYear: 1990, maxYear: 1999, minRating: 7.5, sortBy: 'rating', page: 3, watchProviders: '8', watchRegion: 'FR', withPeople: 525, certificationCountry: 'FR', certificationLte: '12' }, 'fr-FR');
  assert.equal(last(), `/3/discover/movie?language=fr-FR&include_adult=false&vote_count.gte=50&sort_by=vote_average.desc&with_genres=27%2C35&primary_release_date.gte=1990-01-01&primary_release_date.lte=1999-12-31&vote_average.gte=7.5&page=3&with_watch_providers=8&watch_region=FR&with_people=525&certification_country=FR&certification.lte=12&api_key=${KEY}`);
  await c.discover('tv', { genres: '27,18,53,27', sortBy: 'release', watchProviders: '8', certificationCountry: 'FR', certificationLte: '12' }, 'fr-FR');
  assert.equal(last(), `/3/discover/tv?language=fr-FR&include_adult=false&vote_count.gte=50&sort_by=first_air_date.desc&with_genres=18&with_keywords=315058%2C316362&page=1&api_key=${KEY}`);
  // ViewLok's own: a film's length (movies only), a show's status (shows only).
  await c.discover('movie', { minRuntime: 90, maxRuntime: 120, withStatus: '0' }, 'fr-FR');
  assert.equal(last(), `/3/discover/movie?language=fr-FR&include_adult=false&vote_count.gte=50&sort_by=popularity.desc&page=1&with_runtime.gte=90&with_runtime.lte=120&api_key=${KEY}`);
  await c.discover('tv', { minRuntime: 90, withStatus: '0|3|4' }, 'fr-FR');
  assert.equal(last(), `/3/discover/tv?language=fr-FR&include_adult=false&vote_count.gte=50&sort_by=popularity.desc&page=1&with_status=0%7C3%7C4&api_key=${KEY}`);
  // ViewLok's « Spectacles » (27/10/2026): the stand-up keywords, any of them, with few votes enough; the other genres kept.
  await c.discover('movie', { genres: '9716' }, 'fr-FR');
  assert.equal(last(), `/3/discover/movie?language=fr-FR&include_adult=false&vote_count.gte=5&sort_by=popularity.desc&with_keywords=9716%7C6656&page=1&api_key=${KEY}`);
  await c.discover('tv', { genres: '9716,27,18' }, 'fr-FR');
  assert.equal(last(), `/3/discover/tv?language=fr-FR&include_adult=false&vote_count.gte=5&sort_by=popularity.desc&with_genres=18&with_keywords=9716%7C6656&page=1&api_key=${KEY}`);
  assert.deepEqual(takeStandUp('99, 9716'), { genres: '99', standUp: true });
  assert.deepEqual(takeStandUp('99'), { genres: '99', standUp: false });
  assert.deepEqual(takeStandUp(null), { genres: null, standUp: false });
  assert.deepEqual(splitTvGenres(' 53 , 37 '), { genres: '37', keywords: '316362', withoutKeywords: null });
  assert.deepEqual(splitTvGenres(''), { genres: null, keywords: null, withoutKeywords: null });
  // The merged genres' halves apart (20/10/2026): the merged genre, with or without the second half's keywords.
  const [sf, aa] = MERGED_TV_GENRES as [(typeof MERGED_TV_GENRES)[number], (typeof MERGED_TV_GENRES)[number]];
  const fantasy = sf.keywords.join('|');
  assert.deepEqual(splitTvGenres('878,18'), { genres: '18,10765', keywords: null, withoutKeywords: sf.keywords.join(',') });
  assert.deepEqual(splitTvGenres('14'), { genres: '10765', keywords: fantasy, withoutKeywords: null });
  assert.deepEqual(splitTvGenres('878,14'), { genres: '10765', keywords: null, withoutKeywords: null }, 'both: the merged genre');
  assert.deepEqual(splitTvGenres('10765'), { genres: '10765', keywords: null, withoutKeywords: null }, 'an old address: the merged genre');
  assert.deepEqual(splitTvGenres('14,27'), { genres: '10765', keywords: '315058', withoutKeywords: null }, 'with Horror: the merged genre');
  assert.deepEqual(splitTvGenres('28'), { genres: '10759', keywords: null, withoutKeywords: aa.keywords.join(',') });
  assert.deepEqual(splitTvGenres('878,28'), { genres: '10765,10759', keywords: null, withoutKeywords: [...sf.keywords, ...aa.keywords].join(',') });
  assert.deepEqual(splitTvGenres('14,12'), { genres: '10765,10759', keywords: fantasy, withoutKeywords: null }, 'two "any of": the second is its merged genre');
  assert.deepEqual(splitTvGenres('878,12'), { genres: '10765,10759', keywords: aa.keywords.join('|'), withoutKeywords: sf.keywords.join(',') });
  await c.discover('tv', { genres: '878' }, 'fr-FR');
  assert.ok(last().includes(`&with_genres=10765&without_keywords=${encodeURIComponent(sf.keywords.join(','))}&page=1`), last());
});

test('JellyCrowd 1.7: past page 500 (TMDB answers 400 there), an empty page without calling TMDB', async () => {
  reset();
  const c = client();
  const before = calls.length;
  assert.deepEqual(await c.discover('movie', { page: 501 } as never, 'fr-FR'), { page: 501, results: [], total_pages: 500, total_results: 0 });
  assert.deepEqual((await c.search('dune', 'fr-FR', 600) as { results: unknown[] }).results, []);
  assert.deepEqual((await c.releases('movie', '2026-01-01', '2026-02-01', 'FR', 'fr-FR', null, null, 501) as { results: unknown[] }).results, []);
  assert.equal(calls.length, before, 'nothing sent');
  await c.discover('movie', { page: 500 } as never, 'fr-FR');
  assert.ok(last().includes('page=500'), 'page 500 itself is asked');
});

test('genres: shows add the movie list (names of the keyword genres), which may fail alone', async () => {
  reset();
  const c = client();
  const tv = await c.genres('tv', 'fr-FR');
  assert.deepEqual(calls, [`/3/genre/tv/list?language=fr-FR&api_key=${KEY}`, `/3/genre/movie/list?language=fr-FR&api_key=${KEY}`]);
  assert.ok(tv.movieGenres);
  faults.set('/3/genre/movie/list', 500);
  assert.equal((await c.genres('tv', 'fr-FR')).movieGenres, null);
  faults.clear();
  calls.length = 0;
  await c.genres('movie', 'fr-FR');
  assert.equal(calls.length, 1);
});

test('errors: no key (nothing sent), an error status, no answer in time; the key never in the message', async () => {
  reset();
  key = '';
  await assert.rejects(client().trending('fr-FR'), (e: unknown) => e instanceof TmdbError && e.kind === 'not_configured');
  assert.equal(calls.length, 0);
  key = KEY;
  faults.set('/3/trending/all/week', 401);
  await assert.rejects(client().trending('fr-FR'), (e: unknown) => e instanceof TmdbError && e.kind === 'unavailable' && e.status === 401 && !e.message.includes(KEY));
  faults.set('/3/trending/all/week', 'hang');
  await assert.rejects(client(300).trending('fr-FR'), (e: unknown) => e instanceof TmdbError && e.kind === 'unavailable' && !e.message.includes(KEY));
});

test('cache: 12 h for lists and details, 24 h for genres and certifications; failures not kept', async () => {
  reset();
  let now = 0;
  const c = new CachingTmdbClient(client(), () => now);
  await c.trending('fr-FR');
  await c.trending('fr-FR');
  assert.equal(calls.length, 1, 'second call served from the cache');
  await c.trending('en-US');
  assert.equal(calls.length, 2, 'the language is part of the key');
  now = SHORT_TTL_MS - 1;
  await c.trending('fr-FR');
  assert.equal(calls.length, 2);
  now = SHORT_TTL_MS;
  await c.trending('fr-FR');
  assert.equal(calls.length, 3, 'expired at 12 h');

  now = 0;
  calls.length = 0;
  await c.certifications('movie', 1);
  now = SHORT_TTL_MS + 1;
  await c.certifications('movie', 1);
  assert.equal(calls.length, 1, 'still cached after 12 h');
  now = LONG_TTL_MS;
  await c.certifications('movie', 1);
  assert.equal(calls.length, 2, 'expired at 24 h');

  // Discover: every filter is in the key (WithPeople included).
  calls.length = 0;
  await c.discover('movie', { withPeople: 1 }, 'fr-FR');
  await c.discover('movie', { withPeople: 2 }, 'fr-FR');
  await c.discover('movie', { withPeople: 1 }, 'fr-FR');
  assert.equal(calls.length, 2);
  // ViewLok's own filters too.
  calls.length = 0;
  await c.discover('movie', { maxRuntime: 90 }, 'fr-FR');
  await c.discover('movie', { maxRuntime: 120 }, 'fr-FR');
  await c.discover('tv', { withStatus: '0' }, 'fr-FR');
  await c.discover('tv', { withStatus: '3|4' }, 'fr-FR');
  await c.discover('movie', { maxRuntime: 90 }, 'fr-FR');
  assert.equal(calls.length, 4);

  calls.length = 0;
  faults.set('/3/tv/5', 503);
  await assert.rejects(c.show(5, 'fr-FR'));
  faults.clear();
  await c.show(5, 'fr-FR');
  assert.equal(calls.length, 2, 'the failure was not cached');
});

test('cache cap: 1 000 entries; when full, expired ones are purged, else nothing more is kept', async () => {
  reset();
  let now = 0;
  const c = new CachingTmdbClient(client(), () => now);
  for (let i = 0; i < CACHE_MAX_ENTRIES; i++) await c.collection(i, 'x'); // 24 h
  assert.equal(c.size, CACHE_MAX_ENTRIES);
  calls.length = 0;
  await c.trending('fr-FR');
  await c.trending('fr-FR');
  assert.equal(calls.length, 2, 'full: the new answer is not kept');
  assert.equal(c.size, CACHE_MAX_ENTRIES);
  now = LONG_TTL_MS; // every collection expired
  await c.trending('fr-FR');
  assert.equal(c.size, 1, 'expired entries purged, the new one kept');
});

await run(() => new Promise<void>((r) => server.close(() => r())));
