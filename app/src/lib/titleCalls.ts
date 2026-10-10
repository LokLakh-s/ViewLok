// Every call a title's page makes, in one place, against the clients it is given (the app's
// in titleData.ts, a test's own): its components never hold an API client. Today Jellyfin
// (the library) and JellyCrowd (the catalogue, requests, reviews, claims); when ViewLok's
// own server takes JellyCrowd's place, these calls change, the pages do not.
//
// Tested in test/title.test.ts.

import { adminApi } from './jellycrowd/admin/api';
import { jellycrowdApi } from './jellycrowd/api';
import { mediaRequestsApi } from './jellycrowd/catalogExtras';
import { JellyCrowdError, type JellyCrowdClient } from './jellycrowd/client';
import { commentsApi, reviewPayload, type MediaReviewsDto } from './jellycrowd/comments';
import type { ContentLocale } from './jellycrowd/locale';
import { claimOutcome, claimPayload, requestActionsApi, type ClaimOutcome, type ClaimTarget } from './jellycrowd/requestActions';
import type { CatalogItem, CatalogMediaType, QuotaInfo, Season } from './jellycrowd/types';
import { api } from './jellyfin/api';
import type { JellyfinClient } from './jellyfin/client';
import type { BaseItem } from './jellyfin/types';
import { seriesNext } from './lastWatched';

/** A library title's page: the item, and for a series its next episode and its seasons ('error': they did not load). */
export interface LibraryPage {
  item: BaseItem;
  nextUp: BaseItem | null;
  seasons: BaseItem[] | 'error' | null;
}

/** How many similar titles a page shows. */
export const SIMILAR_COUNT = 16;

export interface TitleClients {
  jellyfin: JellyfinClient;
  jellycrowd: JellyCrowdClient;
  /** The catalogue's language and region, asked when a call needs them. */
  locale(): ContentLocale;
}

type Signal = AbortSignal | undefined;

export function titleCalls({ jellyfin, jellycrowd, locale }: TitleClients) {
  return {
    // ---- the library (Jellyfin)

    /**
     * GET /Items/{id}; a series also its next episode (after the one last watched: lib/lastWatched.ts) and seasons
     * (GET /Shows/{id}/Seasons), side by side.
     */
    async libraryPage(id: string, signal?: Signal): Promise<LibraryPage> {
      const item = await api.item(jellyfin, id, signal);
      if (item.Type !== 'Series') return { item, nextUp: null, seasons: null };
      const [nextUp, seasons] = await Promise.all([
        seriesNext(jellyfin, item.Id, signal).catch(() => null),
        api.seasons(jellyfin, item.Id, signal).then((r) => r.Items as BaseItem[] | 'error', () => 'error' as const),
      ]);
      return { item, nextUp, seasons };
    },
    /** GET /Shows/{id}/Episodes?seasonId=: a season's episodes. */
    seasonEpisodes: (seriesId: string, seasonId: string, signal?: Signal) =>
      api.episodes(jellyfin, seriesId, seasonId, signal).then((r) => r.Items),
    /** GET /Items/{id}/Similar (none when it fails: the row is left out). */
    similar: (itemId: string, signal?: Signal) =>
      api.similar(jellyfin, itemId, SIMILAR_COUNT, signal).then((r) => r.Items.filter((i) => i.Id !== itemId), () => [] as BaseItem[]),
    /** POST (seen) or DELETE (not seen) /UserPlayedItems/{id}. */
    setPlayed: (itemId: string, played: boolean) => api.setPlayed(jellyfin, itemId, played).then(() => undefined),

    // ---- the catalogue (JellyCrowd)

    /** GET Catalog/Details/{type}/{tmdbId}: genres, runtime, credits, collection. */
    catalogDetails: (mediaType: CatalogMediaType, tmdbId: number, signal?: Signal): Promise<CatalogItem> =>
      jellycrowdApi.details(jellycrowd, mediaType, tmdbId, locale(), signal),
    /** A series' seasons, the specials left out; null for a film, or when they do not load. */
    catalogSeasons: (mediaType: CatalogMediaType, tmdbId: number, signal?: Signal): Promise<Season[] | null> =>
      (mediaType === 'tv'
        ? jellycrowdApi.seasons(jellycrowd, tmdbId, locale(), signal).then((s) => s.filter((x) => x.SeasonNumber !== 0), () => null)
        : Promise.resolve(null)),
    /** GET Quota/Me (null when it does not answer: the server decides then). */
    quota: (signal?: Signal): Promise<QuotaInfo | null> => jellycrowdApi.quota(jellycrowd, signal).catch(() => null),
    /** TMDB's titles of the same kind (none when it fails). */
    related: (mediaType: CatalogMediaType, tmdbId: number, signal?: Signal) =>
      jellycrowdApi.related(jellycrowd, mediaType, tmdbId, locale(), signal).catch(() => [] as CatalogItem[]),
    /** The films of a saga (none when it fails). */
    saga: (collectionId: number, signal?: Signal) =>
      jellycrowdApi.collection(jellycrowd, collectionId, locale(), signal).catch(() => [] as CatalogItem[]),
    /** For an administrator: who asked for the title (none when it fails, or for a member: 403). */
    requesters: (mediaType: CatalogMediaType, tmdbId: number, signal?: Signal) =>
      mediaRequestsApi.list(jellycrowd, mediaType, tmdbId, signal).catch(() => []),

    // ---- the members' reviews

    reviews: (mediaType: CatalogMediaType, tmdbId: number, signal?: Signal): Promise<MediaReviewsDto> =>
      commentsApi.list(jellycrowd, mediaType, tmdbId, signal),
    /** Posts (or updates) the member's review: 'off' when reviews were turned off meanwhile (403). */
    async postReview(o: { mediaType: CatalogMediaType; tmdbId: number; title: string; text: string; rating: number }): Promise<'posted' | 'off' | 'failed'> {
      try {
        await commentsApi.post(jellycrowd, reviewPayload(o));
        return 'posted';
      } catch (e) {
        return e instanceof JellyCrowdError && e.status === 403 ? 'off' : 'failed';
      }
    },
    deleteMyReview: (id: string) => commentsApi.deleteMine(jellycrowd, id),
    /** An administrator's Hide / Delete of a review (CommentsController, through the Jellyfin client). */
    moderateReview: (id: string, action: 'Hide' | 'Delete') => adminApi.moderateComment(jellyfin, id, action),

    // ---- "Ajouter à mes médias"

    /** POST Requests/Claim, said as its outcome (added, owned already, too big, refused, failed). */
    async claim(target: ClaimTarget): Promise<ClaimOutcome> {
      try {
        await requestActionsApi.claim(jellycrowd, claimPayload(target));
        return 'added';
      } catch (e) {
        return claimOutcome(e instanceof JellyCrowdError ? e.status : 0);
      }
    },
  };
}

export type TitleCalls = ReturnType<typeof titleCalls>;
