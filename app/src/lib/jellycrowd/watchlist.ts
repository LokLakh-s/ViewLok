// "À voir": the titles a member follows without requesting them (JellyCrowd's "Ma liste").
// Api/WatchlistController.cs; added and removed from a title's page, listed on its own page
// and in a row of Découvrir, as JellyCrowd's catalogue does (Web/catalog.js: watchlistStar,
// the "Ma liste" chip). The entries feed the catalogue's "Pour toi" and, for series, the
// calendar's episodes (Api/CatalogController.cs).

import type { JellyCrowdClient } from './client';
import { titleKey } from './status';
import type { CatalogItem, CatalogMediaType } from './types';

/** Models/WatchlistEntry.cs: GET Watchlist, newest first (and what POST Watchlist answers). */
export interface WatchlistEntry {
  Id: string;
  UserId: string;
  TmdbId: number;
  MediaType: CatalogMediaType | string;
  /** Captured when added. */
  Title: string;
  PosterPath?: string;
  /** "yyyy-MM-dd", captured when added. */
  ReleaseDate?: string;
  /** UTC. */
  AddedAt: string;
}

/** Models/WatchlistItemDto.cs: the body of POST Watchlist and POST Watchlist/Remove. */
export interface WatchlistItemDto {
  TmdbId: number;
  MediaType: CatalogMediaType;
  Title: string;
  PosterPath?: string | null;
  ReleaseDate?: string | null;
}

/** The body for one title, as catalog.js sends it (the remove call reads only the id and type). */
export function watchlistPayload(item: Pick<CatalogItem, 'TmdbId' | 'MediaType' | 'Title' | 'PosterPath' | 'ReleaseDate'>): WatchlistItemDto {
  return {
    TmdbId: item.TmdbId,
    MediaType: item.MediaType as CatalogMediaType,
    Title: item.Title,
    PosterPath: item.PosterPath ?? null,
    ReleaseDate: item.ReleaseDate ?? null,
  };
}

/** The followed titles' keys ("movie:603"). */
export const watchlistKeys = (entries: readonly WatchlistEntry[]) => new Set(entries.map((e) => titleKey(e.MediaType, e.TmdbId)));

/**
 * An entry as a catalogue card: what was captured when it was added. Whether it is in the
 * library now is unknown (the entry does not say): the card then makes no claim.
 */
export function entryAsItem(e: WatchlistEntry): CatalogItem {
  return {
    TmdbId: e.TmdbId, MediaType: e.MediaType, Title: e.Title, PosterPath: e.PosterPath, ReleaseDate: e.ReleaseDate,
    VoteAverage: 0, Available: false, Genres: [], Cast: [], Directors: [], Writers: [], Requested: false,
  };
}

type Signal = AbortSignal | undefined;

export const watchlistApi = {
  /** GET Watchlist: newest first. */
  list: (c: JellyCrowdClient, signal?: Signal) => c.get<WatchlistEntry[]>('/Watchlist', undefined, signal),
  /** POST Watchlist: 200 with the entry (adding one already there keeps one); 400 without a title. */
  add: (c: JellyCrowdClient, body: WatchlistItemDto, signal?: Signal) => c.post<WatchlistEntry>('/Watchlist', body, signal),
  /** POST Watchlist/Remove: 204, there or not. */
  remove: (c: JellyCrowdClient, body: WatchlistItemDto, signal?: Signal) => c.post<void>('/Watchlist/Remove', body, signal),
};
