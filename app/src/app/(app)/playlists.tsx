// « Listes de lecture » (asked 20/10/2026, decided that day: private, shared with friends only): the member's own
// playlists, then those their friends shared with them (lib/playlists.ts, lib/usePlaylists.ts), each to its page;
// « Nouvelle liste » makes an empty one and opens it. Only when the administrator turned playlists on (lib/listFeatures.ts).

import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { t } from '@/i18n';
import { jellyfin } from '@/lib/jellyfin';
import type { BaseItem } from '@/lib/jellyfin/types';
import { posterImage } from '@/lib/jellyfin/urls';
import { playlistsApi } from '@/lib/playlists';
import { playlistHref } from '@/lib/routes';
import { useOnReturn } from '@/lib/useOnReturn';
import { useListFeatures } from '@/lib/listFeatures';
import { playlistsChanged, usePlaylistShelf } from '@/lib/usePlaylists';
import { PosterCard } from '@/ui/Cards';
import { useGridColumns } from '@/ui/jellycrowd/CatalogGrid';
import { Button, ErrorBox, Loading } from '@/ui/kit';
import { useGutter } from '@/ui/layout';
import { NameDialog } from '@/ui/lists/ListDialogs';
import { ScreenHeader } from '@/ui/nav/ScreenHeader';
import { EmptyGrid, GridSkeleton } from '@/ui/search/Grid';
import { colors, font, space } from '@/ui/theme';

function Shelf({ title, items, subtitle }: { title: string; items: BaseItem[]; subtitle(item: BaseItem): string | null }) {
  const { cardWidth, gap } = useGridColumns();
  return (
    <View style={{ gap: space.md }}>
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title - 2, fontWeight: '800' }}>{title}</Text>
      <View role="list" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap: gap + space.sm }}>
        {items.map((p) => (
          <View role="listitem" key={p.Id}>
            <PosterCard item={p} href={playlistHref(p.Id) as Href} width={cardWidth} image={posterImage(p)} subtitle={subtitle(p)} />
          </View>
        ))}
      </View>
    </View>
  );
}

export default function PlaylistsScreen() {
  const router = useRouter();
  const gutter = useGutter();
  const { cardWidth, gap } = useGridColumns();
  const shelf = usePlaylistShelf();
  const lists = useListFeatures();
  const [creating, setCreating] = useState(false);
  // Back from a playlist (renamed, emptied, deleted there): asked again.
  useOnReturn(() => shelf.reload());
  const count = (p: BaseItem) => (p.ChildCount != null ? t('lists.videos', { count: p.ChildCount }) : null);
  const data = shelf.data;
  // Off (the administrator's choice): nothing but that.
  if (!lists.ready) return <Loading />;
  if (!lists.playlists) {
    return (
      <View style={{ padding: gutter, paddingTop: space.xl, gap: space.lg }}>
        <ScreenHeader title={t('lists.playlists.title')} />
        <EmptyGrid icon="list-outline" text={t('lists.playlists.off')} />
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.xl }}>
      <ScreenHeader title={t('lists.playlists.title')}>
        <Button icon="add" title={t('lists.playlists.create')} kind="secondary" onPress={() => setCreating(true)} />
      </ScreenHeader>
      {shelf.error && !data ? <ErrorBox message={t('lists.playlists.failed')} onRetry={shelf.reload} /> : null}
      {!data && !shelf.error ? <GridSkeleton count={6} cardWidth={cardWidth} gap={gap} label={t('lists.playlists.title')} row /> : null}
      {data && !data.mine.length && !data.shared.length ? (
        <EmptyGrid icon="list-outline" text={t('lists.playlists.empty')} hint={t('lists.playlists.emptyHint')}>
          <Button icon="add" title={t('lists.playlists.create')} onPress={() => setCreating(true)} />
        </EmptyGrid>
      ) : null}
      {data?.mine.length ? <Shelf title={t('lists.playlists.mine')} items={data.mine} subtitle={count} /> : null}
      {data?.shared.length ? (
        <Shelf title={t('lists.playlists.shared')} items={data.shared.map((s) => s.playlist)}
          subtitle={(p) => t('lists.playlists.by', { name: data.shared.find((s) => s.playlist.Id === p.Id)?.ownerName ?? '' })} />
      ) : null}
      {creating ? (
        <NameDialog title={t('lists.playlists.create')} label={t('lists.add.name')} placeholder={t('lists.add.namePlaceholder')} submitLabel={t('lists.add.createOnly')}
          onClose={() => setCreating(false)}
          onSubmit={async (name) => {
            const made = await playlistsApi.create(jellyfin, name, []);
            playlistsChanged();
            router.push(playlistHref(made.Id) as Href);
          }} />
      ) : null}
    </ScrollView>
  );
}
