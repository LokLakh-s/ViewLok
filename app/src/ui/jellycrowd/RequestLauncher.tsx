// The request dialog opened from anywhere in the signed-in area, one at a time: a catalogue card's « Demander »
// under the mouse (asked 07/10/2026) opens it without leaving the grid or the row. Mounted once around the screens
// ((app)/_layout.tsx). What is sent reloads the member's requests everywhere (useMine.ts, requestsChanged), so the
// card says « Demandé » at once.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { useMyRequests } from '@/lib/jellycrowd/useMine';
import { useSession } from '@/lib/session';
import { RequestDialog } from './RequestDialog';

type Launch = (item: CatalogItem) => void;

const LauncherContext = createContext<Launch | null>(null);

/** Opens the request dialog on a title; null when this member requests nothing (no catalogue, a child, requests off). */
export const useRequestLauncher = () => useContext(LauncherContext);

export function RequestLauncherProvider({ children }: { children: ReactNode }) {
  const { access } = useCatalogAccess();
  const { session } = useSession();
  const [item, setItem] = useState<CatalogItem | null>(null);
  const mine = useMyRequests(item !== null);
  const open = useCallback<Launch>((title) => setItem(title), []);
  const can = access.kind === 'visible' && !access.scope.noRequests;
  const value = useMemo(() => (can ? open : null), [can, open]);
  return (
    <LauncherContext.Provider value={value}>
      {children}
      {item && access.kind === 'visible' ? (
        <RequestDialog item={item} scope={access.scope} mine={mine.requests} onClose={() => setItem(null)} onRequested={() => {}}
          isAdmin={access.isAdmin && session?.user.isAdmin === true} />
      ) : null}
    </LauncherContext.Provider>
  );
}
