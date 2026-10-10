// Where the app finds its servers: the addresses it was built with (bricks/servers.json), or those found while it runs
// (lib/servers.ts), hence functions. Nothing secret here.

import pkg from '../../package.json';
import { brand } from '@/brand';
import servers from '@/bricks/servers.json';
import { isNative } from './platform';

/** package.json is the one source of the app's version (sent to Jellyfin with every call). */
export const APP_VERSION: string = pkg.version;

/** The client name Jellyfin shows in its dashboard (Devices, Activity). */
export const CLIENT_NAME = brand.name;

/**
 * A test build of the native app (scripts/build-android.sh TEST=1: an APK for the emulator, never published), set
 * when it is built: its Jellyfin is a throwaway one, its gateway none, and a link may hand it a session
 * (testSession.ts). Every other build: false, the production's servers.
 */
export const TEST_BUILD = process.env.EXPO_PUBLIC_LOKVIEW_TEST === '1';

/** The addresses the app was built with (bricks/servers.json), or a test build's Jellyfin; '': found while it runs (lib/servers.ts). */
const given = (TEST_BUILD && process.env.EXPO_PUBLIC_JELLYFIN_URL) || servers.jellyfin;
export const ADDRESSES_GIVEN = given !== '';

/** The addresses found (lib/servers.ts): Jellyfin's, and the server the native app is of. */
let found = { jellyfin: '', site: '' };
export const setFoundAddresses = (next: { jellyfin: string; site: string }): void => { found = next; };

/** The Jellyfin server (its API, images and streams). CORS: Jellyfin answers `*`. */
export const jellyfinUrl = (): string => given || found.jellyfin;

/** The old web interface of Jellyfin, where a plugin's own pages open. */
export const jellyfinWebUrl = (): string => (ADDRESSES_GIVEN ? servers.jellyfinWeb : `${found.jellyfin}/web/`);

/** The web app's address. */
export const siteUrl = (): string => {
  if (ADDRESSES_GIVEN) return servers.site;
  return isNative || typeof window === 'undefined' ? found.site : window.location?.origin ?? '';
};

/**
 * The app's gateway (gateway/README.md): same origin as the web app (its server proxies it); the native app calls it
 * there by its full address.
 */
export const gatewayUrl = (): string => (TEST_BUILD ? `${jellyfinUrl()}/no-gateway` : isNative ? `${siteUrl()}/lokview-api` : '/lokview-api');
