// Animations, unless the reader asks for less motion (the system's accessibility setting,
// `prefers-reduced-motion` on the web): then everything appears at once. As a music app's.

import { AccessibilityInfo, Platform } from 'react-native';

const media = Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

// Known at once on the web (the first screen must not animate when it should not).
let reduced = media?.matches ?? false;
media?.addEventListener?.('change', (e) => { reduced = e.matches; });
if (!media) {
  void AccessibilityInfo.isReduceMotionEnabled().then((v) => { reduced = v; }).catch(() => {});
  try { AccessibilityInfo.addEventListener('reduceMotionChanged', (v: boolean) => { reduced = v; }); } catch { /* not on this platform */ }
}

export const reduceMotion = () => reduced;

/** Durations, in milliseconds: short, so that nothing waits on them. */
export const MOTION = { fade: 200, pop: 140, turn: 180, pulse: 900 } as const;

/** The native driver where there is one (react-native-web animates in JavaScript). */
export const NATIVE_DRIVER = Platform.OS !== 'web';
