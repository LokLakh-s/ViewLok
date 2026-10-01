// The catalogue's addresses (the rest of the app's are in lib/routes.ts).

import type { Href } from 'expo-router';
import type { CatalogMediaType } from './types';

/** Découvrir: JellyCrowd's rows (its grid, its filters and its search are in Recherche: lib/search/address.ts). */
export const discoverHref = (): Href => '/discover' as Href;

/** A person's filmography: Recherche's catalogue mode, filtered by them (their films: Discover with withPeople). */
export { filmographyHref } from '../search/address';

/** A title of the catalogue: /discover/movie/603, /discover/tv/95396. */
export const titleHref = (mediaType: string, tmdbId: number) =>
  `/discover/${encodeURIComponent(mediaType)}/${encodeURIComponent(String(tmdbId))}` as Href;

export const isCatalogMediaType = (v: unknown): v is CatalogMediaType => v === 'movie' || v === 'tv';

// The member's own pages (ViewLok 0.4.0).
export const watchlistHref = '/watchlist' as Href;
export const calendarHref = '/calendar' as Href;
export const myMediaHref = '/my-media' as Href;
/**
 * « Mes médias » on a request (its card in « En cours », or its title in the library): « Mes demandes » joined it on
 * 22/10/2026 (/requests leads there).
 */
export const requestFocusHref = (requestId: string | null) =>
  (requestId ? `${String(myMediaHref)}?focus=${encodeURIComponent(requestId)}` : myMediaHref) as Href;
export const activityHref = '/activity' as Href;
export const notificationSettingsHref = '/settings/notifications' as Href;
/** The member's viewing preferences (ViewLok's server only). */
export const viewingSettingsHref = '/settings/viewing' as Href;
/** This device's display: the interface's size (any member, any server). */
export const displaySettingsHref = '/settings/display' as Href;
export const guideHref = '/guide' as Href;
/** ViewLok's apps to install (any member, any server): the desktop app's downloads. */
export const appsHref = '/apps' as Href;
/** A parent's children: their wishes, requests and quota, the parent code (ViewLok's server only). */
export const myChildrenHref = '/kids' as Href;

/** A title's page set to request for a child ("Choisir les saisons" of "Mes enfants"). */
export const titleForChildHref = (mediaType: string, tmdbId: number, childId: string) =>
  `${String(titleHref(mediaType, tmdbId))}?for=${encodeURIComponent(childId)}` as Href;
