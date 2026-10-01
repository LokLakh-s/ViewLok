// A person's page (catalog/people.ts, asked 19/10/2026, decided 20/10/2026): TMDB's person and every credit of theirs,
// each title once with what they did on it, the appearances as themselves and the shorts marked; the biography from
// Wikipédia first (its introduction, in the member's language, through Wikidata), TMDB's when Wikipédia has nothing;
// a child sees the titles of its age only.
//
// Run with: npm test

import { cleanExtract, WikipediaBios } from '../src/catalog/people.js';
import { parsePerson, parsePersonCredits } from '../src/catalog/parse.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers, tmdbPage } from './helpers/members.js';

const quiet = { warn: () => {}, info: () => {}, error: () => {}, debug: () => {} } as never;

/** Wikidata and Wikipédia as they answer (checked 20/10/2026); `calls` counts what was asked. */
function wiki(o: { title?: string | null; extract?: string; fail?: boolean } = {}) {
  const calls: string[] = [];
  const fetchFn = (async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(`${url.hostname} ${url.searchParams.get('action')}`);
    if (o.fail) return new Response('down', { status: 503 });
    if (url.hostname === 'www.wikidata.org') {
      const id = url.searchParams.get('ids')!;
      const site = url.searchParams.get('sitefilter')!;
      return Response.json({ entities: { [id]: { sitelinks: o.title ? { [site]: { site, title: o.title } } : {} } } });
    }
    const lang = url.hostname.split('.')[0];
    return Response.json({ query: { pages: [{ title: url.searchParams.get('titles'), extract: o.extract ?? '', fullurl: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(url.searchParams.get('titles')!.replace(/ /g, '_'))}` }] } });
  }) as typeof fetch;
  return { fetchFn, calls };
}

test('parse: the person, their Wikidata item; nothing without an id or a name', () => {
  const p = parsePerson({ id: 112, name: 'Cate Blanchett', known_for_department: 'Acting', gender: 1, birthday: '1969-05-14', deathday: null, place_of_birth: 'Melbourne, Australia',
    profile_path: '/p.jpg', biography: '  ', external_ids: { wikidata_id: 'Q80966', imdb_id: 'nm0000949' } })!;
  assert.deepEqual(p, { Id: 112, Name: 'Cate Blanchett', KnownFor: 'Acting', Gender: 1, Birthday: '1969-05-14', Deathday: null, PlaceOfBirth: 'Melbourne, Australia',
    ProfilePath: '/p.jpg', Biography: null, WikidataId: 'Q80966' });
  assert.equal(parsePerson({ id: 0, name: 'X' }), null);
  assert.equal(parsePerson({ id: 1, name: 'X', external_ids: { wikidata_id: 'nope' } })!.WikidataId, null);
});

test('parse: each title once with all they did on it; themselves and talk shows are appearances; episodes counted', () => {
  const credits = parsePersonCredits({
    cast: [
      { id: 1, media_type: 'movie', title: 'Film', character: 'Galadriel', popularity: 30, vote_count: 9000 },
      { id: 2, media_type: 'tv', name: 'Talk', character: 'Guest', genre_ids: [10767], episode_count: 3, popularity: 50, vote_count: 400 },
      { id: 3, media_type: 'movie', title: 'Doc', character: 'Self (archive footage)', popularity: 2 },
      { id: 4, media_type: 'tv', name: 'Série', character: 'Héroïne', episode_count: 8 },
      { id: 4, media_type: 'tv', name: 'Série', character: 'Héroïne', episode_count: 2 },
      { id: 9, media_type: 'person', name: 'nobody' },
      { id: 10, media_type: 'movie', title: 'Adult', character: 'X', adult: true },
    ],
    crew: [
      { id: 1, media_type: 'movie', title: 'Film', job: 'Producer', department: 'Production' },
      { id: 5, media_type: 'movie', title: 'Court', job: 'Director', department: 'Directing', popularity: 1 },
    ],
  });
  assert.deepEqual(credits.map((c) => [c.TmdbId, c.Characters, c.Jobs, c.Departments, c.Appearance, c.EpisodeCount]), [
    [1, ['Galadriel'], ['Producer'], ['Production'], false, null],
    [2, ['Guest'], [], [], true, 3],
    [3, ['Self (archive footage)'], [], [], true, null],
    [4, ['Héroïne'], [], [], false, 10],
    [5, [], ['Director'], ['Directing'], false, null],
  ]);
  assert.equal(credits[0]!.VoteCount, 9000);
});

test('the introduction of the article: its paragraphs kept, the pronunciation left out', () => {
  assert.equal(cleanExtract('Cate Blanchett (/keɪt ˈblæntʃət/) est une actrice.\nSouvent considérée…\n\n\nElle accède'), 'Cate Blanchett est une actrice.\n\nSouvent considérée…\n\nElle accède');
});

test('biography: Wikipédia\'s introduction first (in the language asked), kept a while; TMDB\'s when there is no article; a failure not kept', async () => {
  const found = wiki({ title: 'Cate Blanchett', extract: 'Cate Blanchett est une actrice australo-américaine.' });
  const bios = new WikipediaBios({ log: quiet, fetchFn: found.fetchFn });
  const person = { WikidataId: 'Q80966', Biography: 'Cate Blanchett is an Australian actor.' };
  assert.deepEqual(await bios.biography(person, 'fr-FR'), { Text: 'Cate Blanchett est une actrice australo-américaine.', Source: 'wikipedia', Url: 'https://fr.wikipedia.org/wiki/Cate_Blanchett' });
  await bios.biography(person, 'fr-FR');
  assert.equal(found.calls.length, 2, 'asked once: kept');
  assert.deepEqual(found.calls, ['www.wikidata.org wbgetentities', 'fr.wikipedia.org query']);

  const none = new WikipediaBios({ log: quiet, fetchFn: wiki({ title: null }).fetchFn });
  assert.deepEqual(await none.biography(person, 'fr-FR'), { Text: 'Cate Blanchett is an Australian actor.', Source: 'tmdb', Url: null });
  assert.equal(await none.biography({ WikidataId: null, Biography: null }, 'fr-FR'), null);

  const down = wiki({ fail: true });
  const failing = new WikipediaBios({ log: quiet, fetchFn: down.fetchFn });
  assert.equal((await failing.biography(person, 'fr-FR'))!.Source, 'tmdb');
  await failing.biography(person, 'fr-FR');
  assert.equal(down.calls.length, 2, 'a failure is asked again');
});

const m = await startMembers({}, { fetchWikipedia: wiki({ title: 'Cate Blanchett', extract: 'Cate Blanchett (/keɪt/) est une actrice.' }).fetchFn });
const alice = m.member('alice');
m.set({ TmdbApiKey: 'key' });

test('GET Catalog/Person/{id}: who they are, the biography and its source, every title with its credit, shorts marked, "on ViewLok" known', async () => {
  m.tmdb.on('/person/112', { json: { id: 112, name: 'Cate Blanchett', known_for_department: 'Acting', birthday: '1969-05-14', place_of_birth: 'Melbourne',
    profile_path: '/p.jpg', biography: 'TMDB text', external_ids: { wikidata_id: 'Q80966' } } });
  m.tmdb.on('/person/112/combined_credits', { json: { cast: [
    { id: 120, media_type: 'movie', title: 'La Communauté de l’anneau', character: 'Galadriel', release_date: '2001-12-19', popularity: 40, vote_count: 25000 },
    { id: 777, media_type: 'movie', title: 'Court', character: 'Elle', release_date: '2020-01-01' },
    { id: 778, media_type: 'movie', title: 'Court 2', character: 'Elle', release_date: '2021-01-01' },
  ], crew: [] } });
  // Two pages of shorts: both read.
  m.tmdb.on('/discover/movie', (req) => ({
    json: req.query.get('with_people') === '112' && req.query.get('with_runtime.lte') === '40'
      ? { page: Number(req.query.get('page')), results: req.query.get('page') === '2' ? [{ id: 778, title: 'Court 2' }] : [{ id: 777, title: 'Court' }], total_pages: 2 }
      : tmdbPage([]),
  }));
  m.db.prepare("INSERT INTO library_items (item_id, type, name, tmdb_id, synced_at) VALUES ('m120', 'Movie', 'LOTR', 120, '2026-10-01T00:00:00Z')").run();
  const r = await m.get('/Catalog/Person/112?language=fr-FR', alice);
  assert.equal(r.status, 200, r.raw);
  assert.deepEqual([r.json.Id, r.json.Name, r.json.KnownFor, r.json.Birthday, r.json.PlaceOfBirth, r.json.ProfilePath], [112, 'Cate Blanchett', 'Acting', '1969-05-14', 'Melbourne', '/p.jpg']);
  assert.deepEqual(r.json.Biography, { Text: 'Cate Blanchett est une actrice.', Source: 'wikipedia', Url: 'https://fr.wikipedia.org/wiki/Cate_Blanchett' });
  assert.equal(r.json.WikidataId, undefined, 'not sent');
  const byId = Object.fromEntries(r.json.Credits.map((c: { TmdbId: number }) => [c.TmdbId, c]));
  assert.deepEqual(byId[120].Characters, ['Galadriel']);
  assert.equal(byId[120].VoteCount, 25000);
  assert.equal(byId[777].Short, true);
  assert.equal(byId[778].Short, true, 'the second page of shorts read too');
  assert.equal(byId[120].Short, false);
  assert.deepEqual([byId[120].Available, byId[120].JellyfinItemId, byId[777].Available], [true, 'm120', false], 'on ViewLok, from the library index');
  const discover = m.tmdb.requests.find((q) => q.path === '/discover/movie')!;
  assert.equal(discover.query.get('with_runtime.gte'), '1', 'a film whose length TMDB does not know is no short');
});

test('GET Catalog/Person/{id}: an unknown person is 404; a bad id 404; TMDB down 503', async () => {
  m.tmdb.on('/person/999', { status: 404, json: { status_code: 34 } });
  m.tmdb.on('/person/999/combined_credits', { status: 404, json: {} });
  assert.equal((await m.get('/Catalog/Person/999', alice)).status, 404);
  assert.equal((await m.get('/Catalog/Person/abc', alice)).status, 404);
  m.tmdb.on('/person/500', { status: 500, json: {} });
  assert.equal((await m.get('/Catalog/Person/500', alice)).status, 503);
});

await run(() => m.close());
