// What the navigation keeps fresh for the member, as JellyCrowd's header does (Web/header.js,
// start): the notifications every 15 s, the polls every minute (and at once when an
// administrator changes one here: refreshPolls); not while the tab is in the background.
// Best-effort: a failure keeps what was there.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { isAbort } from '../jellyfin/client';
import { notificationsApi, type UserNotificationsDto } from './notifications';
import { pollsApi, replacePoll, type PollViewDto } from './polls';
import { jellycrowd } from '.';

export const NOTIFICATIONS_POLL_MS = 15_000;
export const POLLS_POLL_MS = 60_000;

const hiddenTab = () => Platform.OS === 'web' && typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Loads `load` now and every `ms` while `enabled` and the tab shows; `reload` asks again at once. */
function usePolling<T>(enabled: boolean, ms: number, load: (signal: AbortSignal) => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const loader = useRef(load);
  loader.current = load;

  /** Asks again now; the answer, or null (failed, or overtaken by a newer ask). */
  const reload = useCallback(async (): Promise<T | null> => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    try {
      const value = await loader.current(controller.signal);
      if (controller.signal.aborted) return null;
      setData(value);
      setFailed(false);
      return value;
    } catch (e) {
      if (!controller.signal.aborted && !isAbort(e)) setFailed(true);
      return null;
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setData(null);
      return undefined;
    }
    void reload();
    const timer = setInterval(() => { if (!hiddenTab()) void reload(); }, ms);
    return () => {
      clearInterval(timer);
      inFlight.current?.abort();
    };
  }, [enabled, ms, reload]);

  return { data, setData, failed, reload };
}

export function useNotifications(enabled: boolean) {
  const feed = usePolling<UserNotificationsDto>(enabled, NOTIFICATIONS_POLL_MS, (signal) => notificationsApi.mine(jellycrowd, signal));
  const { setData, reload } = feed;
  /**
   * Opening the list: the latest list, then everything marked read (header.js, openBellPanel).
   * In that order, so that an answer still on its way cannot bring the count back.
   */
  const open = useCallback(async () => {
    const latest = await reload();
    if (!latest?.Unread) return;
    await notificationsApi.markAllRead(jellycrowd);
    // The rows keep saying which were new while the list is open; the count is done.
    setData((d) => (d ? { ...d, Unread: 0 } : d));
  }, [reload, setData]);
  const clearAll = useCallback(async () => {
    await notificationsApi.clearAll(jellycrowd);
    setData({ Items: [], Unread: 0 });
  }, [setData]);
  const clearOne = useCallback(async (id: string) => {
    await notificationsApi.clearOne(jellycrowd, id);
    setData((d) => (d ? { Items: d.Items.filter((n) => n.Id !== id), Unread: Math.min(d.Unread, d.Items.filter((n) => n.Id !== id && !n.Read).length) } : d));
  }, [setData]);
  return { ...feed, open, clearAll, clearOne };
}

/** Who to tell that the polls changed (the member bar's feed, while it runs). */
const pollsChanged = new Set<() => void>();

/**
 * The polls changed on the server (an administrator published or edited one, closed,
 * reopened or deleted it): the member bar asks again now rather than within the minute, as
 * JellyCrowd's admin page tells its header (Web/admin.js, jellyCrowdRefreshPolls).
 */
export function refreshPolls(): void {
  pollsChanged.forEach((fn) => fn());
}

export function usePolls(enabled: boolean) {
  const feed = usePolling<PollViewDto[]>(enabled, POLLS_POLL_MS, (signal) => pollsApi.mine(jellycrowd, signal));
  const { setData, reload } = feed;
  useEffect(() => {
    if (!enabled) return undefined;
    const ask = () => { void reload(); };
    pollsChanged.add(ask);
    return () => { pollsChanged.delete(ask); };
  }, [enabled, reload]);
  /** A vote, then the poll as the server now shows it to this member. */
  const vote = useCallback(async (pollId: string, optionIds: readonly string[]) => {
    const updated = await pollsApi.vote(jellycrowd, pollId, optionIds);
    setData((list) => replacePoll(list ?? [], updated));
    return updated;
  }, [setData]);
  return { polls: feed.data ?? [], loaded: feed.data !== null, reload: feed.reload, vote };
}
