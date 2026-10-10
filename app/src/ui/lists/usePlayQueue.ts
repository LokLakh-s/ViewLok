// Plays videos one after the other (lib/playback/queue.ts): the queue kept in the tab, the player opened on its first
// video (or the one at `at`), from the start.

import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { makeQueue } from '@/lib/playback/queue';
import { playerHref } from '@/lib/routes';

export function usePlayQueue(): (ids: readonly string[], at?: number) => void {
  const router = useRouter();
  return useCallback((ids, at = 0) => {
    if (!ids[at]) return;
    const key = makeQueue(ids);
    router.push(playerHref(ids[at]!, undefined, { key, at }));
  }, [router]);
}
