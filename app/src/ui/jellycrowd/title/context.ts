// What every section of a catalogue title's page gets: the title (TMDB details), what
// this member may do, what they already asked for, and the page's own actions.

import type { ReactNode } from 'react';
import type { RequestScope } from '@/lib/jellycrowd/access';
import type { MediaReviewsDto } from '@/lib/jellycrowd/comments';
import type { AsyncState } from '@/lib/useAsync';
import type { CardState } from '@/lib/jellycrowd/status';
import type { CatalogItem, CatalogMediaType, QuotaInfo, RequestRecord, Season } from '@/lib/jellycrowd/types';

export interface TitleContext {
  /** GET Catalog/Details: genres, runtime, credits, collection. */
  item: CatalogItem;
  mediaType: CatalogMediaType;
  scope: RequestScope;
  isChild: boolean;
  /** A Jellyfin administrator JellyCrowd agrees is one: who asked for the title, the reviews' moderation. */
  isAdmin: boolean;
  /** The members' reviews (GET Comments/{type}/{tmdbId}), for the header's average and the reviews' section; null when off or for a child. */
  reviews: AsyncState<MediaReviewsDto | null> | null;
  /** This member's requests, all titles (GET Requests/Mine). */
  mine: readonly RequestRecord[];
  /** Theirs for this title. */
  mineForTitle: readonly RequestRecord[];
  /** A series' seasons (specials left out); null while loading or for a film. */
  seasons: Season[] | null;
  /** The seasons could not be loaded (a series); `retrySeasons` asks again. */
  seasonsFailed: boolean;
  retrySeasons(): void;
  quota: QuotaInfo | null;
  /** The state of another title's card (related titles, the saga). */
  stateOf(item: CatalogItem): CardState;
  /**
   * Opens the request dialog; for a parent's child, with that child chosen ("Demander pour …"); on one season (its
   * tile's "Demander").
   */
  openRequest(forChild?: string, season?: number): void;
  /** Reloads what a request changes (the member's requests, the quota). */
  refresh(): void;
}

/** One block of the page, in TITLE_SECTIONS order. Returns null when it has nothing to show. */
export interface TitleSection {
  id: string;
  Component(props: { ctx: TitleContext }): ReactNode;
}

/**
 * More that the member may do with the title, added from elsewhere without touching the
 * hero (a parent's "Demander pour <prénom>"…), in TITLE_ACTIONS order: a round button of
 * the action row (ui/title/Actions.tsx, ActionIcon), entries of its "…" menu (MenuItem,
 * MenuLink; call `close` before acting), or both. Each returns null when it does not apply.
 */
export interface TitleAction {
  id: string;
  Button?(props: { ctx: TitleContext }): ReactNode;
  MenuItems?(props: { ctx: TitleContext; close(): void }): ReactNode;
}
