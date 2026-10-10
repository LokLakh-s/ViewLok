// The interface's size on this device (asked 02/10/2026): the whole page drawn larger on big screens, as the
// browser's own zoom (Ctrl +) does - text, buttons, pictures and spacing together, every proportion kept.
//   - Automatique: as designed up to 1440p (2560 × 1440), then in proportion to the smaller side: ×1.5 in 4K,
//     ×3 in 8K; an ultra-wide (3440 × 1440) or a portrait screen keeps the designed size and gets more columns;
//   - or a size chosen for this device, 75 % to 200 % (Affichage), kept in local storage.
//
// Drawn with CSS `zoom` on the page (checked on Chromium 153, Firefox 155 and WebKit 26.6, 02/10/2026): the
// window still reports its real size, layout measures (onLayout, scroll offsets) are in the page's own units,
// while getBoundingClientRect, measureInWindow and pointer coordinates are on screen. Hence useViewport() (the
// window in the page's units), toLayout() (screen to page units) and imagePixelRatio() (pictures stay sharp).

import { useMemo, useSyncExternalStore } from 'react';
import { PixelRatio, Platform, useWindowDimensions } from 'react-native';
import { WEB_TV } from './tvMode';
import { effectiveScale, readUiScaleChoice, writeUiScaleChoice, type UiScaleChoice } from './uiScaleRules';

export { UI_SCALES, type UiScaleChoice } from './uiScaleRules';

// ---- the page's state: the choice, the factor drawn, who listens

const web = Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined';
const windowSize = () => (web ? { width: document.documentElement.clientWidth || window.innerWidth, height: document.documentElement.clientHeight || window.innerHeight } : { width: 0, height: 0 });

let choice: UiScaleChoice = 'auto';
let scale = 1;
const listeners = new Set<() => void>();

function apply(): void {
  const { width, height } = windowSize();
  const next = web ? effectiveScale(choice, width, height, WEB_TV) : 1;
  if (web) {
    // 1: nothing on the page at all, as before this setting existed.
    if (next === 1) document.documentElement.style.removeProperty('zoom');
    else document.documentElement.style.setProperty('zoom', String(next));
  }
  if (next !== scale) {
    scale = next;
    for (const l of listeners) l();
  }
}

let started = false;

/** Reads this device's choice and draws the page at its size; then follows the window. Once, before the first render. */
export function startUiScale(): void {
  if (started || !web) return;
  started = true;
  choice = readUiScaleChoice();
  apply();
  window.addEventListener('resize', apply);
}

export function setUiScaleChoice(next: UiScaleChoice): void {
  choice = next;
  writeUiScaleChoice(next);
  apply();
  for (const l of listeners) l();
}

/** The factor drawn now (outside React: measures, pictures). */
export const uiScaleNow = () => scale;

/** A length measured on screen (getBoundingClientRect, measureInWindow, a pointer's position) in the page's units. */
export const toLayout = (screenPixels: number) => screenPixels / scale;

/** The device pixels behind one of the page's: the screen's density times the interface's size (sharp pictures). */
export const imagePixelRatio = () => PixelRatio.get() * scale;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useUiScale(): { choice: UiScaleChoice; scale: number } {
  const s = useSyncExternalStore(subscribe, () => scale, () => 1);
  const c = useSyncExternalStore(subscribe, () => choice, () => 'auto' as UiScaleChoice);
  return { choice: c, scale: s };
}

/** The window in the page's units (what useWindowDimensions gives, divided by the interface's size). */
export function useViewport(): { width: number; height: number; scale: number } {
  const { width, height } = useWindowDimensions();
  const s = useSyncExternalStore(subscribe, () => scale, () => 1);
  return useMemo(() => (s === 1 ? { width, height, scale: 1 } : { width: width / s, height: height / s, scale: s }), [width, height, s]);
}
