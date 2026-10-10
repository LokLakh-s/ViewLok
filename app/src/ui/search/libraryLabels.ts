// What the library's filters say: a language's name, each chip's text, the sort and its
// direction (lib/search/libraryFilters.ts decides which are active).

import { locale, num, t } from '@/i18n';
import { displayName } from '@/lib/jellycrowd/discoverFilters';
import type { Feature, LibraryChip, LibrarySortKey, Quality, SeriesStatus, SortDirection } from '@/lib/search/libraryFilters';

/**
 * A stream language in the reader's language: "fre" → "Français" (Intl.DisplayNames knows
 * ISO 639-2 codes); else the server's own name ("Klingon (tlh)"), else the code.
 */
export function languageLabel(code: string, serverName?: string | null): string {
  if (code === 'und') return t('search.filters.undetermined');
  const name = displayName(code, 'language', locale());
  if (name !== code && name.toLowerCase() !== 'root') return name;
  return serverName?.trim() || code;
}

export const qualityLabel = (q: Exclude<Quality, 'any'>) => t(`search.filters.qualities.${q}`);
export const statusLabel = (s: SeriesStatus) => t(`search.filters.statuses.${s}`);
export const featureLabel = (f: Feature) => t(`search.filters.featureNames.${f}`);
export const sortKeyLabel = (s: LibrarySortKey) => t(`search.sort.keys.${s}`);
export const directionLabel = (s: LibrarySortKey, d: SortDirection) => t(`search.sort.directions.${s}.${d}`);

/** What the values of the chips stand for, when the address alone does not say it. */
export interface ChipNames {
  library(id: string): string | null;
  studio(id: string): string | null;
  language(code: string): string;
  /** The person chosen (the address carries the name). */
  person(id: string): string;
}

export function libraryChipLabel(chip: LibraryChip, names: ChipNames, years: { from: number; to: number }): string {
  const v = chip.value;
  switch (chip.kind) {
    case 'library': return names.library(v) ?? t('search.chips.library');
    case 'played': return t(v === 'played' ? 'search.filters.played.played' : 'search.filters.played.unplayed');
    case 'favorite': return t('search.chips.favorite');
    case 'resumable': return t('search.chips.resumable');
    case 'person': return t('search.chips.person', { name: names.person(v) });
    case 'genre': return v;
    case 'years': return t('search.chips.years', { from: String(years.from), to: String(years.to) });
    case 'minRating': return t('search.chips.minRating', { rating: num(Number(v), { maximumFractionDigits: 1 }) });
    case 'rating': return t('search.chips.rating', { name: v });
    case 'audio': return t('search.chips.audio', { name: names.language(v) });
    case 'subtitles': return t('search.chips.subtitles', { name: names.language(v) });
    case 'studio': return names.studio(v) ?? t('search.chips.studio');
    case 'tag': return t('search.chips.tag', { name: v });
    case 'seriesStatus': return statusLabel(v as SeriesStatus);
    case 'quality': return t('search.chips.quality', { name: qualityLabel(v as Exclude<Quality, 'any'>) });
    case 'feature': return t(`search.chips.features.${v as Feature}`);
  }
}
