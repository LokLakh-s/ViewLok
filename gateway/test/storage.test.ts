// The storage guard (quota/space.ts, 09/12/2026), the keeping times' grace (requests/keep.ts) and the administrators'
// storage screen (requests/storage-routes.ts).
//
// Run with: npm test

import { openDb } from '../src/db.js';
import { SpaceGuard } from '../src/quota/space.js';
import { expiryAt } from '../src/requests/keep.js';
import { SettingsStore } from '../src/settings.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const GiB = 1024 ** 3;
const DAY = 86_400_000;
const NOW = new Date('2026-12-09T12:00:00.000Z');
const quiet = () => {
  const lines: string[] = [];
  return { lines, log: { info: (o: unknown, m: string) => lines.push(`${m} ${JSON.stringify(o)}`), warn: (o: unknown, m: string) => lines.push(`WARN ${m}`), debug: () => undefined } as never };
};
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

// ---- the guard

test('the storage guard: holds under the free share kept, downloads on their way counted; off or unreadable, holds nothing', async () => {
  const db = openDb(':memory:');
  const settings = new SettingsStore(db, () => NOW);
  let free = 200 * GiB;
  let reserved = 0;
  const told: boolean[] = [];
  const guard = new SpaceGuard({
    settings, path: '/nas', reserved: () => reserved, read: () => ({ totalBytes: 1000 * GiB, freeBytes: free }), log: quiet().log,
    tell: async (holding) => { told.push(holding); }, now: (() => { let t = 0; return () => (t += 61_000); })(),
  });
  assert.equal(guard.state().ThresholdBytes, 100 * GiB, '10 % by default');
  assert.equal(guard.allows(99 * GiB), true);
  assert.equal(guard.allows(101 * GiB), false);
  await guard.watch();
  assert.deepEqual(told, [], 'nothing to tell at first');
  reserved = 120 * GiB;
  assert.equal(guard.state().Holding, true, '200 free, 120 on their way: 80 left, under 100');
  await guard.watch();
  await guard.watch();
  reserved = 0;
  free = 300 * GiB;
  await guard.watch();
  assert.deepEqual(told, [true, false], 'told once when it holds, once when it stops');
  settings.update({ StorageGuardEnabled: false });
  free = 0;
  assert.equal(guard.allows(GiB), true, 'off');
  settings.update({ StorageGuardEnabled: true });
  const blind = new SpaceGuard({ settings, path: '/nas', reserved: () => 0, read: () => null, log: quiet().log });
  assert.equal(blind.allows(GiB), true, 'unreadable');
  assert.equal(new SpaceGuard({ settings, path: null, reserved: () => 0, log: quiet().log }).allows(GiB), true, 'no folder');
});

// ---- keeping times

test('the grace given when the general time is made shorter: nothing lapses before ExpiryNotBefore', () => {
  const settings = new SettingsStore(openDb(':memory:'), () => NOW);
  const from = ago(60);
  assert.equal(expiryAt(settings, from, 30), Date.parse(from) + 30 * DAY);
  settings.update({ ExpiryNotBefore: new Date(NOW.getTime() + 7 * DAY).toISOString() }, { internal: true });
  assert.equal(expiryAt(settings, from, 30), NOW.getTime() + 7 * DAY, 'not before the grace ends');
  assert.equal(expiryAt(settings, NOW.toISOString(), 30), NOW.getTime() + 30 * DAY, 'later than the grace: its own time');
  assert.equal(expiryAt(settings, from, 0), null, 'never');
});

// ---- through the API

let free = 500 * GiB;
const m = await startMembers({}, { storagePath: '/nas', readSpace: () => ({ totalBytes: 1000 * GiB, freeBytes: free }) });
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
m.set({ TmdbApiKey: 'tmdb-test-key', RequireApproval: false, EstimatedMovieSizeBytes: 5 * GiB });
const movie = (tmdbId: number) => ({ TmdbId: tmdbId, MediaType: 'movie', Title: `Movie ${tmdbId}`, ReleaseDate: '2020-01-01' });

test('the guard through the API: a member\'s request waits for room and is told so; an administrator\'s goes; room back, it goes on', async () => {
  free = 102 * GiB; // 100 GiB kept free: a film of 5 does not fit
  m.world.clock.now = new Date(m.world.clock.now.getTime() + 61_000); // past the guard's reading
  const held = await m.post('/Requests', alice, movie(10));
  assert.equal(held.status, 200, held.raw);
  assert.deepEqual([held.json.Status, held.json.HeldForQuota, held.json.HeldForSpace], ['Pending', true, true]);
  await m.settle();
  const bell = JSON.stringify((await m.get('/Notifications/Mine', alice)).json);
  assert.ok(bell.includes('manque de place') || bell.includes('short of room'), bell);
  const mine = await m.post('/Requests', admin, movie(11));
  assert.equal(mine.json.Status, 'Approved', 'an administrator goes through');
  free = 400 * GiB;
  m.world.clock.now = new Date(m.world.clock.now.getTime() + 61_000); // past the guard's reading
  await m.api.requests.promoter.promote();
  const after = (await m.get('/Requests/Mine', alice)).json as { TmdbId: number; Status: string; HeldForSpace: boolean }[];
  assert.deepEqual(after.filter((r) => r.TmdbId === 10).map((r) => [r.Status, r.HeldForSpace]), [['Approved', false]], 'went on by itself');
});

test('Quota/Storage: administrators only; the guard and where each Jellyfin account stands', async () => {
  assert.equal((await m.get('/Quota/Storage', alice)).status, 403);
  const view = await m.get('/Quota/Storage', admin);
  assert.equal(view.status, 200, view.raw);
  const v = view.json as { Space: { Enabled: boolean; ThresholdBytes: number }; Members: { UserId: string; Name: string; Source: string; QuotaBytes: number }[] };
  assert.deepEqual(Object.keys(v), ['Space', 'Members']);
  assert.equal(v.Space.Enabled, true);
  assert.equal(v.Space.ThresholdBytes, 100 * GiB);
  const her = v.Members.find((x) => x.UserId === alice.id)!;
  assert.deepEqual([her.Name, her.Source, her.QuotaBytes], ['alice', 'Default', 50 * GiB]);
});

await run(() => m.close());
