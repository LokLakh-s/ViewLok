// The app's JellyCrowd client: the Jellyfin server, this device's header and the open
// session's token; a refused token ends the session (lib/session.tsx), as for Jellyfin; a server error is
// reported to the gateway's log (lib/report).
// JellyCrowd's routes are ViewLok's server's (lib/serverRoute.ts).

import { currentLang } from '@/i18n';
import { sessionStore } from '../auth/store';
import { CROWD_PREFIX, crowdTarget } from '../serverRoute';
import { gatewayUrl, jellyfinUrl } from '../config';
import { deviceInfo } from '../device';
import { buildAuthorizationHeader } from '../jellyfin/header';
import { reportProblem } from '../report';
import { createJellyCrowdClient } from './client';
import { contentLocale, type ContentLocale } from './locale';

export const jellycrowd = createJellyCrowdClient({
  baseUrl: jellyfinUrl,
  authorization: () => buildAuthorizationHeader(deviceInfo(), sessionStore.token()),
  onUnauthorized: () => sessionStore.reportUnauthorized(),
  onServerError: (status, method, path, detail) =>
    void reportProblem('request', `The server answered ${status} to ${method} ${path}`, { status, method, path, detail }),
  route: (base, path) => crowdTarget(base, path),
});

/** ViewLok's own routes, which JellyCrowd never had (the likes: lib/likes.ts): ViewLok's server, with the same header, refusals and reports. */
export const lokviewServer = createJellyCrowdClient({
  baseUrl: gatewayUrl,
  authorization: () => buildAuthorizationHeader(deviceInfo(), sessionStore.token()),
  onUnauthorized: () => sessionStore.reportUnauthorized(),
  onServerError: (status, method, path, detail) =>
    void reportProblem('request', `The server answered ${status} to ${method} ${path}`, { status, method, path, detail }),
  route: async (base, path) => ({ base, path: path.slice(CROWD_PREFIX.length) || '/' }),
});

/** The language and region the catalogue is asked in, for this reader. */
export function catalogLocale(): ContentLocale {
  const browser = typeof navigator === 'undefined' ? [] : [...(navigator.languages ?? []), navigator.language].filter(Boolean);
  return contentLocale(currentLang(), browser);
}

export { jellycrowdApi } from './api';
export { JellyCrowdError } from './client';
