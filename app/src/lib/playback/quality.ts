// The quality menu: "Auto", or a ceiling on the bitrate Jellyfin may send. Above the
// ceiling, Jellyfin transcodes to it (its CPU); under it, the file plays as it is.
// The choice is this device's (a slow connection is the device's), one for the server's
// network and one away from it, as jellyfin-web keeps them (lib/playback/devicePrefs.ts).

import { persistentStore, type KeyValueStore } from '../storage';
import { readDevicePrefs, updateDevicePrefs } from './devicePrefs';

export { QUALITY_CAPS } from './devicePrefs';

/**
 * "Auto": jellyfin-web's ceiling for browsers (browserDeviceProfile.js). High enough that
 * any usual file plays as it is, without making the server transcode it.
 */
export const AUTO_MAX_BITRATE = 120_000_000;

/** Where the device is: on the server's network ("à la maison") or not. */
export type Network = 'home' | 'away';

/** The bitrate to ask for: the ceiling chosen, or Auto's. */
export const maxBitrateFor = (cap: number | null): number => cap ?? AUTO_MAX_BITRATE;

/** The ceiling chosen on this device for that network; null: Auto. */
export function readQualityCap(network: Network, store: KeyValueStore = persistentStore): number | null {
  return readDevicePrefs(store).maxBitrate[network];
}

export function writeQualityCap(cap: number | null, network: Network, store: KeyValueStore = persistentStore): void {
  const { maxBitrate } = readDevicePrefs(store);
  updateDevicePrefs({ maxBitrate: { ...maxBitrate, [network]: cap } }, store);
}
