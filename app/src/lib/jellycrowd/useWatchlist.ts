// The member's "À voir" list for a screen, from the app's one store (watchlistStore.ts): the
// entries, whether a title is in it, and a toggle that says when the server refused. Every
// catalogue card's bookmark, a title's page and the "À voir" page share one GET Watchlist.
// Best-effort: a list that does not load just leaves the bookmarks out. useTitleList is the same
// for any such list of titles (the likes: lib/likes.ts).

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useSession } from '../session';
import { titleKey } from './status';
import type { CatalogItem } from './types';
import { watchlistApi } from './watchlist';
import { createWatchlistStore, type TitleEntry, type WatchlistStore } from './watchlistStore';
import { jellycrowd } from '.';

const store = createWatchlistStore({
  list: (signal) => watchlistApi.list(jellycrowd, signal),
  add: (body) => watchlistApi.add(jellycrowd, body),
  remove: (body) => watchlistApi.remove(jellycrowd, body),
});

type Titled = Pick<CatalogItem, 'MediaType' | 'TmdbId'>;

/**
 * A list of titles kept on the server, for a screen. `enabled`: the catalogue is open to the member (a hidden one is
 * never asked). `maxAgeMs`: how old the list may be when the screen mounts (0: asked again, as a page that lists it
 * does; by default, the session's one answer).
 */
export function useTitleList<E extends TitleEntry>(list: WatchlistStore<E>, enabled: boolean, maxAgeMs?: number) {
  const { session } = useSession();
  const token = session?.accessToken ?? null;
  const snap = useSyncExternalStore(list.subscribe, list.read, list.read);
  useEffect(() => {
    if (enabled && token) list.ensure(token, maxAgeMs);
  }, [list, enabled, token, maxAgeMs]);
  const fresh = enabled && token !== null && snap.token === token;
  const entries = useMemo<E[]>(() => (fresh && Array.isArray(snap.entries) ? snap.entries : []), [fresh, snap.entries]);
  const keys = useMemo(() => new Set(entries.map((e) => titleKey(e.MediaType, e.TmdbId))), [entries]);

  const has = useCallback((item: Titled) => keys.has(titleKey(item.MediaType, item.TmdbId)), [keys]);
  const isBusy = useCallback((item: Titled) => fresh && snap.busy.has(titleKey(item.MediaType, item.TmdbId)), [fresh, snap.busy]);
  /** Whether the server refused the last change of this title. */
  const failedFor = useCallback((item: Titled) => fresh && snap.failed === titleKey(item.MediaType, item.TmdbId), [fresh, snap.failed]);
  const toggle = useCallback(
    (item: Pick<CatalogItem, 'TmdbId' | 'MediaType' | 'Title' | 'PosterPath' | 'ReleaseDate'>) => (token ? list.toggle(token, item) : Promise.resolve(false)),
    [list, token],
  );
  const reload = useCallback(() => { if (token) void list.reload(token); }, [list, token]);

  return {
    entries,
    loaded: fresh && Array.isArray(snap.entries),
    error: fresh && snap.entries === null ? snap.error : null,
    reload,
    has,
    toggle,
    isBusy,
    failedFor,
  };
}

/** The member's "À voir" (see useTitleList). */
export const useWatchlist = (enabled: boolean, maxAgeMs?: number) => useTitleList(store, enabled, maxAgeMs);
