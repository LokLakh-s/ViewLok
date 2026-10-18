import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAuthorizationHeader, type DeviceInfo } from '@/lib/jellyfin/header';
import { browserDeviceName, getDeviceId } from '@/lib/device';
import { memoryStore } from '@/lib/storage';

const device: DeviceInfo = { client: 'ViewLok', device: 'Firefox (Linux)', deviceId: 'abc_DEF-123', version: '0.1.0' };

/** Reads the header as Jellyfin does: key="value" pairs, values URL-decoded (WebUtility.UrlDecode). */
function parse(header: string): Record<string, string> {
  const m = /^MediaBrowser (.*)$/.exec(header);
  assert.ok(m, 'MediaBrowser scheme');
  const out: Record<string, string> = {};
  for (const [, k, v] of m[1]!.matchAll(/(\w+)="([^"]*)"/g)) out[k!] = decodeURIComponent(v!.replace(/\+/g, ' '));
  return out;
}

test('buildAuthorizationHeader: the four device fields, no token before sign-in (gateway call)', () => {
  const h = buildAuthorizationHeader(device);
  assert.deepEqual(parse(h), { Client: 'ViewLok', Device: 'Firefox (Linux)', DeviceId: 'abc_DEF-123', Version: '0.1.0' });
  assert.ok(!h.includes('Token='));
});

test('buildAuthorizationHeader: the token once signed in', () => {
  assert.equal(parse(buildAuthorizationHeader(device, 'tok123')).Token, 'tok123');
  assert.ok(!buildAuthorizationHeader(device, null).includes('Token='));
});

test('buildAuthorizationHeader: quotes and commas cannot break the header', () => {
  const tricky = { ...device, device: 'TV "salon", étage' };
  const h = buildAuthorizationHeader(tricky, 't');
  assert.equal(h.match(/"/g)?.length, 10, 'only the five values are quoted');
  assert.equal(parse(h).Device, 'TV "salon", étage');
});

const UA = {
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
  chromeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
  edgeWindows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0',
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
  firefoxIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/140.0 Mobile/15E148 Safari/605.1.15',
};

test('browserDeviceName: browser and system from the user agent', () => {
  assert.equal(browserDeviceName(UA.firefoxLinux, 'Navigateur'), 'Firefox (Linux)');
  assert.equal(browserDeviceName(UA.chromeWindows, 'Navigateur'), 'Chrome (Windows)');
  assert.equal(browserDeviceName(UA.edgeWindows, 'Navigateur'), 'Edge (Windows)');
  assert.equal(browserDeviceName(UA.safariIphone, 'Navigateur'), 'Safari (iOS)');
  assert.equal(browserDeviceName(UA.safariMac, 'Navigateur'), 'Safari (macOS)');
  assert.equal(browserDeviceName(UA.chromeAndroid, 'Navigateur'), 'Chrome (Android)');
  assert.equal(browserDeviceName(UA.samsung, 'Navigateur'), 'Samsung Internet (Android)');
  assert.equal(browserDeviceName(UA.firefoxIos, 'Navigateur'), 'Firefox (iOS)');
  assert.equal(browserDeviceName('SomeBot/1.0', 'Navigateur'), 'Navigateur');
  assert.equal(browserDeviceName('', 'Browser'), 'Browser');
});

test('getDeviceId: created once, then kept', () => {
  const store = memoryStore();
  const id = getDeviceId(store);
  assert.match(id, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(getDeviceId(store), id);
  assert.equal(store.dump()['lokview.deviceId'], id);
  // A damaged value is replaced.
  const damaged = memoryStore({ 'lokview.deviceId': 'x"y' });
  assert.notEqual(getDeviceId(damaged), 'x"y');
});
