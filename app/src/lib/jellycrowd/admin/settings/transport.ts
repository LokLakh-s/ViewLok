// The app's settings transport: the Jellyfin client, and raw calls on the same server
// with the same header (a test's error body, the backup file, an image upload).

import { sessionStore } from '../../../auth/store';
import { crowdTarget } from '../../../serverRoute';
import { jellyfinUrl } from '../../../config';
import { deviceInfo } from '../../../device';
import { jellyfin } from '../../../jellyfin';
import { buildAuthorizationHeader } from '../../../jellyfin/header';
import { createRawHttp, type SettingsTransport } from './api';

export const settingsTransport: SettingsTransport = {
  client: jellyfin,
  raw: createRawHttp({
    baseUrl: jellyfinUrl,
    authorization: () => buildAuthorizationHeader(deviceInfo(), sessionStore.token()),
    onUnauthorized: () => sessionStore.reportUnauthorized(),
    route: (base, path) => crowdTarget(base, path),
  }),
};
