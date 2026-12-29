// Requests against the library (step 3, requests/reconciler.ts): what becomes Available and when,
// what goes back when the media disappears, a new Jellyfin id followed, the owners and their
// notices - JellyCrowd 1.6.0.0's RequestReconciler, lessons 26, 27, 31 and 32
// (docs/sortie-jellycrowd/1-demandes-telechargement.md §18).
//
// Run with: npm test

import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const HOUR = 3600_000;

const m = await startMembers();
const alice = m.member('alice');
const bob = m.member('bob');
m.set({ TmdbApiKey: 'tmdb-test-key', PartialAvailabilityGraceHours: 48 });
const requests = m.api.requests;
const id = (n: number) => n.toString(16).padStart(32, '0');
const at = () => m.world.clock.now.toISOString();

function index(itemId: string, type: string, f: { tmdbId?: number; seriesId?: string; season?: number; episode?: number; episodeEnd?: number } = {}) {
  m.db.prepare('INSERT INTO library_items (item_id, type, name, tmdb_id, series_id, season_number, episode_number, episode_number_end, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(itemId, type, itemId, f.tmdbId ?? null, f.seriesId ?? null, f.season ?? null, f.episode ?? null, f.episodeEnd ?? null, at());
}
const unindex = (itemId: string) => m.db.prepare('DELETE FROM library_items WHERE item_id = ?').run(itemId);
const later = (ms: number) => {
  m.world.clock.now = new Date(m.world.clock.now.getTime() + ms);
};

test('lesson 32: a delivered movie becomes Available for every active requester, pending ones too, each told', async () => {
  const a = requests.store.create({ userId: alice.id, tmdbId: 1, mediaType: 'movie', title: 'Movie 1', status: 'Approved' });
  const b = requests.store.create({ userId: bob.id, tmdbId: 1, mediaType: 'movie', title: 'Movie 1', status: 'Pending' });
  assert.equal(await requests.reconciler.reconcile(), 0, 'nothing in the library yet');
  index(id(1), 'Movie', { tmdbId: 1 });
  assert.equal(await requests.reconciler.reconcile(), 2);
  assert.equal(requests.store.get(a.id)!.status, 'Available');
  assert.equal(requests.store.get(b.id)!.jellyfinItemId, id(1));
  await m.settle();
  assert.ok(JSON.stringify((await m.get('/Notifications/Mine', bob)).json).includes('Movie 1'));
});

test('lesson 27: a new Jellyfin id is followed; media gone, the ownership goes back to Approved', async () => {
  const r = requests.store.all().find((x) => x.userId === alice.id && x.tmdbId === 1)!;
  unindex(id(1));
  index(id(2), 'Movie', { tmdbId: 1 });
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(r.id)!.jellyfinItemId, id(2));
  unindex(id(2));
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(r.id)!.status, 'Approved');
});

test('lessons 26, 31: a season is delivered when every aired episode is there, or 48 h after the last arrival', async () => {
  m.tmdb.on('/tv/50/season/1', { json: { episodes: [1, 2, 3].map((n) => ({ season_number: 1, episode_number: n, air_date: '2026-01-0' + n })) } });
  const r = requests.store.create({ userId: alice.id, tmdbId: 50, mediaType: 'tv', title: 'Show', season: 1, status: 'Approved' });
  index(id(50), 'Series', { tmdbId: 50 });
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(r.id)!.status, 'Approved', 'a series with no episode is not delivered');
  index(id(51), 'Episode', { seriesId: id(50), season: 1, episode: 1 });
  index(id(52), 'Episode', { seriesId: id(50), season: 1, episode: 2 });
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(r.id)!.status, 'Approved', 'two of three: not yet');
  assert.equal(requests.store.get(r.id)!.presentEpisodes, 2);
  later(47 * HOUR);
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(r.id)!.status, 'Approved');
  later(2 * HOUR);
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(r.id)!.status, 'Available', 'no arrival for the grace period');
});

test('lesson 31: a new episode of an owned season restarts its ownership clock', async () => {
  const r = requests.store.all().find((x) => x.tmdbId === 50)!;
  const before = r.availableAt;
  later(HOUR);
  index(id(53), 'Episode', { seriesId: id(50), season: 1, episode: 3 });
  await requests.reconciler.reconcile();
  const after = requests.store.get(r.id)!;
  assert.equal(after.presentEpisodes, 3);
  assert.notEqual(after.availableAt, before);
  assert.equal(after.availableAt, at());
});

test('every aired episode there: delivered at once, without waiting', async () => {
  m.tmdb.on('/tv/60/season/2', { json: { episodes: [1, 2].map((n) => ({ season_number: 2, episode_number: n, air_date: '2026-02-0' + n })) } });
  index(id(60), 'Series', { tmdbId: 60 });
  index(id(61), 'Episode', { seriesId: id(60), season: 2, episode: 1 });
  index(id(62), 'Episode', { seriesId: id(60), season: 2, episode: 2 });
  const r = requests.store.create({ userId: bob.id, tmdbId: 60, mediaType: 'tv', title: 'Other', season: 2, status: 'Approved' });
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(r.id)!.status, 'Available');
});

test('a file of two episodes (S01E01-E02) counts for both: the season is delivered at once (30/10/2026)', async () => {
  m.tmdb.on('/tv/70/season/1', { json: { episodes: [1, 2, 3].map((n) => ({ season_number: 1, episode_number: n, air_date: '2026-03-0' + n })) } });
  index(id(70), 'Series', { tmdbId: 70 });
  index(id(71), 'Episode', { seriesId: id(70), season: 1, episode: 1, episodeEnd: 2 });
  index(id(73), 'Episode', { seriesId: id(70), season: 1, episode: 3 });
  const r = requests.store.create({ userId: alice.id, tmdbId: 70, mediaType: 'tv', title: 'Double', season: 1, status: 'Approved' });
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(r.id)!.status, 'Available', 'not "2 of 3" waiting for the grace period');
  assert.equal(requests.store.get(r.id)!.presentEpisodes, 3);
  // An episode request for the second one is the double file.
  const e2 = requests.store.create({ userId: bob.id, tmdbId: 70, mediaType: 'tv', title: 'Double', season: 1, episode: 2, status: 'Approved' });
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(e2.id)!.status, 'Available');
  assert.equal(requests.store.get(e2.id)!.jellyfinItemId, id(71));
});

test('a season opens as a season (29/12/2026, a series never begun opened on its episode 4): a request holds the season\'s item, never one of its episodes; one held before is corrected; « Mes médias » opens the series', async () => {
  m.tmdb.on('/tv/80/season/1', { json: { episodes: [1, 2].map((n) => ({ season_number: 1, episode_number: n, air_date: '2026-04-0' + n })) } });
  const carol = m.member('carol');
  index(id(80), 'Series', { tmdbId: 80 });
  index(id(89), 'Season', { seriesId: id(80), season: 1 });
  // Jellyfin's ids follow no order: the lowest here is episode 2.
  index(id(81), 'Episode', { seriesId: id(80), season: 1, episode: 2 });
  index(id(82), 'Episode', { seriesId: id(80), season: 1, episode: 1 });
  const season = requests.store.create({ userId: alice.id, tmdbId: 80, mediaType: 'tv', title: 'Body', season: 1, status: 'Approved' });
  const held = requests.store.create({ userId: bob.id, tmdbId: 80, mediaType: 'tv', title: 'Body', season: 1, status: 'Available', jellyfinItemId: id(81), availableAt: at() });
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(season.id)!.status, 'Available');
  assert.equal(requests.store.get(season.id)!.jellyfinItemId, id(89));
  assert.equal(requests.store.get(held.id)!.jellyfinItemId, id(89), 'corrected');
  assert.equal(requests.store.get(held.id)!.availableAt, held.availableAt, 'its period unchanged');

  // An episode asked for on its own keeps its item; its row of « Mes médias » is the series all the same.
  const episode = requests.store.create({ userId: carol.id, tmdbId: 80, mediaType: 'tv', title: 'Body', season: 1, episode: 2, status: 'Approved' });
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(episode.id)!.jellyfinItemId, id(81));
  for (const who of [alice, bob, carol]) {
    const media = (await m.get('/Quota/MyMedia', who)).json as { TmdbId: number; JellyfinItemId: string }[];
    assert.deepEqual(media.filter((x) => x.TmdbId === 80).map((x) => x.JellyfinItemId), [id(80)]);
  }

  // Its episodes gone, the season's item left behind (Jellyfin keeps it): no longer available.
  unindex(id(81));
  unindex(id(82));
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(season.id)!.status, 'Approved');
});

test('« Relier à un film » (01/11/2026): a documentary with no TMDB id answers two requests: its id written, both available and told, not put back', async () => {
  const boss = m.member('boss', { IsAdministrator: true });
  const jf = m.world.jellyfin;
  // NAZA: two members asked for it; the documentary was put there another way, its card has a url alone.
  const a = requests.store.create({ userId: alice.id, tmdbId: 1755291, mediaType: 'movie', title: 'NAZA', status: 'Approved' });
  const b = requests.store.create({ userId: bob.id, tmdbId: 1755291, mediaType: 'movie', title: 'NAZA', status: 'Approved' });
  const doc = jf.addItem({ Id: id(900), Type: 'Movie', Name: 'NAZA : The Documentary', ProviderIds: { url: 'https://nazadocumentary.com/media/naza.mp4' } });
  index(doc.Id, 'Movie');
  // « Disponible » by hand, as before: nothing told, put back by the next reconciliation (what happened that night).
  assert.equal((await m.post(`/Requests/${a.id}/Edit`, boss, { Status: 'Available' })).status, 200);
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(a.id)!.status, 'Approved');

  // Not a movie, not an item, not an administrator: refused.
  const show = jf.addItem({ Id: id(901), Type: 'Series', Name: 'A show' });
  assert.equal((await m.post(`/Requests/${a.id}/Link`, boss, { ItemId: show.Id })).status, 400);
  assert.equal((await m.post(`/Requests/${a.id}/Link`, boss, { ItemId: id(902) })).status, 404);
  assert.equal((await m.post(`/Requests/${a.id}/Link`, boss, {})).status, 400);
  assert.equal((await m.post(`/Requests/${a.id}/Link`, alice, { ItemId: doc.Id })).status, 403);

  const linked = await m.post(`/Requests/${a.id}/Link`, boss, { ItemId: doc.Id });
  assert.equal(linked.status, 200, JSON.stringify(linked.json));
  assert.equal((linked.json as { Status: string }).Status, 'Available');
  // Its id beside the url, nothing else of its card changed.
  assert.deepEqual(doc.ProviderIds, { url: 'https://nazadocumentary.com/media/naza.mp4', Tmdb: '1755291' });
  assert.equal(doc.Name, 'NAZA : The Documentary');
  for (const r of [a, b]) {
    assert.equal(requests.store.get(r.id)!.status, 'Available');
    assert.equal(requests.store.get(r.id)!.jellyfinItemId, doc.Id);
  }
  await m.settle();
  for (const [who, name] of [[alice, 'alice'], [bob, 'bob']] as const) assert.ok(JSON.stringify((await m.get('/Notifications/Mine', who)).json).includes('NAZA'), `${name} told`);
  // Kept by the next reconciliation.
  await requests.reconciler.reconcile();
  assert.equal(requests.store.get(b.id)!.status, 'Available');
});

await run(() => m.close());
