// What the account may do by its Jellyfin policy, read with GET /Users/Me once per session token - the session keeps
// only what the sign-in said, and an administrator gives or takes a right at any time: the next start of the app sees
// it. Kept in memory, as the libraries (useLibraries.ts); a failure says no, and is asked again on the next mount.
//   - "TV en direct" (asked 18/10/2026: its entry only for those who have it): EnableLiveTvAccess;
//   - « Télécharger » (asked 19/10/2026, lib/downloads.ts): EnableContentDownloading.

import { useEffect, useSyncExternalStore } from 'react';
import { api, isAbort, jellyfin } from './jellyfin';
import type { UserPolicy } from './jellyfin/types';
import { useSession } from './session';

interface Snapshot { token: string | null; policy: UserPolicy | null; failed: boolean }

let snapshot: Snapshot = { token: null, policy: null, failed: false };
let inFlight: { token: string; controller: AbortController } | null = null;
const listeners = new Set<() => void>();

function publish(next: Snapshot): void {
  snapshot = next;
  listeners.forEach((l) => l());
}

function load(token: string): void {
  inFlight?.controller.abort();
  const controller = new AbortController();
  inFlight = { token, controller };
  publish({ token, policy: null, failed: false });
  api.me(jellyfin, controller.signal).then(
    (me) => { if (!controller.signal.aborted) publish({ token, policy: me.Policy ?? {}, failed: false }); },
    (e: unknown) => { if (!controller.signal.aborted && !isAbort(e)) publish({ token, policy: null, failed: true }); },
  ).finally(() => { if (inFlight?.controller === controller) inFlight = null; });
}

/** The account's policy, or null while it is asked for (or could not be). */
function useMyPolicy(): UserPolicy | null {
  const { session } = useSession();
  const token = session?.accessToken ?? null;
  const current = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => snapshot, () => snapshot);
  useEffect(() => {
    if (!token || inFlight?.token === token) return;
    if (snapshot.token !== token || snapshot.failed) load(token);
  }, [token]);
  return current.token === token ? current.policy : null;
}

export const useLiveTvAccess = (): boolean => useMyPolicy()?.EnableLiveTvAccess === true;

export const useCanDownload = (): boolean => useMyPolicy()?.EnableContentDownloading === true;
