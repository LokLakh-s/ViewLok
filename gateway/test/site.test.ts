// The web app served by the gateway (WEB_DIR, site.ts): its files, its page for every other path, the API under its
// prefix alone.
//
// Run with: npm test

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { contentSecurityPolicy, siteRewrite } from '../src/site.js';
import { assert, run, test } from './helpers/harness.js';
import { makeApp, startWorld } from './helpers/setup.js';

const world = await startWorld();
const dir = mkdtempSync(join(tmpdir(), 'site-'));
const PAGE = '<!doctype html><title>The app</title>';
const CODE = 'console.log("the app");'.repeat(50);
const BUNDLE = '/_expo/static/js/web/entry-0123abcd.js';
/** As Expo names a package's picture: a long path, a character to escape. */
const PICTURE = `/assets/node_modules/${'deep/'.repeat(30)}@a/icon é.0123abcd.png`;
const put = (url: string, bytes: string | Buffer) => {
  mkdirSync(dirname(join(dir, url)), { recursive: true });
  writeFileSync(join(dir, url), bytes);
};
put('/index.html', PAGE);
put('/nouveautes.json', '[]');
put(BUNDLE, CODE);
put(`${BUNDLE}.gz`, gzipSync(CODE));
put(PICTURE, 'png');
const outside = `${dir}-secret.txt`;
writeFileSync(outside, 'not the site');

const t = makeApp(world, { WEB_DIR: dir, JELLYFIN_PUBLIC_URL: 'https://jellyfin.example/base' });
const get = (url: string, headers: Record<string, string> = {}) => t.app.inject({ method: 'GET', url, headers });

test('every path of the app gets its page, checked at each visit', async () => {
  for (const url of ['/', '/index.html', '/item/abc?tab=1', '/settings/password', '/Catalog/Discover', '/server', '/health/x', '/lokview-api', '/%']) {
    const res = await get(url);
    if (url === '/%') {
      assert.ok(res.statusCode >= 400 && res.statusCode < 500, 'an unreadable path is refused');
      continue;
    }
    assert.equal(res.statusCode, 200, url);
    assert.equal(res.body, PAGE, url);
    assert.match(String(res.headers['content-type']), /^text\/html/);
    assert.equal(res.headers['cache-control'], 'no-cache');
    assert.match(String(res.headers['content-security-policy']), /connect-src 'self' https:\/\/jellyfin\.example wss:\/\/jellyfin\.example;/);
  }
  const etag = String((await get('/')).headers.etag);
  const again = await get('/item/other', { 'if-none-match': `"x", W/${etag}` });
  assert.deepEqual([again.statusCode, again.body], [304, '']);
});

test('the built files: kept for good, compressed for who takes it, never the page in place of a missing one', async () => {
  const plain = await get(BUNDLE);
  assert.equal(plain.body, CODE);
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(Number(plain.headers['content-length']), CODE.length);
  const small = await get(BUNDLE, { 'accept-encoding': 'br, gzip;q=0.8' });
  assert.equal(small.headers['content-encoding'], 'gzip');
  assert.equal(small.headers.vary, 'accept-encoding');
  assert.equal(gunzipSync(small.rawPayload).toString(), CODE);
  assert.equal((await get(BUNDLE, { 'accept-encoding': 'gzip;q=0, br' })).headers['content-encoding'], undefined, 'gzip refused');
  assert.equal((await get(encodeURI(PICTURE))).body, 'png');
  assert.equal((await get('/_expo/static/js/web/entry-former.js')).statusCode, 404);
  assert.equal((await get('/assets/none.png')).statusCode, 404);
  const head = await t.app.inject({ method: 'HEAD', url: BUNDLE });
  assert.deepEqual([head.statusCode, head.body], [200, '']);
});

test('nothing outside the folder', async () => {
  const name = outside.split('/').pop()!;
  for (const url of [`/../${name}`, `/%2e%2e/${name}`, `/..%2f${name}`, `/_expo/..%2f..%2f${name}`]) {
    assert.ok(!(await get(url)).body.includes('not the site'), url);
  }
});

test('the API is under its prefix alone; the probe stays at the root; the files served are not logged', async () => {
  const server = JSON.parse((await get('/lokview-api/server')).body) as { JellyfinUrl: string };
  assert.equal(server.JellyfinUrl, 'https://jellyfin.example/base');
  assert.equal((await get('/lokview-api/Watchlist')).statusCode, 401, 'the API\'s own answer: no session');
  assert.deepEqual(JSON.parse((await get('/health')).body), { ok: true });
  assert.equal((await t.app.inject({ method: 'POST', url: '/Requests', payload: {} })).statusCode, 404);
  const lines = t.logs.filter((l) => l.includes('"msg":"request"'));
  assert.ok(lines.some((l) => l.includes('"url":"/server"')), 'the API\'s, as without the site');
  const site = lines.filter((l) => l.includes('/_site/')).map((l) => (JSON.parse(l) as { status: number }).status);
  assert.ok(site.length > 0 && site.every((s) => s >= 400), 'only what was missing');
});

test('Jellyfin\'s address not known: calls, pictures and videos from any, never a script', () => {
  const csp = contentSecurityPolicy('');
  assert.match(csp, /connect-src 'self' http: https: ws: wss:;/);
  assert.match(csp, /img-src 'self' data: blob: http: https:;/);
  assert.match(csp, /media-src 'self' blob: http: https:;/);
  assert.match(csp, /script-src 'self';/);
  assert.match(contentSecurityPolicy('http://192.168.1.10:8096'), /connect-src 'self' http:\/\/192\.168\.1\.10:8096 ws:\/\/192\.168\.1\.10:8096;/);
});

test('a path rewritten', () => {
  assert.equal(siteRewrite('/lokview-api/Catalog/Sagas?x=1'), '/Catalog/Sagas?x=1');
  assert.equal(siteRewrite('/lokview-apis'), '/_site/lokview-apis');
  assert.equal(siteRewrite('http://elsewhere/lokview-api/Logs'), '/_site/');
});

test('without WEB_DIR, no site; a folder without the app stops the gateway', async () => {
  const bare = makeApp(world);
  assert.equal((await bare.app.inject({ method: 'GET', url: '/' })).statusCode, 404);
  assert.equal((await bare.app.inject({ method: 'GET', url: '/server' })).statusCode, 200);
  await bare.close();
  const empty = mkdtempSync(join(tmpdir(), 'site-'));
  assert.throws(() => makeApp(world, { WEB_DIR: empty }), /no index\.html/);
  rmSync(empty, { recursive: true });
});

await run(async () => {
  await t.close();
  rmSync(dir, { recursive: true });
  rmSync(outside);
  await world.close();
});
