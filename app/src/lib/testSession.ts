// A test build only (config.ts, TEST_BUILD): the session the emulator's test hands the app by a link
// (org.loklakh.viewlok://test-session?token=…&user=…&name=…&server=…&device=…, android-test/), made on a throwaway
// Jellyfin - so that the screens and the player can be tried there without a sign-in at the provider. Every other
// build ignores the link.

import { Linking } from 'react-native';
import type { StoredSession } from './auth/session';
import { TEST_BUILD } from './config';
import { setDeviceId } from './device';

export async function takeTestSession(): Promise<StoredSession | null> {
  if (!TEST_BUILD) return null;
  const url = await Linking.getInitialURL().catch(() => null);
  if (!url || !url.includes('test-session')) return null;
  const q = new URLSearchParams(url.slice(url.indexOf('?') + 1));
  const token = q.get('token');
  const user = q.get('user');
  if (!token || !user) return null;
  const device = q.get('device');
  if (device) setDeviceId(device);
  return { accessToken: token, serverId: q.get('server') ?? '', user: { id: user, name: q.get('name') ?? 'test', isAdmin: false } };
}
