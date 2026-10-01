// JellyCrowd's member endpoints, as ViewLok calls them. The paths and parameters come from
// LokLakh-s/JellyCrowd, Jellyfin.Plugin.JellyCrowd/Api/*.cs (plugin 1.4.3.0). Every list
// is a plain JSON array; paged endpoints (Discover, Search) take `page` (1-based, TMDB
// pages of 20) and say nothing of a total: an empty page is the end.
//
// The query builders are pure, tested in test/jellycrowd.test.ts.

import type { Query } from '../jellyfin/urls';
import type { JellyCrowdClient } from './client';
import { filteredDiscoverQuery } from './discoverFilters';
import type { ContentLocale } from './locale';
import { providerRowQuery, providersQuery } from './providers';
import type {
  CatalogItem, CatalogMediaType, CreateRequestDto, DownloadStatusDto, Episode, Genre, LanguageSettingDto, QuotaInfo,
  RequestRecord, Season, VisibilitySettingDto, WatchProvider,
} from './types';

/** Items per TMDB page: a shorter page is the last one. */
export const TMDB_PAGE_SIZE = 20;

/** How many titles "Les plus demandés" asks for (the server clamps to 1–30; its default is 12). */
export const POPULAR_LIMIT = 20;

/** Trending and Discover take the region: it picks the certifications of a child account's age filter. */
export function trendingQuery(l: ContentLocale): Query {
  return { language: l.language, region: l.region };
}

export function discoverQuery(o: { mediaType: CatalogMediaType; genreId?: number | null; page: number; locale: ContentLocale }): Query {
  return {
    mediaType: o.mediaType,
    genres: o.genreId ? String(o.genreId) : undefined,
    sortBy: 'popularity',
    page: o.page,
    language: o.locale.language,
    region: o.locale.region,
  };
}

export function searchQuery(term: string, page: number, l: ContentLocale): Query {
  return { query: term, language: l.language, page };
}

type Signal = AbortSignal | undefined;
const seg = (v: string | number) => encodeURIComponent(String(v));

export const jellycrowdApi = {
  // Api/SettingsController.cs
  /** GET Settings/Language (anonymous): request scope, config mode. */
  language: (c: JellyCrowdClient, signal?: Signal) => c.get<LanguageSettingDto>('/Settings/Language', undefined, signal),
  /** GET Settings/Visibility: shown to this member or not, child account. */
  visibility: (c: JellyCrowdClient, signal?: Signal) => c.get<VisibilitySettingDto>('/Settings/Visibility', undefined, signal),

  // Api/CatalogController.cs (503: TMDB not configured or unreachable)
  /** GET Catalog/Trending: the week's trending titles (a child gets an age-filtered film list). */
  trending: (c: JellyCrowdClient, l: ContentLocale, signal?: Signal) =>
    c.get<CatalogItem[]>('/Catalog/Trending', trendingQuery(l), signal),
  /** GET Catalog/Popular: the titles most requested on this server. */
  popular: (c: JellyCrowdClient, l: ContentLocale, signal?: Signal) =>
    c.get<CatalogItem[]>('/Catalog/Popular', { language: l.language, limit: POPULAR_LIMIT }, signal),
  /** GET Catalog/Recommendations: seeded by the member's requests and watchlist; empty without seeds. */
  recommendations: (c: JellyCrowdClient, l: ContentLocale, signal?: Signal) =>
    c.get<CatalogItem[]>('/Catalog/Recommendations', { language: l.language }, signal),
  /** GET Catalog/Genres/{movie|tv} */
  genres: (c: JellyCrowdClient, mediaType: CatalogMediaType, l: ContentLocale, signal?: Signal) =>
    c.get<Genre[]>(`/Catalog/Genres/${seg(mediaType)}`, { language: l.language }, signal),
  /** GET Catalog/Discover: one page, by popularity, of a genre (or all). */
  discover: (c: JellyCrowdClient, q: Parameters<typeof discoverQuery>[0], signal?: Signal) =>
    c.get<CatalogItem[]>('/Catalog/Discover', discoverQuery(q), signal),
  /**
   * GET Catalog/Discover with the filters (discoverFilters.ts): years, rating, seasons (a
   * series page may come back short, or empty, while later ones still match), language,
   * country, sort, platform, person (400: an invalid season range).
   */
  filteredDiscover: (c: JellyCrowdClient, q: Parameters<typeof filteredDiscoverQuery>[0], signal?: Signal) =>
    c.get<CatalogItem[]>('/Catalog/Discover', filteredDiscoverQuery(q), signal),
  /** GET Catalog/Providers/{movie|tv}: the region's streaming platforms, most prominent first. */
  providers: (c: JellyCrowdClient, mediaType: CatalogMediaType, l: ContentLocale, signal?: Signal) =>
    c.get<WatchProvider[]>(`/Catalog/Providers/${seg(mediaType)}`, providersQuery(l), signal),
  /** GET Catalog/Discover for a platform's row: its most popular titles. */
  providerRow: (c: JellyCrowdClient, mediaType: CatalogMediaType, providerId: number, l: ContentLocale, signal?: Signal) =>
    c.get<CatalogItem[]>('/Catalog/Discover', providerRowQuery(mediaType, providerId, l), signal),
  /** GET Catalog/Search: one page; empty for a child account. */
  search: (c: JellyCrowdClient, term: string, page: number, l: ContentLocale, signal?: Signal) =>
    c.get<CatalogItem[]>('/Catalog/Search', searchQuery(term, page, l), signal),
  /** GET Catalog/Details/{movie|tv}/{tmdbId} (404: unknown title). */
  details: (c: JellyCrowdClient, mediaType: CatalogMediaType, tmdbId: number, l: ContentLocale, signal?: Signal) =>
    c.get<CatalogItem>(`/Catalog/Details/${seg(mediaType)}/${seg(tmdbId)}`, { language: l.language }, signal),
  /** GET Catalog/Related/{movie|tv}/{tmdbId}: TMDB's recommendations for one title. */
  related: (c: JellyCrowdClient, mediaType: CatalogMediaType, tmdbId: number, l: ContentLocale, signal?: Signal) =>
    c.get<CatalogItem[]>(`/Catalog/Related/${seg(mediaType)}/${seg(tmdbId)}`, { language: l.language }, signal),
  /** GET Catalog/Collection/{id}: the films of a saga. */
  collection: (c: JellyCrowdClient, collectionId: number, l: ContentLocale, signal?: Signal) =>
    c.get<CatalogItem[]>(`/Catalog/Collection/${seg(collectionId)}`, { language: l.language }, signal),
  /** GET Catalog/Seasons/{tmdbId}: the seasons a series can be requested by (0 = specials). */
  seasons: (c: JellyCrowdClient, tmdbId: number, l: ContentLocale, signal?: Signal) =>
    c.get<Season[]>(`/Catalog/Seasons/${seg(tmdbId)}`, { language: l.language }, signal),
  /** GET Catalog/Episodes/{tmdbId}/{season}: with their air dates. */
  episodes: (c: JellyCrowdClient, tmdbId: number, season: number, l: ContentLocale, signal?: Signal) =>
    c.get<Episode[]>(`/Catalog/Episodes/${seg(tmdbId)}/${seg(season)}`, { language: l.language }, signal),

  // Api/RequestsController.cs
  /** POST Requests: 200 with the record (Pending, Approved, or Pending + HeldForQuota); 400/403/409/422/429. */
  create: (c: JellyCrowdClient, body: CreateRequestDto, signal?: Signal) => c.post<RequestRecord>('/Requests', body, signal),
  /** GET Requests/Mine: the member's requests, newest first. */
  mine: (c: JellyCrowdClient, signal?: Signal) => c.get<RequestRecord[]>('/Requests/Mine', undefined, signal),
  /** GET Requests/Mine/DownloadStatus: live state of the approved ones (empty without Radarr / Sonarr). */
  downloadStatus: (c: JellyCrowdClient, signal?: Signal) =>
    c.get<DownloadStatusDto[]>('/Requests/Mine/DownloadStatus', undefined, signal),

  // Api/QuotaController.cs
  /** GET Quota/Me: used / total (ReservedBytes is 0 for a non-administrator). */
  quota: (c: JellyCrowdClient, signal?: Signal) => c.get<QuotaInfo>('/Quota/Me', undefined, signal),
};
