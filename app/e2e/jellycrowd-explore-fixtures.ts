// JellyCrowd's answers for exploring the catalogue further (filters, platforms, cast,
// filmography), shaped as the plugin's C# models serialize (LokLakh-s/JellyCrowd 1.4.3.0,
// Jellyfin.Plugin.JellyCrowd/Models/*.cs), like e2e/jellycrowd-fixtures.ts: PascalCase,
// nulls left out, every non-nullable property present.

import type { CatalogItem, WatchProvider } from '../src/lib/jellycrowd/types';
import * as fx from './jellycrowd-fixtures';

const item = (o: Partial<CatalogItem> & Pick<CatalogItem, 'TmdbId' | 'MediaType' | 'Title'>): CatalogItem => ({
  PosterPath: `/poster-${o.TmdbId}.jpg`, BackdropPath: `/backdrop-${o.TmdbId}.jpg`,
  VoteAverage: 7.1, Available: false, Genres: [], Cast: [], Directors: [], Writers: [], Requested: false,
  ...o,
});

// ---- Models/WatchProvider.cs (Api/CatalogController.cs, Providers: sorted by DisplayPriority)

export const providers: WatchProvider[] = [
  { Id: 8, Name: 'Netflix', LogoPath: '/logo-netflix.jpg', DisplayPriority: 0 },
  { Id: 119, Name: 'Amazon Prime Video', LogoPath: '/logo-prime.jpg', DisplayPriority: 1 },
  { Id: 337, Name: 'Disney Plus', LogoPath: '/logo-disney.jpg', DisplayPriority: 2 },
  { Id: 381, Name: 'Canal+', LogoPath: '/logo-canal.jpg', DisplayPriority: 3 },
  { Id: 350, Name: 'Apple TV+', LogoPath: '/logo-apple.jpg', DisplayPriority: 4 },
  // A platform TMDB has no logo for.
  { Id: 56, Name: 'OCS', DisplayPriority: 5 },
];

/** GET Catalog/Discover with watchProviders: six titles of that platform, one page. */
export function providerPage(mediaType: string, providerId: number, page: number): CatalogItem[] {
  if (page > 1) return [];
  const name = providers.find((p) => p.Id === providerId)?.Name ?? `Plateforme ${providerId}`;
  return Array.from({ length: 6 }, (_, i) => item({
    TmdbId: 700_000 + providerId * 100 + i + (mediaType === 'tv' ? 50 : 0), MediaType: mediaType, Title: `${name} n°${i + 1}`, ReleaseDate: `${2015 + i}-03-01`,
  }));
}

/** GET Catalog/Discover with a season range: the server filters each page afterwards, so pages come back short or empty. */
export function seasonPage(page: number): CatalogItem[] {
  const counts: Record<number, number> = { 1: 3, 2: 0, 3: 2 };
  return Array.from({ length: counts[page] ?? 0 }, (_, i) => item({
    TmdbId: 800_000 + page * 10 + i, MediaType: 'tv', Title: `Mini-série p${page} n°${i + 1}`, ReleaseDate: '2019-05-01',
  }));
}

// ---- Models/CastMember.cs (Catalog/Details: Cast, Directors, Writers)

export const cast = [
  { Id: 1136406, Name: 'Pierre Niney', Character: 'Edmond Dantès', ProfilePath: '/profile-niney.jpg' },
  { Id: 1253360, Name: 'Bastien Bouillon', Character: 'Fernand de Morcerf', ProfilePath: '/profile-bouillon.jpg' },
  { Id: 1379280, Name: 'Anaïs Demoustier', Character: 'Mercédès Herrera', ProfilePath: '/profile-demoustier.jpg' },
  { Id: 24891, Name: 'Laurent Lafitte', Character: 'Gérard de Villefort', ProfilePath: '/profile-lafitte.jpg' },
  // No photo, no role: the initial stands in.
  { Id: 2943145, Name: 'Vassili Schneider', Character: '' },
];

/** GET Catalog/Details: the usual fixture, with a fuller cast and a writer. */
export function details(mediaType: string, tmdbId: number): CatalogItem | null {
  const base = fx.details(mediaType, tmdbId);
  if (!base) return null;
  return {
    ...base,
    Cast: cast,
    Writers: [{ Id: 1000 + tmdbId, Name: 'Matthieu Delaporte', Character: '' }, { Id: 77, Name: 'Alexandre de La Patellière', Character: '' }],
  };
}

/** GET Catalog/Discover with withPeople: the person's films (a single page). */
export function filmography(personId: number, page: number): CatalogItem[] {
  if (page > 1) return [];
  const films = personId === cast[0]!.Id
    ? [['Yves Saint Laurent', '2014-01-08'], ['Frantz', '2016-09-07'], ['Boîte noire', '2021-09-08'], ['Mascarade', '2022-11-01']]
    : [['Un film', '2020-01-01']];
  return films.map(([title, date], i) => item({ TmdbId: 900_000 + i, MediaType: 'movie', Title: title!, ReleaseDate: date! }));
}
