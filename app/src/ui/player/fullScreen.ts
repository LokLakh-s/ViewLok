// The Android app's full screen, for the player and the intros before it (Player.native.tsx, IntroStage.native.tsx):
// landscape, the system's bars hidden (a swipe shows them for a moment), all back once nothing holds it. Counted, and
// given back a moment later: from the intro to the film, the phone does not turn back and forth. Never on the web.

import { useEffect } from 'react';
import * as NavigationBar from 'expo-navigation-bar';
import * as ScreenOrientation from 'expo-screen-orientation';

const RELEASE_MS = 250;
let held = 0;

export function useFullScreen(): void {
  useEffect(() => {
    held += 1;
    if (held === 1) {
      void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
      void NavigationBar.setVisibilityAsync('hidden').catch(() => {});
    }
    return () => {
      setTimeout(() => {
        held -= 1;
        if (held > 0) return;
        void ScreenOrientation.unlockAsync().catch(() => {});
        void NavigationBar.setVisibilityAsync('visible').catch(() => {});
      }, RELEASE_MS);
    };
  }, []);
}
