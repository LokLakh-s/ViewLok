// Recherche, "Sur ViewLok", without words: the member's films and series as a grid, every
// filter and the sort done by the server (GET /Items: lib/search/libraryFilters.ts), a page
// after another as the reader scrolls. Above it: the type of title, the sort, "Filtres" (the
// panel) and a removable chip per active filter; all of it in the address.
//
// A library's page (/library/[id]) shows its titles the same way (asked 07/10/2026: « de A à Z
// ou de Z à A », « filtrer les vus/non vus »): `scope` fixes the library (and its type, unless
// it mixes them), and « Tous / Non vus / Vus » stands beside the sort. "J'aime" (/liked) too,
// with `liked`: only what the member liked.
//
// Asked 15/10/2026: the genres as a row over the grid (as in the catalogue), "J'aime" in the
// bar, and the padlock that keeps the filters and the sort (`keep`: lib/search/useKeptFilters.ts).
//
// A saga's parts are films here, its series no series (lib/sagas.ts, 22/10/2026): the parts asked apart and placed
// among the films as the pages come (lib/sagaGrid.ts).

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import { api, errorMessage, isAbort, jellyfin } from '@/lib/jellyfin';
import { filtersApi } from '@/lib/jellyfin/filters';
import type { BaseItem } from '@/lib/jellyfin/types';
import { posterImage } from '@/lib/jellyfin/urls';
import { itemHref } from '@/lib/routes';
import { excludedSeries, holdsParts, mergeParts, partsQuery, SAGA_SORT_FIELDS, sagaSeriesQuery } from '@/lib/sagaGrid';
import { useSagas, type Sagas } from '@/lib/sagas';
import {
  LIBRARY_PAGE, LIBRARY_PARAMS, LIBRARY_SORT_KEYS, clearLibraryChip, clearLibraryFilters, filterValuesQuery, forLibraryType, libraryChips,
  libraryFilterParams, libraryItemsQuery, naturalOrder, nextSort, parseLibraryFilters, studiosQuery, toggle, type LibraryFilters, type LibrarySortKey, type LibraryType,
} from '@/lib/search/libraryFilters';
import { useAsync } from '@/lib/useAsync';
import { PosterCard } from '../Cards';
import { GridScopeProvider, SelectButton } from '../selection/GridScope';
import { Button, ErrorBox, type IconName } from '../kit';
import { cardText } from '../itemText';
import { useContentWidth, useGutter } from '../layout';
import { Segmented } from '../Segmented';
import { colors, font, space } from '../theme';
import { ActiveFilters, FiltersButton, LikedButton } from '../jellycrowd/filters/FilterBar';
import { GenreRow } from '../filters/GenreRow';
import { KeepControl, type KeepHandle } from '../filters/KeepControl';
import { useGridColumns } from '../jellycrowd/CatalogGrid';
import { SortButton } from '../filters/SortButton';
import { EmptyGrid, GridSkeleton } from './Grid';
import { GridAnnouncer } from './GridAnnouncer';
import { useLoadMore } from './infinite';
import { LibraryFilterSheet, type LibraryFilterValues } from './LibraryFilterSheet';
import { directionLabel, languageLabel, libraryChipLabel, sortKeyLabel } from './libraryLabels';

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The libraries a filter can narrow to: films, series, or both (no type: mixed). */
function browsable(view: BaseItem, type: LibraryType): boolean {
  const c = view.CollectionType;
  if (!c) return true;
  return type === 'movie' ? c === 'movies' : type === 'series' ? c === 'tvshows' : c === 'movies' || c === 'tvshows';
}

const SORT_ICONS: Record<LibrarySortKey, IconName> = {
  title: 'text-outline', added: 'add-circle-outline', released: 'calendar-outline', rating: 'star-outline', runtime: 'time-outline',
  played: 'eye-outline', random: 'shuffle-outline',
};

/** The values the panel offers, for this type and library; each source on its own (one failing leaves the rest). */
function useFilterValues(f: Pick<LibraryFilters, 'type' | 'library'>) {
  return useAsync(async (signal): Promise<LibraryFilterValues> => {
    const q = filterValuesQuery(f);
    const [legacy, more, studios] = await Promise.allSettled([
      filtersApi.legacy(jellyfin, q, signal),
      filtersApi.values(jellyfin, q, signal),
      filtersApi.studios(jellyfin, studiosQuery(f), signal),
    ]);
    const l =legacy.status === 'fulfilled' ? legacy.value ?? {} : {};
    const m = more.status === 'fulfilled' ? more.value ?? {} : {};
    const languages = (list: { Name?: string; Value?: string }[] | undefined) =>
      (list ?? []).filter((x) => x.Value).map((x) => ({ code: x.Value!, label: languageLabel(x.Value!, x.Name) }))
        .sort((a, b) => a.label.localeCompare(b.label));
    return {
      genres: l.Genres ?? [],
      tags: l.Tags ?? [],
      ratings: l.OfficialRatings ?? [],
      years: l.Years ?? [],
      audio: languages(m.AudioLanguages),
      subtitles: languages(m.SubtitleLanguages),
      studios: studios.status === 'fulfilled' ? (studios.value?.Items ?? []).filter((s) => s.Name).map((s) => ({ id: s.Id, name: s.Name! })) : [],
      failed: [legacy, more, studios].some((r) => r.status === 'rejected'),
    };
  }, [f.type, f.library]);
}

interface Pages {
  items: BaseItem[];
  total: number | null;
  loading: boolean;
  error: unknown;
  done: boolean;
}

const EMPTY: Pages = { items: [], total: null, loading: true, error: null, done: false };

/** A saga's parts this grid holds, with its filters (lib/sagaGrid.ts); none while they load, or when they cannot. */
function useSagaParts(f: LibraryFilters, year: number, types: readonly string[] | undefined, sagas: Sagas): BaseItem[] {
  const held = holdsParts(f, types, sagas);
  const parts = held ? JSON.stringify(partsQuery(f, sagas, year)) : '';
  const series = held ? JSON.stringify(sagaSeriesQuery(f, sagas)) : '';
  const found = useAsync(async (signal) => {
    if (!held) return [];
    const seriesQuery = sagaSeriesQuery(f, sagas);
    const [items, kept] = await Promise.all([
      api.items(jellyfin, partsQuery(f, sagas, year), signal).then((r) => r.Items),
      seriesQuery ? api.items(jellyfin, seriesQuery, signal).then((r) => new Set(r.Items.map((i) => i.Id))) : Promise.resolve(null),
    ]);
    return kept ? items.filter((i) => i.SeriesId && kept.has(i.SeriesId)) : items;
  }, [parts, series]);
  return held ? found.data ?? [] : [];
}

/** The grid's titles, page after page; a new query starts over. Random: one draw, drawn again on demand. */
function useLibraryPages(f: LibraryFilters, year: number, types: readonly string[] | undefined) {
  const [pages, setPages] = useState<Pages>(EMPTY);
  const [draw, setDraw] = useState(0);
  const inFlight = useRef<AbortController | null>(null);
  // Where the grid stands, read by "more" when it is called: the endless grid may call a "more"
  // of an earlier render (a new query just started, a page just asked), which must not ask again.
  const feed = useRef({ items: [] as BaseItem[], pending: false, done: false, failed: false });
  const sagas = useSagas();
  const exclude = excludedSeries(f, types, sagas);
  const fields = holdsParts(f, types, sagas) ? SAGA_SORT_FIELDS : undefined;
  const query = (startIndex: number) => libraryItemsQuery(f, { startIndex, limit: LIBRARY_PAGE, year, types, exclude, fields });
  const key = JSON.stringify(query(0));
  const random = f.sort === 'random';
  const parts = useSagaParts(f, year, types, sagas);

  const load = useCallback((startIndex: number) => {
    feed.current = { ...feed.current, pending: true, failed: false };
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setPages((p) => ({ ...p, loading: true, error: null }));
    api.items(jellyfin, query(startIndex), controller.signal).then(
      (res) => {
        if (controller.signal.aborted) return;
        const base = startIndex === 0 ? [] : feed.current.items;
        const seen = new Set(base.map((i) => i.Id));
        const items = [...base, ...res.Items.filter((i) => !seen.has(i.Id))];
        const total = res.TotalRecordCount ?? null;
        const done = random || !res.Items.length || (total !== null && items.length >= total);
        feed.current = { items, pending: false, done, failed: false };
        setPages({ items, total, loading: false, error: null, done });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        feed.current = { ...feed.current, pending: false, failed: true };
        setPages((p) => ({ ...p, loading: false, error }));
      },
    );
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    feed.current = { items: [], pending: false, done: false, failed: false };
    setPages(EMPTY);
    load(0);
    return () => inFlight.current?.abort();
  }, [load, draw]);

  const more = useCallback(() => {
    const s = feed.current;
    if (!s.pending && !s.done && !s.failed) load(s.items.length);
  }, [load]);
  // The parts in their places, counted in; none until the first page is in (it places them).
  const items = useMemo(() => (pages.total === null ? pages.items : mergeParts(pages.items, parts, f.sort, f.order, pages.done)),
    [pages.items, pages.total, pages.done, parts, f.sort, f.order]);
  const total = pages.total === null ? null : pages.total + parts.length;
  return { ...pages, items, total, more, retry: () => load(feed.current.items.length), reshuffle: () => setDraw((n) => n + 1) };
}

/** A library's page: its id and name, its type ('all' when it mixes films and series), the kinds of items it holds. */
export interface LibraryScope {
  library: string;
  name: string;
  type: LibraryType;
  types?: readonly string[];
}

export function LibraryBrowse({ params, setParams, onCatalog, scope, liked = false, keep, header, emptyText }: {
  params: Params;
  setParams(next: Record<string, string | undefined>): void;
  /** "Voir tout le catalogue" when nothing matches, if the catalogue is open to the member. */
  onCatalog: (() => void) | null;
  /** A library's page: that library only. */
  scope?: LibraryScope;
  /** "J'aime": only the liked titles (no "J'aime" button then). */
  liked?: boolean;
  /** The padlock of the page's filters. */
  keep?: KeepHandle | null;
  /** Above the bar (a library page's title). */
  header?: ReactNode;
  /** Nothing at all (no filter on). */
  emptyText?: string;
}) {
  const year = useMemo(() => new Date().getFullYear(), []);
  const gutter = useGutter();
  const narrow = useContentWidth() < 520;
  const { cardWidth, gap, columns } = useGridColumns();
  const [panel, setPanel] = useState(false);

  const key = LIBRARY_PARAMS.map((k) => first(params[k]) ?? '').join('\u0001');
  const fixedType = scope && scope.type !== 'all' ? scope.type : null;
  const filters = useMemo(() => {
    const parsed = parseLibraryFilters(params, year);
    const f = liked ? { ...parsed, favorite: true } : parsed;
    return scope ? forLibraryType({ ...f, library: scope.library }, fixedType ?? f.type) : f;
  }, [key, year, scope?.library, fixedType, liked]); // eslint-disable-line react-hooks/exhaustive-deps
  // A library's page: its library and type are the page's, not the address's; "J'aime"'s heart is the page's too.
  const setFilters = (next: LibraryFilters) => {
    const p = libraryFilterParams(next, year);
    setParams({ ...p, ...(scope ? { library: undefined, ...(fixedType ? { type: undefined } : null) } : null), ...(liked ? { favorite: undefined } : null) });
  };

  const views = useAsync((signal) => api.views(jellyfin, signal).then((r) => r.Items), []);
  const libraries = scope ? [] : (views.data ?? []).filter((v) => browsable(v, filters.type));
  const values = useFilterValues(filters);
  const pages = useLibraryPages(filters, year, scope?.types);
  useLoadMore(pages.more, !pages.loading && !pages.done && !pages.error);

  const languageName = (code: string) => {
    const found = [...(values.data?.audio ?? []), ...(values.data?.subtitles ?? [])].find((l) => l.code === code);
    return found?.label ?? languageLabel(code);
  };
  const names = {
    library: (id: string) => (views.data ?? []).find((v) => v.Id === id)?.Name ?? null,
    studio: (id: string) => values.data?.studios.find((s) => s.id === id)?.name ?? null,
    language: languageName,
    person: () => filters.personName,
  };
  // In the bar already, not chips: « Tous / Non vus / Vus » on a library page, "J'aime" everywhere.
  const chips = libraryChips(filters, year).filter((c) => !(scope && (c.kind === 'library' || c.kind === 'played')) && c.kind !== 'favorite').map((c) => ({
    key: c.key,
    label: libraryChipLabel(c, names, { from: filters.minYear, to: filters.maxYear }),
    onRemove: () => setFilters(clearLibraryChip(filters, c, year)),
  }));
  const clearAll = () => setFilters(clearLibraryFilters(filters, year));
  // The chips' « Tout effacer »: what they show (a library page keeps its « Non vus », and every page its "J'aime",
  // which are no chips).
  const clearChips = () => setFilters({ ...clearLibraryFilters(filters, year), played: scope ? filters.played : 'any', favorite: filters.favorite });
  const anyFilter = chips.length > 0 || filters.played !== 'any' || (filters.favorite && !liked);

  const sortOptions = LIBRARY_SORT_KEYS.map((k) => {
    const natural = directionLabel(k, naturalOrder(k));
    const current = k === filters.sort && k !== 'random' ? t('search.sort.again', { direction: capitalise(directionLabel(k, filters.order)) }) : null;
    return { key: k, label: sortKeyLabel(k), icon: SORT_ICONS[k], hint: current ?? capitalise(natural) };
  });
  const sortName = sortKeyLabel(filters.sort);
  const sortLabel = filters.sort === 'random'
    ? t('search.sort.buttonPlain', { sort: sortName })
    : t('search.sort.button', { sort: sortName, direction: directionLabel(filters.sort, filters.order) });

  const label = scope?.name || (liked ? t('browse.liked.list') : t('search.library.label'));
  const typeOptions = (['all', 'movie', 'series'] as const).map((v) => ({ value: v, label: t(`search.library.types.${v}`) }));
  const playedOptions = (['any', 'unplayed', 'played'] as const).map((v) => ({ value: v, label: t(`search.filters.played.${v}`) }));
  const subtitleOf = (item: BaseItem) => {
    const year = cardText(item).subtitle;
    if (filters.type !== 'all') return year;
    const kind = item.Type === 'Series' ? t('search.library.kinds.series') : item.Type === 'Movie' ? t('search.library.kinds.movie') : null;
    return [year, kind].filter(Boolean).join(' · ') || null;
  };

  const genreList = values.data?.genres ?? [];
  const likedButton = liked ? null : (
    <LikedButton on={filters.favorite} compact={false} onPress={() => setFilters({ ...filters, favorite: !filters.favorite })} />
  );
  const keepButton = keep ? <KeepControl keep={keep} compact={false} /> : null;
  const firstLoad = pages.loading && !pages.items.length;
  // « Sélectionner » and « Tout lire à partir d'ici » on its cards (ui/selection/GridScope.tsx, 20/10/2026).
  return (
    <GridScopeProvider items={pages.items}>
      <View style={{ gap: space.lg }}>
        <View style={{ paddingHorizontal: gutter, gap: space.md }}>
          {header}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            {fixedType ? null : (
              <Segmented label={t('search.library.types.label')} value={filters.type} options={typeOptions}
                onChange={(type) => setFilters(forLibraryType(filters, type))} />
            )}
            {scope && !(narrow && !fixedType) ? (
              <Segmented label={t('search.filters.playedLabel')} value={filters.played} options={playedOptions}
                onChange={(played) => setFilters({ ...filters, played })} />
            ) : null}
            {narrow ? null : likedButton}
            <View style={{ flex: 1 }} />
            <SortButton title={t('search.sort.title')} value={filters.sort} direction={filters.sort === 'random' ? null : filters.order}
              options={sortOptions} buttonLabel={sortLabel} compact={narrow}
              onPick={(k) => setFilters({ ...filters, ...nextSort(filters, k) })}
              directions={filters.sort === 'random' ? null : { asc: capitalise(directionLabel(filters.sort, 'asc')), desc: capitalise(directionLabel(filters.sort, 'desc')) }}
              onDirection={(order) => setFilters({ ...filters, order })} />
            {narrow ? null : keepButton}
            <FiltersButton count={chips.length} compact={narrow} onPress={() => setPanel(true)} />
          </View>
          {/* A phone, a library of films and series: « Tous / Non vus / Vus » on a line of its own. */}
          {scope && narrow && !fixedType ? (
            <Segmented label={t('search.filters.playedLabel')} value={filters.played} options={playedOptions}
              onChange={(played) => setFilters({ ...filters, played })} />
          ) : null}
          {/* A phone: "J'aime" and the padlock on a line of their own, with their words. */}
          {narrow && (likedButton || keepButton) ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>{likedButton}{keepButton}</View>
          ) : null}
          {genreList.length > 0 ? (
            <GenreRow label={t('search.filters.genres')} allLabel={t('catalog.discover.allGenres')} selected={filters.genres}
              options={genreList.map((g) => ({ value: g, label: g }))}
              onToggle={(g) => setFilters({ ...filters, genres: toggle(filters.genres, g) })} onAll={() => setFilters({ ...filters, genres: [] })} />
          ) : null}
          <ActiveFilters chips={chips} onClearAll={clearChips} />
          {pages.total !== null && pages.items.length > 0 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
              <Text role="status" style={{ color: colors.textDim, fontSize: font.small }}>{t('search.library.count', { count: pages.total })}</Text>
              {filters.sort === 'random' ? (
                <Button kind="secondary" icon="shuffle" title={t('search.library.reshuffle')} onPress={pages.reshuffle} />
              ) : null}
              <View style={{ flex: 1 }} />
              <SelectButton />
            </View>
          ) : null}
        </View>
        <View style={{ paddingHorizontal: gutter, gap: space.lg }}>
          {firstLoad ? (
            <GridSkeleton count={columns * 2} cardWidth={cardWidth} gap={gap} label={t('search.library.loading')} />
          ) : pages.items.length > 0 ? (
            <View role="list" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap: gap + space.sm }}>
              {pages.items.map((item) => (
                <View role="listitem" key={item.Id}>
                  <PosterCard item={item} href={itemHref(item.Id)} width={cardWidth} image={posterImage(item)} title={cardText(item).title} subtitle={subtitleOf(item)} />
                </View>
              ))}
            </View>
          ) : null}
          {pages.error ? <ErrorBox message={errorMessage(pages.error)} onRetry={pages.retry} /> : null}
          {pages.loading && pages.items.length > 0 ? (
            <GridSkeleton count={columns} cardWidth={cardWidth} gap={gap} label={t('search.library.loading')} />
          ) : null}
          <GridAnnouncer count={pages.items.length} loading={pages.loading} />
          {!pages.loading && !pages.error && pages.items.length === 0 ? (
            anyFilter ? (
              <EmptyGrid icon="funnel-outline" text={t('search.library.emptyFiltered')} hint={onCatalog ? t('search.library.emptyHint') : null}>
                <Button kind="secondary" icon="close-circle-outline" title={t('search.library.clearFilters')} onPress={clearAll} />
                {onCatalog ? <Button kind="secondary" icon="compass-outline" title={t('search.library.toCatalog')} onPress={onCatalog} /> : null}
              </EmptyGrid>
            ) : (
              <EmptyGrid icon={liked ? 'heart-outline' : 'film-outline'} text={emptyText ?? t(scope ? 'browse.library.empty' : 'search.library.empty')}>
                {onCatalog ? <Button kind="secondary" icon="compass-outline" title={t('search.library.toCatalog')} onPress={onCatalog} /> : null}
              </EmptyGrid>
            )
          ) : null}
        </View>
        {panel && (
          <LibraryFilterSheet filters={filters} values={values.data} libraries={libraries} year={year} total={pages.loading ? null : pages.total}
            onChange={setFilters} onReset={anyFilter ? clearAll : null} onClose={() => setPanel(false)} />
        )}
      </View>
    </GridScopeProvider>
  );
}

const capitalise = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
