// « Collections » (asked 20/10/2026, jellyfin-web's): the collections the member may see (a saga's films together),
// each to its page (/item/[id]). Jellyfin makes them from TMDB once two films of a saga are in the library; an
// administrator adds others (lib/collections.ts). Under "Bibliothèques" in the navigation, once there is one. Only when the
// administrator turned collections on (lib/listFeatures.ts).

import { ScrollView, View } from 'react-native';
import type { Href } from 'expo-router';
import { t } from '@/i18n';
import { collectionsApi } from '@/lib/collections';
import { jellyfin } from '@/lib/jellyfin';
import { posterImage } from '@/lib/jellyfin/urls';
import { itemHref } from '@/lib/routes';
import { useAsync } from '@/lib/useAsync';
import { useOnReturn } from '@/lib/useOnReturn';
import { useListFeatures } from '@/lib/listFeatures';
import { PosterCard } from '@/ui/Cards';
import { useGridColumns } from '@/ui/jellycrowd/CatalogGrid';
import { ErrorBox, Loading } from '@/ui/kit';
import { useGutter } from '@/ui/layout';
import { ScreenHeader } from '@/ui/nav/ScreenHeader';
import { EmptyGrid, GridSkeleton } from '@/ui/search/Grid';
import { space } from '@/ui/theme';

export default function CollectionsScreen() {
  const gutter = useGutter();
  const { cardWidth, gap } = useGridColumns();
  const all = useAsync((signal) => collectionsApi.all(jellyfin, signal).then((r) => r.Items), []);
  const lists = useListFeatures();
  useOnReturn(() => all.reload());
  if (!lists.ready) return <Loading />;
  // Off (the administrator's choice): nothing but that.
  if (!lists.collections) {
    return (
      <View style={{ padding: gutter, paddingTop: space.xl, gap: space.lg }}>
        <ScreenHeader title={t('lists.collections.title')} />
        <EmptyGrid icon="albums-outline" text={t('lists.collections.off')} />
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.xl }}>
      <ScreenHeader title={t('lists.collections.title')} />
      {all.error ? <ErrorBox message={t('lists.collections.loadFailed')} onRetry={all.reload} /> : null}
      {!all.data && !all.error ? <GridSkeleton count={12} cardWidth={cardWidth} gap={gap} label={t('lists.collections.title')} /> : null}
      {all.data && !all.data.length ? <EmptyGrid icon="albums-outline" text={t('lists.collections.empty')} hint={t('lists.collections.emptyHint')} /> : null}
      {all.data?.length ? (
        <View role="list" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap: gap + space.sm }}>
          {all.data.map((c) => (
            <View role="listitem" key={c.Id}>
              <PosterCard item={c} href={itemHref(c.Id) as Href} width={cardWidth} image={posterImage(c)}
                subtitle={c.ChildCount ? t('lists.titles', { count: c.ChildCount }) : null} />
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
