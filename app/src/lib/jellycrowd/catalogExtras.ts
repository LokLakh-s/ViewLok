// What JellyCrowd's catalogue shows beyond the basics, as its own pages do (LokLakh-s/JellyCrowd,
// 1.5.0.0, Web/catalog.js; docs/inventaire-jellycrowd/A-catalogue-demandes.md):
//
//   rows        "Les mieux notés" and "Science-fiction" in Découvrir, each with its
//               "Voir plus" (buildRowQueue; A-25, A-26); ViewLok's "Documentaires" and "Spectacles" (27/10/2026)
//   ratings     TMDB's on a card (renderCard, formatRating; A-57), the members' average in a
//               title's header (buildCommentsSection, the "internal rating" chip; A-62)
//   facts       a title's full release date, a series' episode runtime (openModal; A-61)
//   requests    for an administrator, who asked for a title (appendAdminMediaInfo; GET
//               Requests/Media/{type}/{tmdbId}, Api/RequestsController.cs, Media; A-71)
//   grids       what a screen reader hears when a page of titles comes in (catalog.html's
//               aria-live feed; A-135)
//
// Pure, tested in test/catalog-extras.test.ts.

import { num } from '@/i18n';
import type { Query } from '../jellyfin/urls';
import type { JellyCrowdClient } from './client';
import type { ContentLocale } from './locale';
import type { CatalogItem, CatalogMediaType } from './types';

// ---- Découvrir's last rows (catalog.js, buildRowQueue)

/**
 * The science-fiction genre: TMDB's films' "Science Fiction" (878), which ViewLok's server also takes for the series of
 * science fiction alone (TMDB has them merged with fantasy: splitTvGenres, 20/10/2026).
 */
export const sciFiGenre = (_mediaType: CatalogMediaType): number => 878;

/** "Les mieux notés": Discover by rating, first page (baseDiscover + sortBy=rating&page=1). */
export function topRatedQuery(mediaType: CatalogMediaType, l: ContentLocale): Query {
  return { mediaType, language: l.language, region: l.region, sortBy: 'rating', page: 1 };
}

/**
 * « Documentaires » (TMDB's genre) and « Spectacles » (ViewLok's own genre, 27/10/2026: its server asks TMDB for the
 * stand-up keywords instead; gateway/src/tmdb.ts, STAND_UP_GENRE): two rows of Découvrir. Asked of the catalogue, they go
 * to the Documentaires and Humoristes libraries (a film; a series stays in Séries).
 */
export const DOCUMENTARY_GENRE = 99;
export const STAND_UP_GENRE = 9716;

/** A genre's row: Discover by popularity in it, first page. */
export function genreQuery(mediaType: CatalogMediaType, l: ContentLocale, genre: number): Query {
  return { mediaType, language: l.language, region: l.region, sortBy: 'popularity', page: 1, genres: String(genre) };
}

/** "Science-fiction": Discover by popularity in the science-fiction genre, first page. */
export function sciFiQuery(mediaType: CatalogMediaType, l: ContentLocale): Query {
  return { mediaType, language: l.language, region: l.region, sortBy: 'popularity', page: 1, genres: String(sciFiGenre(mediaType)) };
}

/** How many titles a row shows (catalog.js, appendRowBlock: items.slice(0, 20)). */
export const ROW_MAX = 20;

export const discoverRowsApi = {
  /** GET Catalog/Discover, sortBy=rating. */
  topRated: (c: JellyCrowdClient, mediaType: CatalogMediaType, l: ContentLocale, signal?: AbortSignal) =>
    c.get<CatalogItem[]>('/Catalog/Discover', topRatedQuery(mediaType, l), signal),
  /** GET Catalog/Discover, genres=878. */
  sciFi: (c: JellyCrowdClient, mediaType: CatalogMediaType, l: ContentLocale, signal?: AbortSignal) =>
    c.get<CatalogItem[]>('/Catalog/Discover', sciFiQuery(mediaType, l), signal),
  /** GET Catalog/Discover, genres=<genre> (Documentaires, Spectacles). */
  genre: (c: JellyCrowdClient, mediaType: CatalogMediaType, genre: number, l: ContentLocale, signal?: AbortSignal) =>
    c.get<CatalogItem[]>('/Catalog/Discover', genreQuery(mediaType, l, genre), signal),
};

// ---- ratings

/** A 0–10 average with one decimal, as the reader writes it ("7,9"); null when there is none (catalog.lib.js, formatRating: n > 0). */
export function formatRating(vote: number | null | undefined): string | null {
  const n = Number(vote);
  if (!Number.isFinite(n) || n <= 0) return null;
  return num(Math.round(n * 10) / 10, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** The members' average for a title's header: shown only once someone rated it (catalog.js: `if (dto.Count)`). */
export function membersRating(dto: { Average: number; Count: number } | null | undefined): { average: string; count: number } | null {
  if (!dto || !(dto.Count > 0)) return null;
  const average = formatRating(dto.Average);
  return average ? { average, count: dto.Count } : null;
}

// ---- a title's facts

/** Minutes as "2 h 15", "2 h" or "45 min" (the parts, for the caller's words). */
export function runtimeParts(minutes: number | null | undefined): { h: number; m: number } | null {
  const total = Math.round(Number(minutes));
  if (!Number.isFinite(total) || total <= 0) return null;
  return { h: Math.floor(total / 60), m: total % 60 };
}

/** A full TMDB date ("2021-09-15"), or null for a bare year, a missing or a malformed one. */
export function fullReleaseDate(value: string | null | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

// ---- who asked for a title (administrators)

/** Models/MediaAdminRequestDto.cs: one request for a title, newest first. */
export interface MediaAdminRequestDto {
  /** The requester's display name (may be empty when the account is gone). */
  UserName: string;
  /** Models/RequestStatus.cs, by name: Pending, Approved, Available, Denied. */
  Status: string;
  /** Season (TV), when the request is for one. */
  Season?: number | null;
  /** Episode (TV), when the request is for one. */
  Episode?: number | null;
  /** UTC. */
  RequestedAt: string;
}

export const mediaRequestsApi = {
  /** GET Requests/Media/{mediaType}/{tmdbId} (RequiresElevation: 403 for a member). */
  list: (c: JellyCrowdClient, mediaType: CatalogMediaType, tmdbId: number, signal?: AbortSignal) =>
    c.get<MediaAdminRequestDto[]>(`/Requests/Media/${encodeURIComponent(mediaType)}/${encodeURIComponent(String(tmdbId))}`, undefined, signal),
};

/** How many members asked: distinct names, as catalog.js counts them (a nameless request counts for none). */
export function requesterCount(list: readonly MediaAdminRequestDto[]): number {
  return new Set(list.map((r) => r.UserName).filter(Boolean)).size;
}

/** What a request covers: "S2", "S2E5", or '' for the whole title (catalog.js: " · S" + season + "E" + episode). */
export function requestScopeTag(r: Pick<MediaAdminRequestDto, 'Season' | 'Episode'>): string {
  if (r.Season === null || r.Season === undefined) return '';
  return `S${r.Season}${r.Episode === null || r.Episode === undefined ? '' : `E${r.Episode}`}`;
}

// ---- grids

/**
 * What to tell a screen reader when a grid grows: the number of titles a page added, and
 * the total; nothing for the first page (the page itself says it) nor when the grid starts
 * over or shrinks.
 */
export function gridAnnouncement(before: number, after: number): { added: number; total: number } | null {
  return before > 0 && after > before ? { added: after - before, total: after } : null;
}
