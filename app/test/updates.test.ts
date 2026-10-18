// "Rechercher les mises à jour" (lib/updates.ts, asked 18/10/2026): what is looked at on each device (the site in a
// browser and in the desktop app, the desktop app itself, the Android app), and what each answer becomes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mustReinstall } from '@/lib/apps';
import { lookForUpdates, type UpdateSources } from '@/lib/updates';

const base: UpdateSources = {
  platform: 'web',
  appVersion: '0.40.0',
  siteVersion: async () => '0.40.0',
  desktop: null,
  checkDesktop: async () => undefined,
  android: async () => null,
};

test('a browser: the site online against this page, newer or not; no answer said so', async () => {
  assert.deepEqual(await lookForUpdates(base), [{ kind: 'web', state: 'current', version: '0.40.0' }]);
  assert.deepEqual(await lookForUpdates({ ...base, siteVersion: async () => '0.41.0' }), [{ kind: 'web', state: 'new', version: '0.41.0' }]);
  assert.deepEqual(await lookForUpdates({ ...base, siteVersion: async () => '0.39.9' }), [{ kind: 'web', state: 'current', version: '0.40.0' }], 'an older site (a cache): up to date');
  assert.deepEqual(await lookForUpdates({ ...base, siteVersion: async () => null }), [{ kind: 'web', state: 'unknown' }]);
});

test('the desktop app: the site it shows, then the app asked; an app too old to be asked said so with its version', async () => {
  const desktop = { ...base, desktop: { version: '0.33.0' } };
  assert.deepEqual(await lookForUpdates(desktop), [{ kind: 'web', state: 'current', version: '0.40.0' }, { kind: 'desktop', state: 'old', version: '0.33.0' }]);
  const asked = (answer: Awaited<ReturnType<UpdateSources['checkDesktop']>>) => lookForUpdates({ ...desktop, checkDesktop: async () => answer });
  assert.deepEqual((await asked({ state: 'downloading', version: '0.41.0', manual: false }))[1], { kind: 'desktop', state: 'downloading', version: '0.41.0', manual: false });
  assert.deepEqual((await asked({ state: 'ready', version: '0.41.0', manual: true }))[1], { kind: 'desktop', state: 'ready', version: '0.41.0', manual: true }, 'a Mac: published');
  assert.deepEqual((await asked(null))[1], { kind: 'desktop', state: 'unavailable', version: '0.33.0', manual: false }, 'it could not look');
});

test('the Android app: the one published against this one, where to get it; the site is not asked', async () => {
  const url = 'https://example/app.apk';
  let siteAsked = false;
  const android = { ...base, platform: 'android', siteVersion: async () => { siteAsked = true; return '9.9.9'; } };
  assert.deepEqual(await lookForUpdates({ ...android, android: async () => ({ version: '0.41.0', url }) }), [{ kind: 'android', state: 'new', version: '0.41.0', url }]);
  assert.deepEqual(await lookForUpdates({ ...android, android: async () => ({ version: '0.40.0', url }) }), [{ kind: 'android', state: 'current', version: '0.40.0' }]);
  assert.deepEqual(await lookForUpdates(android), [{ kind: 'android', state: 'unknown' }]);
  assert.deepEqual(await lookForUpdates({ ...android, android: async () => ({ version: null, url }) }), [{ kind: 'android', state: 'unknown' }]);
  assert.equal(siteAsked, false);
});

test('only Windows\' 0.88.0 must be installed again by hand (its update screen answers nothing there)', () => {
  assert.equal(mustReinstall({ platform: 'win32', version: '0.88.0' }), true);
  assert.equal(mustReinstall({ platform: 'win32', version: '0.87.0' }), false, 'it installs its updates on quitting');
  assert.equal(mustReinstall({ platform: 'win32', version: '0.95.2' }), false);
  assert.equal(mustReinstall({ platform: 'linux', version: '0.88.0' }), false);
  assert.equal(mustReinstall(null), false, 'a browser');
});
