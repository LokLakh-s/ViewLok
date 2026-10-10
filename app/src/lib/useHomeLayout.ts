// The home's layout for the open session (lib/homeLayout.ts): the member's copy on this
// device at once, then their account's. Shared by the home and the editor.

import { useEffect, useSyncExternalStore } from 'react';
import { homeLayoutStore, type HomeLayout } from './homeLayout';
import { useSession } from './session';

export interface HomeLayoutHandle {
  /** As saved (not yet fitted to the sections: normalize()); null = the default. */
  saved: HomeLayout | null;
  /** Known: from this device or the account (or the account failed: the default). */
  ready: boolean;
  saveFailed: boolean;
  save(layout: HomeLayout): void;
  retry(): void;
}

export function useHomeLayout(): HomeLayoutHandle {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const state = useSyncExternalStore(homeLayoutStore.subscribe, homeLayoutStore.get, homeLayoutStore.get);
  useEffect(() => {
    if (userId) homeLayoutStore.activate(userId);
  }, [userId]);
  // Until the store has switched to this member, nothing of another one shows.
  const mine = userId !== null && state.userId === userId;
  return {
    saved: mine ? state.saved : null,
    ready: mine && state.ready,
    saveFailed: mine && state.saveFailed,
    save: homeLayoutStore.save,
    retry: homeLayoutStore.retry,
  };
}
