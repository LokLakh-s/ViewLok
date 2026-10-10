// A library: its titles as a grid of posters. A library of films, of series, or of both: Recherche's grid
// ("Sur ViewLok", ui/search/LibraryBrowse.tsx) for that library alone (asked 07/10/2026): every sort, both ways
// ("de A à Z", "de Z à A"), « Tous / Non vus / Vus », the filter panel, all in the address. Another kind of library
// (home videos, music videos…): its titles sorted as the member chooses (?sort=year). Both load a page at a time as
// the end of the page comes near (the endless grid of Recherche, ui/search/infinite.tsx), with poster shapes while a
// page loads. Each library of films or series has its padlock (asked 15/10/2026, lib/search/keptFilters.ts); every
// library remembers its sort without it (asked 17/10/2026: it came back to "Titre, de A à Z" each time).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/i18n';
import { api, errorMessage, isAbort, jellyfin } from '@/lib/jellyfin';
import { LIBRARY_SORTS, libraryQuery, type LibrarySort } from '@/lib/jellyfin/api';
import type { BaseItem } from '@/lib/jellyfin/types';
import { posterImage } from '@/lib/jellyfin/urls';
import { itemHref } from '@/lib/routes';
import { useAsync } from '@/lib/useAsync';
import { PosterCard } from '@/ui/Cards';
import { cardText } from '@/ui/itemText';
import { useGridColumns } from '@/ui/jellycrowd/CatalogGrid';
import { Body, ErrorBox, Loading, type PressState } from '@/ui/kit';
import { useGutter } from '@/ui/layout';
import { ScreenHeader } from '@/ui/nav/ScreenHeader';
import { GridAnnouncer } from '@/ui/search/GridAnnouncer';
import { GridSkeleton } from '@/ui/search/Grid';
import { InfiniteScope, useInfiniteScroll, useLoadMore } from '@/ui/search/infinite';
import { LIBRARY_PARAMS } from '@/lib/search/libraryFilters';
import { useKeptFilters } from '@/lib/search/useKeptFilters';
import { useKeepControl } from '@/ui/filters/KeepControl';
import { LibraryBrowse, type LibraryScope } from '@/ui/search/LibraryBrowse';
import { GridScopeProvider, SelectButton } from '@/ui/selection/GridScope';
import { colors, font, pill, space } from '@/ui/theme';

const PAGE = 60;
/** A library page's own filters: all of Recherche's but the library. */
const KEPT_KEYS = LIBRARY_PARAMS.filter((k) => k !== 'library');
/** What a library remembers, padlock or not: its sort; another kind of library has no padlock and no direction. */
const SORT_KEYS = ['sort', 'order'];
const OTHER_SORT_KEYS = ['sort'];
const NO_KEYS: string[] = [];

const isSort = (s: unknown): s is LibrarySort => typeof s === 'string' && (LIBRARY_SORTS as string[]).includes(s);

interface Pages {
  items: BaseItem[];
  total: number | null;
  loading: boolean;
  error: unknown;
}

/** The library's titles, page after page; a new sort starts over. */
function usePages(libraryId: string, collectionType: string | undefined, sort: LibrarySort, ready: boolean) {
  const [pages, setPages] = useState<Pages>({ items: [], total: null, loading: true, error: null });
  const inFlight = useRef<AbortController | null>(null);

  const load = useCallback((startIndex: number) => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setPages((p) => ({ ...p, loading: true, error: null }));
    api.items(jellyfin, libraryQuery({ libraryId, collectionType, sort, startIndex, limit: PAGE }), controller.signal).then(
      (res) => setPages((p) => ({
        items: startIndex === 0 ? res.Items : [...p.items, ...res.Items],
        total: res.TotalRecordCount ?? null,
        loading: false,
        error: null,
      })),
      (error: unknown) => { if (!isAbort(error)) setPages((p) => ({ ...p, loading: false, error })); },
    );
  }, [libraryId, collectionType, sort]);

  useEffect(() => {
    if (!ready) return;
    setPages({ items: [], total: null, loading: true, error: null });
    load(0);
    return () => inFlight.current?.abort();
  }, [load, ready]);

  const more = pages.total !== null && pages.items.length < pages.total;
  const loadMore = useCallback(() => {
    if (more && !pages.loading && !pages.error) load(pages.items.length);
  }, [more, pages.loading, pages.error, pages.items.length, load]);

  return { ...pages, more, loadMore, retry: () => load(pages.items.length) };
}

function SortChoice({ value, onChange }: { value: LibrarySort; onChange(s: LibrarySort): void }) {
  return (
    <View role="radiogroup" aria-label={t('browse.library.sortBy')} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
      <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('browse.library.sortBy')}</Text>
      {LIBRARY_SORTS.map((s) => {
        const on = s === value;
        return (
          <Pressable key={s} role="radio" aria-checked={on} onPress={() => onChange(s)}
            style={({ hovered }: PressState) => ({
              paddingVertical: space.xs + 2, paddingHorizontal: space.md, borderRadius: pill(999),
              backgroundColor: on ? colors.accent : hovered ? colors.surfaceHigh : colors.surface,
              borderWidth: 1, borderColor: on ? colors.accent : colors.border,
            })}>
            <Text style={{ color: on ? colors.accentText : colors.text, fontSize: font.small, fontWeight: '600' }}>{t(`browse.library.sorts.${s}`)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The titles, a page at a time: the next one asked as the end of the page comes near. */
function LibraryGrid({ pages, name }: { pages: ReturnType<typeof usePages>; name: string }) {
  const { cardWidth, gap, columns } = useGridColumns();
  useLoadMore(pages.loadMore, pages.more && !pages.loading && !pages.error);
  const label = t('common.loading');
  return (
    <View style={{ gap: space.lg }}>
      {pages.items.length > 0 && (
        <View role="list" aria-label={name} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap: gap + space.sm }}>
          {pages.items.map((item) => {
            const text = cardText(item);
            return (
              <View role="listitem" key={item.Id}>
                <PosterCard item={item} href={itemHref(item.Id)} width={cardWidth} image={posterImage(item)} title={text.title} subtitle={text.subtitle} />
              </View>
            );
          })}
        </View>
      )}
      <GridAnnouncer count={pages.items.length} loading={pages.loading} />
      {/* The first page: two rows of poster shapes; the next ones: a row. */}
      {pages.loading ? <GridSkeleton count={pages.items.length ? columns : columns * 2} cardWidth={cardWidth} gap={gap} label={label} /> : null}
      {pages.error ? <View style={{ alignItems: 'center' }}><ErrorBox message={errorMessage(pages.error)} onRetry={pages.retry} /></View> : null}
      {!pages.loading && !pages.error && pages.total === 0 ? <Body dim>{t('browse.library.empty')}</Body> : null}
    </View>
  );
}

/** The grid of Recherche for a library of films, of series, or of both (no collection type); null for another kind. */
function scopeOf(library: BaseItem): LibraryScope | null {
  const base = { library: library.Id, name: library.Name ?? '' };
  switch (library.CollectionType) {
    case 'movies': return { ...base, type: 'movie' };
    case 'tvshows': return { ...base, type: 'series' };
    case undefined: case null: case '': return { ...base, type: 'all', types: ['Movie', 'Series', 'Video'] };
    default: return null;
  }
}

/** The addresses of before (?sort=dateAdded, ?sort=year): today's names. */
const OLD_SORTS: Record<string, string> = { dateAdded: 'added', year: 'released' };

export default function LibraryScreen() {
  const params = useLocalSearchParams<Record<string, string>>();
  const id = params.id ?? '';
  const router = useRouter();
  const gutter = useGutter();
  const infinite = useInfiniteScroll();
  const library = useAsync((signal) => api.item(jellyfin, id, signal), [id]);
  // This address's library (the one before stays while it loads): only then is its sort read or remembered.
  const current = library.data?.Id === id ? library.data : undefined;
  const scope = library.data ? scopeOf(library.data) : null;
  const sortParam = params.sort;
  const browseParams = useMemo(() => (sortParam && OLD_SORTS[sortParam] ? { ...params, sort: OLD_SORTS[sortParam] } : params), [params, sortParam]);
  const setParams = useCallback((next: Record<string, string | undefined>) => router.setParams(next), [router]);
  const kept = useKeptFilters(current ? `library:${id}` : null, scope ? browseParams : params, setParams, scope ? KEPT_KEYS : NO_KEYS,
    scope ? SORT_KEYS : OTHER_SORT_KEYS);
  const keep = useKeepControl(kept);

  if (!library.data) {
    return library.error
      ? <View style={{ padding: gutter }}><ErrorBox message={errorMessage(library.error)} onRetry={library.reload} /></View>
      : <Loading />;
  }

  if (scope) {
    return (
      <>
        <ScrollView {...infinite.scrollProps} contentContainerStyle={{ paddingTop: space.xl, paddingBottom: space.xxl }}>
          <InfiniteScope value={infinite.value}>
            <LibraryBrowse key={id} params={kept.params} setParams={kept.setParams} onCatalog={null} scope={scope} keep={keep.handle}
              header={<ScreenHeader title={library.data.Name ?? ''} />} />
          </InfiniteScope>
        </ScrollView>
        {keep.toast}
      </>
    );
  }
  const shownSort = kept.params.sort;
  return <OtherLibrary library={library.data} sortParam={Array.isArray(shownSort) ? shownSort[0] : shownSort} setParams={kept.setParams} />;
}

/** Another kind of library: its titles, sorted as the member chooses (and remembered: `setParams`). */
function OtherLibrary({ library, sortParam, setParams }: { library: BaseItem; sortParam: string | undefined; setParams(next: Record<string, string | undefined>): void }) {
  const sort: LibrarySort = isSort(sortParam) ? sortParam : 'title';
  const gutter = useGutter();
  const infinite = useInfiniteScroll();
  const pages = usePages(library.Id, library.CollectionType, sort, true);
  // « Sélectionner » and « Tout lire à partir d'ici » on its cards (ui/selection/GridScope.tsx, 20/10/2026).
  return (
    <GridScopeProvider items={pages.items}>
      <ScrollView {...infinite.scrollProps} contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: space.xl, paddingBottom: space.xxl }}>
        <View style={{ gap: space.md, paddingBottom: space.lg }}>
          <ScreenHeader title={library.Name ?? ''} />
          {pages.total !== null && <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('browse.library.count', { count: pages.total })}</Text>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
            <SortChoice value={sort} onChange={(s) => setParams({ sort: s === 'title' ? undefined : s })} />
            <View style={{ flex: 1 }} />
            <SelectButton />
          </View>
        </View>
        <InfiniteScope value={infinite.value}>
          <LibraryGrid pages={pages} name={library.Name ?? t('nav.library')} />
        </InfiniteScope>
      </ScrollView>
    </GridScopeProvider>
  );
}
