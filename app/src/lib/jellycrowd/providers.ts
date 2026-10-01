// Streaming platforms, as JellyCrowd's catalogue uses them (LokLakh-s/JellyCrowd 1.4.3.0,
// Web/catalog.js: loadProviders, buildRowQueue, providerRowPath): GET
// Catalog/Providers/{movie|tv} lists the platforms of the reader's region (TMDB's, most
// prominent first: Api/CatalogController.cs, Providers; Models/WatchProvider.cs); the first
// 15 make the picker, the first 4 get a row of their own, each the platform's most popular
// titles (Discover with watchProviders + watchRegion). When the server has none (an empty
// answer or a failure), JellyCrowd's own hard-coded list stands in, without logos
// (catalog.js, PLATFORMS and platformList; JellyCrowd 1.5.0.0, Web/catalog.js:1383-1401).
//
// Pure, tested in test/jellycrowd-explore.test.ts.

import type { Query } from '../jellyfin/urls';
import type { ContentLocale } from './locale';
import type { CatalogMediaType, WatchProvider } from './types';

/** How many platforms the picker offers (catalog.js keeps 15). */
export const PLATFORM_LIST_MAX = 15;
/** How many get a row of their own (catalog.js: platformList().slice(0, 4)). */
export const PLATFORM_ROWS = 4;

/**
 * The platforms to offer: each once (its first entry), named, by display priority (lower
 * first; equal ones as the server sent them), at most PLATFORM_LIST_MAX.
 */
export function platformList(providers: readonly WatchProvider[] | null | undefined): WatchProvider[] {
  const seen = new Set<number>();
  const kept = (providers ?? []).filter((p) => {
    if (!p || !(p.Id > 0) || !String(p.Name ?? '').trim() || seen.has(p.Id)) return false;
    seen.add(p.Id);
    return true;
  });
  return kept
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (a.p.DisplayPriority ?? 0) - (b.p.DisplayPriority ?? 0) || a.i - b.i)
    .map(({ p }) => p)
    .slice(0, PLATFORM_LIST_MAX);
}

/**
 * JellyCrowd's stand-in when Catalog/Providers gives nothing (catalog.js, PLATFORMS): TMDB's
 * ids of the big five, names only (no logo path: the chips show their name alone).
 */
export const FALLBACK_PLATFORMS: readonly WatchProvider[] = [
  { Id: 8, Name: 'Netflix', DisplayPriority: 0 },
  { Id: 119, Name: 'Prime Video', DisplayPriority: 1 },
  { Id: 337, Name: 'Disney+', DisplayPriority: 2 },
  { Id: 350, Name: 'Apple TV+', DisplayPriority: 3 },
  { Id: 1899, Name: 'Max', DisplayPriority: 4 },
];

/** The platforms to offer, or JellyCrowd's stand-in list when the server has none (catalog.js, platformList). */
export function platformsOrFallback(providers: readonly WatchProvider[] | null | undefined): WatchProvider[] {
  const list = platformList(providers);
  return list.length ? list : [...FALLBACK_PLATFORMS];
}

/** The platforms that get a row. */
export const platformRows = (list: readonly WatchProvider[]): WatchProvider[] => list.slice(0, PLATFORM_ROWS);

/** A platform's name in the list, or null when it is not there (another region, another type). */
export const providerName = (list: readonly WatchProvider[], id: number): string | null => list.find((p) => p.Id === id)?.Name ?? null;

/** GET Catalog/Providers/{type}: the region picks the platforms, the language their names. */
export const providersQuery = (l: ContentLocale): Query => ({ region: l.region, language: l.language });

/** GET Catalog/Discover for a platform's row: its most popular titles, first page (catalog.js, providerRowPath). */
export function providerRowQuery(mediaType: CatalogMediaType, providerId: number, l: ContentLocale): Query {
  return {
    mediaType, language: l.language, region: l.region, sortBy: 'popularity', page: 1,
    watchProviders: String(providerId), watchRegion: l.region,
  };
}
