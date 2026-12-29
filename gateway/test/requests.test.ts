// Requests (step 3): the pure rules of what a request covers, reserves and when it is due
// (requests/scope.ts), the store's guards (requests/store.ts), and Requests/…, Quota/… and
// Children/Mine against the fakes - each rule from JellyCrowd 1.6.0.0 with its lesson number
// (docs/sortie-jellycrowd/1-demandes-telechargement.md §18).
//
// Run with: npm test

import { openDb } from '../src/db.js';
import type { RequestRecord } from '../src/requests/model.js';
import {
  airedEpisodes, contains, deduplicate, episodesCovered, evaluateCoverage, isAwaitingRelease, isDispatchRetryDue, isNotFoundPremature, isReserving, isRetriable, overlaps,
  realignOnReleaseDate, resolveDesiredAt, searchStartedAt, shouldPromote, wantedByChild,
} from '../src/requests/scope.js';
import { homeRelease, isUnannounced, MovieReleaseRefresher, parseMovieRelease, rescheduleOnRelease, searchFrom } from '../src/requests/movie-release.js';
import { DownloadDispatcher } from '../src/requests/dispatcher.js';
import { KeyedLock } from '../src/requests/locks.js';
import { ActivityLog } from '../src/members/activity.js';
import { RequestStore } from '../src/requests/store.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const GiB = 1024 ** 3;
const NOW = new Date('2026-10-02T10:00:00.000Z');
const HOUR = 3600_000;
const DAY = 24 * HOUR;

const tv = (season: number | null, episode: number | null, tmdbId = 1) => ({ mediaType: 'tv', tmdbId, season, episode });

/** A request record with the given fields over neutral defaults. */
function record(fields: Partial<RequestRecord>): RequestRecord {
  return {
    id: 'r', userId: 'u', tmdbId: 1, mediaType: 'movie', title: 'T', posterPath: null, releaseDate: null, season: null, episode: null,
    estimatedEpisodes: null, presentEpisodes: 0, progressAt: null, status: 'Approved', heldForQuota: false, heldForSpace: false, requestedAt: NOW.toISOString(),
    desiredAt: null, decidedAt: null, decidedBy: null, jellyfinItemId: null, availableAt: null, deletionRequestedAt: null, dispatchedAt: null,
    dispatchError: null, dispatchAttemptedAt: null, awaitingReleaseDate: false, dispatchFailingSince: null, notFoundNotifiedAt: null, homeReleaseAt: null, ...fields,
  };
}

// ---- pure rules

test('scopes: a series covers its seasons and episodes, a season its episodes; overlap is symmetric', () => {
  assert.ok(contains(tv(null, null), tv(2, 3)));
  assert.ok(contains(tv(2, null), tv(2, 3)));
  assert.ok(!contains(tv(2, 3), tv(2, null)));
  assert.ok(!contains(tv(2, null), tv(3, 1)));
  assert.ok(!contains(tv(null, null, 1), tv(null, null, 2)), 'another title');
  assert.ok(overlaps(2, null, 2, 5) && overlaps(2, 5, 2, null) && overlaps(null, null, 4, 1));
  assert.ok(!overlaps(2, 1, 2, 5) && !overlaps(1, null, 2, null));
});

test('a title wanted for a child: an active request of a child account, any scope; not a denied or deleted one, not another title', () => {
  const isChild = (u: string) => u === 'kid';
  const adult = record({ id: 'a', userId: 'adult', mediaType: 'tv', tmdbId: 5, season: 1 });
  assert.ok(!wantedByChild([adult], adult, isChild), 'adults only');
  assert.ok(wantedByChild([adult, record({ id: 'k', userId: 'kid', mediaType: 'tv', tmdbId: 5, season: 2 })], adult, isChild), 'another season, the same show');
  assert.ok(!wantedByChild([adult, record({ id: 'k', userId: 'kid', mediaType: 'tv', tmdbId: 5, status: 'Denied' })], adult, isChild));
  assert.ok(!wantedByChild([adult, record({ id: 'k', userId: 'kid', mediaType: 'tv', tmdbId: 5, deletionRequestedAt: NOW.toISOString() })], adult, isChild));
  assert.ok(!wantedByChild([adult, record({ id: 'k', userId: 'kid', mediaType: 'movie', tmdbId: 5 })], adult, isChild), 'a movie with the same id');
});

test('lesson 23: claims that overlap are billed once (the broader one kept, a repeated scope once)', () => {
  const kept = deduplicate([tv(1, 1), tv(1, null), tv(1, null), tv(2, 4)]);
  assert.deepEqual(kept.map((k) => [k.season, k.episode]), [[1, null], [2, 4]]);
});

test('lesson 21: coverage episode by episode - covered only when every wanted episode is on its way or owned on disk', () => {
  const e = (season: number, episode: number) => ({ season, episode });
  const wanted = [e(1, 1), e(1, 2), e(1, 3)];
  assert.deepEqual(evaluateCoverage(wanted, [e(1, 1)], [], []), { alreadyCovered: false, episodesToReserve: 2 }, 'only the missing ones reserve');
  assert.deepEqual(evaluateCoverage(wanted, [e(1, 1)], [e(1, 2), e(1, 3)], [e(1, 1)]), { alreadyCovered: true, episodesToReserve: 0 });
  assert.equal(evaluateCoverage(wanted, [e(1, 1), e(1, 2), e(1, 3)], [], [e(1, 1), e(1, 2)]).alreadyCovered, false, 'an episode on disk but not owned can still be completed');
  assert.equal(evaluateCoverage([], [], [], []).alreadyCovered, false, 'nothing wanted: never covered');
});

test('lesson 20: the reservation counts every episode of a season or series (specials left out), one when unknown', () => {
  const seasons = [{ SeasonNumber: 0, EpisodeCount: 5 }, { SeasonNumber: 1, EpisodeCount: 8 }, { SeasonNumber: 2, EpisodeCount: 10 }] as never;
  assert.equal(episodesCovered('tv', null, null, seasons), 18);
  assert.equal(episodesCovered('tv', 2, null, seasons), 10);
  assert.equal(episodesCovered('tv', 2, 3, seasons), 1);
  assert.equal(episodesCovered('movie', null, null, null), 1);
  assert.equal(episodesCovered('tv', null, null, null), 1);
});

test('dates: a future release delays the request; a newly learned air date realigns it (lesson 33)', () => {
  assert.equal(resolveDesiredAt('2026-12-01', null, NOW).toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(resolveDesiredAt('2020-01-01', null, NOW).getTime(), NOW.getTime(), 'already out: now');
  assert.equal(resolveDesiredAt('2026-11-01', '2026-12-24T00:00:00.000Z', NOW).toISOString(), '2026-12-24T00:00:00.000Z', 'a later wanted time wins');
  assert.equal(realignOnReleaseDate({ releaseDate: '2026-11-01', desiredAt: '2026-11-01T00:00:00.000Z' }, '2026-11-01', NOW), null, 'same date: nothing changes');
  assert.equal(realignOnReleaseDate({ releaseDate: '2026-11-01', desiredAt: '2026-11-01T00:00:00.000Z' }, '2026-11-08', NOW)!.toISOString(), '2026-11-08T00:00:00.000Z');
  assert.equal(realignOnReleaseDate({ releaseDate: '2026-11-01', desiredAt: '2026-11-01T00:00:00.000Z' }, '2026-09-01', NOW)!.getTime(), NOW.getTime(), 'moved into the past: due now');
});

test('lessons 17-18: what reserves - in flight, not held for quota, due, not "not found" with nothing arrived', () => {
  assert.ok(isReserving(record({ status: 'Approved' }), NOW));
  assert.ok(isReserving(record({ status: 'Pending' }), NOW));
  assert.ok(!isReserving(record({ status: 'Pending', heldForQuota: true }), NOW), 'held: reserves nothing, or the member is stuck for ever');
  assert.ok(!isReserving(record({ desiredAt: new Date(NOW.getTime() + DAY).toISOString() }), NOW), 'not out yet');
  assert.ok(!isReserving(record({ notFoundNotifiedAt: NOW.toISOString() }), NOW), 'not found, nothing arrived');
  assert.ok(isReserving(record({ notFoundNotifiedAt: NOW.toISOString(), presentEpisodes: 2 }), NOW), 'not found but some arrived');
  assert.ok(!isReserving(record({ status: 'Available' }), NOW) && !isReserving(record({ status: 'Denied' }), NOW));
});

test('lesson 31: a season is delivered when every aired episode is there, or after the grace period without arrivals', () => {
  const episodes = [
    { SeasonNumber: 1, EpisodeNumber: 1, AirDate: '2026-09-01' }, { SeasonNumber: 1, EpisodeNumber: 2, AirDate: '2026-10-02' },
    { SeasonNumber: 1, EpisodeNumber: 3, AirDate: '2026-10-09' }, { SeasonNumber: 0, EpisodeNumber: 1, AirDate: '2026-01-01' },
  ] as never;
  const aired = airedEpisodes(episodes, NOW, null);
  assert.deepEqual(aired, [{ season: 1, episode: 1 }, { season: 1, episode: 2 }], 'aired today counts, specials left out of a series');
  assert.ok(shouldPromote([{ season: 1, episode: 1 }, { season: 1, episode: 2 }], aired, null, NOW, 48 * HOUR));
  const recent = new Date(NOW.getTime() - 47 * HOUR).toISOString();
  const old = new Date(NOW.getTime() - 48 * HOUR).toISOString();
  assert.ok(!shouldPromote([{ season: 1, episode: 1 }], aired, recent, NOW, 48 * HOUR));
  assert.ok(shouldPromote([{ season: 1, episode: 1 }], aired, old, NOW, 48 * HOUR));
  assert.ok(!shouldPromote([], aired, old, NOW, 48 * HOUR), 'nothing on disk: never');
});

test('lesson 34: a "not found" stamped before the 14-day window ran out is premature while the window still runs', () => {
  const window = 14 * DAY;
  const dispatchedAt = new Date(NOW.getTime() - 3 * DAY).toISOString();
  assert.ok(isNotFoundPremature(record({ dispatchedAt, notFoundNotifiedAt: new Date(NOW.getTime() - DAY).toISOString() }), NOW, window));
  const longAgo = new Date(NOW.getTime() - 20 * DAY).toISOString();
  assert.ok(!isNotFoundPremature(record({ dispatchedAt: longAgo, notFoundNotifiedAt: NOW.toISOString() }), NOW, window));
  assert.ok(!isNotFoundPremature(record({ dispatchedAt }), NOW, window), 'never stamped');
});

// ---- the store

test('lesson 39: past the ceiling only denied requests are pruned, the oldest first', () => {
  let clock = NOW.getTime();
  const store = new RequestStore(openDb(':memory:'), () => new Date(clock += 1000));
  const denied = store.create({ userId: 'u', tmdbId: 1, mediaType: 'movie', title: 'old denied', status: 'Denied' });
  store.create({ userId: 'u', tmdbId: 2, mediaType: 'movie', title: 'available', status: 'Available' });
  store.create({ userId: 'u', tmdbId: 3, mediaType: 'movie', title: 'newer denied', status: 'Denied' });
  store.create({ userId: 'u', tmdbId: 4, mediaType: 'movie', title: 'pending', status: 'Pending' });
  store.trimTo(3);
  assert.equal(store.get(denied.id), null);
  assert.deepEqual(store.all().map((r) => r.title).sort(), ['available', 'newer denied', 'pending']);
  store.trimTo(1);
  assert.deepEqual(store.all().map((r) => r.title).sort(), ['available', 'pending'], 'never anything but denied, even over the ceiling');
});

test('lesson 31: progress restarts the ownership clock, never for a request flagged for deletion', () => {
  const store = new RequestStore(openDb(':memory:'), () => NOW);
  const owned = store.create({ userId: 'u', tmdbId: 1, mediaType: 'tv', title: 'S', status: 'Available', availableAt: '2026-09-01T00:00:00.000Z' });
  const later = new Date(NOW.getTime() + HOUR);
  assert.equal(store.recordProgress(owned.id, 3, later, true)!.availableAt, later.toISOString());
  store.requestDeletion(owned.id, 'u');
  assert.equal(store.recordProgress(owned.id, 4, new Date(later.getTime() + HOUR), true)!.availableAt, later.toISOString());
});

test('store guards: promotion only of a held pending request, a hold only before sending, "not found" stamped once', () => {
  const store = new RequestStore(openDb(':memory:'), () => NOW);
  const held = store.create({ userId: 'u', tmdbId: 1, mediaType: 'movie', title: 'T', status: 'Pending', heldForQuota: true });
  const waiting = store.create({ userId: 'u', tmdbId: 2, mediaType: 'movie', title: 'T', status: 'Pending' });
  assert.equal(store.promoteFromQuotaHold(waiting.id), null, 'awaiting an administrator: not the quota\'s to lift');
  assert.equal(store.promoteFromQuotaHold(held.id)!.status, 'Approved');
  const sent = store.create({ userId: 'u', tmdbId: 3, mediaType: 'movie', title: 'T', status: 'Approved', dispatchedAt: NOW.toISOString() });
  assert.equal(store.holdForQuota(sent.id), null);
  assert.ok(store.markNotFoundNotified(sent.id, NOW));
  assert.equal(store.markNotFoundNotified(sent.id, NOW), null);
});

// ---- the API

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
const bob = m.member('bob');
const requests = m.api.requests;
const parent = m.member('parent');
const kid = m.member('kid');
const carol = m.member('carol');
m.db.prepare('INSERT INTO child_accounts (user_id, max_age) VALUES (?, 10)').run(kid.id);
m.db.prepare('INSERT INTO child_parents (child_id, parent_id, position) VALUES (?, ?, 0)').run(kid.id, parent.id);
m.set({ TmdbApiKey: 'tmdb-test-key', RequireApproval: false, DefaultUserQuotaBytes: 12 * GiB, EstimatedMovieSizeBytes: 5 * GiB });

const at = '2026-10-01T00:00:00.000Z';
m.db.prepare("INSERT INTO library_items (item_id, type, name, tmdb_id, size_bytes, synced_at) VALUES ('m603', 'Movie', 'The Matrix', 603, ?, ?)").run(4 * GiB, at);

const movie = (tmdbId: number, extra: Record<string, unknown> = {}) => ({ TmdbId: tmdbId, MediaType: 'movie', Title: `Movie ${tmdbId}`, ReleaseDate: '2020-01-01', ...extra });

test('JellyCrowd 1.7: a dispatch that keeps failing is retried at every pass the first hour, hourly until a day, then every 6 h', () => {
  const failing = (since: number, last: number) => record({ dispatchError: 'boom', dispatchFailingSince: new Date(NOW.getTime() - since).toISOString(),
    dispatchAttemptedAt: new Date(NOW.getTime() - last).toISOString() });
  assert.ok(isDispatchRetryDue(record({}), NOW), 'never failed');
  assert.ok(isDispatchRetryDue(failing(30 * 60_000, 5 * 60_000), NOW), 'the first hour: every pass');
  assert.ok(!isDispatchRetryDue(failing(3 * HOUR, 30 * 60_000), NOW), 'then hourly');
  assert.ok(isDispatchRetryDue(failing(3 * HOUR, HOUR), NOW));
  assert.ok(!isDispatchRetryDue(failing(2 * DAY, 5 * HOUR), NOW), 'past a day: every 6 hours');
  assert.ok(isDispatchRetryDue(failing(2 * DAY, 6 * HOUR), NOW));
  // A failure from before the field existed counts from its last attempt.
  assert.ok(isDispatchRetryDue(record({ dispatchError: 'boom', dispatchAttemptedAt: new Date(NOW.getTime() - 30 * 60_000).toISOString(), dispatchFailingSince: null }),
    new Date(NOW.getTime() + 2 * HOUR)), 'counted from its last try, 2.5 h ago: due');
});

test('JellyCrowd 1.7: the store starts the failing streak on the first failure, keeps it, and clears it on success', () => {
  const store = new RequestStore(openDb(':memory:'), () => NOW);
  const r = store.create({ userId: 'u', tmdbId: 1, mediaType: 'movie', title: 'T', status: 'Approved' });
  const first = store.setDispatchError(r.id, 'boom', NOW)!;
  assert.equal(first.dispatchFailingSince, NOW.toISOString());
  const again = store.setDispatchError(r.id, 'boom', new Date(NOW.getTime() + HOUR))!;
  assert.equal(again.dispatchFailingSince, NOW.toISOString(), 'kept');
  assert.equal(store.markDispatched(r.id, new Date(NOW.getTime() + 2 * HOUR))!.dispatchFailingSince, null);
  const scheduled = store.scheduleRelease(r.id, null, true)!;
  assert.equal(scheduled.awaitingReleaseDate, true);
  assert.ok(isAwaitingRelease(scheduled, NOW), 'a movie without a date waits');
});

test('JellyCrowd 1.7: a movie is found from its home release - digital or physical, else cinema + 90 days; unannounced waits', () => {
  const release = parseMovieRelease({ status: 'Released', release_dates: { results: [
    { iso_3166_1: 'FR', release_dates: [{ type: 3, release_date: '2026-03-04T00:00:00.000Z' }, { type: 4, release_date: '2026-06-20T00:00:00.000Z' }] },
    { iso_3166_1: 'US', release_dates: [{ type: 2, release_date: '2026-02-27T00:00:00.000Z' }, { type: 5, release_date: '2026-06-10T00:00:00.000Z' }, { type: 'x' }] },
  ] } });
  assert.equal(new Date(release.theatrical!).toISOString().slice(0, 10), '2026-02-27');
  assert.equal(new Date(homeRelease(release)!).toISOString().slice(0, 10), '2026-06-10', 'the earliest of digital and physical');
  const cinemaOnly = parseMovieRelease({ status: 'Released', release_dates: { results: [{ release_dates: [{ type: 3, release_date: '2026-09-01T00:00:00.000Z' }] }] } });
  assert.equal(new Date(homeRelease(cinemaOnly)!).toISOString().slice(0, 10), '2026-11-30', '90 days after the cinema');
  assert.ok(isUnannounced(parseMovieRelease({ status: 'In Production' })));
  assert.ok(!isUnannounced(parseMovieRelease({ status: 'Released' })), 'released without dates: nothing to wait for');
  // 21/12/2026: searched from the first release anywhere, the cinema included.
  assert.equal(new Date(searchFrom(release)!).toISOString().slice(0, 10), '2026-02-27');
  assert.equal(new Date(searchFrom(cinemaOnly)!).toISOString().slice(0, 10), '2026-09-01');
  assert.equal(searchFrom(parseMovieRelease({ status: 'Released' })), null);
  const nextYear = { theatrical: Date.parse('2027-01-10T00:00:00.000Z'), digital: null, physical: null, status: 'Post Production' };
  assert.equal(rescheduleOnRelease({ desiredAt: null }, nextYear, NOW)!.toISOString(), '2027-01-10T00:00:00.000Z', 'its cinema release, not 90 days later');
  // Rescheduled: ahead, that date; moved earlier, now; passed and already due, unchanged.
  const ahead = { theatrical: null, digital: Date.parse('2026-12-01T00:00:00.000Z'), physical: null, status: 'Post Production' };
  assert.equal(rescheduleOnRelease({ desiredAt: null }, ahead, NOW)!.toISOString(), '2026-12-01T00:00:00.000Z');
  const passed = { ...ahead, digital: Date.parse('2026-09-01T00:00:00.000Z') };
  assert.equal(rescheduleOnRelease({ desiredAt: '2026-12-01T00:00:00.000Z' }, passed, NOW)!.toISOString(), NOW.toISOString(), 'moved earlier: due now');
  assert.equal(rescheduleOnRelease({ desiredAt: '2026-09-15T00:00:00.000Z' }, passed, NOW), null, 'already due: unchanged');
});

test('POST Requests: approved at once without approval; a refusal is a JSON string with its status', async () => {
  const r = await m.post('/Requests', alice, movie(1));
  assert.equal(r.status, 200, r.raw);
  assert.equal(r.json.Status, 'Approved');
  assert.equal(r.json.UserId, alice.id);
  assert.equal(r.json.HeldForQuota, false);
  assert.equal(r.json.EstimatedEpisodes, 1);
  const bad = await m.post('/Requests', alice, { TmdbId: 2, MediaType: 'book', Title: 'X' });
  assert.equal(bad.status, 400);
  assert.equal(bad.json, "The 'mediaType' must be 'movie' or 'tv'.");
  assert.equal((await m.post('/Requests', alice, { TmdbId: 2, MediaType: 'movie', Title: ' ' })).status, 400);
});

test('POST Requests: the same title twice is a conflict (409)', async () => {
  const r = await m.post('/Requests', alice, movie(1));
  assert.equal(r.status, 409);
  assert.equal(r.json, 'You already have this title, or it is already on its way.');
});

test('lesson 17: over the quota, a request is held pending (it reserves nothing) and the member is told', async () => {
  // Alice: 12 GiB, Movie 1 reserves 5; Movie 2 reserves 5 more (10); Movie 3 would make 15.
  assert.equal((await m.post('/Requests', alice, movie(2))).json.Status, 'Approved');
  const held = await m.post('/Requests', alice, movie(3));
  assert.equal(held.status, 200);
  assert.equal(held.json.Status, 'Pending');
  assert.equal(held.json.HeldForQuota, true);
  await m.settle();
  const bell = await m.get('/Notifications/Mine', alice);
  assert.ok(JSON.stringify(bell.json).includes('Movie 3'), 'the held notice reaches the bell');
});

test('lesson 25: the reserved bytes are an upper bound shown to administrators only', async () => {
  const mine = await m.get('/Quota/Me', alice);
  assert.equal(mine.status, 200);
  assert.equal(mine.json.ReservedBytes, 0);
  assert.equal(mine.json.QuotaBytes, 12 * GiB);
  const all = await m.get('/Quota/All', admin);
  const row = all.json.find((x: { UserId: string }) => x.UserId === alice.id);
  assert.equal(row.ReservedBytes, 10 * GiB, 'two movies of 5 GiB; the held one reserves nothing');
  assert.equal((await m.get('/Quota/All', alice)).status, 403);
});

test('lesson 18: a title not out yet is accepted whatever the quota, and reserves nothing until it is due', async () => {
  const r = await m.post('/Requests', alice, movie(4, { ReleaseDate: '2027-03-01' }));
  assert.equal(r.json.Status, 'Approved');
  assert.equal(r.json.HeldForQuota, false);
  assert.equal(r.json.DesiredAt, '2027-03-01T00:00:00.000Z');
});

test('21/12/2026: a movie is searched from its cinema release, its home release kept for "not found"; one with no date waits for one; the refresher follows TMDB', async () => {
  m.tmdb.on('/movie/41', { json: { status: 'Released', release_dates: { results: [{ release_dates: [{ type: 3, release_date: '2026-09-20T00:00:00.000Z' }, { type: 4, release_date: '2026-12-20T00:00:00.000Z' }] }] } } });
  m.tmdb.on('/movie/42', { json: { status: 'In Production' } });
  const inCinemas = await m.post('/Requests', bob, { ...movie(41), ReleaseDate: '2026-09-20' });
  assert.equal(inCinemas.status, 200);
  assert.equal(inCinemas.json.DesiredAt, m.world.clock.now.toISOString(), 'in cinemas already: due now, not on its digital release');
  assert.equal(inCinemas.json.HomeReleaseAt, '2026-12-20T00:00:00.000Z');
  const stored = requests.store.get(inCinemas.json.Id)!;
  assert.equal(searchStartedAt({ ...stored, dispatchedAt: m.world.clock.now.toISOString() }), Date.parse('2026-12-20T00:00:00.000Z'), '"not found" counted from its home release');
  const announced = await m.post('/Requests', bob, movie(42));
  assert.equal(announced.json.AwaitingReleaseDate, true);
  // TMDB brings the digital release forward: the refresher moves the request.
  m.tmdb.on('/movie/41', { json: { status: 'Released', release_dates: { results: [{ release_dates: [{ type: 4, release_date: '2026-11-01T00:00:00.000Z' }] }] } } });
  // Other tests' movies: TMDB lists no date for them, so they stay as they are.
  const dated = (day: string) => ({ status: 'Released', release_dates: { results: [{ release_dates: [{ type: 4, release_date: `${day}T00:00:00.000Z` }] }] } });
  const refresher = new MovieReleaseRefresher(requests.store, {
    movieRelease: async (id: number) => (id === 41 ? { status: 'Released', release_dates: { results: [{ release_dates: [{ type: 3, release_date: '2026-09-20T00:00:00.000Z' }, { type: 4, release_date: '2026-11-01T00:00:00.000Z' }] }] } }
      : id === 42 ? dated('2026-10-30') : { status: 'Released' }),
  } as never, m.app.log, () => m.world.clock.now);
  assert.equal(await refresher.refresh(), 2);
  assert.equal(requests.store.get(inCinemas.json.Id)!.desiredAt, m.world.clock.now.toISOString(), 'already due: unchanged');
  assert.equal(requests.store.get(inCinemas.json.Id)!.homeReleaseAt, '2026-11-01T00:00:00.000Z', 'its home release moved');
  const nowDated = requests.store.get(announced.json.Id)!;
  assert.equal(nowDated.awaitingReleaseDate, false, 'it has a date now');
  assert.equal(nowDated.desiredAt, '2026-10-30T00:00:00.000Z');
  for (const id of [inCinemas.json.Id, announced.json.Id]) requests.store.delete(id);
});

test('JellyCrowd 1.7: a dispatch failing again with the same error is not logged again (it buried the activity log)', async () => {
  m.set({ DownloadBackend: 'servarr' });
  let error = 'Sonarr unreachable';
  const dispatcher = new DownloadDispatcher({
    store: requests.store, quota: requests.quota, settings: m.api.settings, notifications: m.api.notifications, activity: new ActivityLog(m.db),
    directory: m.api.directory, titles: new KeyedLock(), log: m.app.log, active: () => true, now: () => m.world.clock.now,
    client: { isConfigured: () => true, dispatch: async () => { throw new Error(error); } } as never,
  });
  const r = requests.store.create({ userId: bob.id, tmdbId: 43, mediaType: 'movie', title: 'Stuck', status: 'Approved' });
  const failures = async () => { await m.settle(); return ((await m.get('/Logs?category=download', admin)).json as { Message: string }[]).filter((e) => e.Message.startsWith('Dispatch failed for Stuck')).length; };
  await dispatcher.dispatch(r);
  await dispatcher.dispatch(requests.store.get(r.id)!);
  assert.equal(await failures(), 1, 'the same error once');
  error = 'Sonarr refused it';
  await dispatcher.dispatch(requests.store.get(r.id)!);
  assert.equal(await failures(), 2, 'a new error is logged');
  assert.ok(requests.store.get(r.id)!.dispatchFailingSince, 'failing since the first one');
  requests.store.delete(r.id);
  m.set({ DownloadBackend: 'none' });
});

test("ViewLok's own: a stuck request whose download waits in the queue is not searched again (JellyCrowd's Monster loop)", async () => {
  m.set({ DownloadBackend: 'servarr' });
  let queued = true;
  const retried: number[] = [];
  const dispatcher = new DownloadDispatcher({
    store: requests.store, quota: requests.quota, settings: m.api.settings, notifications: m.api.notifications, activity: new ActivityLog(m.db),
    directory: m.api.directory, titles: new KeyedLock(), log: m.app.log, active: () => true, now: () => m.world.clock.now,
    client: {
      isConfigured: () => true,
      hasQueuedDownload: async () => queued,
      retry: async (d: { tmdbId: number }) => { retried.push(d.tmdbId); },
    } as never,
  });
  const hours = (n: number) => new Date(m.world.clock.now.getTime() - n * 3600_000);
  const r = requests.store.create({ userId: bob.id, tmdbId: 44, mediaType: 'movie', title: 'Held back', status: 'Approved' });
  requests.store.markDispatched(r.id, hours(7));
  await dispatcher.retryStuck();
  assert.deepEqual(retried.filter((id) => id === 44), [], 'its download in the queue: not searched again');
  assert.equal(requests.store.get(r.id)!.dispatchAttemptedAt, m.world.clock.now.toISOString(), 'looked at again in 6 h');
  await dispatcher.retryStuck();
  assert.deepEqual(retried.filter((id) => id === 44), [], 'not before 6 h');
  queued = false;
  requests.store.setDispatchError(r.id, null, hours(7));
  await dispatcher.retryStuck();
  assert.deepEqual(retried.filter((id) => id === 44), [44], 'out of the queue: searched again, as before');
  requests.store.delete(r.id);
  m.set({ DownloadBackend: 'none' });
});

test("ViewLok's own (12/11/2026, « NAZA »): past the 14 days, the requester told once that the search goes on, then searched once a day", async () => {
  m.set({ DownloadBackend: 'servarr' });
  const retried: number[] = [];
  const dispatcher = new DownloadDispatcher({
    store: requests.store, quota: requests.quota, settings: m.api.settings, notifications: m.api.notifications, activity: new ActivityLog(m.db),
    directory: m.api.directory, titles: new KeyedLock(), log: m.app.log, active: () => true, now: () => m.world.clock.now,
    client: { isConfigured: () => true, hasQueuedDownload: async () => false, retry: async (d: { tmdbId: number }) => { retried.push(d.tmdbId); } } as never,
  });
  const hours = (n: number) => new Date(m.world.clock.now.getTime() - n * 3600_000);
  const searches = () => retried.filter((id) => id === 48).length;
  const r = requests.store.create({ userId: bob.id, tmdbId: 48, mediaType: 'movie', title: 'Late', status: 'Approved' });
  requests.store.markDispatched(r.id, hours(15 * 24));
  await dispatcher.retryStuck();
  assert.equal(searches(), 1, 'past the 14 days: still searched');
  assert.ok(requests.store.get(r.id)!.notFoundNotifiedAt, 'the requester told');
  await dispatcher.retryStuck();
  requests.store.setDispatchError(r.id, null, hours(7));
  await dispatcher.retryStuck();
  assert.equal(searches(), 1, 'not again within the day (6 h within the 14 days)');
  requests.store.setDispatchError(r.id, null, hours(25));
  await dispatcher.retryStuck();
  assert.equal(searches(), 2, 'a day later: searched again');
  await m.settle();
  const told = m.db.prepare("SELECT title, message FROM notifications WHERE user_id = ? AND title = 'Late'").all(bob.id) as { message: string }[];
  assert.equal(told.length, 1, 'told once');
  assert.match(told[0]!.message, /continue de chercher chaque jour|keeps looking every day/, 'the search goes on, as its words say');
  requests.store.delete(r.id);
  m.set({ DownloadBackend: 'none' });
});

test("ViewLok's own (02/11/2026): « Relancer » leaves a title not out yet alone (it skipped its release's quota check)", async () => {
  m.set({ DownloadBackend: 'servarr' });
  const retried: number[] = [];
  const dispatcher = new DownloadDispatcher({
    store: requests.store, quota: requests.quota, settings: m.api.settings, notifications: m.api.notifications, activity: new ActivityLog(m.db),
    directory: m.api.directory, titles: new KeyedLock(), log: m.app.log, active: () => true, now: () => m.world.clock.now,
    client: { isConfigured: () => true, retry: async (d: { tmdbId: number }) => { retried.push(d.tmdbId); } } as never,
  });
  const days = (n: number) => new Date(m.world.clock.now.getTime() + n * 86_400_000).toISOString();
  const later = requests.store.create({ userId: bob.id, tmdbId: 45, mediaType: 'tv', title: 'Next week', season: 1, episode: 10, status: 'Approved', desiredAt: days(3) });
  const undated = requests.store.create({ userId: bob.id, tmdbId: 46, mediaType: 'movie', title: 'Announced', status: 'Approved', awaitingReleaseDate: true });
  const out = requests.store.create({ userId: bob.id, tmdbId: 47, mediaType: 'movie', title: 'Out', status: 'Approved', desiredAt: days(-1) });
  assert.equal(await dispatcher.retry(later), false, 'its date still ahead');
  assert.equal(await dispatcher.retry(undated), false, 'no release date yet');
  assert.equal(await dispatcher.retry(out), true);
  assert.deepEqual(retried, [47], 'only the title that is out goes to the backend');
  m.set({ DownloadBackend: 'none' });
  const one = await m.post(`/Requests/${later.id}/Retry`, admin, {});
  assert.equal(one.status, 409);
  assert.equal(one.json, 'This title is not out yet: it is searched for on its release date.');
  const all = (await m.post('/Requests/RetryAll', admin, {})).json as { Total: number };
  const approved = requests.store.all().filter((x) => x.status === 'Approved');
  assert.ok(approved.some((x) => !isRetriable(x, m.world.clock.now)), 'titles not out yet among the approved ones');
  assert.equal(all.Total, approved.filter((x) => isRetriable(x, m.world.clock.now)).length, '« Tout relancer » counts the titles that are out, and only them');
  for (const r of [later, undated, out]) requests.store.delete(r.id);
});

test('lesson 22: larger than the whole quota is refused at once (422)', async () => {
  m.set({ EstimatedMovieSizeBytes: 13 * GiB });
  const r = await m.post('/Requests', bob, movie(5));
  m.set({ EstimatedMovieSizeBytes: 5 * GiB });
  assert.equal(r.status, 422);
  assert.equal(r.json, 'This request is larger than your whole disk quota.');
});

test('the period limit counts the non-denied requests of the period (429)', async () => {
  m.set({ MaxRequestsPerPeriod: 1 });
  assert.equal((await m.post('/Requests', bob, movie(6))).status, 200);
  const r = await m.post('/Requests', bob, movie(7));
  m.set({ MaxRequestsPerPeriod: 0 });
  assert.equal(r.status, 429);
  assert.equal(r.json, 'You have reached your request limit for this period.');
});

test('the server scope: a disabled granularity is refused (403)', async () => {
  m.set({ AllowEpisodeRequests: false });
  const r = await m.post('/Requests', bob, { TmdbId: 1396, MediaType: 'tv', Title: 'Breaking Bad', Season: 1, Episode: 2 });
  m.set({ AllowEpisodeRequests: true });
  assert.equal(r.status, 403);
  assert.equal(r.json, 'This request granularity is not allowed on this server.');
});

test('approval on: pending, and an administrator approves it', async () => {
  m.set({ RequireApproval: true });
  const r = await m.post('/Requests', bob, movie(8));
  m.set({ RequireApproval: false });
  assert.equal(r.json.Status, 'Pending');
  assert.equal(r.json.HeldForQuota, false, 'waiting for an administrator, not for space');
  assert.equal((await m.post(`/Requests/${r.json.Id}/Approve`, bob)).status, 403, 'a member cannot approve');
  const ok = await m.post(`/Requests/${r.json.Id}/Approve`, admin);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.Status, 'Approved');
  assert.equal(ok.json.DecidedBy, admin.id);
});

test('a child requests nothing itself; a parent requests for them, on the child\'s quota and age', async () => {
  const own = await m.post('/Requests', kid, movie(9));
  assert.equal(own.status, 403);
  assert.equal(own.json, "Child accounts don't request: a parent requests for them.");
  m.tmdb.on('/movie/9/release_dates', { json: { results: [{ iso_3166_1: 'FR', release_dates: [{ certification: 'U' }] }] } });
  const forKid = await m.post('/Requests/ForChild', parent, { ...movie(9), ChildId: kid.id });
  assert.equal(forKid.status, 200, forKid.raw);
  assert.equal(forKid.json.UserId, kid.id, 'the request is the child\'s');
  const stranger = await m.post('/Requests/ForChild', bob, { ...movie(10), ChildId: kid.id });
  assert.equal(stranger.status, 403);
  assert.equal(stranger.json, 'You can only request for your own children.');
});

test('lesson 36: above the child\'s age is refused (403), an unreadable rating too (503), never a guess', async () => {
  m.tmdb.on('/movie/11/release_dates', { json: { results: [{ iso_3166_1: 'FR', release_dates: [{ certification: '16' }] }] } });
  const above = await m.post('/Requests/ForChild', parent, { ...movie(11), ChildId: kid.id });
  assert.equal(above.status, 403);
  m.tmdb.on('/movie/12/release_dates', { status: 500 });
  const unknown = await m.post('/Requests/ForChild', parent, { ...movie(12), ChildId: kid.id });
  assert.equal(unknown.status, 503);
});

test('Children/Mine: the parent sees each child with their requests and quota; a stranger sees none', async () => {
  const mine = await m.get('/Children/Mine', parent);
  assert.equal(mine.status, 200);
  assert.equal(mine.json.length, 1);
  assert.equal(mine.json[0].UserId, kid.id);
  assert.equal(mine.json[0].MaxAge, 10);
  assert.deepEqual(mine.json[0].Requests.map((r: { TmdbId: number }) => r.TmdbId), [9]);
  assert.deepEqual((await m.get('/Children/Mine', bob)).json, []);
});

test('lesson 24: Claim - only a title in the library, owned at its real size, renewed when owned, refused over quota', async () => {
  const absent = await m.post('/Requests/Claim', carol, movie(999));
  assert.equal(absent.status, 400);
  assert.equal(absent.json, 'This title is not available in the library.');
  const claim = await m.post('/Requests/Claim', carol, movie(603, { Title: 'The Matrix' }));
  assert.equal(claim.status, 200, claim.raw);
  assert.equal(claim.json.Status, 'Available');
  assert.equal(claim.json.JellyfinItemId, 'm603');
  const again = await m.post('/Requests/Claim', carol, movie(603, { Title: 'The Matrix' }));
  assert.equal(again.json.Id, claim.json.Id, 'renewed, not owned twice');
  // Alice is at 10 GiB of 12 reserved: 4 GiB more does not fit.
  const full = await m.post('/Requests/Claim', alice, movie(603, { Title: 'The Matrix' }));
  assert.equal(full.status, 422);
  assert.equal(full.json, 'Adding this title would exceed your disk quota. Free some space first.');
  const media = await m.get('/Quota/MyMedia', carol);
  assert.equal(media.json.length, 1);
  assert.equal(media.json[0].SizeBytes, 4 * GiB);
});

test('a film\'s shelf in the member\'s requests and media: none without a brick that files films there', async () => {
  m.tmdb.on('/movie/7001', { json: { id: 7001, title: 'Free Solo', genres: [{ id: 99, name: 'Documentary' }], keywords: { keywords: [] } } });
  const made = requests.store.create({
    userId: carol.id, tmdbId: 7001, mediaType: 'movie', title: 'Movie 7001', status: 'Available', jellyfinItemId: 'm7001', availableAt: NOW.toISOString(),
  });
  for (let i = 0; i < 5; i++) {
    const media = (await m.get('/Quota/MyMedia', carol)).json as { TmdbId: number; Shelf?: string }[];
    assert.ok(media.every((x) => x.Shelf === undefined));
    await new Promise((r) => setTimeout(r, 10));
  }
  m.db.prepare('DELETE FROM requests WHERE id = ?').run(made.id);
});

test('Renew (22/10/2026): one ownership of the member, a new period; another\'s, one on its way, one being deleted: 404; over quota: 422', async () => {
  const owned = requests.store.create({
    userId: carol.id, tmdbId: 1396, mediaType: 'tv', title: 'Breaking Bad', posterPath: null, releaseDate: null, season: 2, episode: null,
    status: 'Available', jellyfinItemId: 's1396', availableAt: new Date(NOW.getTime() - 80 * DAY).toISOString(),
  });
  const renewed = await m.post(`/Requests/${owned.id}/Renew`, carol);
  assert.equal(renewed.status, 200, renewed.raw);
  assert.ok(Date.parse(renewed.json.AvailableAt) > Date.parse(owned.availableAt!) + 70 * DAY, 'a new period');
  assert.equal((await m.post(`/Requests/${owned.id}/Renew`, bob)).status, 404, 'someone else\'s');
  const waiting = await m.post('/Requests', bob, movie(15));
  assert.equal((await m.post(`/Requests/${waiting.json.Id}/Renew`, bob)).status, 404, 'not in the library yet');
  await m.post(`/Requests/${owned.id}/RequestDeletion`, carol);
  assert.equal((await m.post(`/Requests/${owned.id}/Renew`, carol)).status, 404, 'a deletion asked: « Conserver » keeps it');
  const over = requests.store.create({
    userId: alice.id, tmdbId: 1396, mediaType: 'tv', title: 'Breaking Bad', posterPath: null, releaseDate: null, season: 1, episode: null,
    status: 'Available', jellyfinItemId: 's1396', availableAt: new Date(NOW.getTime() - 80 * DAY).toISOString(),
  });
  const quota = requests.quota as unknown as { isOverQuota(user: string): boolean };
  const before = quota.isOverQuota;
  quota.isOverQuota = (user) => user === alice.id || before.call(quota, user);
  try {
    const refused = await m.post(`/Requests/${over.id}/Renew`, alice);
    assert.equal(refused.status, 422);
    assert.equal(refused.json, 'Your library is over your disk quota. Free some space before renewing.');
  } finally {
    quota.isOverQuota = before;
  }
});

test('Cancel: the member\'s own pending or approved request only; a bad id is a binding error', async () => {
  const mine = await m.post('/Requests', bob, movie(13));
  assert.equal((await m.post(`/Requests/${mine.json.Id}/Cancel`, alice)).status, 404, 'someone else\'s');
  assert.equal((await m.post(`/Requests/${mine.json.Id}/Cancel`, bob)).status, 204);
  assert.equal((await m.post(`/Requests/${mine.json.Id}/Cancel`, bob)).status, 404, 'gone');
  assert.equal((await m.post('/Requests/not-a-guid/Cancel', bob)).status, 400);
});

test('lesson 15: a cancelled request leaves the store at once (the backend is cleaned in the background)', async () => {
  const r = await m.post('/Requests', bob, movie(14));
  await m.post(`/Requests/${r.json.Id}/Cancel`, bob);
  const mine = await m.get('/Requests/Mine', bob);
  assert.ok(!mine.json.some((x: { Id: string }) => x.Id === r.json.Id));
});

test('nothing goes to Radarr/Sonarr while ViewLok does not act (VIEWLOK_ACTIVE off)', () => {
  assert.equal(m.outbound.requests.length, 0);
});

await run(() => m.close());
