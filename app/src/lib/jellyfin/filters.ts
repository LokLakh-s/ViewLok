// The values a library's filters choose from, as Jellyfin 12.1 gives them (jellyfin/jellyfin,
// tag v12.1): the types are MediaBrowser.Model.Querying.QueryFiltersLegacy and QueryFilters,
// MediaBrowser.Model.Dto.NameGuidPair and NameValuePair (PascalCase JSON); the endpoints are
// Jellyfin.Api/Controllers/FilterController.cs and StudiosController.cs. The user is the token's.

import type { JellyfinClient } from './client';
import type { BaseItem, QueryResult } from './types';
import type { Query } from './urls';

/** GET /Items/Filters (QueryFiltersLegacy.cs). */
export interface QueryFiltersLegacy {
  Genres?: string[];
  Tags?: string[];
  OfficialRatings?: string[];
  Years?: number[];
}

/** NameGuidPair.cs */
export interface NameGuidPair {
  Name?: string;
  Id?: string;
}

/** NameValuePair.cs: a language as the server names it ("French (fre)") and its code ("fre"). */
export interface NameValuePair {
  Name?: string;
  Value?: string;
}

/** GET /Items/Filters2 (QueryFilters.cs). */
export interface QueryFilters {
  Genres?: NameGuidPair[];
  Tags?: string[];
  AudioLanguages?: NameValuePair[];
  SubtitleLanguages?: NameValuePair[];
}

type Signal = AbortSignal | undefined;

export const filtersApi = {
  /** GET /Items/Filters: genres, tags, official ratings and years among these types (parentId, includeItemTypes). */
  legacy: (c: JellyfinClient, query: Query, signal?: Signal) =>
    c.request<QueryFiltersLegacy>('GET', '/Items/Filters', { query, signal }),
  /** GET /Items/Filters2: the audio and subtitle languages (a series': its episodes'). */
  values: (c: JellyfinClient, query: Query, signal?: Signal) =>
    c.request<QueryFilters>('GET', '/Items/Filters2', { query, signal }),
  /** GET /Studios: the studios and networks of these titles. */
  studios: (c: JellyfinClient, query: Query, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', '/Studios', { query, signal }),
};
