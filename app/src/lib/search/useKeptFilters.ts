// A page's "Garder ces filtres" (lib/search/keptFilters.ts): what it shows (its address, or what is kept for it), its
// lock, and its own setParams, which keeps each change while locked. Recherche, the libraries and "J'aime" use it; a
// library also remembers its sort, padlock or not (`remembered`).

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useSession } from '../session';
import { keptStore, keptView, lastPage, mergeKept, pickKept, rememberedView } from './keptFilters';

type Params = Record<string, string | string[] | undefined>;

export interface KeptFilters {
  /** What the page shows: its address, or what is kept for it. */
  params: Params;
  locked: boolean;
  /** The page's filters changed: in the address, and kept while locked. */
  setParams(next: Record<string, string | undefined>): void;
  /** Locks (keeping what is shown) or unlocks. */
  toggle(): void;
}

const NONE: readonly string[] = [];

/**
 * `page`: the page's name in the store (null: nothing kept, no lock); `keys`: its filters' keys in the address;
 * `remembered`: those it keeps without the lock too (a library's sort), the last chosen.
 */
export function useKeptFilters(page: string | null, params: Params, setParams: (next: Record<string, string | undefined>) => void, keys: readonly string[],
  remembered: readonly string[] = NONE): KeptFilters {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const state = useSyncExternalStore(keptStore.subscribe, keptStore.get, keptStore.get);
  useEffect(() => {
    if (userId) keptStore.activate(userId);
  }, [userId]);
  // Until the store has switched to this member, nothing of another one shows.
  const mine = userId !== null && state.userId === userId;
  const kept = page && mine ? state.pages[page] : undefined;
  const last = page && mine && remembered.length ? state.pages[lastPage(page)] : undefined;
  const locked = kept !== undefined;
  // Locked, the padlock's own is whole; else the last sort, when the address has none.
  const view = locked ? keptView(params, kept, keys) : rememberedView(params, last, remembered);
  // What is kept goes in the address too: a change, a reload or a shared link carries it on.
  const restore = view.restore ? JSON.stringify(view.restore) : null;
  useEffect(() => {
    if (view.restore) setParams(view.restore);
  }, [restore]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = view.params;
  const set = useCallback((next: Record<string, string | undefined>) => {
    if (page && locked) keptStore.keep(page, mergeKept(shown, next, keys));
    if (page && remembered.some((k) => k in next)) {
      const values = mergeKept(shown, next, remembered);
      if (Object.keys(values).length) keptStore.keep(lastPage(page), values);
      else keptStore.forget(lastPage(page));
    }
    setParams(next);
  }, [page, locked, shown, keys, remembered, setParams]);
  const toggle = useCallback(() => {
    if (!page) return;
    if (locked) keptStore.forget(page);
    else keptStore.keep(page, pickKept(shown, keys));
  }, [page, locked, shown, keys]);
  return { params: shown, locked, setParams: set, toggle };
}
