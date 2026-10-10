// The data of a title's page (library and catalogue), for its components: hooks and
// actions over the app's own clients (titleCalls.ts). The pages and their parts read and
// act only through here, so that moving from JellyCrowd's API to ViewLok's own server
// changes this module and titleCalls.ts, not them.

import { useEffect, useMemo } from 'react';
import { jellycrowd, catalogLocale } from './jellycrowd';
import { mediaTypeEnabled } from './jellycrowd/access';
import type { MediaReviewsDto } from './jellycrowd/comments';
import { catalogTitleOf } from './jellycrowd/libraryTitle';
import { quotaFull } from './jellycrowd/quota';
import { ownsScope, type ClaimOutcome, type ClaimTarget } from './jellycrowd/requestActions';
import type { CatalogItem, CatalogMediaType, MovieShelf, QuotaInfo, RequestRecord, Season } from './jellycrowd/types';
import { useCatalogAccess, useJellyCrowdSettings } from './jellycrowd/useAccess';
import { useMyRequests } from './jellycrowd/useMine';
import { refreshQuota } from './jellycrowd/useQuota';
import { jellyfin } from './jellyfin';
import type { BaseItem } from './jellyfin/types';
import { titleCalls, type LibraryPage } from './titleCalls';
import { useAsync, type AsyncState } from './useAsync';

export type { LibraryPage } from './titleCalls';

const calls = titleCalls({ jellyfin, jellycrowd, locale: catalogLocale });

// ---- the library

/** A library title's page; `reload` asks again (back from the player, marked seen). */
export function useLibraryPage(id: string): AsyncState<LibraryPage> {
  return useAsync((signal) => calls.libraryPage(id, signal), [id]);
}

/** A season's episodes; `refresh` bumped: asked again (back from the player, marked seen). */
export function useSeasonEpisodes(seriesId: string, seasonId: string | null, refresh: number): AsyncState<BaseItem[]> {
  return useAsync((signal) => (seasonId ? calls.seasonEpisodes(seriesId, seasonId, signal) : Promise.resolve([])), [seriesId, seasonId, refresh]);
}

/** Similar titles in the member's libraries: a film's, a series' (none for anything else). */
export function useSimilarTitles(item: BaseItem): BaseItem[] {
  const on = item.Type === 'Movie' || item.Type === 'Series';
  const similar = useAsync((signal) => (on ? calls.similar(item.Id, signal) : Promise.resolve([] as BaseItem[])), [item.Id, on]);
  return similar.data ?? [];
}

/** Marks a film, an episode or a series (all its episodes) seen, or not. */
export const setPlayed = (itemId: string, played: boolean): Promise<void> => calls.setPlayed(itemId, played);

// ---- the catalogue

export function useCatalogDetails(mediaType: CatalogMediaType, tmdbId: number): AsyncState<CatalogItem> {
  return useAsync((signal) => calls.catalogDetails(mediaType, tmdbId, signal), [mediaType, tmdbId]);
}

/** A series' seasons (specials left out); null for a film or when they do not load. */
export function useCatalogSeasons(mediaType: CatalogMediaType, tmdbId: number): AsyncState<Season[] | null> {
  return useAsync((signal) => calls.catalogSeasons(mediaType, tmdbId, signal), [mediaType, tmdbId]);
}

/** The page's own answer of the member's quota (null: none; asked again with `reload`). */
export function useTitleQuota(enabled = true): AsyncState<QuotaInfo | null> {
  return useAsync((signal) => (enabled ? calls.quota(signal) : Promise.resolve(null)), [enabled]);
}

export function useRelatedTitles(mediaType: CatalogMediaType, tmdbId: number): CatalogItem[] {
  return useAsync((signal) => calls.related(mediaType, tmdbId, signal), [mediaType, tmdbId]).data ?? [];
}

/** The films of a saga; none without one. */
export function useSagaTitles(collectionId: number | null | undefined): CatalogItem[] {
  return useAsync((signal) => (collectionId ? calls.saga(collectionId, signal) : Promise.resolve([] as CatalogItem[])), [collectionId]).data ?? [];
}

/** For an administrator: who asked for the title, asked again when `key` changes (a request sent). */
export function useTitleRequesters(mediaType: CatalogMediaType, tmdbId: number, key: number) {
  return useAsync((signal) => calls.requesters(mediaType, tmdbId, signal), [mediaType, tmdbId, key]).data ?? [];
}

// ---- the members' reviews

/** A title's reviews; `enabled` false: nothing asked (reviews off, a child account). */
export function useReviews(mediaType: CatalogMediaType, tmdbId: number, enabled = true): AsyncState<MediaReviewsDto | null> {
  return useAsync((signal) => (enabled ? calls.reviews(mediaType, tmdbId, signal) : Promise.resolve(null)), [mediaType, tmdbId, enabled]);
}

export const postReview = calls.postReview;
export const deleteMyReview = calls.deleteMyReview;
export const moderateReview = calls.moderateReview;

// ---- "Ajouter à mes médias"

/** What a page's claims tell each other: what the member owns has changed. */
const claimed = new Set<() => void>();

/** Calls `reload` whenever a claim of a title page went through (another button's, a season's). */
export function useOnClaimed(reload: () => void) {
  useEffect(() => {
    const fn = () => reload();
    claimed.add(fn);
    return () => { claimed.delete(fn); };
  }, [reload]);
}

/**
 * Adds a title (or a season) to the member's media; once it went through (or it was theirs
 * already), the quota is asked again (the avatar's ring, the menus) and the page's other
 * claims look again.
 */
export async function claimTitle(target: ClaimTarget): Promise<ClaimOutcome> {
  const outcome = await calls.claim(target);
  if (outcome === 'added' || outcome === 'already') {
    void refreshQuota();
    claimed.forEach((fn) => fn());
  }
  return outcome;
}

/**
 * What ViewLok files a library film as (« Documentaire », « Spectacle »: gateway/src/catalog/shelves.ts, 15/11/2026),
 * read on its catalogue page; null for a film, a series, or while not known.
 */
export function useMovieShelf(title: { mediaType: CatalogMediaType; tmdbId: number } | null): MovieShelf | null {
  const movie = title?.mediaType === 'movie' ? title.tmdbId : 0;
  const details = useAsync((signal) => (movie ? calls.catalogDetails('movie', movie, signal).catch(() => null) : Promise.resolve(null)), [movie]);
  return details.data?.Shelf ?? null;
}

// ---- JellyCrowd on a library title's page

export interface LibraryCrowd {
  /** The title in the catalogue, when it is shown to the member (found by its TMDB id). */
  title: { mediaType: CatalogMediaType; tmdbId: number; name: string } | null;
  /** "Ajouter à mes médias" for the title (season null) or one season; null when not offered (yet). */
  claim(season: number | null): ClaimTarget | null;
  owns(target: ClaimTarget): boolean;
  quotaFull: boolean;
  /** The reviews (null: off, a child account, no TMDB id). */
  reviews: AsyncState<MediaReviewsDto | null> | null;
  /** "Signaler un problème": never for a child account (its parents file them, decided 03/10/2026). */
  reportable: boolean;
  /** This member's requests (all titles; none when the catalogue is not theirs), and reloading them with the quota. */
  requests: readonly RequestRecord[];
  refresh(): void;
}

/**
 * What JellyCrowd adds to a library title's page in jellyfin-web (Web/header.js): "Ajouter à
 * mes médias" on a film, a series or a season (maybeInjectClaimButton: not when owned,
 * disabled when the quota is full), the reviews (maybeInjectDetailReviews: when the admin
 * turned them on, never for a child account), "Signaler un problème". One answer of each
 * for the page (the hero's average and the reviews' section share theirs).
 */
export function useLibraryCrowd(item: BaseItem | null): LibraryCrowd {
  const { access } = useCatalogAccess();
  const settings = useJellyCrowdSettings();
  const found = catalogTitleOf(item);
  const visible = access.kind === 'visible' && found !== null;
  const typeOn = visible && access.kind === 'visible' && mediaTypeEnabled(access.scope, found.mediaType);
  const mine = useMyRequests(typeOn);
  const quota = useTitleQuota(typeOn);
  useOnClaimed(mine.reload);
  const reviewsOn = visible && settings?.commentsEnabled === true && !(access.kind === 'visible' && access.isChild);
  const reviews = useReviews(found?.mediaType ?? 'movie', found?.tmdbId ?? 0, reviewsOn);
  const name = item?.Name ?? '';
  const title = useMemo(() => (visible && found ? { ...found, name } : null), [visible, found?.mediaType, found?.tmdbId, name]); // eslint-disable-line react-hooks/exhaustive-deps
  // Once the member's requests and quota are known (a failed load leaves the claim live: the server decides).
  const ready = typeOn && mine.loaded && quota.data !== undefined;
  return {
    title,
    claim: (season) => (ready && title && (season === null || title.mediaType === 'tv')
      ? { mediaType: title.mediaType, tmdbId: title.tmdbId, title: title.name, season }
      : null),
    owns: (target) => ownsScope(mine.requests, target),
    quotaFull: quotaFull(quota.data),
    reviews: reviewsOn ? reviews : null,
    reportable: visible && !(access.kind === 'visible' && access.isChild),
    requests: mine.requests,
    refresh: () => {
      mine.reload();
      quota.reload();
    },
  };
}
