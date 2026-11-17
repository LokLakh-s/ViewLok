// The intros before a film or a first episode (src/intros/): a video's type by its first bytes, the ranges asked of
// its file, the list kept in its folder across a restart; the routes, the videos sent and changed by an administrator
// alone, read by anyone, and what the apps are told before a playback.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { byteRange, INTRO_MAX_BYTES, INTRO_MAX_COUNT, introName, IntroStore, sniffIntro } from '../src/intros/store.js';
import { startMembers, type Member, type Members } from './helpers/members.js';

/** An MP4's start: its ftyp box, then what follows. */
const mp4 = (rest = 64) => Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(12), Buffer.alloc(rest, 7)]);
/** A WebM's EBML header with its document type, then what follows. */
const webm = (docType = 'webm') => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84]), Buffer.from(docType, 'latin1'), Buffer.alloc(64, 3)]);

const NOW = () => new Date('2026-12-29T20:00:00.000Z');

test('a video\'s type by its first bytes, its name, the ranges asked of it', () => {
  assert.equal(sniffIntro(mp4()), 'video/mp4');
  assert.equal(sniffIntro(webm()), 'video/webm');
  assert.equal(sniffIntro(webm('matroska')), null, 'an .mkv: not every browser plays it');
  assert.equal(sniffIntro(Buffer.from('GIF89a')), null);
  assert.equal(sniffIntro(Buffer.alloc(0)), null);

  assert.equal(introName('C:\\Videos\\noël.mp4'), 'noël.mp4');
  assert.equal(introName('/home/x/logo\u0007.webm'), 'logo.webm');
  assert.equal(introName(''), 'intro');
  assert.equal(introName('a'.repeat(200)).length, 80);

  assert.equal(byteRange(undefined, 100), null);
  assert.equal(byteRange('bytes=a-b', 100), null);
  assert.deepEqual(byteRange('bytes=0-', 100), { start: 0, end: 99 });
  assert.deepEqual(byteRange('bytes=10-19', 100), { start: 10, end: 19 });
  assert.deepEqual(byteRange('bytes=90-500', 100), { start: 90, end: 99 });
  assert.deepEqual(byteRange('bytes=-30', 100), { start: 70, end: 99 });
  assert.equal(byteRange('bytes=100-', 100), 'unsatisfiable');
  assert.equal(byteRange('bytes=20-10', 100), 'unsatisfiable');
});

test('the store: kept in its folder, in its order, across a restart; refusals', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'intros-'));
  try {
    const store = new IntroStore({ dir, now: NOW });
    const a = await store.add(Readable.from([mp4()]), { name: 'noel.mp4', durationSeconds: 12.34 });
    const b = await store.add(Readable.from([webm()]), { name: 'logo.webm', durationSeconds: Number.NaN });
    assert.ok(typeof a === 'object' && typeof b === 'object');
    assert.deepEqual([a.type, a.durationSeconds, a.enabled, a.addedAt], ['video/mp4', 12.3, true, '2026-12-29T20:00:00.000Z']);
    assert.equal(b.durationSeconds, null);
    assert.equal(await store.add(Readable.from([Buffer.from('not a video at all, just some text')]), { name: 'x.txt' }), 'not_video');
    assert.equal(await store.add(Readable.from([]), { name: 'nothing' }), 'empty');
    assert.equal(await store.add(Readable.from([mp4()]), { declared: INTRO_MAX_BYTES + 1 }), 'too_big', 'refused before reading');
    assert.deepEqual(readdirSync(dir).sort(), [`${a.id}.mp4`, `${b.id}.webm`, 'intros.json'].sort(), 'nothing left of the refused ones');

    store.update(b.id, { move: 'up' });
    store.update(a.id, { enabled: false });
    assert.equal(store.update('0'.repeat(24), { enabled: true }), null);
    const again = new IntroStore({ dir, now: NOW });
    assert.deepEqual(again.all().map((x) => [x.name, x.enabled]), [['logo.webm', true], ['noel.mp4', false]]);
    assert.deepEqual(again.playing().map((x) => x.id), [b.id]);
    assert.equal(again.file(a.id)?.size, mp4().length);

    assert.ok(again.remove(a.id));
    assert.ok(!existsSync(join(dir, `${a.id}.mp4`)), 'its file with it');
    assert.equal(again.remove(a.id), false);
    // A file removed by hand: its line goes at the next start.
    rmSync(join(dir, `${b.id}.webm`));
    assert.deepEqual(new IntroStore({ dir, now: NOW }).all(), []);

    assert.equal(await new IntroStore({ dir: null, now: NOW }).add(Readable.from([mp4()]), {}), 'not_editable');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the store: a video bigger than the limit is dropped while it comes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'intros-'));
  try {
    const store = new IntroStore({ dir, now: NOW });
    const chunk = Buffer.alloc(8 * 1024 * 1024);
    async function* big() {
      yield mp4();
      for (let sent = 0; sent <= INTRO_MAX_BYTES; sent += chunk.length) yield chunk;
    }
    assert.equal(await store.add(Readable.from(big()), { name: 'big.mp4' }), 'too_big');
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A video sent as the admin screen sends it. */
const upload = (m: Members, who: Member | null, bytes: Buffer, o: { type?: string; name?: string; seconds?: string } = {}) => m.app.inject({
  method: 'POST', url: '/Intros', payload: bytes,
  headers: {
    ...(who ? { authorization: who.header } : {}), 'content-type': o.type ?? 'video/mp4',
    ...(o.name ? { 'x-intro-name': encodeURIComponent(o.name) } : {}), ...(o.seconds ? { 'x-intro-duration': o.seconds } : {}),
  },
});

test('the routes: sent, ordered, turned off and removed by an administrator; read by anyone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'intros-'));
  const m = await startMembers({}, { dataDir: dir });
  try {
    const admin = m.member('admin', { IsAdministrator: true });
    const member = m.member('alice');
    const empty = await m.get('/Intros', admin);
    assert.deepEqual(empty.json, { Editable: true, MaxBytes: INTRO_MAX_BYTES, MaxCount: INTRO_MAX_COUNT, Intros: [] });
    assert.equal((await m.get('/Intros', member)).status, 403);
    assert.equal((await upload(m, member, mp4())).statusCode, 403);
    assert.equal((await upload(m, null, mp4())).statusCode, 401);

    const sent = await upload(m, admin, mp4(), { name: 'Noël 2026.mp4', seconds: '9.5' });
    assert.equal(sent.statusCode, 200);
    const first = sent.json().Intros[0];
    assert.deepEqual([first.Name, first.Type, first.Size, first.DurationSeconds, first.Enabled], ['Noël 2026.mp4', 'video/mp4', mp4().length, 9.5, true]);
    const refused = await upload(m, admin, Buffer.from('<html>not a video</html>'), { type: 'video/webm' });
    assert.equal(refused.statusCode, 415);
    assert.equal((await m.post('/Intros', admin, { Data: 'x' })).status, 415, 'JSON is not a video');
    const second = (await upload(m, admin, webm(), { type: 'video/webm', name: 'logo.webm' })).json().Intros[1];

    // What the apps read before a playback: nothing until the switch is on, then the videos that play (a length
    // unknown left out, as every null of this API).
    assert.equal((await m.get('/Settings/LocalIntros', null)).json.Enabled, false);
    m.set({ LocalIntrosEnabled: true, LocalIntrosRandomizeSingle: false });
    const told = (await m.get('/Settings/LocalIntros', null)).json;
    assert.deepEqual(told, {
      Enabled: true, OnMovies: true, OnFirstEpisode: true, NonSkippable: true, RandomizeSingle: false,
      Intros: [{ Id: first.Id, Type: 'video/mp4', DurationSeconds: 9.5 }, { Id: second.Id, Type: 'video/webm' }],
    });

    const moved = await m.post(`/Intros/${second.Id}`, admin, { Move: 'up' });
    assert.deepEqual(moved.json.Intros.map((x: { Id: string }) => x.Id), [second.Id, first.Id]);
    assert.equal((await m.post(`/Intros/${second.Id}`, admin, { Move: 'left' })).status, 400);
    assert.equal((await m.post(`/Intros/${second.Id}`, member, { Enabled: false })).status, 403);
    await m.post(`/Intros/${second.Id}`, admin, { Enabled: false });
    assert.deepEqual((await m.get('/Settings/LocalIntros', null)).json.Intros.map((x: { Id: string }) => x.Id), [first.Id]);

    // The file, whole or by ranges, kept for good.
    const whole = await m.app.inject({ method: 'GET', url: `/Intros/File/${first.Id}` });
    assert.equal(whole.statusCode, 200);
    assert.equal(whole.headers['content-type'], 'video/mp4');
    assert.equal(whole.headers['accept-ranges'], 'bytes');
    assert.match(String(whole.headers['cache-control']), /immutable/);
    assert.deepEqual(whole.rawPayload, mp4());
    const part = await m.app.inject({ method: 'GET', url: `/Intros/File/${first.Id}`, headers: { range: 'bytes=4-11' } });
    assert.equal(part.statusCode, 206);
    assert.equal(part.headers['content-range'], `bytes 4-11/${mp4().length}`);
    assert.equal(part.body, 'ftypisom');
    assert.equal((await m.app.inject({ method: 'GET', url: `/Intros/File/${first.Id}`, headers: { range: 'bytes=9999-' } })).statusCode, 416);
    assert.equal((await m.app.inject({ method: 'GET', url: '/Intros/File/nothing' })).statusCode, 404);

    assert.equal((await m.post(`/Intros/${first.Id}/Remove`, member)).status, 403);
    const left = await m.post(`/Intros/${first.Id}/Remove`, admin);
    assert.deepEqual(left.json.Intros.map((x: { Id: string }) => x.Id), [second.Id]);
    assert.equal((await m.app.inject({ method: 'GET', url: `/Intros/File/${first.Id}` })).statusCode, 404);
    assert.equal((await m.post(`/Intros/${first.Id}/Remove`, admin)).status, 404);
    assert.equal((await m.get('/Settings/LocalIntros', null)).json.Enabled, false, 'on, but no video plays');
    assert.ok(m.logs.some((l) => l.includes('"intro added"')));
  } finally {
    await m.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the routes: at most INTRO_MAX_COUNT videos', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'intros-'));
  const m = await startMembers({}, { dataDir: dir });
  try {
    const admin = m.member('admin', { IsAdministrator: true });
    for (let i = 0; i < INTRO_MAX_COUNT; i++) assert.equal((await upload(m, admin, mp4())).statusCode, 200);
    const full = await upload(m, admin, mp4());
    assert.equal(full.statusCode, 409);
    assert.match(full.body, /remove one first/);
  } finally {
    await m.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
