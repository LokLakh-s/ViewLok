// The volume as jellyfin-web 12.1's player has it (src/plugins/htmlVideoPlayer/plugin.js, tag v12.1): a level from 0
// to 100, the element's volume being the level cubed (closer to what one hears); the arrows and the wheel move it
// 2 points (volumeUp / volumeDown), and the level is what a play session reports (VolumeLevel).

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** One step of the arrows and the wheel, on the 0–100 level. */
export const VOLUME_LEVEL_STEP = 2;

/** The level (0–100) of an element's volume (0–1): the cube root, as jellyfin-web's player, closer to what one hears. */
export function volumeLevel(volume: number): number {
  return clamp(Math.round(Math.cbrt(clamp(volume, 0, 1)) * 100), 0, 100);
}

/** The element's volume (0–1) of a level (0–100). */
export function volumeOfLevel(level: number): number {
  return Math.pow(clamp(level, 0, 100) / 100, 3);
}

/** The volume `steps` steps up (or down) from `volume`. */
export function steppedVolume(volume: number, steps: number): number {
  return volumeOfLevel(volumeLevel(volume) + steps * VOLUME_LEVEL_STEP);
}
