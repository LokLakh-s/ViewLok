// The catalogue's filters (Recherche, "Tout le catalogue"), in the filter panel (ui/filters/Panel.tsx).
// The controls and their defaults are JellyCrowd's (Web/catalog.js: sort, years, rating,
// seasons for series, original language, country); each change applies at once, as there,
// and stays in the address. The streaming platform, which JellyCrowd picks from its row of
// platforms, is offered here too (the region's, for the type browsed).
//
// Asked 15/10/2026: the sort is left to its button (it was here twice); "Masquer" leaves out what
// is on ViewLok or what the member asked for; a film's length and a series' status.

import { Text, View } from 'react-native';
import { t } from '@/i18n';
import {
  AIRING_STATUSES, FILTER_COUNTRIES, FILTER_LANGUAGES, HIDDEN_KINDS, MAX_RATING, MAX_RUNTIME, MIN_YEAR, RATING_STEP, RUNTIME_STEP, SEASONS_RANGE_MAX,
  formatRuntimeBound, formatSeasonBound, hasActiveFilters, seasonRangeActive, type AiringStatus, type DiscoverFilters, type HiddenKind,
} from '@/lib/jellycrowd/discoverFilters';
import type { CatalogMediaType, WatchProvider } from '@/lib/jellycrowd/types';
import { MultiChips } from '../../filters/Choices';
import { FilterPanel, PanelSection } from '../../filters/Panel';
import { colors, font, space } from '../../theme';
import { Chips } from '../Controls';
import { ProviderLogo } from '../ProviderLogo';
import { airingLabel, countryName, formatRating, formatYear, hiddenLabel, languageName } from './labels';
import { RangeSlider } from './RangeSlider';

const toggled = <T,>(v: readonly T[], x: T, order: readonly T[]): T[] => order.filter((y) => (y === x ? !v.includes(x) : v.includes(y)));

export function FilterSheet({ type, filters, year, providers, onChange, onReset, onClose }: {
  /** The type browsed (the season range is for series). */
  type: CatalogMediaType;
  filters: DiscoverFilters;
  year: number;
  /** The region's platforms for this type (none: no platform section). */
  providers: readonly WatchProvider[];
  /** ViewLok's server answers the catalogue: a film's length, a series' status. */
  onChange(next: DiscoverFilters): void;
  /** "Réinitialiser": everything back to the start, genres and person included (catalog.js, resetFilters; A-53). */
  onReset(): void;
  onClose(): void;
}) {
  const f = filters;
  // A filmography is films: no season range there (catalog.js, syncSeasonFilter).
  const seriesOnly = !f.person && type === 'tv';
  const filmsOnly = !seriesOnly;
  // Shown as soon as anything narrows the catalogue, one filter is enough (A-53).
  const active = hasActiveFilters(type, f, year);
  const languages = [{ value: '', label: t('explore.filters.allLanguages') }, ...FILTER_LANGUAGES.map((c) => ({ value: c as string, label: languageName(c) }))];
  const countries = [{ value: '', label: t('explore.filters.allCountries') }, ...FILTER_COUNTRIES.map((c) => ({ value: c as string, label: countryName(c) }))];
  const platforms = [{ value: 0, label: t('search.catalog.allPlatforms') }, ...providers.map((p) => ({ value: p.Id, label: p.Name }))];
  return (
    <FilterPanel title={t('explore.filters.title')} onClose={onClose} onReset={active ? onReset : null} doneLabel={t('explore.filters.done')}>
      <PanelSection title={t('explore.filters.hide')} note={t('explore.filters.hideNote')}>
        <MultiChips label={t('explore.filters.hide')} selected={f.hide} options={HIDDEN_KINDS.map((h) => ({ value: h, label: hiddenLabel(h) }))}
          onToggle={(h: HiddenKind) => onChange({ ...f, hide: toggled(f.hide, h, HIDDEN_KINDS) })} />
      </PanelSection>
      <RangeSlider label={t('explore.filters.years')} min={MIN_YEAR} max={year} step={1} bigStep={10} low={f.minYear} high={f.maxYear}
        format={formatYear} rangeText={(from, to) => t('explore.filters.range', { from, to })}
        lowLabel={t('explore.filters.yearsFrom')} highLabel={t('explore.filters.yearsTo')}
        onCommit={(minYear, maxYear) => onChange({ ...f, minYear, maxYear })} />
      <RangeSlider label={t('explore.filters.rating')} min={0} max={MAX_RATING} step={RATING_STEP} bigStep={1} low={f.minRating} high={f.maxRating}
        format={formatRating} rangeText={(from, to) => t('explore.filters.range', { from, to })}
        lowLabel={t('explore.filters.ratingFrom')} highLabel={t('explore.filters.ratingTo')}
        onCommit={(minRating, maxRating) => onChange({ ...f, minRating, maxRating })} />
      {filmsOnly && (
        <RangeSlider label={t('explore.filters.runtime')} min={0} max={MAX_RUNTIME} step={RUNTIME_STEP} bigStep={60} low={f.minRuntime} high={f.maxRuntime}
          format={formatRuntimeBound} rangeText={(from, to) => t('explore.filters.range', { from, to })}
          lowLabel={t('explore.filters.runtimeFrom')} highLabel={t('explore.filters.runtimeTo')}
          onCommit={(minRuntime, maxRuntime) => onChange({ ...f, minRuntime, maxRuntime })} />
      )}
      {seriesOnly && (
        <View style={{ gap: space.xs }}>
          <RangeSlider label={t('explore.filters.seasons')} min={1} max={SEASONS_RANGE_MAX} step={1} bigStep={5} low={f.minSeasons} high={f.maxSeasons}
            format={formatSeasonBound} rangeText={(from, to) => t('explore.filters.range', { from, to })}
            lowLabel={t('explore.filters.seasonsFrom')} highLabel={t('explore.filters.seasonsTo')}
            onCommit={(minSeasons, maxSeasons) => onChange({ ...f, minSeasons, maxSeasons })} />
          {seasonRangeActive(type, f) && <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('explore.filters.seasonsHint')}</Text>}
        </View>
      )}
      {seriesOnly && (
        <PanelSection title={t('explore.filters.airing')}>
          <MultiChips label={t('explore.filters.airing')} selected={f.airing} options={AIRING_STATUSES.map((a) => ({ value: a, label: airingLabel(a) }))}
            onToggle={(a: AiringStatus) => onChange({ ...f, airing: toggled(f.airing, a, AIRING_STATUSES) })} />
        </PanelSection>
      )}
      {providers.length > 0 && (
        <PanelSection title={t('search.catalog.platform')}>
          <Chips label={t('search.catalog.platform')} value={f.provider} onChange={(provider) => onChange({ ...f, provider })}
            options={platforms} leading={(id) => {
              const p = providers.find((x) => x.Id === id);
              // JellyCrowd's stand-in platforms have no logo: their name alone.
              return p?.LogoPath ? <ProviderLogo path={p.LogoPath} name={p.Name} size={20} /> : null;
            }} />
        </PanelSection>
      )}
      <PanelSection title={t('explore.filters.language')}>
        <Chips label={t('explore.filters.language')} value={f.language} onChange={(language) => onChange({ ...f, language })} options={languages} />
      </PanelSection>
      <PanelSection title={t('explore.filters.country')}>
        <Chips label={t('explore.filters.country')} value={f.country} onChange={(country) => onChange({ ...f, country })} options={countries} />
      </PanelSection>
    </FilterPanel>
  );
}
