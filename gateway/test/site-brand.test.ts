// The site's own brand (src/brand/site.ts, site-routes.ts; docs/VERSION-PUBLIQUE.md, decision 22): each picture's type,
// size and dimensions read from its header, what each kind must be, kept in its folder across a restart; the name and
// the colour; the name in the server's texts and e-mails; the routes, read by anyone, changed by an administrator. A
// server whose brand is fixed (ViewLok's): test/private/brand.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brand } from '../src/brand/index.js';
import { mailBannerPath, pictureSize, pictureType, refusal, siteName, SiteBrand, useSiteBrand } from '../src/brand/site.js';
import { noticeEmail, sender, subjectPrefix } from '../src/notify/email.js';
import { stringsFor } from '../src/notify/strings.js';
import { startMembers } from './helpers/members.js';

/** A PNG's signature and IHDR: all the header says. */
function png(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'latin1');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, Buffer.alloc(64)]);
}

/** A JPEG's start, an APP0 segment, then its frame (SOF2, progressive). */
function jpeg(width: number, height: number): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, ...Buffer.from('JFIF\0', 'latin1'), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const sof = Buffer.alloc(19);
  sof.set([0xff, 0xc2, 0x00, 0x11, 0x08]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(32)]);
}

/** A WebP of each of its three headers. */
function webp(kind: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number): Buffer {
  const b = Buffer.alloc(64);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(56, 4);
  b.write('WEBP', 8, 'latin1');
  b.write(kind, 12, 'latin1');
  if (kind === 'VP8X') {
    b.writeUIntLE(width - 1, 24, 3);
    b.writeUIntLE(height - 1, 27, 3);
  } else if (kind === 'VP8L') {
    b[20] = 0x2f;
    b.writeUInt32LE(((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14), 21);
  } else {
    b.set([0x9d, 0x01, 0x2a], 23);
    b.writeUInt16LE(width, 26);
    b.writeUInt16LE(height, 28);
  }
  return b;
}

test('a picture\'s type and size, from its header; real files too', () => {
  assert.deepEqual(pictureSize(png(512, 300), 'image/png'), { width: 512, height: 300 });
  assert.deepEqual(pictureSize(jpeg(1200, 493), 'image/jpeg'), { width: 1200, height: 493 });
  for (const kind of ['VP8 ', 'VP8L', 'VP8X'] as const) assert.deepEqual(pictureSize(webp(kind, 640, 360), 'image/webp'), { width: 640, height: 360 }, kind);
  assert.equal(pictureType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null, 'no SVG: it may carry a script');
  assert.equal(pictureType(Buffer.from('GIF89a')), null);
  // The brand's own banner and marks, as the generator made them.
  const banner = readFileSync(new URL('../assets/mail/banner.jpg', import.meta.url));
  assert.deepEqual(pictureSize(banner, pictureType(banner)!), { width: 1200, height: 493 });
  const marks = new URL('../../app/src/brand/viewlok/images/', import.meta.url);
  const mark = readFileSync(new URL(readdirSync(marks).find((f) => f.endsWith('.webp'))!, marks));
  assert.deepEqual(pictureSize(mark, pictureType(mark)!), { width: 300, height: 300 });
});

test('what each picture must be, said in a sentence', () => {
  assert.equal(refusal('Logo', png(512, 512)), null);
  assert.equal(refusal('Logo', webp('VP8X', 1024, 1020)), null, 'square to 2 %');
  assert.match(refusal('Logo', png(256, 256))!, /256 × 256 px: it must be 512 × 512 px at least/);
  assert.match(refusal('Logo', png(800, 512))!, /it must be square/);
  assert.match(refusal('Logo', jpeg(512, 512))!, /must be a PNG or WebP/);
  assert.match(refusal('Logo', Buffer.concat([png(512, 512), Buffer.alloc(1024 * 1024)]))!, /1 MB at most/);
  assert.equal(refusal('Wordmark', png(720, 120)), null);
  assert.match(refusal('Wordmark', png(900, 120))!, /1 to 6 times as wide/);
  assert.match(refusal('Favicon', webp('VP8L', 64, 64))!, /must be a PNG/);
  assert.equal(refusal('Favicon', png(64, 64)), null);
  assert.equal(refusal('MailBanner', jpeg(1200, 493)), null);
  assert.equal(refusal('MailBanner', png(2400, 986)), null);
  assert.match(refusal('MailBanner', jpeg(1200, 800))!, /1200 × 493/);
  assert.match(refusal('MailBanner', webp('VP8 ', 1200, 493))!, /JPEG or PNG/);
  assert.equal(refusal('SignInBackground', jpeg(1920, 1080)), null);
  assert.match(refusal('SignInBackground', jpeg(1080, 1920))!, /wider than it is high/);
  assert.match(refusal('SignInBackground', webp('VP8X', 1024, 576))!, /1280 × 720 px at least/);
});

test('the name and the colour: checked, the brand\'s back when emptied', () => {
  const site = new SiteBrand({ dir: null, editable: true });
  assert.equal(site.name(), brand.name);
  assert.equal(site.setText({ name: '  Ciné   Dupont ', accent: '#FF4D6D' }), null);
  assert.deepEqual(site.view(), { Editable: true, Name: 'Ciné Dupont', Accent: '#ff4d6d', Pictures: {} });
  assert.match(site.setText({ name: 'x'.repeat(25) })!, /24 characters/);
  assert.match(site.setText({ name: '<b>Ciné</b>' })!, /< or >/);
  assert.match(site.setText({ accent: 'red' })!, /#rrggbb/);
  assert.equal(site.setText({ accent: undefined, name: undefined }), null, 'nothing said, nothing changed');
  assert.equal(site.name(), 'Ciné Dupont');
  assert.equal(site.setText({ name: '', accent: null }), null);
  assert.deepEqual(site.view(), { Editable: true, Name: null, Accent: null, Pictures: {} });
});

test('the pictures, kept in their folder across a restart; one replaced by another type, the old file goes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'site-brand-'));
  try {
    const site = new SiteBrand({ dir, editable: true });
    assert.equal(site.setPicture('Logo', png(512, 512)), null);
    assert.equal(site.setText({ name: 'Ciné Dupont' }), null);
    const version = site.view().Pictures.Logo!.Version;
    assert.match(version, /^[0-9a-f]{12}$/);
    assert.deepEqual(site.view().Pictures.Logo, { Version: version, Width: 512, Height: 512 });
    const again = new SiteBrand({ dir, editable: true });
    assert.deepEqual(again.view(), site.view());
    assert.deepEqual(again.picture('Logo')?.bytes, png(512, 512));
    assert.equal(again.setPicture('Logo', webp('VP8X', 600, 600)), null);
    assert.notEqual(again.view().Pictures.Logo!.Version, version);
    assert.deepEqual(readdirSync(dir).sort(), ['Logo.webp', 'brand.json']);
    assert.equal(again.removePicture('Logo'), null);
    assert.equal(again.picture('Logo'), null);
    assert.deepEqual(readdirSync(dir), ['brand.json']);
    assert.match(again.setPicture('Logo', png(10, 10))!, /512/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a fixed brand: nothing to see, nothing changed', () => {
  const site = new SiteBrand({ dir: null, editable: false });
  assert.deepEqual(site.view(), { Editable: false, Name: null, Accent: null, Pictures: {} });
  assert.match(site.setText({ name: 'Ciné Dupont' })!, /fixed/);
  assert.match(site.setPicture('Logo', png(512, 512))!, /fixed/);
  assert.equal(site.name(), brand.name);
});

test('the site\'s name in the server\'s texts and e-mails, its banner on top of them', () => {
  const site = new SiteBrand({ dir: null, editable: true });
  useSiteBrand(site);
  try {
    assert.equal(site.setText({ name: 'Ciné Dupont' }), null);
    assert.equal(siteName(), 'Ciné Dupont');
    assert.ok(stringsFor('fr')('notif_test_subject').includes('Ciné Dupont'));
    assert.equal(subjectPrefix(), '[Ciné Dupont] ');
    assert.deepEqual(sender('Someone <a@films.example>'), { name: 'Ciné Dupont', address: 'a@films.example' });
    const before = noticeEmail('s', 'b', null, null, stringsFor('fr'), 'fr', 'https://films.example').html;
    assert.ok(before.includes('/lokview-api/Mail/banner.jpg') && before.includes('alt="Cin&#233; Dupont"'));
    assert.equal(site.setPicture('MailBanner', jpeg(1200, 493)), null);
    const banner = site.view().Pictures.MailBanner!.Version;
    assert.equal(mailBannerPath(), `/Brand/Picture/MailBanner?v=${banner}`);
    assert.ok(noticeEmail('s', 'b', null, null, stringsFor('fr'), 'fr', 'https://films.example').html.includes(`/lokview-api/Brand/Picture/MailBanner?v=${banner}`));
  } finally {
    useSiteBrand(null);
  }
  assert.equal(siteName(), brand.name);
  assert.equal(mailBannerPath(), null);
});

test('the routes: read by anyone, changed by an administrator alone', { skip: !brand.siteBrand && 'this server\'s brand is fixed (test/private/brand.test.ts)' }, async () => {
  const m = await startMembers();
  try {
    const admin = m.member('admin', { IsAdministrator: true });
    const member = m.member('alice');
    assert.deepEqual((await m.get('/Brand', null)).json, { Editable: true, Pictures: {} });
    assert.equal((await m.post('/Brand', member, { Name: 'Ciné Dupont' })).status, 403);
    assert.equal((await m.post('/Brand', null, { Name: 'Ciné Dupont' })).status, 401);
    const named = await m.post('/Brand', admin, { Name: 'Ciné Dupont', Accent: '#ff4d6d' });
    assert.deepEqual(named.json, { Editable: true, Name: 'Ciné Dupont', Accent: '#ff4d6d', Pictures: {} });
    assert.equal((await m.post('/Brand', admin, { Name: 7 })).status, 400);
    assert.equal((await m.get('/server', null)).json.Name, 'Ciné Dupont', 'the apps read it too');

    const data = png(512, 512).toString('base64');
    assert.equal((await m.post('/Brand/Picture/Logo', member, { Data: data })).status, 403);
    const tooSmall = await m.post('/Brand/Picture/Logo', admin, { Data: png(64, 64).toString('base64') });
    assert.equal(tooSmall.status, 400);
    assert.match(tooSmall.json, /512 × 512/);
    assert.equal((await m.post('/Brand/Picture/Nothing', admin, { Data: data })).status, 404);
    const set = await m.post('/Brand/Picture/Logo', admin, { Data: data });
    assert.equal(set.status, 200);
    const v = set.json.Pictures.Logo.Version as string;
    assert.deepEqual(set.json.Pictures.Logo, { Version: v, Width: 512, Height: 512 });
    const res = await m.app.inject({ method: 'GET', url: `/Brand/Picture/Logo?v=${v}` });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['content-type'], 'image/png');
    assert.match(String(res.headers['cache-control']), /immutable/);
    assert.match(String((await m.app.inject({ method: 'GET', url: '/Brand/Picture/Logo' })).headers['cache-control']), /no-cache/);
    assert.deepEqual(res.rawPayload, png(512, 512));
    assert.equal((await m.get('/Brand/Picture/Favicon', null)).status, 404);

    assert.equal((await m.post('/Brand/Picture/Logo/Remove', admin)).json.Pictures.Logo, undefined);
    assert.equal((await m.get('/Brand/Picture/Logo', null)).status, 404);
    assert.ok(m.logs.some((l) => /picture removed/.test(l)), 'who changed it is logged');
  } finally {
    await m.close();
  }
});
