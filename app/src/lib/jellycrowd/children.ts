// "Mes enfants" (JellyCrowd 1.6's section of "Mes demandes", Web/requests.js: renderChild; served by
// ViewLok's server, Children/Mine): each child of the parent with their wish list, their requests and
// their quota. A wish already requested shows where it stands; otherwise a film is requested for the
// child in one go (Requests/ForChild), a series opens its page set to request for them, to pick seasons.

import type { JellyCrowdClient } from './client';
import { normalizeStatus } from './status';
import type { QuotaInfo, RequestRecord } from './types';
import type { WatchlistEntry } from './watchlist';

/** GET Children/Mine, one per child (ChildrenController.cs, Mine). */
export interface ChildOverview {
  UserId: string;
  Name: string;
  /** 0: all ages. */
  MaxAge: number;
  Wishlist: WatchlistEntry[];
  Requests: RequestRecord[];
  /** ReservedBytes left in: the parent sees what the child's requests reserve. */
  Quota: QuotaInfo;
}

/** How many of a child's requests the page lists (requests.js: the first 20). */
export const CHILD_REQUESTS_SHOWN = 20;

/** catalog.lib.js wishRequest: the child's live request of that title, if any. */
export function wishRequest(requests: readonly RequestRecord[], wish: Pick<WatchlistEntry, 'TmdbId' | 'MediaType'>): RequestRecord | null {
  return requests.find((r) => r.TmdbId === wish.TmdbId && r.MediaType === wish.MediaType && normalizeStatus(r.Status) !== 'Denied') ?? null;
}

/** A request's title with its scope ("Bluey · S2E4"). */
export const requestScopeTitle = (r: Pick<RequestRecord, 'Title' | 'Season' | 'Episode'>) =>
  r.Title + (r.Season != null ? ` · S${r.Season}` : '') + (r.Season != null && r.Episode != null ? `E${r.Episode}` : '');

export const childrenApi = {
  mine: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<ChildOverview[]>('/Children/Mine', undefined, signal),
};
