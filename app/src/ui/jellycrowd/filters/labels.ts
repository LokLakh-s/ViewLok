// What the catalogue's filters say (Recherche, "Tout le catalogue"): the sort's name, a
// language's or a country's, and each active filter's chip (lib/jellycrowd/discoverFilters.ts
// decides which are active).

import { locale, num, t } from '@/i18n';
import {
  MAX_RUNTIME, displayName, formatRuntimeBound, formatSeasonBound, isAiringChip, isGenreChip, isHideChip, type AiringStatus, type ChipKey, type DiscoverFilters, type DiscoverSort,
  type HiddenKind,
} from '@/lib/jellycrowd/discoverFilters';

export const sortLabel = (s: DiscoverSort) =>
  t(s === 'rating' ? 'explore.filters.sortRating' : s === 'release' ? 'explore.filters.sortRelease' : 'explore.filters.sortPopularity');

export const languageName = (code: string) => displayName(code, 'language', locale());
export const countryName = (code: string) => displayName(code, 'region', locale());

/** A rating as the reader writes it: "6", "6,5". */
export const formatRating = (v: number) => num(v, { maximumFractionDigits: 1 });

/** A year, without a thousands separator. */
export const formatYear = (v: number) => String(Math.round(v));

/** What "Masquer" leaves out, in the panel and on its chip. */
export const hiddenLabel = (h: HiddenKind) => t(`explore.filters.hideNames.${h}`);
export const hiddenChipLabel = (h: HiddenKind) => t(`explore.filters.chipHide.${h}`);
/** A series' state, as the library's "Diffusion" names it. */
export const airingLabel = (a: AiringStatus) => t(`explore.filters.airingNames.${a}`);

/** `genreName`: a genre's name from the loaded list (catalog.js shows "#id" until then). */
export function chipLabel(key: ChipKey, f: DiscoverFilters, providerName: string | null, genreName: (id: number) => string | null = () => null): string {
  if (isGenreChip(key)) {
    const id = Number(key.slice('genre:'.length));
    return genreName(id) ?? `#${id}`;
  }
  if (isHideChip(key)) return hiddenChipLabel(key.slice('hide:'.length) as HiddenKind);
  if (isAiringChip(key)) return airingLabel(key.slice('airing:'.length) as AiringStatus);
  switch (key) {
    case 'person': return f.personName || t('explore.filmography.unnamed');
    case 'provider': return providerName ?? t('explore.filters.chipProvider');
    case 'years': return t('explore.filters.chipYears', { from: formatYear(f.minYear), to: formatYear(f.maxYear) });
    case 'rating': return t('explore.filters.chipRating', { from: formatRating(f.minRating), to: formatRating(f.maxRating) });
    case 'runtime': {
      const range = { from: formatRuntimeBound(f.minRuntime), to: formatRuntimeBound(f.maxRuntime) };
      // One bound only reads as one.
      if (f.minRuntime <= 0) return t('explore.filters.chipRuntimeMax', range);
      if (f.maxRuntime >= MAX_RUNTIME) return t('explore.filters.chipRuntimeMin', range);
      return t('explore.filters.chipRuntime', range);
    }
    case 'seasons': return t('explore.filters.chipSeasons', { from: formatSeasonBound(f.minSeasons), to: formatSeasonBound(f.maxSeasons) });
    case 'language': return t('explore.filters.chipLanguage', { name: languageName(f.language) });
    case 'country': return t('explore.filters.chipCountry', { name: countryName(f.country) });
  }
}
