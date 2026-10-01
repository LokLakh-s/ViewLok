// "J'aime" (asked 15/10/2026: "voir ses titres likés"; a tab of "Mes médias" since 21/10/2026, ui/jellycrowd/member/MyMediaTabs.tsx): what the member gave a heart (Jellyfin's favourites: the heart
// of a card, a title's page, the player). The episodes liked in the player first, as a row in series order; then the
// titles of the catalogue liked while not on ViewLok (lib/likes.ts; to request them from here); then the films and
// series as Recherche shows them (ui/search/LibraryBrowse.tsx with `liked`): Tout / Films / Séries, the genres, the
// sort, the filters and their padlock, all in the address.

import { useCallback, useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/i18n';
import type { CatalogAccess } from '@/lib/jellycrowd/access';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { api, jellyfin } from '@/lib/jellyfin';
import { likedQuery } from '@/lib/jellyfin/api';
import { landscapeImage } from '@/lib/jellyfin/urls';
import { notOnViewLok, useLikes } from '@/lib/likes';
import { itemHref } from '@/lib/routes';
import { LIBRARY_PARAMS } from '@/lib/search/libraryFilters';
import { useKeptFilters } from '@/lib/search/useKeptFilters';
import { useAsync } from '@/lib/useAsync';
import { useOnReturn } from '@/lib/useOnReturn';
import { WideCard } from '@/ui/Cards';
import { CatalogCard } from '@/ui/jellycrowd/CatalogCard';
import { useKeepControl } from '@/ui/filters/KeepControl';
import { cardText } from '@/ui/itemText';
import { useCardSizes, useGutter } from '@/ui/layout';
import { ScreenHeader } from '@/ui/nav/ScreenHeader';
import { MyMediaTabs } from '@/ui/jellycrowd/member/MyMediaTabs';
import { Row } from '@/ui/Row';
import { InfiniteScope, useInfiniteScroll } from '@/ui/search/infinite';
import { useCardStates } from '@/ui/search/CatalogBrowse';
import { LibraryBrowse } from '@/ui/search/LibraryBrowse';
import { colors, font, space } from '@/ui/theme';

/** Episodes shown at most (the row scrolls sideways). */
const EPISODES = 60;
/** The page's own filters: all of Recherche's but the heart, which is the page's. */
const KEPT_KEYS = LIBRARY_PARAMS.filter((k) => k !== 'favorite');

type Params = Record<string, string | string[] | undefined>;
type Visible = Extract<CatalogAccess, { kind: 'visible' }>;

/** The liked titles not on ViewLok yet, as catalogue cards (requested, or to request). */
function NotOnViewLok({ access, items }: { access: Visible; items: CatalogItem[] }) {
  const stateOf = useCardStates(access);
  const { poster } = useCardSizes();
  return (
    <Row title={t('browse.liked.notHere')}>
      {items.map((item) => <CatalogCard key={`${item.MediaType}:${item.TmdbId}`} item={item} width={poster} state={stateOf(item)} />)}
    </Row>
  );
}

export default function LikedScreen() {
  const address = useLocalSearchParams<Record<string, string>>() as Params;
  const router = useRouter();
  const gutter = useGutter();
  const { wide } = useCardSizes();
  const infinite = useInfiniteScroll();
  const setParams = useCallback((next: Record<string, string | undefined>) => router.setParams(next), [router]);
  const kept = useKeptFilters('liked', address, setParams, KEPT_KEYS);
  const keep = useKeepControl(kept);
  const episodes = useAsync((signal) => api.items(jellyfin, likedQuery(['Episode'], EPISODES, 'series'), signal).then((r) => r.Items), []);
  // The catalogue's likes, when it is open to the member.
  const { access } = useCatalogAccess();
  const visible = access.kind === 'visible' ? access : null;
  const likes = useLikes(visible !== null, 0);
  const notHere = useMemo(() => (visible ? notOnViewLok(likes.entries) : []), [visible, likes.entries]);
  // Back from a title (a heart taken off there): the episodes and the likes again.
  useOnReturn(() => {
    episodes.reload();
    likes.reload();
  });
  const liked = episodes.data ?? [];
  const emptyText = notHere.length ? 'browse.liked.emptyOnViewLok' : liked.length ? 'browse.liked.emptyTitles' : 'browse.liked.empty';
  return (
    <>
      <ScrollView {...infinite.scrollProps} contentContainerStyle={{ paddingTop: space.xl, paddingBottom: space.xxl, gap: space.xl }}>
        <View style={{ paddingHorizontal: gutter, gap: space.sm }}>
          <ScreenHeader title={t('member.myMedia.title')} />
          <MyMediaTabs current="liked" />
          <Text style={{ color: colors.textDim, fontSize: font.body }}>{t('browse.liked.intro')}</Text>
        </View>
        {liked.length > 0 ? (
          <Row title={t('browse.liked.episodes')}>
            {liked.map((item) => {
              const text = cardText(item);
              return <WideCard key={item.Id} item={item} href={itemHref(item.Id)} width={wide} image={landscapeImage(item)} title={text.title} subtitle={text.subtitle} />;
            })}
          </Row>
        ) : null}
        {visible && notHere.length ? <NotOnViewLok access={visible} items={notHere} /> : null}
        <InfiniteScope value={infinite.value}>
          <LibraryBrowse params={kept.params} setParams={kept.setParams} onCatalog={null} liked keep={keep.handle}
            emptyText={t(emptyText)} />
        </InfiniteScope>
      </ScrollView>
      {keep.toast}
    </>
  );
}
