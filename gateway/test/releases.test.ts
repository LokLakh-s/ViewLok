// The apps to install, from the project's releases on GitHub (GET /apps, releases.ts).
//
// Run with: npm test

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appsOf, Releases } from '../src/releases.js';
import { siteVersion } from '../src/site.js';
import { assert, run, test } from './helpers/harness.js';
import { makeApp, startWorld } from './helpers/setup.js';

const REPOSITORY = 'someone/app';
const url = (tag: string, name: string) => `https://github.com/${REPOSITORY}/releases/download/${tag}/${name}`;
const release = (tag: string, names: string[], more: object = {}) => ({ tag_name: tag, draft: false, prerelease: false, assets: names.map((name) => ({ name, browser_download_url: url(tag, name) })), ...more });
const RELEASES = [
  release('v1.3.0', ['app-9.9.9.apk', 'app-setup-9.9.9.exe'], { prerelease: true }),
  release('v1.2.0', ['latest.yml', 'app-setup-1.0.1.exe', 'app-setup-1.0.1.exe.blockmap', 'app-mac-1.0.1.dmg', 'app-1.0.1.AppImage', 'app-1.2.0.apk']),
  release('v1.1.0', ['app-setup-1.0.0.exe', 'app-1.1.0.apk']),
];

test('each app\'s newest file, its version from its name; a trial release left out', () => {
  assert.deepEqual(appsOf(RELEASES, REPOSITORY, null), {
    Windows: { Version: '1.0.1', Url: url('v1.2.0', 'app-setup-1.0.1.exe') },
    Mac: { Version: '1.0.1', Url: url('v1.2.0', 'app-mac-1.0.1.dmg') },
    Linux: { Version: '1.0.1', Url: url('v1.2.0', 'app-1.0.1.AppImage') },
    Android: { Version: '1.2.0', Url: url('v1.2.0', 'app-1.2.0.apk') },
  });
});

test('Android\'s: never newer than the site of this server', () => {
  assert.equal(appsOf(RELEASES, REPOSITORY, '1.1.5').Android?.Version, '1.1.0');
  assert.equal(appsOf(RELEASES, REPOSITORY, '1.2.0').Android?.Version, '1.2.0');
  assert.equal(appsOf(RELEASES, REPOSITORY, '1.0.0').Android, null);
  assert.equal(appsOf(RELEASES, REPOSITORY, '1.0.0').Windows?.Version, '1.0.1', 'the desktop app shows the site, whichever it is');
});

test('a file from elsewhere, an answer that is none: nothing', () => {
  const none = { Windows: null, Mac: null, Linux: null, Android: null };
  for (const said of [null, {}, { message: 'Not Found' }, [null, 3, {}], [{ assets: [null] }].slice(1), [{ assets: [{ name: 'app-1.0.0.apk', browser_download_url: 'https://elsewhere.example/app-1.0.0.apk' }, { name: 'app.apk', browser_download_url: url('v1', 'app.apk') }] }]]) {
    assert.deepEqual(appsOf(said, REPOSITORY, null), none);
  }
});

test('asked once an hour, by the server alone; out of reach, what it said stands and it is asked again later', async () => {
  let now = Date.parse('2026-12-16T10:00:00Z');
  let up = true;
  const asked: string[] = [];
  const fetchFn = (async (to: string) => {
    asked.push(to);
    return up ? new Response(JSON.stringify(RELEASES)) : new Response('', { status: 403 });
  }) as typeof fetch;
  const releases = new Releases({ repository: REPOSITORY, userAgent: 'x', site: null, fetchFn, now: () => new Date(now), log: { warn() {} } });
  const [first, again] = await Promise.all([releases.get(), releases.get()]);
  assert.equal(first.Windows?.Version, '1.0.1');
  assert.deepEqual(again, first);
  assert.deepEqual(asked, [`https://api.github.com/repos/${REPOSITORY}/releases?per_page=20`]);
  up = false;
  now += 3600_000;
  assert.deepEqual(await releases.get(), first);
  await releases.get();
  assert.equal(asked.length, 2, 'not at each call');
  now += 10 * 60_000;
  await releases.get();
  assert.equal(asked.length, 3);
  const nowhere = new Releases({ repository: null, userAgent: 'x', site: null, fetchFn, now: () => new Date(now), log: { warn() {} } });
  assert.equal((await nowhere.get()).Windows, null);
  assert.equal(asked.length, 3, 'no repository: nothing asked');
});

test('the site\'s version, as its file says it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'site-version-'));
  assert.equal(siteVersion(dir), null);
  writeFileSync(join(dir, 'version.txt'), '1.2.0\n');
  assert.equal(siteVersion(dir), '1.2.0');
  writeFileSync(join(dir, 'version.txt'), '<!doctype html>');
  assert.equal(siteVersion(dir), null);
  rmSync(dir, { recursive: true });
});

test('GET /apps: for anyone', async () => {
  const t = makeApp(world, {}, { fetchReleases: (async () => new Response('[]')) as typeof fetch });
  const res = await t.app.inject({ method: 'GET', url: '/apps' });
  assert.deepEqual([res.statusCode, JSON.parse(res.body)], [200, { Windows: null, Mac: null, Linux: null, Android: null }]);
  await t.close();
});

const world = await startWorld();
await run(() => world.close());
