// "Retirer de « Continuer à regarder »" (JellyCrowd 1.6, ContinueWatchingController.cs). Decided on
// 02/10/2026: ViewLok only - ViewLok's server keeps what each member removed (a movie by itself, an
// episode by its show) and forgets a title as soon as it is played again in any app; ViewLok filters
// its own rows "Reprendre" and "À suivre" with that list. Other Jellyfin apps keep showing them.
//
// The rows ask for more items than they show, as JellyCrowd widened Jellyfin's query
// (HiddenResumePolicy.cs: one more per removal, 50 at most), so that they stay full.

import type { JellyCrowdClient } from './client';

/** JellyCrowd's HiddenResumeEntry, as ViewLok's server answers it. */
export interface HiddenResumeEntry {
  ItemId: string;
  /** The show, when an episode removed it. */
  SeriesId?: string | null;
  Title: string;
  HiddenAtUtc: string;
}

/** HiddenResumePolicy.MaxExtra. */
export const MAX_EXTRA = 50;

/** HiddenResumePolicy.ExtraLimit: how many more items a row asks for. */
export const extraLimit = (hiddenCount: number) => Math.min(Math.max(hiddenCount, 0), MAX_EXTRA);

const norm = (id: string | null | undefined) => (id ?? '').replace(/-/g, '').toLowerCase();

/** HiddenResumePolicy.IsHidden: the movie itself, or any episode of a removed show (or the show). */
export function isHidden(item: { Id: string; SeriesId?: string | null }, hidden: readonly HiddenResumeEntry[]): boolean {
  const id = norm(item.Id);
  const series = norm(item.SeriesId);
  return hidden.some((h) => (h.SeriesId ? (series !== '' && series === norm(h.SeriesId)) || id === norm(h.SeriesId) : id === norm(h.ItemId)));
}

/** HiddenResumePolicy.Apply: the removed items dropped, the row back to its length. */
export function withoutHidden<T extends { Id: string; SeriesId?: string | null }>(items: readonly T[], hidden: readonly HiddenResumeEntry[], limit: number): T[] {
  return items.filter((i) => !isHidden(i, hidden)).slice(0, limit);
}

export const continueWatchingApi = {
  /** GET ContinueWatching/Hidden: what the member removed, newest first. */
  hidden: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<HiddenResumeEntry[]>('/ContinueWatching/Hidden', undefined, signal),
  /** POST ContinueWatching/Hide/{itemId} (204; 404 for an item Jellyfin does not have). */
  hide: (c: JellyCrowdClient, itemId: string) => c.post<void>(`/ContinueWatching/Hide/${encodeURIComponent(itemId)}`, undefined),
  /** POST ContinueWatching/Unhide/{itemId} (204; 404 when it was not removed). */
  unhide: (c: JellyCrowdClient, itemId: string) => c.post<void>(`/ContinueWatching/Unhide/${encodeURIComponent(itemId)}`, undefined),
};
