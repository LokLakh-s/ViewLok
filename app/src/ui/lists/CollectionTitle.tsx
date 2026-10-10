// A collection's page (/item/[id] of a box set; asked 20/10/2026, jellyfin-web's): the hero every title page has (its
// picture, name, summary), « Lire » and « Lecture aléatoire » (its titles one after the other: lib/playback/queue.ts),
// then its titles in their release order, a grid that selects (ui/selection/GridScope.tsx). An administrator also edits
// it (jellyfin-web's entries: item/admin/ItemAdmin.tsx), deletes it, and takes a title out of it.

import { useState } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { t } from '@/i18n';
import { collectionsApi } from '@/lib/collections';
import { jellyfinUrl } from '@/lib/config';
import { jellyfin } from '@/lib/jellyfin';
import type { BaseItem } from '@/lib/jellyfin/types';
import { backdropImage, imageUrl, posterImage, posterShape, shapeBox, type ImageRef } from '@/lib/jellyfin/urls';
import { shuffled, videosOf } from '@/lib/playback/queue';
import { collectionsHref, itemHref } from '@/lib/routes';
import { useSession } from '@/lib/session';
import { useAsync } from '@/lib/useAsync';
import { imagePixelRatio } from '@/lib/uiScale';
import { useConfirm } from '../admin/ConfirmDialog';
import { PosterCard } from '../Cards';
import { AdminDialogs, adminEntries, type AdminDialog } from '../item/admin/ItemAdmin';
import { useGridColumns } from '../jellycrowd/CatalogGrid';
import { ErrorBox } from '../kit';
import { useContentWidth } from '../layout';
import { MenuDivider, MenuItem } from '../Menu';
import { GridSkeleton } from '../search/Grid';
import { GridScopeProvider, SelectButton } from '../selection/GridScope';
import { space } from '../theme';
import { ActionIcon, ActionRow, MoreActions, PrimaryPill } from '../title/Actions';
import { Eyebrow, TitleHero } from '../title/Hero';
import { TitleSection } from '../title/Sections';
import { useTitleNotice } from '../title/Shell';
import { usePlayQueue } from './usePlayQueue';
import { yearLabel } from '@/lib/format';

const uri = (ref: ImageRef | null, width: number, quality = 90) =>
  (ref ? imageUrl(jellyfinUrl(), ref, { maxWidth: Math.round(width * imagePixelRatio()), quality }) : null);

export function CollectionTitle({ item, onChanged }: { item: BaseItem; onChanged(): void }) {
  const router = useRouter();
  const width = useContentWidth();
  const notify = useTitleNotice();
  const confirm = useConfirm();
  const play = usePlayQueue();
  const { cardWidth, gap } = useGridColumns();
  const { session } = useSession();
  const admin = session?.user.isAdmin === true;
  const managed = adminEntries(item, admin);
  const [adminDialog, setAdminDialog] = useState<AdminDialog | null>(null);
  const [changed, setChanged] = useState(0);
  const [starting, setStarting] = useState(false);
  const titles = useAsync((signal) => collectionsApi.items(jellyfin, item.Id, signal).then((r) => r.Items), [item.Id, changed]);
  const name = item.Name ?? '';
  const list = titles.data ?? [];

  const playAll = async (mix: boolean) => {
    setStarting(true);
    try {
      const ids = await videosOf(jellyfin, list);
      if (ids.length) play(mix ? shuffled(ids) : ids);
      else notify(t('lists.selection.nothingToPlay'), 'error');
    } catch {
      notify(t('lists.selection.failed'), 'error');
    } finally {
      setStarting(false);
    }
  };
  const remove = async () => {
    const ok = await confirm.ask({ title: t('lists.collections.deleteTitle', { name }), message: t('lists.collections.deleteText'), confirmLabel: t('lists.collections.delete'), danger: true });
    if (!ok) return;
    try {
      await collectionsApi.delete(jellyfin, item.Id);
      router.replace(collectionsHref);
    } catch {
      notify(t('lists.selection.failed'), 'error');
    }
  };
  const takeOut = async (title: BaseItem) => {
    try {
      await collectionsApi.remove(jellyfin, item.Id, [title.Id]);
      notify(t('lists.collections.removed'));
      setChanged((n) => n + 1);
    } catch {
      notify(t('lists.selection.failed'), 'error');
    }
  };

  return (
    <>
      <TitleHero
        name={name}
        backdrop={uri(backdropImage(item), width, 85)}
        posters={[uri(posterImage(item), shapeBox(posterShape(item, posterImage(item)), 260).width)].filter((u): u is string => u !== null)}
        posterShape={posterShape(item, posterImage(item))}
        logo={null}
        eyebrow={<Eyebrow>{t('lists.collections.kind')}</Eyebrow>}
        facts={[{ kind: 'text', key: 'count', text: t('lists.titles', { count: list.length || item.ChildCount || 0 }) }]}
        overview={item.Overview}
        actions={(
          <ActionRow primary={list.length ? <PrimaryPill label={t('lists.play')} disabled={starting} onPress={() => void playAll(false)} /> : null}>
            {list.length > 1 ? <ActionIcon icon="shuffle" label={t('lists.shuffle')} busy={starting} onPress={() => void playAll(true)} /> : null}
            {admin ? (
              <MoreActions title={name}>
                {(close) => (
                  <>
                    {managed.map((a) => <MenuItem key={a.key} icon={a.icon} label={a.label} onPress={() => { close(); setAdminDialog(a.key); }} />)}
                    {managed.length ? <MenuDivider /> : null}
                    <MenuItem icon="trash-outline" label={t('lists.collections.delete')} onPress={() => { close(); void remove(); }} />
                  </>
                )}
              </MoreActions>
            ) : null}
          </ActionRow>
        )}
      />
      <TitleSection title={t('lists.collections.inside')}>
        {titles.error ? <ErrorBox message={t('lists.collections.loadFailed')} onRetry={titles.reload} /> : null}
        {!titles.data && !titles.error ? <GridSkeleton count={6} cardWidth={cardWidth} gap={gap} label={name} row /> : null}
        {titles.data ? (
          <GridScopeProvider items={list} onChanged={() => setChanged((n) => n + 1)}
            entries={admin ? (title) => [{ icon: 'remove-circle-outline', label: t('lists.collections.remove'), onPress: () => void takeOut(title) }] : undefined}>
            <View style={{ gap: space.md }}>
              <View style={{ flexDirection: 'row' }}><SelectButton /></View>
              <View role="list" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap: gap + space.sm }}>
                {list.map((title) => (
                  <View role="listitem" key={title.Id}>
                    <PosterCard item={title} href={itemHref(title.Id) as Href} width={cardWidth} image={posterImage(title)} subtitle={yearLabel(title)}
                      onChanged={() => setChanged((n) => n + 1)} />
                  </View>
                ))}
              </View>
            </View>
          </GridScopeProvider>
        ) : null}
      </TitleSection>
      <AdminDialogs item={item} title={name} dialog={adminDialog} onClose={() => setAdminDialog(null)}
        onDone={(text) => { notify(text); if (adminDialog !== 'delete') onChanged(); }} onDeleted={() => router.replace(collectionsHref)} />
      {confirm.element}
    </>
  );
}
