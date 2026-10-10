// The member's video libraries for the navigation (the sidebar's "Bibliothèques", the phone's
// "Plus"), and Jellyfin's "Collections" once there is one (20/10/2026): GET /UserViews, as the
// home page reads it, asked once per session token and kept in memory, so that switching
// between the phone's and the computer's layout asks nothing again. A failure leaves the list
// empty (the home page still lists them) and is asked again on the next mount.

import { useEffect, useSyncExternalStore } from 'react';
import { api, isAbort, jellyfin } from './jellyfin';
import { isVideoLibrary } from './jellyfin/api';
import { libraryLinks, type LibraryLink } from './nav';
import { useSession } from './session';

interface Snapshot { token: string | null; libraries: LibraryLink[]; failed: boolean }

let snapshot: Snapshot = { token: null, libraries: [], failed: false };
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
  publish({ token, libraries: [], failed: false });
  api.views(jellyfin, controller.signal).then(
    (views) => { if (!controller.signal.aborted) publish({ token, libraries: libraryLinks(views.Items.filter((v) => isVideoLibrary(v) || v.CollectionType === 'boxsets')), failed: false }); },
    (e: unknown) => { if (!controller.signal.aborted && !isAbort(e)) publish({ token, libraries: [], failed: true }); },
  ).finally(() => { if (inFlight?.controller === controller) inFlight = null; });
}

export function useLibraries(): LibraryLink[] {
  const { session } = useSession();
  const token = session?.accessToken ?? null;
  const current = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => snapshot, () => snapshot);
  useEffect(() => {
    if (!token || inFlight?.token === token) return;
    if (snapshot.token !== token || snapshot.failed) load(token);
  }, [token]);
  return current.token === token ? current.libraries : [];
}
