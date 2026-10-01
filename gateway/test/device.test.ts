// The app's MediaBrowser Authorization header, read as Jellyfin reads it.
//
// Run with: npm test

import { deviceInfo, parseAuthorizationHeader } from '../src/device.js';
import { assert, run, test } from './helpers/harness.js';

test('the standard header gives the four device fields', () => {
  assert.deepEqual(
    deviceInfo('MediaBrowser Client="ViewLok", Device="Living room TV", DeviceId="tv-0001", Version="1.2.0"'),
    { client: 'ViewLok', device: 'Living room TV', deviceId: 'tv-0001', version: '1.2.0' },
  );
});

test('the Emby scheme, any key case, extra fields and loose spacing are accepted', () => {
  assert.deepEqual(
    deviceInfo('emby  client="ViewLok",device="Pixel 8" ,  deviceid="p8", version="1.0", Token="abc"'),
    { client: 'ViewLok', device: 'Pixel 8', deviceId: 'p8', version: '1.0' },
  );
});

test('values are URL-decoded and may contain commas inside quotes', () => {
  const params = parseAuthorizationHeader('MediaBrowser Client="ViewLok", Device="Salon%20%C3%A9t%C3%A9, TV", DeviceId="a+b", Version="1.0"');
  assert.equal(params?.get('device'), 'Salon été, TV');
  assert.equal(params?.get('deviceid'), 'a b');
});

test('a missing, blank or partial device is refused', () => {
  for (const header of [
    undefined,
    '',
    'Bearer abc',
    'MediaBrowser Token="abc"',
    'MediaBrowser Client="ViewLok", Device="TV", DeviceId="tv-1"',
    'MediaBrowser Client="ViewLok", Device="TV", DeviceId=" ", Version="1.0"',
    'MediaBrowser Client="", Device="TV", DeviceId="tv-1", Version="1.0"',
  ]) {
    assert.equal(deviceInfo(header), null, String(header));
  }
});

await run();
