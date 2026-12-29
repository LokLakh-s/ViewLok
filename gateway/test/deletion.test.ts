// The deletion task (step 3, requests/deletion.ts) against the fake Jellyfin: what is deleted with
// its files, what is kept because someone else wants it, retries, expiries (adults and children)
// and empty series - JellyCrowd 1.6.0.0's DeletionTask, lessons 11 and 27-30
// (docs/sortie-jellycrowd/1-demandes-telechargement.md §18) - then ViewLok's own: the notice before a
// lapse, the deletion of what nobody owns (requests/unowned.ts) and « Supprimer partout » (removal.ts).
//
// Run with: npm test

import { JellyfinClient } from '../src/jellyfin.js';
import { LibraryIndex } from '../src/library/index.js';
import { ActivityLog } from '../src/members/activity.js';
import type { DownloadDispatcher } from '../src/requests/dispatcher.js';
import { KeyedLock } from '../src/requests/locks.js';
import { DeletionTask } from '../src/requests/deletion.js';
import { MediaRemoval, splitRequests } from '../src/requests/removal.js';
import { massLimit } from '../src/requests/unowned.js';
import type { Dispatch } from '../src/servarr/download-client.js';
import { SeriesMappingStore } from '../src/servarr/series-mapping.js';
import { API_KEY } from './helpers/fake-jellyfin.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

// A brick that owns what names an address (hooks.ts, ownsItem): never the cleanup's.
const owner = { name: 'owner', prepare: () => ({ ownsItem: (ids: unknown) => typeof ids === 'object' && ids !== null && 'url' in ids }), register: () => {} };
const m = await startMembers({}, { loadBricks: () => [owner] });
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
const bob = m.member('bob');
const kid = m.member('kid');
m.db.prepare('INSERT INTO child_accounts (user_id, max_age) VALUES (?, 10)').run(kid.id);
m.set({ DeletionRetentionHours: 1, RemoveEmptySeries: true, EmptySeriesMinAgeHours: 24, MediaExpiryDays: 90, ChildMediaExpiryDays: 30 });

const requests = m.api.requests;
// The identity check's first run, as a minute after the start: the unowned cleanup waits for it (library/identity.ts).
await requests.identity.run();
const now = () => m.world.clock.now.getTime();
const ago = (ms: number) => new Date(now() - ms).toISOString();
const deletes = () => m.jellyfin.calls('deleteItem').map((c) => c.url.replace(/^\/Items\//, ''));

/** A library item in the index and in the fake Jellyfin. */
function item(itemId: string, type: string, fields: { tmdbId?: number; seriesId?: string; seasonId?: string; season?: number; episode?: number; episodeEnd?: number } = {}) {
  m.db.prepare('INSERT INTO library_items (item_id, type, name, tmdb_id, series_id, season_id, season_number, episode_number, episode_number_end, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(itemId, type, itemId, fields.tmdbId ?? null, fields.seriesId ?? null, fields.seasonId ?? null, fields.season ?? null, fields.episode ?? null, fields.episodeEnd ?? null, ago(30 * DAY));
  m.jellyfin.addItem({ Id: itemId, Type: type, Name: itemId, SeriesId: fields.seriesId, SeasonId: fields.seasonId, ParentIndexNumber: fields.season, IndexNumber: fields.episode,
    IndexNumberEnd: fields.episodeEnd, ProviderIds: fields.tmdbId ? { Tmdb: String(fields.tmdbId) } : undefined, DateCreated: ago(30 * DAY) });
}

const owned = (userId: string, tmdbId: number, extra: Record<string, unknown> = {}) =>
  requests.store.create({ userId, tmdbId, mediaType: 'movie', title: `Movie ${tmdbId}`, status: 'Available', availableAt: ago(DAY), ...extra });

// Ids are 32 hex digits, as Jellyfin's.
const id = (n: number) => n.toString(16).padStart(32, '0');

test('lesson 29: past the retention, an unshared movie is deleted with its files and its record goes; within it, nothing', async () => {
  item(id(1), 'Movie', { tmdbId: 1 });
  item(id(2), 'Movie', { tmdbId: 2 });
  const old = owned(alice.id, 1, { deletionRequestedAt: ago(2 * HOUR) });
  const recent = owned(alice.id, 2, { deletionRequestedAt: ago(HOUR / 2) });
  await requests.deletion.run();
  assert.deepEqual(deletes(), [id(1)]);
  assert.equal(requests.store.get(old.id), null);
  assert.ok(requests.store.get(recent.id), 'still within the retention');
});

test('lesson 11: a title someone else still owns keeps its media; only the flagged record goes', async () => {
  item(id(3), 'Movie', { tmdbId: 3 });
  const mine = owned(alice.id, 3, { deletionRequestedAt: ago(2 * HOUR) });
  const theirs = owned(bob.id, 3);
  const before = deletes().length;
  await requests.deletion.run();
  assert.equal(deletes().length, before, 'nothing deleted in Jellyfin');
  assert.equal(requests.store.get(mine.id), null);
  assert.ok(requests.store.get(theirs.id));
});

test('lesson 28: a season is deleted through its Season item, never a stored episode id', async () => {
  item(id(10), 'Series', { tmdbId: 10 });
  item(id(11), 'Season', { seriesId: id(10), season: 1 });
  item(id(12), 'Episode', { seriesId: id(10), seasonId: id(11), season: 1, episode: 1 });
  item(id(13), 'Episode', { seriesId: id(10), seasonId: id(11), season: 1, episode: 2 });
  requests.store.create({ userId: alice.id, tmdbId: 10, mediaType: 'tv', title: 'Show', season: 1, status: 'Available', availableAt: ago(DAY),
    jellyfinItemId: id(12), deletionRequestedAt: ago(2 * HOUR) });
  await requests.deletion.run();
  assert.equal(deletes().at(-1), id(11));
  assert.ok(!deletes().includes(id(12)));
});

test('a file of two episodes (S01E01-E02) stays while someone else owns either; the rest of the season goes, each file once', async () => {
  item(id(30), 'Series', { tmdbId: 30 });
  item(id(31), 'Season', { seriesId: id(30), season: 1 });
  item(id(32), 'Episode', { seriesId: id(30), seasonId: id(31), season: 1, episode: 1, episodeEnd: 2 });
  item(id(33), 'Episode', { seriesId: id(30), seasonId: id(31), season: 1, episode: 3 });
  const mine = requests.store.create({ userId: alice.id, tmdbId: 30, mediaType: 'tv', title: 'Double', season: 1, status: 'Available', availableAt: ago(DAY),
    jellyfinItemId: id(32), deletionRequestedAt: ago(2 * HOUR) });
  const theirs = requests.store.create({ userId: bob.id, tmdbId: 30, mediaType: 'tv', title: 'Double', season: 1, episode: 2, status: 'Available', availableAt: ago(DAY), jellyfinItemId: id(32) });
  const before = deletes().length;
  await requests.deletion.run();
  assert.deepEqual(deletes().slice(before), [id(33)], 'the third episode only: the double file holds the one Bob owns');
  assert.equal(requests.store.get(mine.id), null);
  assert.ok(requests.store.get(theirs.id));
  requests.store.delete(theirs.id);
});

test('lesson 29: Jellyfin failing keeps the request flagged, retried at the next run', async () => {
  item(id(4), 'Movie', { tmdbId: 4 });
  const r = owned(alice.id, 4, { deletionRequestedAt: ago(2 * HOUR) });
  m.jellyfin.faults.deleteItem = 500;
  await requests.deletion.run();
  delete m.jellyfin.faults.deleteItem;
  assert.ok(requests.store.get(r.id)?.deletionRequestedAt, 'kept flagged');
  await requests.deletion.run();
  assert.equal(requests.store.get(r.id), null, 'done on the next run');
});

test('expiry: an adult\'s ownership lapses after MediaExpiryDays, a child\'s after ChildMediaExpiryDays; the file stays', async () => {
  item(id(5), 'Movie', { tmdbId: 5 });
  const adultOld = owned(alice.id, 5, { availableAt: ago(91 * DAY) });
  const adultMid = owned(bob.id, 5, { availableAt: ago(40 * DAY) });
  const kidMid = owned(kid.id, 5, { availableAt: ago(40 * DAY) });
  const before = deletes().length;
  await requests.deletion.run();
  assert.equal(requests.store.get(adultOld.id), null);
  assert.ok(requests.store.get(adultMid.id), '40 days: within the adults\' 90');
  assert.equal(requests.store.get(kidMid.id), null, '40 days: past the children\'s 30');
  assert.equal(deletes().length, before, 'an expiry never deletes a file');
  await m.settle();
  const bell = await m.get('/Notifications/Mine', alice);
  assert.ok(JSON.stringify(bell.json).includes('Movie 5'), 'the owner is told');
});

test('each member\'s own time for films and for series (keep.ts, 11/12/2026): a few weeks up to the general time, its media lapse after it; a child cannot choose', async () => {
  m.api.settings.update({ MediaExpiryDays: 30, SeriesExpiryDays: 45 });
  item(id(6), 'Movie', { tmdbId: 6 });
  // The routes: what Alice may choose, the films at the top (as an older app reads them), the series beside.
  const view = (await m.get('/Quota/Keep', alice)).json;
  // A null is left out of the JSON: no Chosen, the general time.
  assert.deepEqual([view.Days, view.Chosen ?? null, view.Default, view.Min, view.Max, view.CanChoose], [30, null, 30, 7, 30, true]);
  assert.deepEqual(view.Choices, [7, 14, 21, 30], 'no 2 or 3 months any more');
  assert.deepEqual([view.Series.Days, view.Series.Default, view.Series.Choices, view.Series.CanChoose], [45, 45, [7, 14, 21, 30, 45], true]);
  assert.equal((await m.post('/Quota/Keep', alice, { Days: 45 })).status, 400, 'longer than the films\' time');
  assert.equal((await m.post('/Quota/Keep', alice, { Days: 10 })).status, 400, 'not offered');
  assert.equal((await m.post('/Quota/Keep', alice, { Days: '30' })).status, 400);
  assert.equal((await m.post('/Quota/Keep', alice, { Days: 7, Kind: 'music' })).status, 400);
  assert.equal((await m.post('/Quota/Keep', kid, { Days: 7 })).status, 400, 'a child keeps the children\'s time');
  assert.equal((await m.post('/Quota/Keep', alice, { Days: 14 })).json.Days, 14, 'no kind: the films, as an older app sends it');
  const both = (await m.post('/Quota/Keep', alice, { Days: 21, Kind: 'tv' })).json;
  assert.deepEqual([both.Days, both.Series.Days, both.Series.Chosen], [14, 21, 21], 'each kind its own time');
  // Her media's expiry follows at once, each by its kind.
  const show = (userId: string, days: number) =>
    requests.store.create({ userId, tmdbId: 60, mediaType: 'tv', title: 'Show 60', season: 1, status: 'Available', availableAt: ago(days * DAY) });
  const film = owned(alice.id, 6, { availableAt: ago(20 * DAY) });
  const series = show(alice.id, 20);
  const bobs = show(bob.id, 40);
  const mine = (await m.get('/Quota/MyMedia', alice)).json as { RequestId: string; ExpiresAt: string }[];
  assert.equal(mine.find((x) => x.RequestId === film.id)!.ExpiresAt, new Date(Date.parse(film.availableAt!) + 14 * DAY).toISOString());
  assert.equal(mine.find((x) => x.RequestId === series.id)!.ExpiresAt, new Date(Date.parse(series.availableAt!) + 21 * DAY).toISOString());
  await requests.deletion.run();
  assert.equal(requests.store.get(film.id), null, 'a film of 20 days: past her 14');
  assert.ok(requests.store.get(series.id), 'a season of 20 days: within her 21');
  assert.ok(requests.store.get(bobs.id), 'a season of 40 days: within the series\' 45');
  // The general time again: null, or choosing it.
  assert.equal((await m.post('/Quota/Keep', alice, { Days: null, Kind: 'tv' })).json.Series.Chosen ?? null, null);
  assert.equal((await m.post('/Quota/Keep', bob, { Days: 30 })).json.Chosen ?? null, null, 'the general time is not a choice of his own');
  // The administrator shortens the general time: a longer choice counts as it.
  await m.post('/Quota/Keep', bob, { Days: 21 });
  m.api.settings.update({ MediaExpiryDays: 14 });
  assert.equal((await m.get('/Quota/Keep', bob)).json.Days, 14);
  await m.post('/Quota/Keep', alice, { Days: null });
  await m.post('/Quota/Keep', bob, { Days: null });
  m.api.settings.update({ MediaExpiryDays: 90 });
});

test('lesson 30: an empty series old enough and wanted by nobody is deleted; a young, a wanted or a full one is kept', async () => {
  const series = (n: number, tmdbId: number, createdAgo: number) =>
    m.jellyfin.addItem({ Id: id(n), Type: 'Series', Name: `Series ${n}`, ProviderIds: { Tmdb: String(tmdbId) }, DateCreated: ago(createdAgo) });
  series(20, 20, 3 * DAY);
  series(21, 21, HOUR);
  series(22, 22, 3 * DAY);
  series(23, 23, 3 * DAY);
  m.jellyfin.addItem({ Id: id(24), Type: 'Episode', Name: 'E', SeriesId: id(23), ParentIndexNumber: 1, IndexNumber: 1 });
  requests.store.create({ userId: bob.id, tmdbId: 22, mediaType: 'tv', title: 'Wanted', season: 1, status: 'Approved' });
  await requests.deletion.run();
  const gone = deletes();
  assert.ok(gone.includes(id(20)), 'empty, three days old, wanted by nobody');
  assert.ok(!gone.includes(id(21)) && !gone.includes(id(22)) && !gone.includes(id(23)));
});

// ---- ViewLok's own: the notice before a lapse (decided 03/10)

const bellOf = async (who: typeof alice) => {
  await m.settle();
  return (await m.get('/Notifications/Mine', who)).json.Items as { Title: string; Message: string }[];
};

test('the owner is told ExpiryWarningDays before a lapse, once per period; a renewal is told again; 0 never', async () => {
  item(id(40), 'Movie', { tmdbId: 40 });
  item(id(41), 'Movie', { tmdbId: 41 });
  const soon = owned(alice.id, 40, { title: 'Soon', availableAt: ago(85 * DAY) });
  owned(alice.id, 41, { title: 'Later', availableAt: ago(80 * DAY) });
  const kidSoon = owned(kid.id, 40, { title: 'Kid soon', availableAt: ago(29 * DAY) });
  await requests.deletion.run();
  let bell = await bellOf(alice);
  const told = bell.filter((n) => n.Message.includes('Soon'));
  assert.equal(told.length, 1, '85 of 90 days: within the 7 days');
  assert.match(told[0]!.Message, /dans 5 jours/);
  assert.ok(!told[0]!.Message.includes('supprimé du serveur'), 'the cleanup is off: no word of a deletion');
  assert.ok(!bell.some((n) => n.Message.includes('Later')), '80 of 90 days: not yet');
  assert.ok((await bellOf(kid)).some((n) => n.Message.includes('Kid soon') && /demain/.test(n.Message)), "a child's window: 29 of 30 days");
  await requests.deletion.run();
  bell = await bellOf(alice);
  assert.equal(bell.filter((n) => n.Message.includes('Soon')).length, 1, 'once per period');
  requests.store.renewAvailable(soon.id, new Date(now() - 84 * DAY));
  await requests.deletion.run();
  assert.equal((await bellOf(alice)).filter((n) => n.Message.includes('Soon')).length, 2, 'a renewed period is told again');
  m.set({ ExpiryWarningDays: 0 });
  requests.store.renewAvailable(soon.id, new Date(now() - 86 * DAY));
  await requests.deletion.run();
  assert.equal((await bellOf(alice)).filter((n) => n.Message.includes('Soon')).length, 2, '0: never');
  m.set({ ExpiryWarningDays: 7 });
  for (const r of [soon.id, kidSoon.id]) requests.store.delete(r);
  requests.store.all().filter((r) => r.tmdbId === 41).forEach((r) => requests.store.delete(r.id));
});

// ---- ViewLok's own: what nobody owns is deleted everywhere (decided 02/10)

const [films, shows] = [m.jellyfin.libraries[0]!.ItemId, m.jellyfin.libraries[1]!.ItemId];

/** An item of a library, in the index and in the fake Jellyfin. */
function inLibrary(library: string, itemId: string, type: string, fields: { tmdbId?: number; tvdbId?: number; url?: string; seriesId?: string; seasonId?: string; season?: number; episode?: number; addedAgo?: number } = {}) {
  const added = ago(fields.addedAgo ?? 30 * DAY);
  m.db.prepare('INSERT INTO library_items (item_id, type, name, tmdb_id, series_id, season_id, season_number, episode_number, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(itemId, type, `${type} ${parseInt(itemId, 16)}`, fields.tmdbId ?? null, fields.seriesId ?? null, fields.seasonId ?? null, fields.season ?? null, fields.episode ?? null, added);
  m.jellyfin.addItem({ Id: itemId, Type: type, Name: `${type} ${parseInt(itemId, 16)}`, LibraryId: library, SeriesId: fields.seriesId, SeasonId: fields.seasonId,
    ParentIndexNumber: type === 'Episode' ? fields.season : undefined, IndexNumber: type === 'Season' ? fields.season : fields.episode,
    ProviderIds: fields.tmdbId || fields.url
      ? { ...(fields.tmdbId ? { Tmdb: String(fields.tmdbId) } : {}), ...(fields.tvdbId ? { Tvdb: String(fields.tvdbId) } : {}), ...(fields.url ? { url: fields.url } : {}) }
      : undefined,
    DateCreated: added });
}
const tv = (userId: string, tmdbId: number, season: number | null, episode: number | null = null, status: 'Available' | 'Approved' = 'Available') =>
  requests.store.create({ userId, tmdbId, mediaType: 'tv', title: `Show ${tmdbId}`, season, episode, status, availableAt: status === 'Available' ? ago(DAY) : null });

test('unowned: off until libraries are listed; then, in them only, what no request covers goes, the rest stays', async () => {
  inLibrary(films, id(100), 'Movie', { tmdbId: 100 });
  owned(alice.id, 100);
  inLibrary(films, id(101), 'Movie', { tmdbId: 101 });
  inLibrary(films, id(102), 'Movie', { tmdbId: 102 });
  owned(bob.id, 102, { status: 'Denied', availableAt: null });
  inLibrary(films, id(103), 'Movie', { tmdbId: 103 });
  owned(bob.id, 103, { status: 'Pending', availableAt: null });
  inLibrary(films, id(104), 'Movie');
  inLibrary(films, id(105), 'Movie', { tmdbId: 105, addedAgo: 2 * HOUR });
  // An item a brick owns, identified by TMDB by mistake: the brick's, never the cleanup's (27/10/2026).
  inLibrary(films, id(108), 'Movie', { tmdbId: 108, url: 'https://video.example/abc' });
  // A series a brick owns by one of its episodes, matched to a TMDB series: the brick's too (12/12/2026).
  inLibrary(shows, id(800), 'Series', { tmdbId: 800 });
  inLibrary(shows, id(801), 'Season', { seriesId: id(800), season: 1 });
  inLibrary(shows, id(811), 'Episode', { seriesId: id(800), seasonId: id(801), season: 1, episode: 1, url: 'https://video.example/ep1' });
  inLibrary(films, id(106), 'Movie', { tmdbId: 999 });
  owned(alice.id, 106, { jellyfinItemId: id(106) });
  inLibrary('ffffffffffffffffffffffffffffffff', id(107), 'Movie', { tmdbId: 107 });
  // A series nobody wants; one with seasons 1-3 (1 owned, 2 nobody's, of 3 only episode 2 owned); one wanted whole.
  inLibrary(shows, id(200), 'Series', { tmdbId: 200 });
  inLibrary(shows, id(201), 'Season', { seriesId: id(200), season: 1 });
  inLibrary(shows, id(202), 'Episode', { seriesId: id(200), seasonId: id(201), season: 1, episode: 1 });
  inLibrary(shows, id(300), 'Series', { tmdbId: 300 });
  for (const [n, season] of [[301, 1], [302, 2], [303, 3]] as const) inLibrary(shows, id(n), 'Season', { seriesId: id(300), season });
  inLibrary(shows, id(311), 'Episode', { seriesId: id(300), seasonId: id(301), season: 1, episode: 1 });
  inLibrary(shows, id(321), 'Episode', { seriesId: id(300), seasonId: id(302), season: 2, episode: 1 });
  inLibrary(shows, id(331), 'Episode', { seriesId: id(300), seasonId: id(303), season: 3, episode: 1 });
  inLibrary(shows, id(332), 'Episode', { seriesId: id(300), seasonId: id(303), season: 3, episode: 2 });
  tv(bob.id, 300, 1);
  tv(alice.id, 300, 3, 2);
  inLibrary(shows, id(400), 'Series', { tmdbId: 400 });
  inLibrary(shows, id(401), 'Season', { seriesId: id(400), season: 1 });
  inLibrary(shows, id(411), 'Episode', { seriesId: id(400), seasonId: id(401), season: 1, episode: 1 });
  tv(bob.id, 400, null, null, 'Approved');
  // A library of a realistic size, owned: 4 titles to delete stay under the guard's 10 %.
  for (let n = 600; n < 630; n++) {
    inLibrary(films, id(n), 'Movie', { tmdbId: n });
    owned(alice.id, n);
  }

  let before = deletes().length;
  await requests.deletion.run();
  assert.equal(deletes().length, before, 'no library listed: nothing (until the changeover)');

  m.set({ UnownedCleanupLibraryIds: [films, shows] });
  const plan = await m.get('/Maintenance/Unowned', admin);
  assert.equal(plan.status, 200);
  assert.deepEqual(plan.json.Candidates.map((c: any) => [c.ItemId, c.Kind, c.Season ?? null, c.Episode ?? null]).sort(), [
    [id(101), 'movie', null, null], [id(102), 'movie', null, null], [id(200), 'series', null, null], [id(302), 'season', 2, null], [id(331), 'episode', 3, 1],
  ].sort());
  assert.deepEqual(plan.json.Skipped.map((x: any) => [x.ItemId, x.Reason]).sort(), [[id(104), 'no-tmdb'], [id(105), 'recent']]);
  assert.ok(plan.json.Candidates.every((c: any) => c.DueAt === undefined), 'no run has seen them unowned yet (nulls are left out)');
  assert.equal((await m.get('/Maintenance/Unowned', alice)).status, 403, 'administrators only');

  // As JellyCrowd 1.10: unowned for DeletionRetentionHours (1 h here) before it goes, time to give it to someone.
  before = deletes().length;
  await requests.deletion.run();
  assert.equal(deletes().length, before, 'the first run starts the clocks');
  const due = (await m.get('/Maintenance/Unowned', admin)).json.Candidates;
  assert.ok(due.every((c: any) => Date.parse(c.DueAt) === now() + HOUR), 'due an hour after they were first seen unowned');
  const unownedIds = [id(101), id(102), id(200), id(302), id(331)];
  m.world.clock.now = new Date(now() + HOUR - 60_000);
  await requests.deletion.run();
  assert.deepEqual(deletes().slice(before).filter((x) => unownedIds.includes(x)), [], 'not before the retention');
  m.world.clock.now = new Date(now() + 60_000);
  await requests.deletion.run();
  assert.deepEqual(deletes().slice(before).filter((x) => unownedIds.includes(x)).sort(), [...unownedIds].sort());
  const log = (await m.get('/Logs?category=deletion', admin)).json;
  assert.ok(log.some((e: any) => e.Message === 'Nobody owns it, deleted: Series 300 - S2'), 'in the activity log');
  assert.deepEqual((await m.get('/Maintenance/Unowned', admin)).json.Candidates, [], 'nothing left to delete');
});

test('unowned: someone wanting it since the plan keeps it (checked again under the title lock)', async () => {
  inLibrary(films, id(110), 'Movie', { tmdbId: 110 });
  const plan = await requests.unowned.plan();
  assert.ok(plan.candidates.some((c) => c.target.itemId === id(110)));
  owned(bob.id, 110, { status: 'Pending', availableAt: null });
  const before = deletes().length;
  const result = await requests.unowned.run();
  assert.equal(deletes().length, before);
  assert.equal(result.deleted, 0);
});

test('unowned: more titles than 10 % of those looked at (at least 3) stop the run, nothing deleted; an administrator may force it', async () => {
  assert.equal(massLimit(0), 3);
  assert.equal(massLimit(31), 4);
  const plan0 = await requests.unowned.plan();
  for (let n = 120; n < 120 + plan0.limit + 2; n++) inLibrary(films, id(n), 'Movie', { tmdbId: n });
  const plan = await requests.unowned.plan();
  assert.ok(plan.titles > plan.limit);
  const before = deletes().length;
  const refused = await requests.unowned.run();
  assert.deepEqual(refused, { deleted: 0, failed: 0, waiting: 0, refused: true });
  assert.equal(deletes().length, before);
  assert.ok((await m.get('/Logs?category=deletion', admin)).json.some((e: any) => e.Level === 'error' && /Unowned cleanup stopped/.test(e.Message)));
  assert.equal((await m.post('/Maintenance/Unowned/Run', admin, { Force: true })).status, 503, 'never while ViewLok does not act');
  m.world.clock.now = new Date(now() + HOUR); // unowned since the refused run, for the retention
  const forced = await requests.unowned.run({ force: true });
  assert.equal(forced.deleted, plan.candidates.length);
  m.set({ UnownedCleanupLibraryIds: [] });
});

test('unowned: titles ViewLok let go of itself (lapsed, deleted, cancelled, denied) do not count against the guard; the others still do (21/12/2026)', async () => {
  // On 18/12/2026 the move from 90 to 30 days let 52 ownerships lapse at once: the guard then kept 32 titles for days.
  m.set({ UnownedCleanupLibraryIds: [films] });
  const plan0 = await requests.unowned.plan();
  const wave = plan0.limit + 3;
  const lapsing: string[] = [];
  for (let n = 900; n < 900 + wave; n++) {
    inLibrary(films, id(n), 'Movie', { tmdbId: n });
    lapsing.push(id(n));
    owned(alice.id, n, { availableAt: ago(100 * DAY) });
  }
  // One of each other way ViewLok lets go of a title: a deletion carried out, a request cancelled, one denied.
  inLibrary(films, id(950), 'Movie', { tmdbId: 950 });
  requests.store.delete(owned(bob.id, 950).id);
  inLibrary(films, id(951), 'Movie', { tmdbId: 951 });
  assert.ok(requests.store.cancel(owned(bob.id, 951, { status: 'Pending', availableAt: null }).id, bob.id));
  inLibrary(films, id(952), 'Movie', { tmdbId: 952 });
  requests.store.updateStatus(owned(bob.id, 952, { status: 'Pending', availableAt: null }).id, 'Denied', admin.id);
  await requests.deletion.run(); // the ownerships lapse (90 days here), the clocks start
  const plan = await requests.unowned.plan();
  assert.ok(plan.titles > plan.limit, 'more titles than the guard allows');
  assert.equal(plan.unexplained, 0, 'all of them let go of by ViewLok');
  assert.equal((await m.get('/Maintenance/Unowned', admin)).json.Unexplained, 0);
  m.world.clock.now = new Date(now() + HOUR);
  const before = deletes().length;
  const result = await requests.unowned.run();
  assert.equal(result.refused, false);
  const gone = deletes().slice(before);
  assert.ok([...lapsing, id(950), id(951), id(952)].every((x) => gone.includes(x)), 'the wave is deleted, no administrator needed');

  // Titles nobody let go of (a lost or partial store) still stop the run, past the limit, the wave or not.
  const extra = (await requests.unowned.plan()).limit + 2;
  for (let n = 960; n < 960 + extra; n++) inLibrary(films, id(n), 'Movie', { tmdbId: n });
  assert.ok((await requests.unowned.plan()).unexplained > (await requests.unowned.plan()).limit);
  const logged = async () => (await m.get('/Logs?category=deletion', admin)).json.filter((e: any) => /Unowned cleanup stopped/.test(e.Message)).length;
  const lines = await logged();
  assert.equal((await requests.unowned.run()).refused, true);
  assert.equal((await requests.unowned.run()).refused, true);
  assert.equal(await logged(), lines + 1, 'one line in the activity log while nothing changes, not one per run');
  m.world.clock.now = new Date(now() + 31 * DAY);
  const others = (await requests.unowned.plan()).unexplained - extra; // older tests' titles, no longer recent
  for (let n = 960; n < 960 + extra; n++) requests.store.delete(owned(bob.id, n).id);
  assert.equal((await requests.unowned.plan()).unexplained, others, 'let go of: no longer counted');
  m.world.clock.now = new Date(now() + 31 * DAY);
  assert.equal((await requests.unowned.plan()).unexplained, others + extra, 'released a month ago: counted again');
  m.world.clock.now = new Date(now() + HOUR);
  await requests.unowned.run({ force: true });
  m.set({ UnownedCleanupLibraryIds: [] });
});

test('JellyCrowd 1.8: a series other shows are mapped onto keeps the seasons their requests want, in its numbering; the rest goes', async () => {
  m.set({ UnownedCleanupLibraryIds: [shows] });
  // "Monster" (TMDB 113988, TVDB 389492) holds "Monster: The Lizzie Borden Story" (TMDB 299939) as its season 4.
  new SeriesMappingStore(m.db).set({ tmdbId: 299939, tvdbId: 389492, tvdbTitle: 'Monster (2022)', seasons: [{ tmdbSeason: 1, sonarrSeason: 4 }], createdAt: ago(DAY) });
  inLibrary(shows, id(700), 'Series', { tmdbId: 113988, tvdbId: 389492 });
  inLibrary(shows, id(701), 'Season', { seriesId: id(700), season: 1 });
  inLibrary(shows, id(704), 'Season', { seriesId: id(700), season: 4 });
  inLibrary(shows, id(711), 'Episode', { seriesId: id(700), seasonId: id(701), season: 1, episode: 1 });
  inLibrary(shows, id(741), 'Episode', { seriesId: id(700), seasonId: id(704), season: 4, episode: 1 });
  const monster = [id(700), id(701), id(704), id(711), id(741)];
  const mine = async () => (await requests.unowned.plan()).candidates.filter((c) => monster.includes(c.target.itemId));
  assert.deepEqual((await mine()).map((c) => c.target.itemId), [id(700)], 'nobody wants any of it: the whole series');
  // Wanted through the mapping since the plan: kept (checked again under the lock).
  await requests.unowned.run();
  m.world.clock.now = new Date(now() + HOUR);
  const whole = tv(alice.id, 299939, null);
  let before = deletes().length;
  await requests.unowned.run();
  assert.deepEqual(deletes().slice(before).filter((x) => monster.includes(x)), [], 'Lizzie Borden wanted whole: its season 4 holds the series');
  requests.store.delete(whole.id);
  const lizzie = tv(alice.id, 299939, 1);
  const plan = await mine();
  assert.deepEqual(plan.map((c) => [c.target.itemId, c.target.kind]), [[id(701), 'season']], 'Monster\'s own season 1 only, never its season 4');
  assert.deepEqual(plan[0]!.keep, [{ mediaType: 'tv', tmdbId: 113988, season: 4, episode: null }], 'Sonarr leaves season 4 alone');
  await requests.unowned.run();
  m.world.clock.now = new Date(now() + HOUR);
  before = deletes().length;
  await requests.unowned.run();
  assert.deepEqual(deletes().slice(before).filter((x) => monster.includes(x)), [id(701)]);
  requests.store.delete(lizzie.id);
  m.set({ UnownedCleanupLibraryIds: [] });
});

test('JellyCrowd 1.8: an empty series is kept while a show mapped onto it is wanted (its season may be on its way)', async () => {
  new SeriesMappingStore(m.db).set({ tmdbId: 299940, tvdbId: 389493, tvdbTitle: 'Host', seasons: [{ tmdbSeason: 1, sonarrSeason: 2 }], createdAt: ago(DAY) });
  m.jellyfin.addItem({ Id: id(720), Type: 'Series', Name: 'Host', ProviderIds: { Tmdb: '720', Tvdb: '389493' }, DateCreated: ago(3 * DAY) });
  const wanted = requests.store.create({ userId: bob.id, tmdbId: 299940, mediaType: 'tv', title: 'Mapped', season: 1, status: 'Approved' });
  const before = deletes().length;
  await requests.deletion.run();
  assert.ok(!deletes().slice(before).includes(id(720)), 'wanted through the mapping');
  requests.store.delete(wanted.id);
  await requests.deletion.run();
  assert.ok(deletes().slice(before).includes(id(720)), 'then wanted by nobody');
});

test('the notice says the title is then deleted from the server when the cleanup is on', async () => {
  m.set({ UnownedCleanupLibraryIds: [films] });
  inLibrary(films, id(140), 'Movie', { tmdbId: 140 });
  const r = owned(alice.id, 140, { title: 'Bientôt parti', availableAt: ago(89 * DAY) });
  await requests.deletion.run();
  const told = (await bellOf(alice)).find((n) => n.Message.includes('Bientôt parti'));
  assert.ok(told && told.Message.includes('supprimé du serveur') && told.Message.includes('demain'), told?.Message);
  requests.store.delete(r.id);
  m.set({ UnownedCleanupLibraryIds: [] });
});

test('JellyCrowd 1.10: while Jellyfin scans the library, nothing is deleted (a scan would put it back); ownerships still lapse', async () => {
  item(id(150), 'Movie', { tmdbId: 150 });
  const flagged = owned(alice.id, 150, { deletionRequestedAt: ago(2 * HOUR) });
  const old = owned(bob.id, 151, { availableAt: ago(91 * DAY) });
  m.jellyfin.setScanRunning(true);
  const before = deletes().length;
  await requests.deletion.run();
  assert.equal(deletes().length, before, 'nothing deleted during the scan');
  assert.ok(requests.store.get(flagged.id), 'still flagged, for the next run');
  assert.equal(requests.store.get(old.id), null, 'the lapse does not wait');
  m.jellyfin.setScanRunning(false);
  await requests.deletion.run();
  assert.deepEqual(deletes().slice(before), [id(150)], 'deleted at the next run');
});

test('JellyCrowd 1.10: a lapsed show stops being followed by Sonarr (cancel: files kept); a lapsed movie is left in Radarr', async () => {
  const cancelled: string[] = [];
  const dispatcher = { cancel: async (r: { mediaType: string; season: number | null }) => void cancelled.push(`${r.mediaType} ${r.season}`), purge: async () => true };
  const task = new DeletionTask({
    store: requests.store, index: new LibraryIndex(m.db), jellyfin: new JellyfinClient(m.jellyfin.url, API_KEY),
    dispatcher: dispatcher as unknown as DownloadDispatcher, notifications: m.api.notifications, promoter: { promote: async () => 0 } as never,
    policy: requests.policy, settings: m.api.settings, log: m.app.log, now: () => m.world.clock.now,
  });
  requests.store.create({ userId: alice.id, tmdbId: 160, mediaType: 'tv', title: 'Lapsed show', season: 2, status: 'Available', availableAt: ago(91 * DAY) });
  owned(alice.id, 161, { availableAt: ago(91 * DAY) });
  await task.run();
  assert.deepEqual(cancelled, ['tv 2']);
});

// ---- ViewLok's own: « Supprimer partout » (decided 02/10)

test('splitRequests: within the scope go, broader ones stay, others are not touched', () => {
  const r = (season: number | null, episode: number | null, tmdbId = 1) => ({ ...requests.store.create({ userId: bob.id, tmdbId, mediaType: 'tv', title: 't', season, episode, status: 'Pending' }) });
  const whole = r(null, null);
  const s2 = r(2, null);
  const s2e3 = r(2, 3);
  const s1 = r(1, null);
  const other = r(2, null, 2);
  const { removed, kept } = splitRequests([whole, s2, s2e3, s1, other], { mediaType: 'tv', tmdbId: 1, season: 2, episode: null }, id(1));
  assert.deepEqual(removed.map((x) => x.id), [s2.id, s2e3.id]);
  assert.deepEqual(kept.map((x) => x.id), [whole.id]);
  for (const x of [whole, s2, s2e3, s1, other]) requests.store.delete(x.id);
});

test('Supprimer partout: what it would delete (who loses what, who keeps the rest); refused while ViewLok does not act', async () => {
  inLibrary(shows, id(500), 'Series', { tmdbId: 500 });
  inLibrary(shows, id(502), 'Season', { seriesId: id(500), season: 2 });
  inLibrary(shows, id(521), 'Episode', { seriesId: id(500), seasonId: id(502), season: 2, episode: 1 });
  const whole = tv(alice.id, 500, null);
  const season = tv(bob.id, 500, 2);
  const plan = await m.get(`/Maintenance/Items/${id(502)}/Removal`, admin);
  assert.equal(plan.status, 200, plan.raw);
  assert.equal(plan.json.Kind, 'season');
  assert.equal(plan.json.Season, 2);
  assert.equal(plan.json.SeriesName, 'Series 500');
  assert.equal(plan.json.Backend ?? null, null, 'no backend acts while ViewLok does not (nulls are left out, as JellyCrowd does)');
  assert.equal(plan.json.Active, false);
  assert.deepEqual(plan.json.Removed.map((x: any) => [x.UserName, x.Season ?? null]), [['bob', 2]]);
  assert.deepEqual(plan.json.Kept.map((x: any) => [x.UserName, x.Season ?? null]), [['alice', null]]);
  assert.equal((await m.get(`/Maintenance/Items/${id(502)}/Removal`, alice)).status, 403);
  assert.equal((await m.get(`/Maintenance/Items/${id(999)}/Removal`, admin)).status, 404);
  const before = deletes().length;
  assert.equal((await m.post(`/Maintenance/Items/${id(502)}/Remove`, admin)).status, 503);
  assert.equal((await m.post(`/Maintenance/Media/${id(502)}/Delete`, admin)).status, 503);
  assert.equal(deletes().length, before);
  assert.ok(requests.store.get(whole.id) && requests.store.get(season.id));
});

test('Supprimer partout: Radarr/Sonarr first (nothing kept), then Jellyfin, then the requests within; a failed purge deletes nothing', async () => {
  const purges: Dispatch[] = [];
  let purgeOk = false;
  const client = { purge: async (d: Dispatch) => (purges.push(d), purgeOk) };
  // The gateway's own pieces, with a backend that acts (a stand-in for Radarr/Sonarr: servarr.test.ts covers its purge).
  const index = new LibraryIndex(m.db);
  const removal = new MediaRemoval({
    store: requests.store, index, jellyfin: new JellyfinClient(m.jellyfin.url, API_KEY),
    dispatcher: { activeClient: () => client } as unknown as DownloadDispatcher, titles: new KeyedLock(), activity: new ActivityLog(m.db), log: m.app.log,
  });
  const target = (await removal.target(id(502)))!;
  assert.deepEqual(target.scope, { mediaType: 'tv', tmdbId: 500, season: 2, episode: null });
  const before = deletes().length;
  let outcome = await removal.remove(target, { reason: 'Deleted everywhere by an administrator', by: 'admin' });
  assert.deepEqual(outcome, { done: false, failed: 'purge', detail: 'Radarr/Sonarr could not remove it' });
  assert.equal(deletes().length, before, 'the purge failed: Jellyfin not touched');
  purgeOk = true;
  outcome = await removal.remove(target, { reason: 'Deleted everywhere by an administrator', by: 'admin' });
  assert.deepEqual(outcome, { done: true, requestsRemoved: 1 });
  assert.deepEqual(purges.at(-1), { mediaType: 'tv', tmdbId: 500, season: 2, episode: null, keepScopes: [], keepFiles: true },
    "the administrator's scope, nothing kept; Jellyfin deletes the files");
  assert.equal(deletes().at(-1), id(502));
  // Gone from the library's mirror at once, its episode too, not when Jellyfin announces it (16/10/2026): the admin's
  // list read meanwhile no longer shows it. The show stays.
  assert.deepEqual([index.get(id(502)), index.get(id(521))], [null, null]);
  assert.ok(index.get(id(500)));
  const left = requests.store.all().filter((r) => r.tmdbId === 500);
  assert.deepEqual(left.map((r) => [r.userId, r.season]), [[alice.id, null]], 'the whole-series request stays');
  assert.ok((await m.get('/Logs?category=deletion', admin)).json.some((e: any) => e.Message === 'Deleted everywhere by an administrator: Series 500 - S2' && e.User === 'admin'));
});

test('unowned: a title Jellyfin holds for another one is left alone; nothing goes before the identity check has run (10/12/2026)', async () => {
  // « Monster (2022) » taken for « Monster High » (TMDB 131532), which nobody asked for: it was deleted as nobody's.
  inLibrary(films, id(0x910), 'Movie', { tmdbId: 0x910 });
  inLibrary(shows, id(0x920), 'Series', { tmdbId: 131532 });
  const identity = requests.identity as unknown as { suspect(itemId: string): boolean; ready(): boolean };
  const real = { suspect: identity.suspect, ready: identity.ready };
  m.set({ UnownedCleanupLibraryIds: [films, shows] });
  try {
    identity.suspect = (itemId) => itemId === id(0x920);
    const plan = await requests.unowned.plan();
    assert.ok(plan.candidates.some((c) => c.target.itemId === id(0x910)), 'the others are still looked at');
    assert.ok(!plan.candidates.some((c) => c.target.itemId === id(0x920)), 'never a candidate');
    assert.ok(plan.skipped.some((x) => x.itemId === id(0x920) && x.reason === 'misidentified'), 'listed aside, with why');
    identity.ready = () => false;
    m.world.clock.now = new Date(now() + 3 * HOUR);
    const before = deletes().length;
    assert.deepEqual(await requests.unowned.run(), { deleted: 0, failed: 0, waiting: 0, refused: false });
    assert.equal(deletes().length, before, 'nothing before the first run');
  } finally {
    identity.suspect = real.suspect;
    identity.ready = real.ready;
    m.set({ UnownedCleanupLibraryIds: [] });
  }
});

test('nothing runs on a schedule while ViewLok does not act (VIEWLOK_ACTIVE off)', () => {
  assert.equal(requests.scheduler.canAct(), false);
});

await run(() => m.close());
