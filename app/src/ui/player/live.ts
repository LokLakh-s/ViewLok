// What the live TV screens and the player read (lib/liveTv.ts for the rules): the channels in order, the programmes
// of a time window by channel, what a channel shows now and next, and a clock that moves "now" along.

import { useEffect, useMemo, useState } from 'react';
import { api, jellyfin } from '@/lib/jellyfin';
import type { BaseItem } from '@/lib/jellyfin/types';
import { channelsQuery, MINUTE_MS, nowAndNext, programsByChannel, programsQuery, sortChannels } from '@/lib/liveTv';
import { useSession } from '@/lib/session';
import { useAsync, type AsyncState } from '@/lib/useAsync';

/** The time, again every `everyMs` (programmes' progress bars, the guide's "now" line). */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** The channels, in the TNT's order; nothing asked while `enabled` is false (an account without the access). */
export function useChannels(enabled = true): AsyncState<BaseItem[]> {
  const userId = useSession().session?.user.id ?? '';
  return useAsync(async (signal) => (enabled ? sortChannels((await api.liveChannels(jellyfin, channelsQuery(userId), signal)).Items) : []), [userId, enabled]);
}

/**
 * The programmes on the air between `from` and `to`, by channel (`channelIds`: those only); nothing asked for no
 * channel, nor while `enabled` is false.
 */
export function usePrograms(from: number, to: number, channelIds?: readonly string[], enabled = true): AsyncState<Map<string, BaseItem[]>> {
  const userId = useSession().session?.user.id ?? '';
  const key = channelIds?.join(',') ?? '';
  return useAsync(async (signal) => {
    if (!enabled || (channelIds && !channelIds.length)) return new Map<string, BaseItem[]>();
    return programsByChannel((await api.livePrograms(jellyfin, programsQuery({ userId, from, to, channelIds }), signal)).Items);
  }, [userId, from, to, key, enabled]);
}

/**
 * What a channel shows now and next (the player's line under "EN DIRECT"): its next six hours, asked again every
 * quarter hour (the window moves with the clock), so a programme ending is always followed by the next.
 */
export function useNowNext(channelId: string | null): { now: BaseItem | null; next: BaseItem | null; at: number } {
  const at = useNow();
  const from = Math.floor(at / (15 * MINUTE_MS)) * 15 * MINUTE_MS;
  // Not a channel (a film, an episode): nothing asked.
  const ids = useMemo(() => (channelId ? [channelId] : []), [channelId]);
  const programs = usePrograms(from, from + 6 * 60 * MINUTE_MS, ids);
  return { ...nowAndNext((channelId && programs.data?.get(channelId)) || [], at), at };
}
