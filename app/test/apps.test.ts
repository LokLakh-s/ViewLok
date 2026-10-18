// The apps to install (lib/apps.ts, the page "Applis"): the visitor's system from what the browser says, the order shown,
// and the files this server says are published; the Android app's own update (lib/androidUpdate.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desktopApp, desktopOrder, parseApps, systemOf, updateFrom } from '@/lib/apps';

test('the visitor\'s system, from the browser\'s user agent', () => {
  assert.equal(systemOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36'), 'windows');
  assert.equal(systemOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'), 'mac');
  assert.equal(systemOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 5), 'ios', 'an iPad says Macintosh, with a touch screen');
  assert.equal(systemOf('Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0'), 'linux');
  assert.equal(systemOf('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36'), 'android', 'Android before Linux');
  assert.equal(systemOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'), 'ios');
  assert.equal(systemOf('curl/8.9'), null);
});

test('the desktop systems: the visitor\'s first, else Windows, macOS, Linux', () => {
  assert.deepEqual(desktopOrder('linux'), ['linux', 'windows', 'mac']);
  assert.deepEqual(desktopOrder('mac'), ['mac', 'windows', 'linux']);
  assert.deepEqual(desktopOrder('android'), ['windows', 'mac', 'linux'], 'a phone: no desktop one first');
  assert.deepEqual(desktopOrder(null), ['windows', 'mac', 'linux']);
});

test('GET /apps: each file with its version, anything else left out', () => {
  const Url = 'https://github.com/someone/app/releases/download/v1/app-1.0.0.apk';
  assert.deepEqual(parseApps({ Windows: null, Mac: { Version: '1.0.0', Url: 'http://x' }, Linux: { Version: 'latest', Url }, Android: { Version: '1.0.0', Url } }), { android: { version: '1.0.0', url: Url } });
  for (const none of [null, {}, 'x', { Windows: 'x' }]) assert.deepEqual(parseApps(none), {});
});

test('the Android app\'s update: the file published, when it is newer', () => {
  const url = 'https://example/app.apk';
  assert.deepEqual(updateFrom({ version: '1.1.0', url }, '1.0.9'), { version: '1.1.0', url });
  assert.equal(updateFrom({ version: '1.1.0', url }, '1.1.0'), null);
  assert.equal(updateFrom({ version: null, url }, '1.1.0'), null);
  assert.equal(updateFrom(null, '1.1.0'), null);
});

test('the desktop app the page runs in, from its bridge (desktop/preload.js)', () => {
  assert.equal(desktopApp(), null);
  (globalThis as { lokviewDesktop?: unknown }).lokviewDesktop = { platform: 'win32', version: '0.1.0' };
  assert.deepEqual(desktopApp(), { platform: 'win32', version: '0.1.0' });
  delete (globalThis as { lokviewDesktop?: unknown }).lokviewDesktop;
});
