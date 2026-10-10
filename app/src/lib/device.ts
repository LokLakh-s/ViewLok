// This device as Jellyfin knows it: a readable name ("Firefox (Linux)", shown in its
// dashboard) and a stable random id. Jellyfin ties a session to the id: it must survive
// reloads and sign-outs, so it lives in the persistent store.

import { APP_VERSION, CLIENT_NAME } from './config';
import { randomToken } from './random';
import type { DeviceInfo } from './jellyfin/header';
import { deviceName } from './deviceName';

export { browserDeviceName } from './browserName';
import { persistentStore, type KeyValueStore } from './storage';

const DEVICE_ID_KEY = 'lokview.deviceId';

/** The device's id, created once (32 random bytes, base64url) and then kept. */
export function getDeviceId(store: KeyValueStore = persistentStore): string {
  const existing = store.get(DEVICE_ID_KEY);
  if (existing && /^[\w-]{16,128}$/.test(existing)) return existing;
  const id = randomToken(32);
  store.set(DEVICE_ID_KEY, id);
  return id;
}

/** A test build's device id, handed with its session (testSession.ts): Jellyfin opened the session for it. */
export function setDeviceId(id: string, store: KeyValueStore = persistentStore): void {
  if (/^[\w-]{16,128}$/.test(id)) store.set(DEVICE_ID_KEY, id);
  cached = null;
}

let cached: DeviceInfo | null = null;

/** What goes into Jellyfin's Authorization header for this browser (or the native app: deviceName.native.ts). */
export function deviceInfo(): DeviceInfo {
  cached ??= {
    client: CLIENT_NAME,
    device: deviceName(),
    deviceId: getDeviceId(),
    version: APP_VERSION,
  };
  return cached;
}
