// Where a call goes. JellyCrowd's routes (/JellyCrowd/…, the names the app's calls kept from JellyCrowd) are answered by
// ViewLok's server, under /lokview-api/ with the same routes and objects: there, prefix dropped. Any other path stays
// on the Jellyfin server.

import { gatewayUrl } from './config';

/** The prefix of JellyCrowd's routes in the app's calls. */
export const CROWD_PREFIX = '/JellyCrowd';

export async function crowdTarget(base: string, path: string): Promise<{ base: string; path: string }> {
  if (path !== CROWD_PREFIX && !path.startsWith(`${CROWD_PREFIX}/`)) return { base, path };
  return { base: gatewayUrl(), path: path.slice(CROWD_PREFIX.length) || '/' };
}
