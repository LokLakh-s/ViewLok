// A library title as JellyCrowd knows it: a Jellyfin film or series by its TMDB id
// (ProviderIds.Tmdb), the way JellyCrowd's header finds it on jellyfin-web's pages
// (Web/header.js: maybeInjectDetailReviews, maybeInjectClaimButton).

import type { BaseItem } from '../jellyfin/types';
import type { CatalogMediaType } from './types';

/**
 * The show a series is shown as, when Sonarr files that show as a season of it (gateway/src/library/mapped-cards.ts:
 * « Monster » holding only « Monster: The Lizzie Borden Story »): its TMDB id, beside the series' own; null else.
 */
export function shownAs(item: Pick<BaseItem, 'ProviderIds'> | null | undefined): string | null {
  const raw = (item?.ProviderIds?.ViewLokShow ?? '').trim();
  return /^\d+$/.test(raw) ? raw : null;
}

export function catalogTitleOf(item: BaseItem | null | undefined): { mediaType: CatalogMediaType; tmdbId: number } | null {
  if (!item) return null;
  const mediaType = item.Type === 'Movie' ? 'movie' : item.Type === 'Series' ? 'tv' : null;
  const raw = shownAs(item) ?? item.ProviderIds?.Tmdb ?? item.ProviderIds?.tmdb;
  const tmdbId = raw && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return mediaType && Number.isInteger(tmdbId) && tmdbId > 0 ? { mediaType, tmdbId } : null;
}
