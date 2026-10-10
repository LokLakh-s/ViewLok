// « Statistiques de lecture » (lib/playback/stats.ts): this device's session as Jellyfin sees it, asked again every few
// seconds while the panel is open (what the server converts, how far it is), never while it is closed.

import { useEffect, useState } from 'react';
import { api, jellyfin } from '@/lib/jellyfin';
import { sessionFor, type SessionInfo } from '@/lib/playback/stats';

/** How often the panel asks Jellyfin (jellyfin-web asks at most every 2 s). */
const EVERY_MS = 3000;

export function useSessionStats(open: boolean, deviceId: string, itemId: string | null): SessionInfo | null {
  const [session, setSession] = useState<{ itemId: string | null; info: SessionInfo | null } | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    const ask = () => {
      api.sessions(jellyfin, deviceId, controller.signal).then(
        (all) => setSession({ itemId, info: sessionFor(all, deviceId, itemId) }),
        () => {},
      );
    };
    ask();
    const timer = setInterval(ask, EVERY_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [open, deviceId, itemId]);
  return session && session.itemId === itemId ? session.info : null;
}
