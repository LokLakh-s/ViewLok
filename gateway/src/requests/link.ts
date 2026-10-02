// « Relier à un film » (asked 01/11/2026): an administrator marks a request available by naming the library's title
// that answers it. Marking it « Disponible » by hand (Requests/{id}/Edit) told no one and did not last: the next
// reconciliation looks the title up by its TMDB id and, finding none (a documentary put there by hand may have none: NAZA,
// 01/11/2026), put it back to « Approuvée ». So the link is made where the reconciliation looks: the request's TMDB id
// is written on the Jellyfin item (its ProviderIds, nothing else of its card), the library index reads the item again,
// and a reconciliation runs - every request of that title becomes available as if it had arrived by itself: the
// members are told, « Regarder » leads to it, and nothing reverts it while the item stays.

import type { JellyfinClient } from '../jellyfin.js';
import { normalizeId } from '../jellyfin.js';
import type { RequestRecord } from './model.js';
import type { RequestStore } from './store.js';

export interface LinkDeps {
  store: Pick<RequestStore, 'get' | 'updateStatus'>;
  jellyfin: Pick<JellyfinClient, 'fullItem' | 'updateItem'>;
  /** The index reads these items again (a movie), or the whole library (a series: its episodes carry its id). */
  refresh(itemId: string, wholeLibrary: boolean): Promise<void>;
  reconcile(): Promise<unknown>;
}

export type LinkResult =
  | { ok: true; record: RequestRecord; previousTmdbId: string | null }
  | { ok: false; status: 400 | 404; message: string };

/** The item type a request's title is: a film's a Movie, a series' (a season, an episode) its Series. */
export const linkedType = (r: Pick<RequestRecord, 'mediaType'>) => (r.mediaType === 'tv' ? 'Series' : 'Movie');

export async function linkRequest(d: LinkDeps, requestId: string, itemId: string, caller: { id: string }): Promise<LinkResult> {
  const r = d.store.get(requestId);
  if (!r) return { ok: false, status: 404, message: 'Request not found.' };
  const item = await d.jellyfin.fullItem(itemId, caller.id);
  if (!item) return { ok: false, status: 404, message: 'This title is not in the library.' };
  const want = linkedType(r);
  if (item.Type !== want) return { ok: false, status: 400, message: `A ${r.mediaType === 'tv' ? 'series' : 'movie'} is needed for this request.` };
  const ids = { ...((item.ProviderIds ?? {}) as Record<string, string>) };
  const previous = typeof ids.Tmdb === 'string' && ids.Tmdb.trim() ? ids.Tmdb.trim() : null;
  if (previous !== String(r.tmdbId)) {
    await d.jellyfin.updateItem(normalizeId(String(item.Id)) ?? itemId, { ...item, ProviderIds: { ...ids, Tmdb: String(r.tmdbId) } });
  }
  // A denied request is asked again by this: the reconciliation only makes pending and approved ones available.
  if (r.status === 'Denied') d.store.updateStatus(r.id, 'Approved', caller.id);
  await d.refresh(itemId, r.mediaType === 'tv');
  await d.reconcile();
  return { ok: true, record: d.store.get(r.id) ?? r, previousTmdbId: previous === String(r.tmdbId) ? null : previous };
}
