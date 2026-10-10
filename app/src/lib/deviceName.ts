// The name Jellyfin shows for this device (its dashboard: Devices, Activity). On the web: the browser and the
// system ("Firefox (Linux)"); the native app has its own (deviceName.native.ts).

import { t } from '@/i18n';
import { browserDeviceName } from './browserName';

export const deviceName = (): string => browserDeviceName(typeof navigator === 'undefined' ? '' : navigator.userAgent ?? '', t('auth.deviceBrowser'));
