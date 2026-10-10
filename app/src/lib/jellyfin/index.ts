// The app's Jellyfin client: this device's header, the open session's token, and a
// refused token reported to the session (lib/session.tsx ends it), a server error reported to the gateway's log
// (lib/report). JellyCrowd's routes
// (/JellyCrowd/…, the admin screens) go to ViewLok's server (lib/serverRoute.ts).

import { sessionStore } from '../auth/store';
import { crowdTarget } from '../serverRoute';
import { jellyfinUrl } from '../config';
import { deviceInfo } from '../device';
import { createJellyfinClient } from './client';
import { reportProblem } from '../report';
import { buildAuthorizationHeader } from './header';

/** This device's header with the open session's token: what a request to Jellyfin carries (an image the phone fetches too). */
export const jellyfinAuthorization = () => buildAuthorizationHeader(deviceInfo(), sessionStore.token());

export const jellyfin = createJellyfinClient({
  baseUrl: jellyfinUrl,
  authorization: jellyfinAuthorization,
  onUnauthorized: () => sessionStore.reportUnauthorized(),
  onServerError: (status, method, path) => void reportProblem('request', `Jellyfin answered ${status} to ${method} ${path}`, { status, method, path }),
  route: (base, path) => crowdTarget(base, path),
});

export { api } from './api';
export { errorMessage, isAbort, JellyfinError } from './client';
