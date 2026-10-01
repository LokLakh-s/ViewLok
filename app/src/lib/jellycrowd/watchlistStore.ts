// The member's "À voir" list, kept once for the whole app: the bookmark on every catalogue
// card (JellyCrowd's star, Web/catalog.js: watchlistStar, toggleWatchlist; A-58), the
// button of a title's page and the "À voir" page read the same answer, so a change made on
// one shows on all of them at once. GET Watchlist is asked once per session token, and again
// when a screen wants it fresher than a given age. A change is sent, then shown (as
// JellyCrowd does: no guess before the server's answer); a refused one leaves the list as it
// was and is remembered for the screen that made it.
// The likes on catalogue titles (lib/likes.ts) are such a list too, of their own entries: the same store.
//
// Pure (no React): the hook is useWatchlist.ts; tested in test/catalog-extras.test.ts.

import { titleKey } from './status';
import type { CatalogItem } from './types';
import { watchlistPayload, type WatchlistEntry, type WatchlistItemDto } from './watchlist';

/** What such a list holds of a title, at least. */
export type TitleEntry = Pick<WatchlistEntry, 'TmdbId' | 'MediaType'>;

export interface WatchlistSnapshot<E extends TitleEntry = WatchlistEntry> {
  /** The session token the answer belongs to (null: nothing asked yet). */
  token: string | null;
  /** undefined: not answered yet; null: the ask failed. */
  entries: E[] | null | undefined;
  /** Why the last ask failed. */
  error: unknown;
  /** Titles being added or taken out ("movie:603"). */
  busy: ReadonlySet<string>;
  /** The last title whose change the server refused (cleared by the next change). */
  failed: string | null;
  /** When the list last came (ms); 0 before. */
  at: number;
}

export interface WatchlistApi<E extends TitleEntry = WatchlistEntry> {
  list(signal: AbortSignal): Promise<E[]>;
  /** POST Watchlist: answers the entry (or nothing a caller can read). */
  add(body: WatchlistItemDto): Promise<E | void>;
  /** POST Watchlist/Remove: 204. */
  remove(body: WatchlistItemDto): Promise<void>;
}

export interface WatchlistStore<E extends TitleEntry = WatchlistEntry> {
  read(): WatchlistSnapshot<E>;
  subscribe(fn: () => void): () => void;
  /** Asks now (what was in flight is dropped), for this token. */
  reload(token: string): Promise<void>;
  /** Asks only when needed: another token, or nothing in flight and the answer older than `maxAgeMs`. */
  ensure(token: string, maxAgeMs?: number): boolean;
  /** Adds the title, or takes it out; resolves whether the server took it. */
  toggle(token: string, item: Pick<CatalogItem, 'TmdbId' | 'MediaType' | 'Title' | 'PosterPath' | 'ReleaseDate'>): Promise<boolean>;
}

const NO_BUSY: ReadonlySet<string> = new Set();

/** An entry as the server would store it, when its answer to POST Watchlist cannot be read. */
export function watchlistEntryOf(body: WatchlistItemDto, nowMs: number): WatchlistEntry {
  return {
    Id: '', UserId: '', TmdbId: body.TmdbId, MediaType: body.MediaType, Title: body.Title,
    ...(body.PosterPath ? { PosterPath: body.PosterPath } : {}), ...(body.ReleaseDate ? { ReleaseDate: body.ReleaseDate } : {}),
    AddedAt: new Date(nowMs).toISOString(),
  };
}

const isEntry = <E extends TitleEntry>(v: unknown): v is E => !!v && typeof v === 'object' && typeof (v as E).TmdbId === 'number';

/** `entryOf`: an entry as the server would store it, when its answer to an addition cannot be read. */
export function createWatchlistStore<E extends TitleEntry = WatchlistEntry>(
  api: WatchlistApi<E>,
  now: () => number = Date.now,
  entryOf: (body: WatchlistItemDto, nowMs: number) => E = watchlistEntryOf as unknown as (body: WatchlistItemDto, nowMs: number) => E,
): WatchlistStore<E> {
  let snapshot: WatchlistSnapshot<E> = { token: null, entries: undefined, error: null, busy: NO_BUSY, failed: null, at: 0 };
  let inFlight: { token: string; controller: AbortController } | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: Partial<WatchlistSnapshot<E>>) => {
    snapshot = { ...snapshot, ...next };
    listeners.forEach((fn) => fn());
  };

  async function reload(token: string): Promise<void> {
    inFlight?.controller.abort();
    const controller = new AbortController();
    inFlight = { token, controller };
    // Another session: nothing of the previous one shows meanwhile.
    if (snapshot.token !== token) publish({ token, entries: undefined, error: null, busy: NO_BUSY, failed: null, at: 0 });
    try {
      const entries = await api.list(controller.signal);
      if (controller.signal.aborted) return;
      publish({ entries: Array.isArray(entries) ? entries : [], error: null, at: now() });
    } catch (error) {
      if (controller.signal.aborted) return;
      // A failed refresh keeps a list already in hand.
      publish({ entries: Array.isArray(snapshot.entries) ? snapshot.entries : null, error, at: now() });
    } finally {
      if (inFlight?.controller === controller) inFlight = null;
    }
  }

  function ensure(token: string, maxAgeMs = Number.POSITIVE_INFINITY): boolean {
    if (snapshot.token !== token) {
      void reload(token);
      return true;
    }
    if (inFlight?.token === token) return false;
    if (snapshot.entries !== undefined && now() - snapshot.at <= maxAgeMs) return false;
    void reload(token);
    return true;
  }

  async function toggle(token: string, item: Pick<CatalogItem, 'TmdbId' | 'MediaType' | 'Title' | 'PosterPath' | 'ReleaseDate'>): Promise<boolean> {
    if (snapshot.token !== token || !Array.isArray(snapshot.entries)) return false;
    const key = titleKey(item.MediaType, item.TmdbId);
    if (snapshot.busy.has(key)) return false;
    const on = snapshot.entries.some((e) => titleKey(e.MediaType, e.TmdbId) === key);
    const body = watchlistPayload(item);
    publish({ busy: new Set([...snapshot.busy, key]), failed: snapshot.failed === key ? null : snapshot.failed });
    const done = (next: Partial<WatchlistSnapshot<E>>) => {
      const busy = new Set(snapshot.busy);
      busy.delete(key);
      publish({ ...next, busy });
    };
    try {
      const answer = on ? await api.remove(body) : await api.add(body);
      // The session changed meanwhile: this answer is not the list shown any more.
      if (snapshot.token !== token) return true;
      const rest = (snapshot.entries ?? []).filter((e) => titleKey(e.MediaType, e.TmdbId) !== key);
      done({ entries: on ? rest : [isEntry<E>(answer) ? answer : entryOf(body, now()), ...rest] });
      return true;
    } catch {
      if (snapshot.token === token) done({ failed: key });
      return false;
    }
  }

  return {
    read: () => snapshot,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    reload,
    ensure,
    toggle,
  };
}
