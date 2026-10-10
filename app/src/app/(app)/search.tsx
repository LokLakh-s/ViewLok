// Recherche. Two modes, switched under the search field (only when JellyCrowd's catalogue is
// open to the member), all of it in the address (lib/search/address.ts); the catalogue opens first
// (asked 19/10/2026), the library for a child or when the catalogue is closed:
//
//   "Sur ViewLok"                 without words: the member's films and series, every filter
//                                 Jellyfin offers (ui/search/LibraryBrowse.tsx); with words:
//                                 the server's films, series and episodes (one GET /Items?searchTerm=
//                                 per kind, so that many episodes cannot crowd out the films),
//                                 a saga's series and parts with the films (lib/sagaGrid.ts, 22/10/2026),
//                                 then the same words in JellyCrowd's catalogue, what is not on
//                                 ViewLok yet (ui/jellycrowd/SearchSection.tsx); words found
//                                 nowhere are tried again in pieces, both searches alike
//                                 (lib/search/queryPieces.ts, 21/10/2026)
//   "Tout le catalogue"           without words: JellyCrowd's TMDB catalogue with its filters, the
//                                 type and the genre (ui/search/CatalogBrowse.tsx); with words: the
//                                 catalogue's own search, every title with its state (in the
//                                 library, requested, requestable)
//   a brick's modes               (bricks/types.ts, BrickSearchMode: « Livres audio », 11/11/2026) its own results under
//                                 the same field
//
// A mode a brick had once and moved to a screen of its own (movedSearchModes) leads there, with its words.
//
// Words set the filters aside (neither search takes them), and they come back once the words
// are cleared. A child account cannot search the catalogue (JellyCrowd answers nothing): its
// words always search ViewLok.
//
// Each mode has its padlock (asked 15/10/2026, lib/search/keptFilters.ts): locked, its filters
// and sort come back whenever Recherche opens without any (the menu, another day, another device).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { api, errorMessage, jellyfin } from '@/lib/jellyfin';
import { searchQuery, type SearchKind } from '@/lib/jellyfin/api';
import type { BaseItem } from '@/lib/jellyfin/types';
import { landscapeImage, posterImage } from '@/lib/jellyfin/urls';
import { itemHref } from '@/lib/routes';
import { partsInOrder, sagaSearch } from '@/lib/sagaGrid';
import { useSagas, type Sagas } from '@/lib/sagas';
import { CATALOG_PARAMS, parseMode, switchModeParams, type SearchMode } from '@/lib/search/address';
import { brickMovedModes, brickSearchModes } from '@/bricks/installed';
import type { BrickSearchMode } from '@/bricks/types';
import { keptFor } from '@/lib/search/keptFilters';
import { carriedPerson } from '@/lib/search/personCarry';
import { LIBRARY_PARAMS, libraryChips, parseLibraryFilters } from '@/lib/search/libraryFilters';
import { searchQueries } from '@/lib/search/queryPieces';
import { useKeptFilters } from '@/lib/search/useKeptFilters';
import { activeChips, parseFilters } from '@/lib/jellycrowd/discoverFilters';
import { isCatalogMediaType } from '@/lib/jellycrowd/routes';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { useAsync } from '@/lib/useAsync';
import { PosterCard, WideCard } from '@/ui/Cards';
import { CatalogSearchSection } from '@/ui/jellycrowd/SearchSection';
import { SearchField } from '@/ui/jellycrowd/Controls';
import { Chip } from '@/ui/jellycrowd/filters/FilterBar';
import { cardText } from '@/ui/itemText';
import { ErrorBox, type IconName, type PressState } from '@/ui/kit';
import { useCardSizes, useGutter, useWide } from '@/ui/layout';
import { Row } from '@/ui/Row';
import { CatalogBrowse, CatalogSearchResults, useCardStates } from '@/ui/search/CatalogBrowse';
import { EmptyGrid, GridSkeleton } from '@/ui/search/Grid';
import { InfiniteScope, useInfiniteScroll } from '@/ui/search/infinite';
import { LibraryBrowse } from '@/ui/search/LibraryBrowse';
import { useKeepControl } from '@/ui/filters/KeepControl';
import { useGridColumns } from '@/ui/jellycrowd/CatalogGrid';
import { colors, font, space } from '@/ui/theme';
import type { CatalogAccess } from '@/lib/jellycrowd/access';

const PER_KIND = 24;
const MIN_LENGTH = 2;
const DEBOUNCE_MS = 300;
/** How long a mode switch waits for the person's other id before going without it. */
const PERSON_LOOKUP_MS = 3000;
const KINDS: SearchKind[] = ['Movie', 'Series', 'Episode'];

type Params = Record<string, string | string[] | undefined>;
type Visible = Extract<CatalogAccess, { kind: 'visible' }>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
/** Each mode's name for its kept filters. */
const keptPage = (mode: SearchMode) => `search:${mode}`;

/**
 * The server's films, series and episodes for the words; none at all: again in pieces (lib/search/queryPieces.ts). A
 * saga's series or parts found: its parts after the films (lib/sagaGrid.ts).
 */
async function search(term: string, sagas: Sagas, signal: AbortSignal): Promise<Record<SearchKind, BaseItem[]>> {
  let found: Record<SearchKind, BaseItem[]> = { Movie: [], Series: [], Episode: [] };
  for (const words of searchQueries(term)) {
    const results = await Promise.all(KINDS.map((kind) => api.items(jellyfin, searchQuery(words, kind, PER_KIND), signal)));
    found = { Movie: results[0]!.Items, Series: results[1]!.Items, Episode: results[2]!.Items };
    if (KINDS.some((kind) => found[kind].length > 0)) break;
  }
  const withSagas = sagaSearch(found, sagas);
  if (!withSagas.parts.length && !withSagas.missing.length) return found;
  const more = withSagas.missing.length ? (await api.cardsByIds(jellyfin, withSagas.missing, signal)).Items : [];
  return { ...withSagas.found, Movie: [...withSagas.found.Movie, ...partsInOrder([...withSagas.parts, ...more], sagas)] };
}

/** The server's films, series and episodes for the words; then the catalogue's titles not on ViewLok yet. */
function LibrarySearch({ term, onCatalog }: { term: string; onCatalog: (() => void) | null }) {
  const gutter = useGutter();
  const { poster, wide } = useCardSizes();
  const { gap } = useGridColumns();
  const sagas = useSagas();
  const results = useAsync((signal) => search(term, sagas, signal), [term, sagas]);
  const data = results.data;
  const none = data && !data.Movie.length && !data.Series.length && !data.Episode.length;
  return (
    <>
      {results.error ? (
        <View style={{ paddingHorizontal: gutter }}><ErrorBox message={errorMessage(results.error)} onRetry={results.reload} /></View>
      ) : !data || results.loading ? (
        <View style={{ paddingHorizontal: gutter }}><GridSkeleton row count={8} cardWidth={poster} gap={gap} label={t('common.loading')} /></View>
      ) : none ? (
        <View style={{ paddingHorizontal: gutter }}>
          <EmptyGrid icon="search-outline" text={t('browse.search.none', { query: term })} hint={onCatalog ? t('search.library.emptyHint') : null} />
        </View>
      ) : (
        <>
          {data.Movie.length > 0 && (
            <Row title={t('browse.search.movies')}>
              {data.Movie.map((item) => <PosterCard key={item.Id} item={item} href={itemHref(item.Id)} width={poster} image={posterImage(item)} subtitle={cardText(item).subtitle} />)}
            </Row>
          )}
          {data.Series.length > 0 && (
            <Row title={t('browse.search.series')}>
              {data.Series.map((item) => <PosterCard key={item.Id} item={item} href={itemHref(item.Id)} width={poster} image={posterImage(item)} subtitle={cardText(item).subtitle} />)}
            </Row>
          )}
          {data.Episode.length > 0 && (
            <Row title={t('browse.search.episodes')}>
              {data.Episode.map((item) => {
                const c = cardText(item);
                return <WideCard key={item.Id} item={item} href={itemHref(item.Id)} width={wide} image={landscapeImage(item)} title={c.title} subtitle={c.subtitle} />;
              })}
            </Row>
          )}
        </>
      )}
      {results.error || (data && !results.loading) ? <CatalogSearchSection term={term} /> : null}
    </>
  );
}

/** The catalogue's search, each card with its state for this member. */
function CatalogSearch({ term, access }: { term: string; access: Visible }) {
  const stateOf = useCardStates(access);
  return <CatalogSearchResults term={term} stateOf={stateOf} />;
}

/** How many filters the words set aside, in the mode shown. */
function filtersSetAside(mode: SearchMode, params: Params, year: number): number {
  if (mode !== 'library' && mode !== 'catalog') return 0;
  if (mode === 'library') return libraryChips(parseLibraryFilters(params, year), year).length;
  const asked = first(params.type);
  return activeChips(isCatalogMediaType(asked) ? asked : 'movie', parseFilters(params, year), year).length;
}

/** A mode that moved to a screen of its own (a brick's) leads there; anything else is Recherche. */
export default function SearchRoute() {
  const address = useLocalSearchParams<Record<string, string>>() as Params;
  const moved = brickMovedModes[first(address.mode) ?? ''];
  if (moved) return <Redirect href={moved(address)} />;
  return <SearchScreen />;
}

function SearchScreen() {
  const address = useLocalSearchParams<Record<string, string>>() as Params;
  const router = useRouter();
  const gutter = useGutter();
  const wide = useWide();
  const { access } = useCatalogAccess();
  const year = useMemo(() => new Date().getFullYear(), []);
  const visible = access.kind === 'visible' ? access : null;
  // No mode said: the whole catalogue (asked 19/10/2026), a child's own library (nothing to request there).
  const asked: SearchMode = parseMode(address, brickSearchModes.map((m) => m.value)) ?? (visible?.isChild ? 'library' : 'catalog');
  // The bricks' modes this member has (their hooks, always in order).
  const opened = brickSearchModes.map((m) => m.useOpen());
  const brickModes = brickSearchModes.filter((_, i) => opened[i]);
  // The catalogue mode needs the catalogue: hidden or out of order, the library shows instead; a brick's mode, the brick
  // to say the member has it.
  const brickMode: BrickSearchMode | null = brickModes.find((m) => m.value === asked) ?? null;
  const mode: SearchMode = asked === 'catalog' && visible ? 'catalog' : brickMode ? brickMode.value : 'library';
  const waiting = asked !== 'library' && access.kind === 'loading';
  const isChild = visible?.isChild === true;
  const q = first(address.q) ?? '';

  const scroller = useRef<ScrollView>(null);
  const scrollTop = useCallback(() => scroller.current?.scrollTo({ y: 0, animated: false }), []);
  const infinite = useInfiniteScroll();
  const setParams = useCallback((next: Record<string, string | undefined>) => router.setParams(next), [router]);
  // The mode's filters as kept (none while the catalogue's access is not known: the mode is not either).
  const kept = useKeptFilters(waiting ? null : keptPage(mode), address, setParams, mode === 'catalog' ? CATALOG_PARAMS : brickMode?.params ?? LIBRARY_PARAMS);
  const keep = useKeepControl(kept);
  const params = kept.params;
  // The library's changes write its mode in too (the catalogue opens without one): an older address, the library's by
  // its filters alone, stays the library's once they are cleared.
  const setLibraryParams = useCallback((next: Record<string, string | undefined>) =>
    kept.setParams(visible && !visible.isChild ? { ...next, mode: 'library' } : next), [kept.setParams, visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // The words: typed, then put in the address a moment after the last key. In the catalogue,
  // words leave a filmography, and clearing them leaves the platform too (catalog.js, search; A-37).
  const [text, setText] = useState(q);
  const input = useRef<TextInput>(null);
  /** The last words this screen put in the address (to tell them from a back/forward). */
  const pushed = useRef(q);
  const commit = (term: string) => {
    pushed.current = term;
    if (mode !== 'catalog') setParams({ q: term || undefined });
    else setParams(term ? { q: term, person: undefined, name: undefined } : { q: undefined, provider: undefined });
  };
  useEffect(() => {
    const term = text.trim();
    if (term === pushed.current) return;
    const timer = setTimeout(() => commit(term), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  // The address changed by itself (back, forward): the field follows it.
  useEffect(() => {
    if (q === pushed.current) return;
    pushed.current = q;
    setText(q);
  }, [q]);
  useEffect(() => { input.current?.focus(); }, []);

  const clearWords = () => { setText(''); commit(''); input.current?.focus(); };
  const term = q.trim();
  const searching = term.length >= MIN_LENGTH;
  const catalogWords = mode === 'catalog' && !isChild;
  const setAside = searching ? filtersSetAside(mode, params, year) : 0;
  const switchTo = async (to: SearchMode) => {
    if (to === mode) return;
    // The person the page is filtered by goes along (their TMDB id links the two modes), when it can.
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), PERSON_LOOKUP_MS);
    const person = await carriedPerson(jellyfin, params, to, ctl.signal).catch(() => null).finally(() => clearTimeout(timer));
    scrollTop();
    // The other mode's kept filters, if it has any, rather than the kind of title carried over.
    const other = keptFor(keptPage(to));
    setParams({ ...switchModeParams(params, to), ...(other && Object.keys(other).length ? other : null), ...person });
  };
  const toCatalog = visible ? () => void switchTo('catalog') : null;
  const tabs = visible ? <ModeTabs mode={mode} wide={wide} bricks={brickModes} onChange={(to) => void switchTo(to)} /> : null;

  return (
    <>
      <ScrollView ref={scroller} {...infinite.scrollProps} contentContainerStyle={{ paddingVertical: space.xl, gap: space.xl }} keyboardShouldPersistTaps="handled">
        <View style={{ paddingHorizontal: gutter, gap: space.md }}>
          {tabs}
          <SearchField ref={input} value={text} onChange={setText} onSubmit={() => commit(text.trim())}
            label={brickMode?.fieldLabel ? t(brickMode.fieldLabel) : catalogWords ? t('catalog.discover.searchLabel') : t('browse.search.label')}
            placeholder={brickMode?.placeholder ? t(brickMode.placeholder) : catalogWords ? t('catalog.discover.placeholder') : t('browse.search.placeholder')}
            onClear={clearWords} clearLabel={t('catalog.discover.clearSearch')} />
          {searching ? (
            // The words as a chip, as JellyCrowd's catalogue shows them (A-52); what they set aside, beside.
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              <Chip chip={{ key: 'q', label: t('search.queryChip', { query: term }), a11y: t('search.clearQuery', { query: term }), onRemove: clearWords }} />
              {setAside > 0 ? <Text style={{ flexShrink: 1, color: colors.textDim, fontSize: font.small }}>{t('search.setAside', { count: setAside })}</Text> : null}
            </View>
          ) : null}
          {searching && mode === 'catalog' && isChild ? (
            <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('search.childSearch')}</Text>
          ) : null}
        </View>
        <InfiniteScope value={infinite.value}>
          {waiting ? (
            <SearchSkeleton />
          ) : brickMode?.Results ? (
            <brickMode.Results term={searching ? term : ''} params={params} setParams={kept.setParams} />
          ) : searching ? (
            catalogWords && visible ? <CatalogSearch term={term} access={visible} /> : <LibrarySearch term={term} onCatalog={toCatalog} />
          ) : mode === 'catalog' && visible ? (
            <CatalogBrowse access={visible} params={params} setParams={kept.setParams} scrollTop={scrollTop} keep={keep.handle} />
          ) : (
            <LibraryBrowse params={params} setParams={setLibraryParams} onCatalog={toCatalog} keep={keep.handle} />
          )}
        </InfiniteScope>
      </ScrollView>
      {keep.toast}
    </>
  );
}

/**
 * The modes, as tabs over the page (a choice, so radios for a screen reader): the library, JellyCrowd's whole
 * catalogue, and the bricks' modes the member has (« Livres audio »). Side by side on a computer, sharing the width on a
 * phone.
 */
function ModeTabs({ mode, wide, bricks, onChange }: { mode: SearchMode; wide: boolean; bricks: readonly BrickSearchMode[]; onChange(mode: SearchMode): void }) {
  // Three or more on a phone: their short names shown (the full ones stay their accessible names); four or more, without
  // their icons and a little smaller, so that each fits its share.
  const short = bricks.length > 0 && !wide;
  const crowded = bricks.length > 1 && !wide;
  const tabs: { value: SearchMode; label: string; shown: string; icon: IconName; iconOn: IconName }[] = [
    { value: 'library', label: t('search.modes.library'), shown: short ? t('search.modes.libraryShort') : t('search.modes.library'), icon: 'library-outline', iconOn: 'library' },
    { value: 'catalog', label: t('search.modes.catalog'), shown: short ? t('search.modes.catalogShort') : t('search.modes.catalog'), icon: 'earth-outline', iconOn: 'earth' },
    ...bricks.map((m) => ({ value: m.value, label: t(m.label), shown: t(m.label), icon: m.icon as IconName, iconOn: m.iconOn as IconName })),
  ];
  return (
    <View role="radiogroup" aria-label={t('search.modes.label')}
      style={{ flexDirection: 'row', gap: wide ? space.xl : 0, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      {tabs.map((tab) => {
        const on = tab.value === mode;
        return (
          <Pressable key={tab.value} role="radio" aria-checked={on} aria-label={tab.label} onPress={() => onChange(tab.value)}
            style={({ hovered }: PressState) => ({
              flex: wide ? undefined : 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: wide ? space.sm : 6,
              paddingTop: space.xs, paddingBottom: space.md, paddingHorizontal: 2, marginBottom: -1,
              borderBottomWidth: 3, borderBottomColor: on ? colors.accent : hovered ? colors.border : 'transparent',
            })}>
            <Ionicons name={on ? tab.iconOn : tab.icon} size={wide ? 18 : 16} color={on ? colors.accent : colors.textDim} />
            <Text numberOfLines={1} style={{ color: on ? colors.text : colors.textDim, fontSize: wide ? font.body + 1 : font.body, fontWeight: on ? '800' : '600' }}>
              {tab.shown}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SearchSkeleton() {
  const gutter = useGutter();
  const { cardWidth, gap, columns } = useGridColumns();
  return <View style={{ paddingHorizontal: gutter }}><GridSkeleton count={columns * 2} cardWidth={cardWidth} gap={gap} label={t('common.loading')} /></View>;
}
