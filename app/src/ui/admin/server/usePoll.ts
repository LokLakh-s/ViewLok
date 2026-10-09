// A load repeated while the page is open (jellyfin-web follows these through its WebSocket; ViewLok asks again): the
// data stays shown between two answers, and a failure is kept until the next one succeeds.

import { useEffect, useState } from 'react';
import { useAsync, type AsyncState } from '@/lib/useAsync';

export function usePoll<T>(load: (signal: AbortSignal) => Promise<T>, everyMs: (data: T | undefined) => number): AsyncState<T> {
  const [tick, setTick] = useState(0);
  const state = useAsync(load, [tick]);
  const wait = everyMs(state.data);
  useEffect(() => {
    if (state.loading) return;
    const timer = setTimeout(() => setTick((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [state.loading, wait]);
  return state;
}
