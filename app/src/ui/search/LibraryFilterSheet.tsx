// The library's filters ("Sur ViewLok"), in the filter panel: every filter Jellyfin 12.1's
// GET /Items offers for films and series (lib/search/libraryFilters.ts), each with the values
// this member's titles actually have (GET /Items/Filters, /Items/Filters2, /Studios). A
// section without values is left out. Each change applies at once and goes in the address.
// The genres and "J'aime" are over the grid (ui/filters/GenreRow.tsx, the bar), as in the
// catalogue; "Vus ou non" (one choice) and "En cours" (on or off) are apart, so that they do
// not look alike (asked 15/10/2026).

import { Text, View } from 'react-native';
import { t } from '@/i18n';
import type { BaseItem } from '@/lib/jellyfin/types';
import {
  FEATURES, LIBRARY_MIN_YEAR, MIN_RATINGS, QUALITIES, SERIES_STATUSES, toggle, type Feature, type LibraryFilters, type Quality, type SeriesStatus,
} from '@/lib/search/libraryFilters';
import { CheckChip, MultiChips } from '../filters/Choices';
import { FilterPanel, PanelSection } from '../filters/Panel';
import { Chips } from '../jellycrowd/Controls';
import { formatYear } from '../jellycrowd/filters/labels';
import { RangeSlider } from '../jellycrowd/filters/RangeSlider';
import { colors, font, space } from '../theme';
import { featureLabel, qualityLabel, statusLabel } from './libraryLabels';
import { PersonPicker } from './PersonPicker';

/** The values to choose from (each list may be empty). */
export interface LibraryFilterValues {
  genres: string[];
  tags: string[];
  ratings: string[];
  years: number[];
  audio: { code: string; label: string }[];
  subtitles: { code: string; label: string }[];
  studios: { id: string; name: string }[];
  /** Some of them did not arrive. */
  failed: boolean;
}

export function LibraryFilterSheet({ filters, values, libraries, year, total, onChange, onReset, onClose }: {
  filters: LibraryFilters;
  /** Undefined while they load. */
  values: LibraryFilterValues | undefined;
  /** The libraries the member can narrow to (none or one: no section). */
  libraries: readonly BaseItem[];
  year: number;
  /** How many titles match (the bottom button says it). */
  total: number | null;
  onChange(next: LibraryFilters): void;
  onReset: (() => void) | null;
  onClose(): void;
}) {
  const f = filters;
  const v = values;
  // The years' track: those of the titles, the ends meaning "no bound" (the address keeps none).
  const known = v?.years.length ? [Math.min(...v.years), Math.max(...v.years)] : [LIBRARY_MIN_YEAR, year];
  const [trackMin, trackMax] = [Math.max(LIBRARY_MIN_YEAR, known[0]!), Math.min(year, Math.max(known[1]!, known[0]!))];
  const clampYear = (y: number) => Math.min(trackMax, Math.max(trackMin, y));
  return (
    <FilterPanel title={t('explore.filters.title')} onClose={onClose} onReset={onReset}
      doneLabel={total ? t('search.filters.show', { count: total }) : t('search.filters.showResults')}>
      {libraries.length > 1 && (
        <PanelSection title={t('search.filters.library')}>
          <Chips label={t('search.filters.library')} value={f.library} onChange={(library) => onChange({ ...f, library })}
            options={[{ value: '', label: t('search.filters.allLibraries') }, ...libraries.map((l) => ({ value: l.Id, label: l.Name ?? '' }))]} />
        </PanelSection>
      )}
      <PanelSection title={t('search.filters.playedLabel')}>
        <Chips label={t('search.filters.playedLabel')} value={f.played} onChange={(played) => onChange({ ...f, played })}
          options={(['any', 'unplayed', 'played'] as const).map((p) => ({ value: p, label: t(`search.filters.played.${p}`) }))} />
      </PanelSection>
      <PanelSection title={t('search.filters.resumable')}>
        <View role="group" aria-label={t('search.filters.resumable')} style={{ flexDirection: 'row' }}>
          <CheckChip label={t('search.filters.resumableOnly')} on={f.resumable} onPress={() => onChange({ ...f, resumable: !f.resumable })} />
        </View>
      </PanelSection>
      <PanelSection title={t('search.filters.person')} note={t('search.filters.personHint')}>
        <PersonPicker person={f.person} personName={f.personName} onPick={(person, personName) => onChange({ ...f, person, personName })} />
      </PanelSection>
      {trackMax > trackMin && (
        <RangeSlider label={t('search.filters.years')} min={trackMin} max={trackMax} step={1} bigStep={10}
          low={clampYear(f.minYear)} high={clampYear(f.maxYear)}
          format={formatYear} rangeText={(from, to) => t('explore.filters.range', { from, to })}
          lowLabel={t('explore.filters.yearsFrom')} highLabel={t('explore.filters.yearsTo')}
          onCommit={(lo, hi) => onChange({ ...f, minYear: lo <= trackMin ? LIBRARY_MIN_YEAR : lo, maxYear: hi >= trackMax ? year : hi })} />
      )}
      <PanelSection title={t('search.filters.minRating')}>
        <Chips label={t('search.filters.minRating')} value={f.minRating} onChange={(minRating) => onChange({ ...f, minRating })}
          options={[{ value: 0, label: t('search.filters.anyRating') }, ...MIN_RATINGS.map((r) => ({ value: r as number, label: t('search.filters.atLeast', { rating: r }) }))]} />
      </PanelSection>
      {v && v.ratings.length > 0 && (
        <PanelSection title={t('search.filters.ratings')}>
          <MultiChips label={t('search.filters.ratings')} selected={f.ratings}
            options={v.ratings.map((r) => ({ value: r, label: r }))} onToggle={(r) => onChange({ ...f, ratings: toggle(f.ratings, r) })} />
        </PanelSection>
      )}
      {v && v.audio.length > 0 && (
        <PanelSection title={t('search.filters.audio')}>
          <MultiChips label={t('search.filters.audio')} selected={f.audio} collapseAfter={12}
            options={v.audio.map((a) => ({ value: a.code, label: a.label }))} onToggle={(a) => onChange({ ...f, audio: toggle(f.audio, a) })} />
        </PanelSection>
      )}
      {v && v.subtitles.length > 0 && (
        <PanelSection title={t('search.filters.subtitles')}>
          <MultiChips label={t('search.filters.subtitles')} selected={f.subtitles} collapseAfter={12}
            options={v.subtitles.map((a) => ({ value: a.code, label: a.label }))} onToggle={(a) => onChange({ ...f, subtitles: toggle(f.subtitles, a) })} />
        </PanelSection>
      )}
      {f.type === 'series' && (
        <PanelSection title={t('search.filters.seriesStatus')}>
          <MultiChips label={t('search.filters.seriesStatus')} selected={f.seriesStatus}
            options={SERIES_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))}
            onToggle={(s: SeriesStatus) => onChange({ ...f, seriesStatus: toggle(f.seriesStatus, s) })} />
        </PanelSection>
      )}
      {v && v.studios.length > 0 && (
        <PanelSection title={t('search.filters.studios')}>
          <MultiChips label={t('search.filters.studios')} selected={f.studios} collapseAfter={12}
            options={v.studios.map((s) => ({ value: s.id, label: s.name }))} onToggle={(s) => onChange({ ...f, studios: toggle(f.studios, s) })} />
        </PanelSection>
      )}
      {v && v.tags.length > 0 && (
        <PanelSection title={t('search.filters.tags')}>
          <MultiChips label={t('search.filters.tags')} selected={f.tags} collapseAfter={12}
            options={v.tags.map((s) => ({ value: s, label: s }))} onToggle={(s) => onChange({ ...f, tags: toggle(f.tags, s) })} />
        </PanelSection>
      )}
      <PanelSection title={t('search.filters.quality')} note={t('search.filters.qualityNote')}>
        <Chips label={t('search.filters.quality')} value={f.quality} onChange={(quality: Quality) => onChange({ ...f, quality })}
          options={[{ value: 'any' as Quality, label: t('search.filters.anyQuality') }, ...QUALITIES.map((q) => ({ value: q as Quality, label: qualityLabel(q) }))]} />
      </PanelSection>
      <PanelSection title={t('search.filters.features')}>
        <MultiChips label={t('search.filters.features')} selected={f.features}
          options={FEATURES.map((x) => ({ value: x, label: featureLabel(x) }))} onToggle={(x: Feature) => onChange({ ...f, features: toggle(f.features, x) })} />
      </PanelSection>
      {v?.failed ? (
        <View style={{ gap: space.xs }}>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('search.filters.valuesError')}</Text>
        </View>
      ) : null}
    </FilterPanel>
  );
}
