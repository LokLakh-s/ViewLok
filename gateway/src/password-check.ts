// Whether Jellyfin lets a user in with an EMPTY password. Jellyfin 12.1 answers HasPassword: true
// even for a user created without one, and accepts the empty password then (verified 01/10/2026,
// docs/COMPTES-ENFANTS.md): the flag cannot tell, a sign-in attempt can. The attempt runs on a
// device of the gateway's own; a session it opens is ended at once (POST /Sessions/Logout, then
// DELETE /Devices for that device should the first fail).
//
// A refused attempt counts as one failed sign-in for Jellyfin's lockout (verified in
// e2e/requests_e2e.py): the check runs once per account the gateway creates, never in a loop.

import { brand } from './brand/index.js';
import { deviceAuthorization, JellyfinError, type JellyfinClient } from './jellyfin.js';

export const PASSWORD_CHECK_DEVICE = { client: `${brand.name} server`, device: `${brand.name} server`, deviceId: 'lokview-server-password-check', version: '1' } as const;

/** True when Jellyfin accepts an empty password for the user; throws when Jellyfin cannot answer. */
export async function acceptsEmptyPassword(jellyfin: JellyfinClient, userName: string): Promise<boolean> {
  const header = deviceAuthorization(PASSWORD_CHECK_DEVICE);
  const token = await jellyfin.authenticateByName(userName, '', header);
  if (token === null) return false;
  try {
    await jellyfin.logout(`${header}, Token="${token}"`);
  } catch (err) {
    if (!(err instanceof JellyfinError)) throw err;
    await jellyfin.deleteDevice(PASSWORD_CHECK_DEVICE.deviceId).catch(() => undefined);
  }
  return true;
}
