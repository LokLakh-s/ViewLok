// Recherche, "Tout le catalogue": JellyCrowd's TMDB catalogue, to find what is not on ViewLok
// yet and request it (moved here from Découvrir). Without words: films or series, genres (several
// at once), and JellyCrowd's filters (Web/catalog.js: years, rating, seasons, original language,
// country, sort, a platform, a person's filmography; lib/jellycrowd/discoverFilters.ts) in a
// panel, each active one a removable chip (each genre too), one "Réinitialiser" / "Tout effacer"
// for all of them, all of it in the address (?mode=catalog&type=tv&genre=18,35&minYear=1990…).
// With words: the catalogue's search. Each card says where its title stands for this member: in
// the library, requested by them (and how far), or requestable.
//
// Asked 15/10/2026: the genres wrap on a computer (ui/filters/GenreRow.tsx), the padlock keeps the
// filters and the sort, "Masquer" leaves out what is on ViewLok or what the member asked for (the
// app does it, page by page: CatalogGrid's `keep`), a film's length and a series' status (discoverFilters.ts).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { catalogLocale, jellycrowd, jellycrowdApi } from '@/lib/jellycrowd';
import { enabledMediaTypes, type CatalogAccess } from '@/lib/jellycrowd/access';
import {
  FILTER_PARAMS, SORTS, activeChips, clearChip, clearedFilters, filterParams, filteredDiscoverQuery, forOtherType, hasActiveFilters, isGenreChip,
  isHideChip, panelFilters, parseFilters, seasonRangeActive, toggleGenre, type DiscoverFilters, type DiscoverSort,
} from '@/lib/jellycrowd/discoverFilters';
import { platformsOrFallback, providerName } from '@/lib/jellycrowd/providers';
import { isCatalogMediaType } from '@/lib/jellycrowd/routes';
import { cardState, type CardState } from '@/lib/jellycrowd/status';
import type { CatalogItem, CatalogMediaType, Genre, WatchProvider } from '@/lib/jellycrowd/types';
import { useMyRequests } from '@/lib/jellycrowd/useMine';
import { useAsync } from '@/lib/useAsync';
import { Button } from '../kit';
import { useContentWidth, useGutter } from '../layout';
import { Segmented } from '../Segmented';
import { colors, font, space } from '../theme';
import { CatalogGrid, usePagedCatalog } from '../jellycrowd/CatalogGrid';
import { GenreRow } from '../filters/GenreRow';
import { KeepControl, type KeepHandle } from '../filters/KeepControl';
import { ActiveFilters, FiltersButton, type ActiveChip } from '../jellycrowd/filters/FilterBar';
import { FilterSheet } from '../jellycrowd/filters/FilterSheet';
import { chipLabel, sortLabel } from '../jellycrowd/filters/labels';
import { ProviderLogo } from '../jellycrowd/ProviderLogo';
import { SortButton } from '../filters/SortButton';
import { EmptyGrid } from './Grid';

type Visible = Extract<CatalogAccess, { kind: 'visible' }>;
type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Each card's state for this member (its own requests: Requests/Mine). */
export function useCardStates(access: Visible) {
  const mine = useMyRequests(true);
  return useCallback((item: CatalogItem) => cardState(item, mine.index, access.scope), [mine.index, access.scope]);
}

const SORT_ICONS: Record<DiscoverSort, 'flame-outline' | 'star-outline' | 'calendar-outline'> = {
  popularity: 'flame-outline', rating: 'star-outline', release: 'calendar-outline',
};

/** The catalogue's titles for the type, the genres and the filters of the address. */
export function CatalogBrowse({ access, params, setParams, scrollTop, keep }: {
  access: Visible;
  params: Params;
  setParams(next: Record<string, string | undefined>): void;
  /** Back to the top of the page (the grid starts over with each change of filters). */
  scrollTop(): void;
  /** The padlock of the page's filters. */
  keep?: KeepHandle | null;
  /** ViewLok's server answers the catalogue: a film's length and a series' status can be asked. */
}) {
  const gutter = useGutter();
  const narrow = useContentWidth() < 520;
  const year = useMemo(() => new Date().getFullYear(), []);
  const stateOf = useCardStates(access);
  const [panel, setPanel] = useState(false);
  const types = enabledMediaTypes(access.scope);

  // The filters in the address; a filmography is films, and goes when films are not offered (catalog.js, applyPersonFilter).
  const filtersKey = FILTER_PARAMS.map((k) => first(params[k]) ?? '').join('|');
  const filters = useMemo(() => {
    const parsed = parseFilters(params, year);
    return access.scope.movies ? parsed : { ...parsed, person: 0, personName: '' };
  }, [filtersKey, year, access.scope.movies]); // eslint-disable-line react-hooks/exhaustive-deps
  const asked = first(params.type);
  const chosen: CatalogMediaType = isCatalogMediaType(asked) && types.includes(asked) ? asked : types[0] ?? 'movie';
  const type: CatalogMediaType = filters.person ? 'movie' : chosen;

  const genres = useAsync((signal) => jellycrowdApi.genres(jellycrowd, type, catalogLocale(), signal), [type]);
  // None from the server (or a failure): JellyCrowd's own list, as in Découvrir (providers.ts, platformsOrFallback; A-23).
  const providers = useAsync(
    (signal) => jellycrowdApi.providers(jellycrowd, type, catalogLocale(), signal).catch(() => [] as WatchProvider[]).then(platformsOrFallback),
    [type],
  );
  const providerList = providers.data ?? [];

  const query = { mediaType: type, locale: catalogLocale(), filters, year };
  // A new query (but the page) starts over.
  const key = JSON.stringify(filteredDiscoverQuery({ ...query, page: 0 }));
  const paged = usePagedCatalog((page, signal) => jellycrowdApi.filteredDiscover(jellycrowd, { ...query, page }, signal), [key],
    { sparse: seasonRangeActive(type, filters) });

  const setFilters = (next: DiscoverFilters) => setParams(filterParams(next, year));
  // Back to the top when the grid starts over on other filters.
  const shownKey = JSON.stringify(filterParams(filters, year));
  const lastKey = useRef(shownKey);
  useEffect(() => {
    if (shownKey === lastKey.current) return;
    lastKey.current = shownKey;
    scrollTop();
  }, [shownKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const onType = (next: CatalogMediaType) => {
    if (next === type && !filters.person) return;
    setParams({ ...filterParams(forOtherType(filters, year), year), type: next === types[0] ? undefined : next });
  };

  const platform = filters.provider ? providerList.find((p) => p.Id === filters.provider) ?? null : null;
  const genreName = (id: number) => genres.data?.find((g) => g.Id === id)?.Name ?? null;
  const chips: ActiveChip[] = activeChips(type, filters, year).map((k) => ({
    key: k,
    label: chipLabel(k, filters, providerName(providerList, filters.provider), genreName),
    leading: k === 'provider' && platform?.LogoPath ? <ProviderLogo path={platform.LogoPath} name={platform.Name} size={22} />
      : k === 'person' ? <View style={{ paddingLeft: 4 }}><Ionicons name="person-outline" size={14} color={colors.accent} /></View>
        : isGenreChip(k) ? <View style={{ paddingLeft: 4 }}><Ionicons name="pricetag-outline" size={13} color={colors.accent} /></View>
          : isHideChip(k) ? <View style={{ paddingLeft: 4 }}><Ionicons name="eye-off-outline" size={14} color={colors.accent} /></View> : undefined,
    onRemove: () => setFilters(clearChip(filters, k, year)),
  }));
  // Everything back to the start, genres and person included; the type and the sort stay (catalog.js, resetFilters; A-53).
  const clearAll = () => setFilters(clearedFilters(filters, year));
  // "Masquer": what this member sees as on ViewLok, or as asked for by them (the cards' own states).
  const hideLibrary = filters.hide.includes('library');
  const hideMine = filters.hide.includes('mine');
  const keepItem = hideLibrary || hideMine
    ? (item: CatalogItem) => {
      const state = stateOf(item);
      return !((hideLibrary && state.kind === 'available') || (hideMine && state.kind === 'requested'));
    }
    : undefined;
  const title = filters.person
    ? t('explore.filmography.title', { name: filters.personName || t('explore.filmography.unnamed') })
    : hasActiveFilters(type, filters, year) ? t('explore.filters.filtered') : t('search.catalog.label');
  const sortOptions = SORTS.map((s) => ({ key: s, label: sortLabel(s), icon: SORT_ICONS[s], hint: t(`search.sort.catalogHints.${s}`) }));

  return (
    <View role="region" aria-label={title} style={{ gap: space.lg }}>
      <View style={{ paddingHorizontal: gutter, gap: space.md }}>
        {filters.person ? (
          <View style={{ gap: space.xs }}>
            <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title - 2, fontWeight: '700' }}>{title}</Text>
            <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('explore.filmography.note')}</Text>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          {types.length > 1 ? (
            <Segmented label={t('catalog.discover.typeChoice')} value={type} onChange={onType}
              options={types.map((m) => ({ value: m, label: t(m === 'tv' ? 'catalog.discover.series' : 'catalog.discover.movies') }))} />
          ) : null}
          <View style={{ flex: 1 }} />
          <SortButton title={t('explore.filters.sort')} value={filters.sort} direction={null} options={sortOptions} compact={narrow}
            buttonLabel={t('search.sort.buttonPlain', { sort: sortLabel(filters.sort) })} onPick={(sort) => setFilters({ ...filters, sort })} />
          {keep ? <KeepControl keep={keep} compact={narrow} /> : null}
          <FiltersButton count={panelFilters(type, filters, year).length + (filters.provider ? 1 : 0)} compact={narrow} onPress={() => setPanel(true)} />
        </View>
        {genres.data && genres.data.length > 0 && (
          <GenreRow label={t('search.filters.genres')} allLabel={t('catalog.discover.allGenres')} selected={filters.genres}
            options={genres.data.map((g: Genre) => ({ value: g.Id, label: g.Name }))}
            onToggle={(id) => setFilters(toggleGenre(filters, id))} onAll={() => setFilters({ ...filters, genres: [] })} />
        )}
        <ActiveFilters chips={chips} onClearAll={clearAll} />
      </View>
      {!paged.loading && !paged.error && paged.items.length === 0 ? (
        <View style={{ paddingHorizontal: gutter }}>
          <EmptyGrid icon="funnel-outline" text={t('search.catalog.empty')} hint={chips.length ? t('search.catalog.emptyHint') : null}>
            {chips.length ? <Button kind="secondary" icon="close-circle-outline" title={t('explore.filters.clearAll')} onPress={clearAll} /> : null}
          </EmptyGrid>
        </View>
      ) : (
        <CatalogGrid paged={paged} stateOf={stateOf} emptyText={t('search.catalog.empty')} label={title} keep={keepItem} />
      )}
      {panel && (
        <FilterSheet type={type} filters={filters} year={year} providers={providerList} onChange={setFilters} onReset={clearAll}
          onClose={() => setPanel(false)} />
      )}
    </View>
  );
}

/** The catalogue's search, a page at a time (no filters: JellyCrowd's Search takes none). */
export function CatalogSearchResults({ term, stateOf }: { term: string; stateOf(item: CatalogItem): CardState }) {
  const gutter = useGutter();
  const paged = usePagedCatalog((page, signal) => jellycrowdApi.search(jellycrowd, term, page, catalogLocale(), signal), [term]);
  const title = t('catalog.discover.results', { query: term });
  return (
    <View role="region" aria-label={title} style={{ gap: space.lg }}>
      <View style={{ paddingHorizontal: gutter }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title - 2, fontWeight: '700' }}>{title}</Text>
      </View>
      <CatalogGrid paged={paged} stateOf={stateOf} emptyText={t('catalog.discover.noResults', { query: term })} label={title} />
    </View>
  );
}
