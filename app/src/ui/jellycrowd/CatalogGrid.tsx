// Catalogue titles a page at a time (Recherche's catalogue mode: Discover, Search): a grid
// of poster cards, the next page asked as the end of the page comes near (ui/search/infinite.tsx;
// JellyCrowd's sentinel, Web/catalog.js; A-29), poster shapes while it loads, and a sentence
// for a screen reader when a page comes in (A-135). A page shorter than TMDB's 20 is the last
// one, except in a sparse feed (Discover filtered by seasons: discoverFilters.ts, pageOutcome).
// `keep` leaves titles out ("Masquer", asked 15/10/2026): the next pages come as long as the grid
// is short of the window, until DRY_PAGES in a row add nothing, then "Chercher plus loin".

import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import { Platform, Text, View } from 'react-native';
import { t } from '@/i18n';
import { isAbort } from '@/lib/jellyfin/client';
import { pageOutcome } from '@/lib/jellycrowd/discoverFilters';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import { cardKey, type CardState } from '@/lib/jellycrowd/status';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import { Button, ErrorBox } from '../kit';
import { useCardSizes, useContentWidth, useGridGap, useGutter } from '../layout';
import { EmptyGrid, GridSkeleton } from '../search/Grid';
import { GridAnnouncer } from '../search/GridAnnouncer';
import { useLoadMore } from '../search/infinite';
import { colors, font, space } from '../theme';
import { CatalogCard } from './CatalogCard';

interface Paged {
  items: CatalogItem[];
  page: number;
  done: boolean;
  loading: boolean;
  error: unknown;
}

const EMPTY: Paged = { items: [], page: 0, done: false, loading: true, error: null };

/** Pages in a row that a `keep` may empty before the grid stops asking by itself. */
const DRY_PAGES = 8;

/**
 * Pages of a catalogue list; new `deps` start over at page 1. Titles seen on an earlier page
 * are not repeated. `sparse`: a short page is not the end, an empty one asks the next at once.
 */
export function usePagedCatalog(load: (page: number, signal: AbortSignal) => Promise<CatalogItem[]>, deps: DependencyList, { sparse = false }: { sparse?: boolean } = {}) {
  const [state, setState] = useState<Paged>(EMPTY);
  const inFlight = useRef<AbortController | null>(null);
  const loader = useRef(load);
  loader.current = load;
  const sparseRef = useRef(sparse);
  sparseRef.current = sparse;
  // Empty pages in a row (a sparse feed ends after a few).
  const emptyStreak = useRef(0);
  // Where the feed stands, read by "more" when it is called: the endless grid may call a "more"
  // of an earlier render (a new query just started, a page just asked), which must not ask again.
  const feed = useRef({ page: 0, pending: false, done: false, failed: false });

  const fetchPage = useCallback((page: number) => {
    feed.current = { ...feed.current, pending: true, failed: false };
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    if (page === 1) emptyStreak.current = 0;
    setState((s) => ({ ...s, loading: true, error: null }));
    loader.current(page, controller.signal).then(
      (items) => {
        if (controller.signal.aborted) return;
        const outcome = pageOutcome(items.length, emptyStreak.current, sparseRef.current);
        emptyStreak.current = outcome.emptyStreak;
        feed.current = { page, pending: outcome.skipAhead, done: outcome.done, failed: false };
        setState((s) => {
          const base = page === 1 ? [] : s.items;
          const seen = new Set(base.map(cardKey));
          const fresh = items.filter((i) => !seen.has(cardKey(i)));
          return { items: [...base, ...fresh], page, done: outcome.done, loading: outcome.skipAhead, error: null };
        });
        if (outcome.skipAhead) fetchPage(page + 1);
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        feed.current = { ...feed.current, pending: false, failed: true };
        setState((s) => ({ ...s, loading: false, error }));
      },
    );
  }, []);

  useEffect(() => {
    feed.current = { page: 0, pending: false, done: false, failed: false };
    setState(EMPTY);
    fetchPage(1);
    return () => inFlight.current?.abort();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps

  const more = useCallback(() => {
    const f = feed.current;
    if (!f.pending && !f.done && !f.failed) fetchPage(f.page + 1);
  }, [fetchPage]);
  // The page that failed: the one after the last loaded.
  const retry = useCallback(() => fetchPage(feed.current.page + 1), [fetchPage]);
  return { ...state, more, retry };
}

/** Columns of about one poster's width in the room the screen has (the window less the sidebar). */
export function useGridColumns(): { columns: number; cardWidth: number; gap: number } {
  const width = useContentWidth();
  const gutter = useGutter();
  const { poster } = useCardSizes();
  const gap = useGridGap();
  const room = width - gutter * 2 - (Platform.OS === 'web' ? 12 : 0);
  const columns = Math.max(2, Math.floor((room + gap) / (poster + gap)));
  return { columns, cardWidth: Math.floor((room - gap * (columns - 1)) / columns), gap };
}

export function CatalogGrid({ paged, stateOf, emptyText, label, keep }: {
  paged: ReturnType<typeof usePagedCatalog>;
  stateOf(item: CatalogItem): CardState;
  emptyText: string;
  /** The grid's name for a screen reader. */
  label: string;
  /** The titles shown (the others are left out); all of them without it. */
  keep?: (item: CatalogItem) => boolean;
}) {
  const { cardWidth, gap, columns } = useGridColumns();
  const gutter = useGutter();
  const { loading, error, done } = paged;
  const items = keep ? paged.items.filter(keep) : paged.items;
  // Pages in a row that showed nothing new: the feed is asked again by hand past DRY_PAGES.
  const dry = useRef({ received: 0, shown: 0, streak: 0 });
  if (paged.items.length !== dry.current.received) {
    const streak = paged.items.length < dry.current.received ? 0 : items.length > dry.current.shown ? 0 : dry.current.streak + 1;
    dry.current = { received: paged.items.length, shown: items.length, streak };
  }
  const [further, setFurther] = useState(0);
  const stalled = !!keep && dry.current.streak >= DRY_PAGES + further * DRY_PAGES;
  useLoadMore(paged.more, !loading && !done && !error && paged.items.length > 0 && !stalled);
  return (
    <View style={{ paddingHorizontal: gutter, gap: space.lg }}>
      {items.length > 0 && (
        <View role="list" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap: gap + space.sm }}>
          {items.map((item) => (
            <View role="listitem" key={cardKey(item)}>
              <CatalogCard item={item} width={cardWidth} state={stateOf(item)} />
            </View>
          ))}
        </View>
      )}
      {/* The first page: twelve cards at least, in whole rows (catalog.js, skeleton cards; A-31); the next ones: a row. */}
      {loading ? <GridSkeleton count={items.length ? columns : Math.ceil(12 / columns) * columns} cardWidth={cardWidth} gap={gap} label={t('common.loading')} /> : null}
      <GridAnnouncer count={items.length} loading={loading} />
      {error ? <View style={{ alignItems: 'center' }}><ErrorBox message={catalogErrorMessage(error)} onRetry={paged.retry} /></View> : null}
      {!loading && !error && items.length === 0 && (!keep || done) ? <EmptyGrid icon="search-outline" text={emptyText} /> : null}
      {stalled && !loading && !done && !error ? (
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <Text style={{ color: colors.textDim, fontSize: font.small, textAlign: 'center' }}>{t('explore.filters.hiddenStop')}</Text>
          <Button kind="secondary" icon="arrow-down-outline" title={t('explore.filters.searchFurther')} onPress={() => { setFurther((n) => n + 1); paged.more(); }} />
        </View>
      ) : null}
    </View>
  );
}
