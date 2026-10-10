// The rules of the interface's size (lib/uiScale.ts draws it): Automatique, the sizes offered, the bounds, the
// choice kept on this device. Pure, so that they are tested apart from the page.

import { persistentStore, type KeyValueStore } from './storage';

export type UiScaleChoice = 'auto' | number;

/** The sizes offered besides Automatique. */
export const UI_SCALES = [0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2] as const;

/** Up to this screen, the designed size (1440p). */
export const REFERENCE = { width: 2560, height: 1440 } as const;

/** Never less room than a small phone, whatever the size chosen. */
const MIN_LAYOUT = { width: 320, height: 400 } as const;

const KEY = 'lokview.uiScale';

const round = (n: number) => Math.round(n * 100) / 100;

/** The TV mode's design (lib/tvMode.ts): the Android app's on a TV, 960 × 540 points on a 1080p screen. */
export const TV_REFERENCE = { width: 960, height: 540 } as const;

/**
 * Automatique: 1 up to 1440p, then the smaller of the two sides' ratios (4K: 1.5, 8K: 3). In the TV mode, read from a
 * sofa: as the Android app on a TV (1080p: 2; a Steam Deck's 1280 × 800: 1.33; 4K: 4).
 */
export function autoScale(width: number, height: number, tv = false): number {
  const reference = tv ? TV_REFERENCE : REFERENCE;
  return round(Math.max(1, Math.min(width / reference.width, height / reference.height)));
}

/** The factor drawn: the choice (or Automatique), never leaving less room than a small phone. */
export function effectiveScale(choice: UiScaleChoice, width: number, height: number, tv = false): number {
  const wanted = choice === 'auto' ? autoScale(width, height, tv) : choice;
  const most = Math.min(width / MIN_LAYOUT.width, height / MIN_LAYOUT.height);
  return round(Math.max(0.5, Math.min(wanted, Math.max(1, most))));
}

export function readUiScaleChoice(store: KeyValueStore = persistentStore): UiScaleChoice {
  const value = Number(store.get(KEY));
  return (UI_SCALES as readonly number[]).includes(value) ? value : 'auto';
}

export function writeUiScaleChoice(choice: UiScaleChoice, store: KeyValueStore = persistentStore): void {
  if (choice === 'auto') store.remove(KEY); else store.set(KEY, String(choice));
}
