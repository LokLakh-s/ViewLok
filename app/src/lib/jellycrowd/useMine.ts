// This member's requests (GET Requests/Mine), for the cards and the title page: what they
// already asked for. Best-effort: without them, titles just read as requestable (the
// server still refuses a duplicate with a 409, said in plain words). A request sent from
// anywhere (requestsChanged) has every list load again, so that every card says it.

import { useMemo, useSyncExternalStore } from 'react';
import { useAsync } from '../useAsync';
import { indexByTitle } from './status';
import type { RequestRecord } from './types';
import { jellycrowd, jellycrowdApi } from '.';

const NONE: RequestRecord[] = [];

let version = 0;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

/** Something was requested (the request dialog): the member's requests load again wherever they are shown. */
export function requestsChanged(): void {
  version++;
  listeners.forEach((fn) => fn());
}

export function useMyRequests(enabled: boolean) {
  const changed = useSyncExternalStore(subscribe, () => version, () => version);
  const mine = useAsync((signal) => (enabled ? jellycrowdApi.mine(jellycrowd, signal).catch(() => NONE) : Promise.resolve(NONE)), [enabled, changed]);
  const requests = mine.data ?? NONE;
  const index = useMemo(() => indexByTitle(requests), [requests]);
  return { requests, index, loaded: mine.data !== undefined, reload: mine.reload };
}
