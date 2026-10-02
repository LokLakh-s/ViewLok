// Downloads (downloads/, asked 20/10/2026): Jellyfin's "Télécharger" (nginx: /Items/{id}/Download) and ViewLok's
// button (a ticket's link) under one rule: the member's right, DownloadsPerDay files a day (Paris time, the same file
// again free), DownloadSpeedMBps for all their downloads together; administrators without limits.
//
// Run with: npm test

import { SpeedLimiter, throttled } from '../src/downloads/speed.js';
import { parisDay } from '../src/downloads/store.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
const bob = m.member('bob', { EnableContentDownloading: false });
const id = (n: number) => n.toString(16).padStart(32, '0');
const [a, b, c] = [id(1), id(2), id(3)];
const bytes = (n: number, seed: number) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 7 + seed) % 256));
m.jellyfin.files[a] = { name: 'Film A.mkv', bytes: bytes(300_000, 1) };
m.jellyfin.files[b] = { name: 'Film B.mkv', bytes: bytes(1000, 2) };
m.jellyfin.files[c] = { name: 'Film C.mkv', bytes: bytes(1000, 3) };

const tokenOf = (who: { header: string }) => /Token="([^"]*)"/.exec(who.header)![1]!;
const get = (url: string, headers: Record<string, string> = {}) => m.app.inject({ method: 'GET', url, headers });
/** Jellyfin's door, as jellyfin-web asks (its ApiKey in the link) or as an app does (its header). */
const viaJellyfin = (item: string, who: { header: string }, o: { link?: boolean; range?: string } = {}) =>
  get(o.link ? `/Downloads/Jellyfin/${item}?ApiKey=${tokenOf(who)}` : `/Downloads/Jellyfin/${item}`, {
    ...(o.link ? {} : { authorization: who.header }), ...(o.range ? { range: o.range } : {}),
  });
const counted = (who: { id: string }) => m.app.memberApi.downloads.store.count(who.id);

test('the day is Paris time: summer and winter, around midnight', () => {
  assert.equal(parisDay(new Date('2026-10-20T21:59:59Z')), '2026-10-20');
  assert.equal(parisDay(new Date('2026-10-20T22:00:00Z')), '2026-10-21');
  assert.equal(parisDay(new Date('2026-12-31T22:59:59Z')), '2026-12-31');
  assert.equal(parisDay(new Date('2026-12-31T23:00:00Z')), '2027-01-01');
});

test("Jellyfin's door: the file as Jellyfin sends it, with its name; the link's ApiKey works as the header does", async () => {
  const r = await viaJellyfin(a, alice, { link: true });
  assert.equal(r.statusCode, 200, r.body);
  assert.ok(r.rawPayload.equals(m.jellyfin.files[a]!.bytes), 'every byte');
  assert.equal(r.headers['content-disposition'], 'attachment; filename="Film A.mkv"');
  assert.equal(r.headers['content-length'], '300000');
  assert.equal(counted(alice), 1);
  const asked = m.jellyfin.calls('download').at(-1)!;
  assert.equal(asked.url, `/Items/${a}/Download`, 'asked of Jellyfin without the token in the address');
  assert.equal(asked.authorization, `MediaBrowser Token="${tokenOf(alice)}"`, "with the member's own token");
  assert.ok(m.logs.some((l) => l.includes('download started') && l.includes('"user":"alice"')), 'logged');
  assert.ok(!m.logs.some((l) => l.includes(tokenOf(alice))), 'never the token in the log');
});

test('a resumed download (a range) is served as Jellyfin serves it and is not counted again that day', async () => {
  const r = await viaJellyfin(a, alice, { range: 'bytes=1000-1999' });
  assert.equal(r.statusCode, 206);
  assert.equal(r.headers['content-range'], 'bytes 1000-1999/300000');
  assert.ok(r.rawPayload.equals(m.jellyfin.files[a]!.bytes.subarray(1000, 2000)));
  assert.equal(counted(alice), 1);
});

test('without the right: refused before Jellyfin is asked, nothing counted; no credentials: 401', async () => {
  const before = m.jellyfin.calls('download').length;
  assert.equal((await viaJellyfin(b, bob)).statusCode, 403);
  assert.equal(m.jellyfin.calls('download').length, before);
  assert.equal(counted(bob), 0);
  assert.equal((await get(`/Downloads/Jellyfin/${b}`)).statusCode, 401);
  assert.equal((await get(`/Downloads/Jellyfin/${b}?ApiKey=nope`)).statusCode, 401);
  assert.equal((await get('/Downloads/Jellyfin/not-an-id', { authorization: alice.header })).statusCode, 404);
});

test("the day's number: the next file is refused, the same one again is not; an administrator has no limit", async () => {
  m.set({ DownloadsPerDay: 2 });
  assert.equal((await viaJellyfin(b, alice)).statusCode, 200);
  assert.equal(counted(alice), 2);
  const refused = await viaJellyfin(c, alice);
  assert.equal(refused.statusCode, 429);
  assert.equal(counted(alice), 2);
  assert.equal((await viaJellyfin(a, alice)).statusCode, 200, 'a file of the day again');
  for (const item of [a, b, c]) assert.equal((await viaJellyfin(item, admin)).statusCode, 200);
  assert.equal(counted(admin), 3, 'counted, not limited');
  m.set({ DownloadsPerDay: 0 });
  assert.equal((await viaJellyfin(c, alice)).statusCode, 200, '0: no limit');
  m.set({ DownloadsPerDay: 10 });
});

test('a new day (midnight in Paris) starts again from zero', async () => {
  m.set({ DownloadsPerDay: 1 });
  const before = m.world.clock.now;
  m.world.clock.now = new Date(new Date(before).getTime() + 86_400_000);
  try {
    assert.equal(counted(alice), 0);
    assert.equal((await viaJellyfin(c, alice)).statusCode, 200);
    assert.equal((await viaJellyfin(b, alice)).statusCode, 429);
  } finally {
    m.world.clock.now = before;
    m.set({ DownloadsPerDay: 10 });
  }
});

test("Jellyfin's own refusal goes back as it is, not counted (an item it does not have)", async () => {
  const r = await viaJellyfin(id(99), alice);
  assert.equal(r.statusCode, 404);
  assert.equal(m.app.memberApi.downloads.store.has(alice.id, id(99)), false);
});

test("HEAD: Jellyfin's answer (405, as Jellyfin 12.1), not counted", async () => {
  const carol = m.member('carol');
  const r = await m.app.inject({ method: 'HEAD', url: `/Downloads/Jellyfin/${a}`, headers: { authorization: carol.header } });
  assert.equal(r.statusCode, 405);
  assert.equal(counted(carol), 0);
});

test("ViewLok's button: a ticket's link without the token, what is left today, the file through it", async () => {
  m.set({ DownloadsPerDay: 3 });
  const dave = m.member('dave');
  const t = await m.post('/Downloads/Ticket', dave, { ItemId: a });
  assert.equal(t.status, 200, t.raw);
  assert.match(t.json.Path, /^Downloads\/File\/[\w-]{32}$/);
  assert.ok(!t.json.Path.includes(tokenOf(dave)));
  assert.equal(t.json.Left, 2, 'three a day, this one taken');
  const r = await get(`/${t.json.Path}`);
  assert.equal(r.statusCode, 200);
  assert.ok(r.rawPayload.equals(m.jellyfin.files[a]!.bytes));
  assert.equal(m.jellyfin.calls('download').at(-1)!.authorization, dave.header, "Jellyfin asked with the member's header");
  const resumed = await get(`/${t.json.Path}`, { range: 'bytes=5-9' });
  assert.equal(resumed.statusCode, 206, 'the link works again for a resumed download');
  assert.equal(counted(dave), 1);
  assert.equal((await m.post('/Downloads/Ticket', dave, { ItemId: a })).json.Left, 2, 'the same file again takes nothing');
  assert.equal((await get('/Downloads/File/unknown-ticket')).statusCode, 404);
  const ticket = t.json.Path.split('/').pop();
  assert.ok(!m.logs.some((l) => l.includes(ticket)), 'never the ticket in the log');
  assert.ok(m.logs.some((l) => l.includes('/Downloads/File/***')), 'masked');
  m.set({ DownloadsPerDay: 10 });
});

test('a ticket is refused without the right or past the number, and its link stops when the right is taken back', async () => {
  assert.equal((await m.post('/Downloads/Ticket', bob, { ItemId: a })).status, 403);
  assert.equal((await m.post('/Downloads/Ticket', alice, {})).status, 400);
  m.set({ DownloadsPerDay: 1 });
  const erin = m.member('erin');
  const t = await m.post('/Downloads/Ticket', erin, { ItemId: b });
  assert.equal(t.json.Left, 0);
  assert.equal((await get(`/${t.json.Path}`)).statusCode, 200);
  assert.equal((await m.post('/Downloads/Ticket', erin, { ItemId: c })).status, 429);
  m.set({ DownloadsPerDay: 10 });
  const later = await m.post('/Downloads/Ticket', erin, { ItemId: c });
  erin.user.Policy.EnableContentDownloading = false;
  m.app.memberApi.callers.clear();
  assert.equal((await get(`/${later.json.Path}`)).statusCode, 403);
});

test("the speed: a member's downloads share it, an administrator's go as fast as they come", async () => {
  let clock = 0;
  const limiter = new SpeedLimiter(() => clock);
  assert.equal(limiter.reserve('alice', 500_000, 1_000_000), 0, 'the first piece at once');
  assert.equal(limiter.reserve('alice', 500_000, 1_000_000), 500, 'the next one after the first one’s half second');
  assert.equal(limiter.reserve('bob', 500_000, 1_000_000), 0, 'another member has a line of their own');
  clock = 2000;
  assert.equal(limiter.reserve('alice', 1, 1_000_000), 0, 'idle meanwhile: no debt');

  // For real: 300 kB at 1 MB/s take about 0.3 s, less the first piece.
  m.set({ DownloadSpeedMBps: 1 });
  const started = performance.now();
  const r = await viaJellyfin(a, alice);
  const slow = performance.now() - started;
  assert.equal(r.statusCode, 200);
  assert.ok(r.rawPayload.equals(m.jellyfin.files[a]!.bytes));
  assert.ok(slow >= 150, `held back (${Math.round(slow)} ms)`);
  const fast = performance.now();
  assert.equal((await viaJellyfin(a, admin)).statusCode, 200);
  assert.ok(performance.now() - fast < slow / 2, 'an administrator is not held back');
  m.set({ DownloadSpeedMBps: 10 });

  // The transform alone, 0 a second: passed on as it comes.
  const t = throttled(limiter, 'x', () => 0);
  const out: Buffer[] = [];
  t.on('data', (b: Buffer) => out.push(b));
  t.end(Buffer.from('abc'));
  await new Promise((resolve) => t.on('end', resolve));
  assert.equal(Buffer.concat(out).toString(), 'abc');
});

await run(() => m.close());
