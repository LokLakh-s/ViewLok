// Whether this member gets the catalogue at all, and what they may request. Decided from
// GET Settings/Language (anonymous: config mode, request scope) and GET Settings/Visibility
// (signed in: the server's own decision for this member, overrides included:
// Services/RequestPolicy.cs, IsVisibleTo).
//
//   visible      the entry points show (Découvrir, Mes demandes, the search section)
//   hidden       no entry point anywhere: not shown to this member
//   unavailable  JellyCrowd does not answer (absent, broken, no network): the entry points
//                stay and say so, the rest of the app works

import { JellyfinError, NetworkError } from '../jellyfin/client';
import { JellyCrowdError } from './client';
import type { CatalogMediaType, LanguageSettingDto, VisibilitySettingDto } from './types';

/** What may be requested here (instance settings; true unless the server says false). */
export interface RequestScope {
  movies: boolean;
  series: boolean;
  /** A whole series. */
  allowSeries: boolean;
  /** A season. */
  allowSeason: boolean;
  /** An episode. */
  allowEpisode: boolean;
  /** A child account: it requests nothing itself, a parent requests for it (JellyCrowd 1.6). */
  noRequests?: boolean;
}

export type CatalogAccess =
  | { kind: 'loading' }
  | { kind: 'visible'; scope: RequestScope; isChild: boolean; isAdmin: boolean;
      /** Settings/Visibility as the server answered it: the bricks read their own fields there (bricks/types.ts). */
      fields?: Readonly<Record<string, unknown>>;
      /** A bad media may be reported (ViewLok's server, 12/11/2026: « Mauvais média », Réglages › Médias signalés). */ badMedia?: boolean }
  | { kind: 'hidden' }
  | { kind: 'unavailable' };

export type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

/**
 * The scope from the settings: a missing flag is on, only an explicit false turns it off.
 * Like the server (RequestPolicy.IsRequestGranularityAllowed) and JellyCrowd's own pages
 * (catalog.lib.js, normalizeRequestScope), all-off is read as all-on: neither films nor
 * series, or no TV granularity at all, would be a misconfiguration.
 */
export function requestScope(s: Partial<LanguageSettingDto>): RequestScope {
  const on = (v: boolean | undefined) => v !== false;
  let movies = on(s.MoviesEnabled);
  let series = on(s.SeriesEnabled);
  if (!movies && !series) movies = series = true;
  let allowSeries = on(s.AllowSeriesRequests);
  let allowSeason = on(s.AllowSeasonRequests);
  let allowEpisode = on(s.AllowEpisodeRequests);
  if (!allowSeries && !allowSeason && !allowEpisode) allowSeries = allowSeason = allowEpisode = true;
  return { movies, series, allowSeries, allowSeason, allowEpisode };
}

export function mediaTypeEnabled(scope: RequestScope, mediaType: CatalogMediaType | string): boolean {
  if (mediaType === 'movie') return scope.movies;
  if (mediaType === 'tv') return scope.series;
  return false;
}

/** The enabled media types, films first. */
export function enabledMediaTypes(scope: RequestScope): CatalogMediaType[] {
  return (['movie', 'tv'] as const).filter((m) => mediaTypeEnabled(scope, m));
}

/** A refusal of this member by the server (not a failure of the server). */
const isRefusal = (e: unknown) => (e instanceof JellyCrowdError || e instanceof JellyfinError) && e.status === 403;

/**
 * The access, from the two settings calls. The authenticated answer wins (it knows this
 * member's overrides); without it, config mode hides (fails closed, as JellyCrowd's header
 * does) and anything else is "unavailable".
 */
export function resolveAccess(language: Settled<LanguageSettingDto>, visibility: Settled<VisibilitySettingDto>): CatalogAccess {
  if (!language.ok) return { kind: 'unavailable' };
  const settings: Partial<LanguageSettingDto> = language.value ?? {};
  if (!visibility.ok) {
    if (settings.Hidden === true || isRefusal(visibility.error)) return { kind: 'hidden' };
    return { kind: 'unavailable' };
  }
  const v: Partial<VisibilitySettingDto> = visibility.value ?? {};
  if (v.Visible === false) return { kind: 'hidden' };
  const isChild = v.IsChild === true;
  return {
    kind: 'visible', scope: { ...requestScope(settings), ...(isChild ? { noRequests: true } : {}) }, isChild, isAdmin: v.IsAdmin === true,
    fields: v as Readonly<Record<string, unknown>>,
    ...(v.BadMedia === true && !isChild ? { badMedia: true } : {}),
  };
}

/** Why a catalogue call failed, for the message: JellyCrowd or TMDB down, no network, or something else. */
export function failureKind(e: unknown): 'unavailable' | 'tmdb' | 'network' | 'notFound' | 'hidden' | 'other' {
  if (e instanceof NetworkError) return 'network';
  if (e instanceof JellyCrowdError) {
    if (e.status === 503) return 'tmdb';
    if (e.status === 404) return 'notFound';
    if (e.status === 403) return 'hidden';
    if (e.status >= 500) return 'unavailable';
  }
  return 'other';
}
