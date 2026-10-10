// « J'aime » on any title of the catalogue (asked 15/10/2026: telling "Pour toi" one liked a film seen elsewhere,
// without requesting it). ViewLok's server keeps them (gateway/src/social/likes.ts, GET|POST Likes, POST Likes/Remove),
// before the changeover too: a title on ViewLok is liked as its heart there (Jellyfin's favorite), one not on it is
// kept until it comes, then liked there. GET Likes lists both; an entry with ItemId is on ViewLok.
//
// One store for the app (as "À voir": jellycrowd/watchlistStore.ts): the heart of every catalogue card, of a title's
// page and the "J'aime" page read the same answer. A heart changed in the library (its page, a card, the player) asks
// for it again (refreshLikes).

import { lokviewServer } from './jellycrowd';
import type { JellyCrowdClient } from './jellycrowd/client';
import { titleKey } from './jellycrowd/status';
import type { CatalogItem } from './jellycrowd/types';
import { useTitleList } from './jellycrowd/useWatchlist';
import type { WatchlistItemDto } from './jellycrowd/watchlist';
import { createWatchlistStore } from './jellycrowd/watchlistStore';
import { sessionStore } from './auth/store';

/** A liked title, as GET Likes lists it (nulls are left out by the server). */
export interface LikeEntry {
  TmdbId: number;
  MediaType: 'movie' | 'tv' | string;
  Title: string;
  PosterPath?: string | null;
  ReleaseDate?: string | null;
  /** When it was liked; absent for a title of the library. */
  AddedAt?: string | null;
  /** The movie or series on ViewLok; absent: not on ViewLok. */
  ItemId?: string | null;
}

type Signal = AbortSignal | undefined;

export const likesApi = {
  /** GET Likes: the titles not on ViewLok (newest first), then those on it (most recently played first); 503 when the library does not answer. */
  list: (c: JellyCrowdClient, signal?: Signal) => c.get<LikeEntry[]>('/Likes', undefined, signal),
  /** POST Likes: the entry (ItemId when on ViewLok). */
  add: (c: JellyCrowdClient, body: WatchlistItemDto, signal?: Signal) => c.post<LikeEntry>('/Likes', body, signal),
  /** POST Likes/Remove: 204, liked or not. */
  remove: (c: JellyCrowdClient, body: WatchlistItemDto, signal?: Signal) => c.post<void>('/Likes/Remove', body, signal),
};

/** An entry as the server would keep it, when its answer cannot be read (whether it is on ViewLok is then unknown). */
const entryOf = (body: WatchlistItemDto, nowMs: number): LikeEntry => ({
  TmdbId: body.TmdbId, MediaType: body.MediaType, Title: body.Title, PosterPath: body.PosterPath ?? null, ReleaseDate: body.ReleaseDate ?? null,
  AddedAt: new Date(nowMs).toISOString(),
});

const store = createWatchlistStore<LikeEntry>({
  list: (signal) => likesApi.list(lokviewServer, signal),
  add: (body) => likesApi.add(lokviewServer, body),
  remove: (body) => likesApi.remove(lokviewServer, body),
}, Date.now, entryOf);

/** The member's likes for a screen (see useTitleList); `enabled`: the catalogue is open to them. */
export const useLikes = (enabled: boolean, maxAgeMs?: number) => useTitleList(store, enabled, maxAgeMs);

/** A heart changed elsewhere (the library's): the likes are asked again, if they were. */
export function refreshLikes(): void {
  const token = sessionStore.token();
  if (token && store.read().token === token) void store.reload(token);
}

/** The liked titles' keys ("movie:603"), asked when not known yet; none when they cannot be: what "Pour toi" leaves out. */
export async function likedKeys(): Promise<Set<string>> {
  const token = sessionStore.token();
  if (!token) return new Set();
  if (store.read().token !== token || !Array.isArray(store.read().entries)) await store.reload(token);
  const { entries } = store.read();
  return new Set(Array.isArray(entries) ? entries.map((e) => titleKey(e.MediaType, e.TmdbId)) : []);
}

/** The liked titles not on ViewLok, as catalogue cards ("J'aime"'s row). */
export function notOnViewLok(entries: readonly LikeEntry[]): CatalogItem[] {
  return entries.filter((e) => !e.ItemId).map((e) => ({
    TmdbId: e.TmdbId, MediaType: e.MediaType, Title: e.Title, PosterPath: e.PosterPath ?? undefined, ReleaseDate: e.ReleaseDate ?? undefined,
    VoteAverage: 0, Available: false, Genres: [], Cast: [], Directors: [], Writers: [], Requested: false,
  }));
}
