// Runs `onReturn` each time a screen shows again after another one covered it (back from
// the player: "Reprendre", progress and "vu" have changed), not when it first shows. It
// waits for the player's last report to be handled by the server (lib/playback/stopping.ts).

import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { afterLastStop } from './playback/stopping';

export function useOnReturn(onReturn: () => void): void {
  const shown = useRef(false);
  const latest = useRef(onReturn);
  latest.current = onReturn;
  useFocusEffect(useCallback(() => {
    if (shown.current) void afterLastStop().then(() => latest.current());
    shown.current = true;
  }, []));
}
