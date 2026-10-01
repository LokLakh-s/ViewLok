// "Découvrir": JellyCrowd's editorial rows, to find what is not on ViewLok yet and request
// it: À voir, Tendances, Les plus demandés, Pour toi (catalogRows.ts), the streaming
// platforms (a row of them, then a row for each of the first four; JellyCrowd's own list
// when the server has none), then ViewLok's "Documentaires" and "Spectacles d'humoristes"
// (27/10/2026: asked, they go to the Documentaires and Humoristes libraries), "Les mieux
// notés" and "Science-fiction" (catalog.js, buildRowQueue; A-25, A-26). The whole catalogue, its genres, its filters and its search
// are in Recherche ("Tout le catalogue", ui/search/CatalogBrowse.tsx): a platform picked
// here, each "Voir plus" and the link at the top lead there. An old Découvrir address with
// words, a genre or a filter goes there too.
//
// A child account gets none of these rows (the owner's choice of 01/10/2026): Découvrir is
// not offered to it, and its address leads to Recherche's catalogue, which the server
// filters by age.
//
// Each card says where its title stands for this member: in the library, requested by
// them (and how far), or requestable.

import { useCallback, useEffect, useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/i18n';
import { catalogLocale, jellycrowd, jellycrowdApi } from '@/lib/jellycrowd';
import { enabledMediaTypes, type CatalogAccess } from '@/lib/jellycrowd/access';
import { DOCUMENTARY_GENRE, ROW_MAX, STAND_UP_GENRE, discoverRowsApi, sciFiGenre } from '@/lib/jellycrowd/catalogExtras';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import type { DiscoverSort } from '@/lib/jellycrowd/discoverFilters';
import type { ContentLocale } from '@/lib/jellycrowd/locale';
import { platformsOrFallback } from '@/lib/jellycrowd/providers';
import { calendarHref, myMediaHref, watchlistHref } from '@/lib/jellycrowd/routes';
import type { CardState } from '@/lib/jellycrowd/status';
import type { CatalogItem, CatalogMediaType, WatchProvider } from '@/lib/jellycrowd/types';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { catalogSearchHref, legacyDiscoverHref } from '@/lib/search/address';
import { useAsync } from '@/lib/useAsync';
import { ButtonLink } from '@/ui/jellycrowd/ButtonLink';
import { CatalogCard } from '@/ui/jellycrowd/CatalogCard';
import { CATALOG_ROWS } from '@/ui/jellycrowd/catalogRows';
import { AccessGate } from '@/ui/jellycrowd/Notice';
import { Platforms } from '@/ui/jellycrowd/Platforms';
import { Body, ErrorBox, Loading } from '@/ui/kit';
import { useCardSizes, useGutter } from '@/ui/layout';
import { ScreenHeader } from '@/ui/nav/ScreenHeader';
import { Row } from '@/ui/Row';
import { useCardStates } from '@/ui/search/CatalogBrowse';
import { colors, font, radius, space } from '@/ui/theme';

type Visible = Extract<CatalogAccess, { kind: 'visible' }>;

/** The rows at the top; one failing leaves it out, all failing says why. */
function Rows({ stateOf }: { stateOf(item: CatalogItem): CardState }) {
  const { poster } = useCardSizes();
  const gutter = useGutter();
  const rows = useAsync(async (signal) => {
    const locale = catalogLocale();
    const settled = await Promise.all(CATALOG_ROWS.map((def) => def.load(locale, signal).then(
      (items) => ({ def, items, error: null as unknown }),
      (error: unknown) => ({ def, items: [] as CatalogItem[], error }),
    )));
    // Nothing to show and something failed: say why (a row that answers empty is no failure).
    const failure = settled.find((r) => r.error);
    if (failure && settled.every((r) => r.error || !r.items.length)) throw failure.error;
    return settled;
  }, []);
  if (!rows.data) {
    return rows.error
      ? <View style={{ paddingHorizontal: gutter }}><ErrorBox message={catalogErrorMessage(rows.error)} onRetry={rows.reload} /></View>
      : <Loading />;
  }
  return (
    <>
      {rows.data.filter((r) => r.items.length > 0).map(({ def, items }) => (
        <Row key={def.id} title={def.title()}>
          {items.map((item) => {
            const base = stateOf(item);
            return <CatalogCard key={`${item.MediaType}:${item.TmdbId}`} item={item} width={poster} state={def.state ? def.state(base) : base} />;
          })}
        </Row>
      ))}
    </>
  );
}

/**
 * A row after the platforms, as JellyCrowd ends its queue (catalog.js, buildRowQueue): its
 * first page of Discover, and "Voir plus" to Recherche's catalogue sorted or filtered the
 * same way. Left out when the server has nothing for it or fails.
 */
function TailRow({ title, load, more, stateOf }: {
  title: string;
  load(locale: ContentLocale, signal: AbortSignal): Promise<CatalogItem[]>;
  more(): void;
  stateOf(item: CatalogItem): CardState;
}) {
  const { poster } = useCardSizes();
  const rows = useAsync((signal) => load(catalogLocale(), signal).catch(() => [] as CatalogItem[]), [load]);
  const items = rows.data ?? [];
  if (!items.length) return null;
  return (
    <Row title={title} action={{ title: t('explore.platforms.seeMore'), label: t('explore.rows.seeMoreLabel', { title }), onPress: more }}>
      {items.slice(0, ROW_MAX).map((item) => <CatalogCard key={`${item.MediaType}:${item.TmdbId}`} item={item} width={poster} state={stateOf(item)} />)}
    </Row>
  );
}

/**
 * "Documentaires" and "Spectacles d'humoristes" (27/10/2026), "Les mieux notés" (by rating) and "Science-fiction" (science
 * fiction alone, series too: ViewLok's server tells it from fantasy).
 */
function TailRows({ type, defaultType, stateOf }: { type: CatalogMediaType; defaultType: CatalogMediaType | undefined; stateOf(item: CatalogItem): CardState }) {
  const router = useRouter();
  const typeParam = type === defaultType ? undefined : type;
  const go = (o: { sort?: DiscoverSort; genre?: number }) => router.push(catalogSearchHref({ ...o, type: typeParam }));
  const topRated = useCallback((l: ContentLocale, signal: AbortSignal) => discoverRowsApi.topRated(jellycrowd, type, l, signal), [type]);
  const sciFi = useCallback((l: ContentLocale, signal: AbortSignal) => discoverRowsApi.sciFi(jellycrowd, type, l, signal), [type]);
  const docs = useCallback((l: ContentLocale, signal: AbortSignal) => discoverRowsApi.genre(jellycrowd, type, DOCUMENTARY_GENRE, l, signal), [type]);
  const shows = useCallback((l: ContentLocale, signal: AbortSignal) => discoverRowsApi.genre(jellycrowd, type, STAND_UP_GENRE, l, signal), [type]);
  return (
    <>
      <TailRow title={t('explore.rows.documentaries')} load={docs} more={() => go({ genre: DOCUMENTARY_GENRE })} stateOf={stateOf} />
      <TailRow title={t('explore.rows.standUp')} load={shows} more={() => go({ genre: STAND_UP_GENRE })} stateOf={stateOf} />
      <TailRow title={t('explore.rows.topRated')} load={topRated} more={() => go({ sort: 'rating' })} stateOf={stateOf} />
      <TailRow title={t('explore.rows.sciFi')} load={sciFi} more={() => go({ genre: sciFiGenre(type) })} stateOf={stateOf} />
    </>
  );
}

/** The way to the whole catalogue, at the end of the rows. */
function BrowseAll() {
  const gutter = useGutter();
  return (
    <View style={{ paddingHorizontal: gutter }}>
      <View style={{ gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'flex-start' }}>
        <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22, maxWidth: 560 }}>{t('search.discover.browseAllHint')}</Text>
        <ButtonLink href={catalogSearchHref()} icon="search" title={t('search.discover.browseAll')} />
      </View>
    </View>
  );
}

function Catalogue({ access }: { access: Visible }) {
  const router = useRouter();
  const stateOf = useCardStates(access);
  // The platforms of the first type offered (films, unless only series are).
  const type = enabledMediaTypes(access.scope)[0] ?? 'movie';
  // None from the server (or a failure): JellyCrowd's own list stands in (catalog.js, platformList; A-23).
  const providers = useAsync(
    (signal) => jellycrowdApi.providers(jellycrowd, type, catalogLocale(), signal).catch(() => [] as WatchProvider[]).then(platformsOrFallback),
    [type],
  );
  const defaultType = enabledMediaTypes(access.scope)[0];
  return (
    <>
      <Rows stateOf={stateOf} />
      <Platforms type={type} providers={providers.data ?? []} stateOf={stateOf}
        onPick={(provider) => router.push(catalogSearchHref({ provider, type: type === defaultType ? undefined : type }))} />
      {/* Asked once the platforms are known: JellyCrowd queues these rows after the platforms' own. */}
      {providers.data ? <TailRows type={type} defaultType={defaultType} stateOf={stateOf} /> : null}
      <BrowseAll />
    </>
  );
}

export default function DiscoverScreen() {
  const { access, retry } = useCatalogAccess();
  const gutter = useGutter();
  const router = useRouter();
  const params = useLocalSearchParams<Record<string, string>>();
  // Words, a genre or a filter: that page is Recherche's now; a child account browses the catalogue there.
  const child = access.kind === 'visible' && access.isChild;
  const legacy = useMemo(() => legacyDiscoverHref(params), [params]);
  const away = legacy ?? (child ? catalogSearchHref() : null);
  useEffect(() => { if (away) router.replace(away); }, [away, router]);
  if (away) return null;
  return (
    <ScrollView contentContainerStyle={{ paddingVertical: space.xl, gap: space.xxl }} keyboardShouldPersistTaps="handled">
      <View style={{ paddingHorizontal: gutter, gap: space.md }}>
        {/* The title once: the page's heading on a computer, the header row on a phone. */}
        <ScreenHeader title={t('catalog.discover.title')}>
          {access.kind === 'visible' && (
            // On a phone they wrap under the title rather than run off the screen.
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, maxWidth: '100%' }}>
              <ButtonLink href={myMediaHref} kind="secondary" compact icon="library-outline" title={t('member.nav.myMedia')} />
              <ButtonLink href={watchlistHref} kind="secondary" compact icon="bookmark-outline" title={t('member.nav.watchlist')} />
              <ButtonLink href={calendarHref} kind="secondary" compact icon="calendar-outline" title={t('member.nav.calendar')} />
            </View>
          )}
        </ScreenHeader>
        {access.kind === 'visible' && (
          <>
            <Body dim>{t('catalog.discover.intro')}</Body>
            <ButtonLink href={catalogSearchHref()} compact icon="search" title={t('search.discover.browseAll')} />
          </>
        )}
      </View>
      {access.kind === 'visible'
        ? <Catalogue access={access} />
        : <View style={{ paddingHorizontal: gutter }}><AccessGate access={access} retry={retry} /></View>}
    </ScrollView>
  );
}
