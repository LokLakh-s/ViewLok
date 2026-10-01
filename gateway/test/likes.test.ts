// « J'aime » on any title (social/likes.ts): a row for a title not on ViewLok, Jellyfin's favorite for one on it (in
// the member's name), the row turned into the favorite once the title arrives, what a member does not see read as not
// there, and the likes seeding "Pour toi".
//
// Run with: npm test

import { assert, run, test } from './helpers/harness.js';
import { startMembers, tmdbPage } from './helpers/members.js';

const m = await startMembers();
const alice = m.member('alice');
const bob = m.member('bob');
const [movies, shows] = m.jellyfin.libraries;
const limited = m.member('limited', { EnableAllFolders: false, EnabledFolders: [shows!.ItemId] });
m.set({ TmdbApiKey: 'tmdb-test-key' });

const at = '2026-10-01T00:00:00.000Z';
/** A title on ViewLok: in the index, and in Jellyfin with its TMDB id. */
function onViewLok(id: string, type: 'Movie' | 'Series', name: string, tmdbId: number) {
  m.db.prepare('INSERT INTO library_items (item_id, type, name, tmdb_id, synced_at) VALUES (?, ?, ?, ?, ?)').run(id, type, name, tmdbId, at);
  if (type === 'Series') {
    m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, synced_at) VALUES (?, 'Episode', 'Pilot', ?, 1, 1, ?)").run(`${id}e1`, id, at);
  }
  m.jellyfin.addItem({ Id: id, Type: type, Name: name, ProviderIds: { Tmdb: String(tmdbId) }, LibraryId: (type === 'Movie' ? movies : shows)!.ItemId });
}
const favoritesOf = (who: { id: string }) => m.jellyfin.favorites[who.id.replace(/-/g, '').toLowerCase()] ?? [];

onViewLok('a603', 'Movie', 'The Matrix', 603);
onViewLok('a1396', 'Series', 'Breaking Bad', 1396);

test('a title not on ViewLok: kept as a row, newest first, liked once; 400s; taken back with 204', async () => {
  let r = await m.post('/Likes', alice, { TmdbId: 27205, MediaType: 'movie', Title: 'Inception', PosterPath: '/i.jpg', ReleaseDate: '2010-07-16' });
  assert.equal(r.status, 200);
  // Nulls are left out, as everywhere in the API (api/http.ts): no ItemId, not on ViewLok.
  assert.deepEqual(r.json, { TmdbId: 27205, MediaType: 'movie', Title: 'Inception', PosterPath: '/i.jpg', ReleaseDate: '2010-07-16', AddedAt: '2026-10-02T10:00:00.000Z' });
  m.world.clock.now = new Date('2026-10-02T10:05:00.000Z');
  await m.post('/Likes', alice, { TmdbId: 95396, MediaType: 'tv', Title: 'Severance' });
  r = await m.post('/Likes', alice, { TmdbId: 27205, MediaType: 'movie', Title: 'Inception again' });
  assert.equal(r.json.Title, 'Inception', 'liked already: as it was');
  r = await m.get('/Likes', alice);
  assert.deepEqual(r.json.map((e: any) => [e.MediaType, e.TmdbId, e.ItemId ?? null]), [['tv', 95396, null], ['movie', 27205, null]]);
  assert.deepEqual((await m.get('/Likes', bob)).json, [], "another member's likes are theirs");
  assert.equal((await m.post('/Likes', alice, { TmdbId: 1, MediaType: 'movie', Title: ' ' })).status, 400);
  assert.equal((await m.post('/Likes', alice, { TmdbId: 1, MediaType: 'book', Title: 'x' })).status, 400);
  assert.equal((await m.post('/Likes', alice, { TmdbId: 0, MediaType: 'movie', Title: 'x' })).status, 400);
  assert.equal((await m.post('/Likes/Remove', alice, { TmdbId: 95396, MediaType: 'tv' })).status, 204);
  assert.equal((await m.post('/Likes/Remove', alice, { TmdbId: 95396, MediaType: 'tv' })).status, 204, 'not liked: 204 still');
  assert.deepEqual((await m.get('/Likes', alice)).json.map((e: any) => e.TmdbId), [27205]);
});

test("a title on ViewLok: Jellyfin's favorite, in the member's name; listed after the rows; taken back there", async () => {
  const r = await m.post('/Likes', alice, { TmdbId: 603, MediaType: 'movie', Title: 'The Matrix' });
  assert.equal(r.json.ItemId, 'a603');
  assert.deepEqual(favoritesOf(alice), ['a603']);
  assert.deepEqual(favoritesOf(bob), []);
  const call = m.jellyfin.requests.filter((q) => q.route === 'setFavorite').at(-1)!;
  assert.match(call.url, /^\/UserFavoriteItems\/a603\?userId=/);
  assert.equal((m.db.prepare("SELECT count(*) AS n FROM likes WHERE tmdb_id = 603").get() as { n: number }).n, 0, 'no row');
  // Liked in the library itself (its heart): listed too.
  m.jellyfin.favorites[alice.id] = [...favoritesOf(alice), 'a1396'];
  const list = (await m.get('/Likes', alice)).json;
  assert.deepEqual(list.map((e: any) => [e.MediaType, e.TmdbId, e.ItemId ?? null, e.AddedAt ?? null]), [
    ['movie', 27205, null, '2026-10-02T10:00:00.000Z'], ['movie', 603, 'a603', null], ['tv', 1396, 'a1396', null],
  ]);
  assert.equal((await m.post('/Likes/Remove', alice, { TmdbId: 1396, MediaType: 'tv' })).status, 204);
  assert.deepEqual(favoritesOf(alice), ['a603']);
});

test('a liked title arriving becomes the favorite (the watch), or at the next GET Likes; a member who does not see it keeps a row', async () => {
  await m.post('/Likes', bob, { TmdbId: 27205, MediaType: 'movie', Title: 'Inception' });
  await m.post('/Likes', limited, { TmdbId: 27205, MediaType: 'movie', Title: 'Inception' });
  onViewLok('a27205', 'Movie', 'Inception', 27205);
  m.api.onWatchEvent({ kind: 'title-added', at, source: 'sweep', title: { itemId: 'a27205', type: 'Movie', name: 'Inception', mediaType: 'movie', tmdbId: 27205, season: null, episode: null } });
  await m.settle();
  assert.deepEqual(favoritesOf(alice), ['a603', 'a27205']);
  assert.deepEqual(favoritesOf(bob), ['a27205']);
  assert.deepEqual(favoritesOf(limited), [], 'the movies are not theirs to see');
  assert.deepEqual(m.db.prepare('SELECT user_id FROM likes WHERE tmdb_id = 27205').all().map((r: any) => r.user_id), [limited.id]);
  assert.deepEqual((await m.get('/Likes', limited)).json.map((e: any) => [e.TmdbId, e.ItemId ?? null]), [[27205, null]]);
  // Missed by the watch: the member's next list settles it.
  await m.post('/Likes', bob, { TmdbId: 550, MediaType: 'movie', Title: 'Fight Club' });
  onViewLok('a550', 'Movie', 'Fight Club', 550);
  const list = (await m.get('/Likes', bob)).json;
  assert.deepEqual(list.map((e: any) => [e.TmdbId, e.ItemId ?? null]), [[27205, 'a27205'], [550, 'a550']]);
  assert.equal((m.db.prepare("SELECT count(*) AS n FROM likes WHERE user_id = ?").get(bob.id) as { n: number }).n, 0);
});

test('Jellyfin failing: 503 for the list and a like on ViewLok; a row is still kept', async () => {
  m.jellyfin.faults.items = 500;
  try {
    assert.equal((await m.get('/Likes', alice)).status, 503);
    m.jellyfin.faults.setFavorite = 500;
    assert.equal((await m.post('/Likes', bob, { TmdbId: 603, MediaType: 'movie', Title: 'The Matrix' })).status, 503);
    assert.equal((await m.post('/Likes', bob, { TmdbId: 680, MediaType: 'movie', Title: 'Pulp Fiction' })).status, 200);
  } finally {
    delete m.jellyfin.faults.items;
    delete m.jellyfin.faults.setFavorite;
  }
});

test('"Pour toi": the likes seed it (in turn with the watchlist), none of them recommended', async () => {
  const carol = m.member('carol');
  await m.post('/Likes', carol, { TmdbId: 27205, MediaType: 'movie', Title: 'Inception' });
  await m.post('/Watchlist', carol, { TmdbId: 1399, MediaType: 'tv', Title: 'Game of Thrones' });
  m.tmdb.on('/movie/27205/recommendations', { json: tmdbPage([{ id: 157336, title: 'Interstellar', vote_average: 8.4 }, { id: 603, title: 'The Matrix', vote_average: 8.2 }]) });
  m.tmdb.on('/tv/1399/recommendations', { json: tmdbPage([{ id: 1396, name: 'Breaking Bad', vote_average: 8.9 }]) });
  let r = await m.get('/Catalog/Recommendations', carol);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.map((i: any) => [i.MediaType, i.TmdbId]), [['tv', 1396], ['movie', 157336], ['movie', 603]], 'by TMDB rating, each seen once');
  assert.deepEqual(m.tmdb.calls(/\/recommendations$/).slice(-2).map((c) => c.path), ['/movie/27205/recommendations', '/tv/1399/recommendations'], 'a like first, then the watchlist');
  // Liking a recommended title takes it out.
  await m.post('/Likes', carol, { TmdbId: 603, MediaType: 'movie', Title: 'The Matrix' });
  m.tmdb.on('/movie/603/recommendations', { json: tmdbPage([]) });
  r = await m.get('/Catalog/Recommendations', carol);
  assert.deepEqual(r.json.map((i: any) => i.TmdbId), [1396, 157336]);
});

await run(() => m.close());
