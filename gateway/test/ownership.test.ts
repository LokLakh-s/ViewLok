// Ownership (requests/ownership.ts, the « Appartenance » screen): who owns which media of the library, media given
// to several members at once (told, as AssignOwner), taken away silently (quota freed, files kept), and a season
// taken from a whole show leaving its other seasons with the same dates - JellyCrowd 1.9's OwnershipService.
//
// Run with: npm test

import { LibraryIndex } from '../src/library/index.js';
import { ActivityLog } from '../src/members/activity.js';
import type { DownloadDispatcher } from '../src/requests/dispatcher.js';
import { KeyedLock } from '../src/requests/locks.js';
import { OwnershipService, otherSeasons } from '../src/requests/ownership.js';
import type { RequestRecord } from '../src/requests/model.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
const bob = m.member('bob');
const requests = m.api.requests;
const now = () => m.world.clock.now.getTime();
const ago = (ms: number) => new Date(now() - ms).toISOString();
const id = (n: number) => n.toString(16).padStart(32, '0');

/** A library item in the index (sizes for the screen). */
function item(itemId: string, type: string, fields: { tmdbId?: number; seriesId?: string; seasonId?: string; season?: number; episode?: number; size?: number; name?: string } = {}) {
  m.db.prepare('INSERT INTO library_items (item_id, type, name, tmdb_id, series_id, season_id, season_number, episode_number, size_bytes, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(itemId, type, fields.name ?? itemId, fields.tmdbId ?? null, fields.seriesId ?? null, fields.seasonId ?? null, fields.season ?? null, fields.episode ?? null, fields.size ?? null, ago(30 * DAY));
}

/** A show with seasons 1..n, one episode each. */
function show(tmdbId: number, base: number, seasons: number, name = `Show ${tmdbId}`) {
  item(id(base), 'Series', { tmdbId, name });
  for (let s = 1; s <= seasons; s++) {
    item(id(base + s), 'Season', { seriesId: id(base), season: s });
    item(id(base + 10 + s), 'Episode', { seriesId: id(base), seasonId: id(base + s), season: s, episode: 1, size: 1000 });
  }
}

const own = (userId: string, tmdbId: number, mediaType: string, season: number | null = null, extra: Partial<RequestRecord> = {}) =>
  requests.store.create({ userId, tmdbId, mediaType, title: `Title ${tmdbId}`, season, status: 'Available', availableAt: ago(DAY), ...extra });

const reset = () => {
  for (const r of requests.store.all()) requests.store.delete(r.id);
};
const media = (mediaType: string, tmdbId: number, season: number | null = null) => ({ MediaType: mediaType, TmdbId: tmdbId, Title: `Title ${tmdbId}`, Season: season });
const mine = (who: { id: string }) => requests.store.byUser(who.id);
const bellOf = async (who: typeof alice) => {
  await m.settle();
  return (await m.get('/Notifications/Mine', who)).json.Items as { Title: string; Message: string }[];
};

item(id(1), 'Movie', { tmdbId: 10, name: 'Dune', size: 5000 });
item(id(2), 'Movie', { tmdbId: 11, name: 'Alien' });
show(20, 0x100, 3, 'Berlin (2023)');

test('Ownership: every movie and season of the library with its owners, how they hold it, orphans included; administrators only', async () => {
  reset();
  own(bob.id, 10, 'movie', null, { title: 'Dune (TMDB)' });
  own(alice.id, 10, 'movie', null, { posterPath: '/dune.jpg', title: 'Dune (TMDB)' });
  own(alice.id, 20, 'tv', null, { title: 'Berlin' });
  own(bob.id, 20, 'tv', 2, { episode: 1 });
  const flagged = own(bob.id, 20, 'tv', 3);
  requests.store.requestDeletion(flagged.id, bob.id);

  assert.equal((await m.get('/Ownership', alice)).status, 403);
  const list = (await m.get('/Ownership', admin)).json as any[];
  // The title a request remembers (as TMDB names it) over the library's; the library's for a title nobody asked for.
  assert.deepEqual(list.map((x) => [x.Title, x.Season ?? null]), [['Alien', null], ['Berlin', 1], ['Berlin', 2], ['Berlin', 3], ['Dune (TMDB)', null]]);
  const dune = list.find((x) => x.TmdbId === 10);
  assert.equal(dune.PosterPath, '/dune.jpg', 'the title and poster a request remembers');
  assert.deepEqual(dune.Owners.map((o: any) => o.Name), ['alice', 'bob']);
  assert.equal(dune.SizeBytes, 5000);
  assert.equal(list.find((x) => x.TmdbId === 11).Owners.length, 0, 'an orphan is listed');
  const s2 = list.find((x) => x.Season === 2);
  assert.deepEqual(s2.Owners.map((o: any) => [o.Name, o.WholeShow, o.Episodes]), [['alice', true, []], ['bob', false, [1]]]);
  const s3 = list.find((x) => x.Season === 3);
  assert.deepEqual(s3.Owners.map((o: any) => [o.Name, o.Leaving ?? false]), [['alice', false], ['bob', true]]);
});

test('Ownership/Give: every media to every member, each told; one owned already is renewed, not told again; one activity line', async () => {
  reset();
  const before = own(alice.id, 11, 'movie', null, { availableAt: ago(50 * DAY) });
  const res = await m.post('/Ownership/Give', admin, { UserIds: [alice.id, bob.id], Media: [media('movie', 10), media('tv', 20, 1), media('movie', 11)] });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { Given: 5, AlreadyOwned: 1, Removed: 0, NotOwned: 0, Failed: 0 });
  assert.ok(Date.parse(requests.store.get(before.id)!.availableAt!) > now() - HOUR, 'renewed');
  const bobs = mine(bob);
  assert.ok(bobs.some((r) => r.tmdbId === 20 && r.season === 1 && r.jellyfinItemId === id(0x101) && r.status === 'Available'), 'the season item');
  assert.equal((await bellOf(bob)).length, 3);
  assert.equal((await bellOf(alice)).length, 2, 'not told about what she owned already');
  const log = (await m.get('/Logs?category=user', admin)).json as any[];
  assert.ok(log.some((e) => e.Message === 'admin gave Title 10, Title 20 S1, Title 11 to alice, bob'), log.map((e) => e.Message).join(' | '));
});

test('Ownership/Give: what is not in the library fails once per media, nothing created; refusals', async () => {
  reset();
  const res = await m.post('/Ownership/Give', admin, { UserIds: [alice.id, bob.id], Media: [media('movie', 999), media('music', 10)] });
  assert.deepEqual(res.json, { Given: 0, AlreadyOwned: 0, Removed: 0, NotOwned: 0, Failed: 2 });
  assert.equal(requests.store.all().length, 0);
  assert.equal((await m.post('/Ownership/Give', admin, { UserIds: [], Media: [media('movie', 10)] })).json, 'At least one member is required.');
  assert.equal((await m.post('/Ownership/Remove', admin, { UserIds: [alice.id], Media: [] })).json, 'At least one media is required.');
  assert.equal((await m.post('/Ownership/Give', alice, { UserIds: [alice.id], Media: [media('movie', 10)] })).status, 403);
  const many = Array.from({ length: 2501 }, () => media('movie', 10));
  assert.equal((await m.post('/Ownership/Give', admin, { UserIds: [alice.id, bob.id], Media: many })).status, 400, 'too many at once');
});

test('Ownership/Remove: taken from those members only, silently (nobody told), the files left alone', async () => {
  reset();
  own(alice.id, 10, 'movie');
  own(bob.id, 10, 'movie');
  const bellBefore = (await bellOf(alice)).length;
  const res = await m.post('/Ownership/Remove', admin, { UserIds: [alice.id, admin.id], Media: [media('movie', 10)] });
  assert.deepEqual(res.json, { Given: 0, AlreadyOwned: 0, Removed: 1, NotOwned: 1, Failed: 0 });
  assert.equal(mine(alice).length, 0);
  assert.equal(mine(bob).length, 1);
  assert.equal((await bellOf(alice)).length, bellBefore, 'silent');
  assert.equal(m.jellyfin.calls('deleteItem').length, 0, 'the files stay');
});

test('Ownership/Remove: a season of a whole show leaves its other seasons, with the same dates and RequestedAt (not new requests)', async () => {
  reset();
  const since = ago(30 * DAY);
  const whole = own(alice.id, 20, 'tv', null, { availableAt: since, posterPath: '/b.jpg' });
  const res = await m.post('/Ownership/Remove', admin, { UserIds: [alice.id], Media: [media('tv', 20, 2)] });
  assert.equal(res.json.Removed, 1);
  const kept = mine(alice).sort((a, b) => (a.season ?? 0) - (b.season ?? 0));
  assert.deepEqual(kept.map((r) => r.season), [1, 3]);
  for (const r of kept) {
    assert.equal(r.availableAt, since);
    assert.equal(r.requestedAt, whole.requestedAt);
    assert.equal(r.posterPath, '/b.jpg');
    assert.notEqual(r.id, whole.id);
  }
  assert.equal(kept[1]!.jellyfinItemId, id(0x103));
  assert.equal(requests.store.countUserRequestsSince(alice.id, new Date(Date.parse(whole.requestedAt) + 1)), 0, 'not counted against the request limit');
  // Two seasons at once: only the third is left.
  for (const r of mine(alice)) requests.store.delete(r.id);
  own(alice.id, 20, 'tv');
  await m.post('/Ownership/Remove', admin, { UserIds: [alice.id], Media: [media('tv', 20, 1), media('tv', 20, 2)] });
  assert.deepEqual(mine(alice).map((r) => r.season), [3]);
});

test('Ownership: when anyone last watched each media (ViewLok, 20/10/2026), a season by its episodes, even an entry without its series', async () => {
  reset();
  const play = (itemId: string, at: string, seriesId = '') => m.db.prepare(`INSERT INTO playback_history (id, user_id, item_id, item_type, series_id, played_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(`p${Math.random()}`, alice.id, itemId, seriesId ? 'Episode' : 'Movie', seriesId, at);
  const [dune, berlin2] = [ago(2 * DAY), ago(3 * DAY)];
  play(id(1), ago(5 * DAY));
  play(id(1), dune);
  // Season 2's episode, once with its series, once as an imported entry without it; season 3's episode is gone from the library.
  play(id(0x100 + 10 + 2), ago(9 * DAY), id(0x100));
  play(id(0x100 + 10 + 2), berlin2);
  play(id(0x999), ago(DAY), id(0x100));
  try {
    const list = (await m.get('/Ownership', admin)).json as any[];
    const at = (title: string, season: number | null) => list.find((x) => x.Title.startsWith(title) && (x.Season ?? null) === season)?.LastPlayedAt ?? null;
    assert.equal(at('Dune', null), dune);
    assert.equal(at('Berlin', 2), berlin2);
    assert.equal(at('Berlin', 1), null);
    assert.equal(at('Berlin', 3), null);
    assert.equal(at('Alien', null), null);
  } finally {
    m.db.prepare('DELETE FROM playback_history').run();
  }
});

test('Ownership/Remove: Sonarr lets go of the shows taken away (cancel: files kept), after the store changed; never a movie', async () => {
  reset();
  const cancelled: string[] = [];
  const service = new OwnershipService({
    store: requests.store, index: new LibraryIndex(m.db), notifications: m.api.notifications, activity: new ActivityLog(m.db), directory: m.api.directory,
    dispatcher: { cancel: async (r: RequestRecord) => void cancelled.push(`${r.mediaType} ${r.season} owned-by-others=${requests.store.all().length}`) } as unknown as DownloadDispatcher,
    tmdb: {} as never, users: new KeyedLock(), log: m.app.log, now: () => m.world.clock.now,
  });
  own(alice.id, 10, 'movie');
  own(alice.id, 20, 'tv', 1);
  own(bob.id, 20, 'tv', 1);
  await service.remove([alice.id], [{ mediaType: 'movie', tmdbId: 10, title: 'Dune', posterPath: null, season: null, episode: null, releaseDate: null },
    { mediaType: 'tv', tmdbId: 20, title: 'Berlin', posterPath: null, season: 1, episode: null, releaseDate: null }], 'admin');
  assert.deepEqual(cancelled, ['tv 1 owned-by-others=1'], "Bob's season 1 is what Sonarr keeps");
});

test('Ownership: each media with its library (ViewLok, 20/10/2026), a season with its show\'s; none when not known', async () => {
  reset();
  const service = new OwnershipService({
    store: requests.store, index: new LibraryIndex(m.db), notifications: m.api.notifications, activity: new ActivityLog(m.db), directory: m.api.directory,
    dispatcher: {} as DownloadDispatcher, tmdb: {} as never, users: new KeyedLock(), log: m.app.log, now: () => m.world.clock.now,
    libraries: async () => new Map([[id(1), { id: 'films', name: 'Films' }], [id(0x100), { id: 'series', name: 'Séries' }]]),
  });
  const list = await service.list();
  const lib = (title: string, season: number | null) => {
    const x = list.find((i) => i.Title.startsWith(title) && i.Season === season)!;
    return [x.LibraryId, x.LibraryName];
  };
  assert.deepEqual(lib('Dune', null), ['films', 'Films']);
  assert.deepEqual(lib('Berlin', 2), ['series', 'Séries']);
  assert.deepEqual(lib('Alien', null), [null, null]);
});

test('otherSeasons: a season the member already owns on its own is not doubled', () => {
  reset();
  const whole = { ...own(alice.id, 20, 'tv'), id: 'w' } as RequestRecord;
  const library = [1, 2, 3].map((s) => ({ jellyfinItemId: `s${s}`, tmdbId: 20, mediaType: 'tv' as const, season: s, title: 'B', sizeBytes: 0, seriesItemId: 'b' }));
  const held = [whole, { ...whole, id: 'x', season: 3 }];
  assert.deepEqual(otherSeasons(whole, 1, library, held).map((n) => [n.season, n.jellyfinItemId]), [[2, 's2']]);
});

test('Requests/AssignOwner goes through the same giving: created once and told, renewed after', async () => {
  reset();
  const body = { UserId: bob.id, TmdbId: 11, MediaType: 'movie', Title: 'Alien' };
  const first = await m.post('/Requests/AssignOwner', admin, body);
  assert.equal(first.status, 200);
  assert.equal(first.json.Status, 'Available');
  const second = await m.post('/Requests/AssignOwner', admin, body);
  assert.equal(second.json.Id, first.json.Id, 'renewed, not doubled');
  assert.equal((await m.post('/Requests/AssignOwner', admin, { ...body, TmdbId: 999 })).json, 'This title is not available in the library.');
});

await run(() => m.close());
