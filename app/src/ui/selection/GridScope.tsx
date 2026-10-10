// A grid of titles and what its cards can do together (asked 20/10/2026, jellyfin-web's): « Sélectionner » (a button above
// the grid, and the entry of a card's "…" on a computer) puts a box on every card; a press ticks it instead of opening
// the title, and a bar at the bottom acts on the ticked ones - « Lire » (one after the other: lib/playback/queue.ts),
// « Ajouter à une liste », « Marquer vu » or « non vu », « J'aime », and for an administrator « Ajouter à une collection »
// and « Actualiser les métadonnées », and while ViewLok's server answers « Supprimer partout » (asked 21/10/2026: the
// same confirmation as one title's, every title's plan first; ui/item/admin/DeleteEverywhere.tsx). The grid's own list, in its order, also gives a card's « Tout lire à partir d'ici »,
// and the grid may add its own entries to a card's "…" (a playlist's « Retirer de la liste »).
//
// The cards read it (ui/Cards.tsx); a grid without it has none of this.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { collectable } from '@/lib/collections';
import { api, jellyfin } from '@/lib/jellyfin';
import { itemAdminApi, refreshQuery } from '@/lib/jellyfin/itemAdmin';
import type { BaseItem } from '@/lib/jellyfin/types';
import { refreshLikes } from '@/lib/likes';
import { useListFeatures } from '@/lib/listFeatures';
import { fromHere, isPlayable, videosOf } from '@/lib/playback/queue';
import { useSession } from '@/lib/session';
import { useNotice } from '../admin/Notice';
import { DeleteEverywhereMany } from '../item/admin/DeleteEverywhere';
import { deletableEverywhere } from '../item/admin/ItemAdmin';
import type { CardAction } from '../Cards';
import type { IconName, PressState } from '../kit';
import { useNavFrame, useWide } from '../layout';
import { useOverlay } from '../OverlayHost';
import { AddToCollectionDialog, AddToPlaylistDialog } from '../lists/ListDialogs';
import { Menu, MenuDivider, MenuItem, useMenu } from '../Menu';
import { usePlayQueue } from '../lists/usePlayQueue';
import { colors, font, radius, space } from '../theme';

export interface GridScope {
  /** The grid's titles, in its order. */
  items: readonly BaseItem[];
  selecting: boolean;
  isSelected(id: string): boolean;
  toggle(item: BaseItem): void;
  /** Starts selecting (with this title ticked), or stops. */
  start(item?: BaseItem): void;
  stop(): void;
  /** What a card's "…" adds in this grid: « Sélectionner », « Tout lire à partir d'ici », the grid's own entries. */
  cardActions(item: BaseItem): CardAction[];
}

const Scope = createContext<GridScope | null>(null);

/** The grid a card is in, if it has a scope. */
export const useGridScope = () => useContext(Scope);

export function GridScopeProvider({ items, entries, onChanged, children }: {
  items: readonly BaseItem[];
  /** The grid's own entries of a card's "…". */
  entries?(item: BaseItem): CardAction[];
  /** Something changed (seen, liked…): the grid may load again. */
  onChanged?(): void;
  children: ReactNode;
}) {
  const [selecting, setSelecting] = useState(false);
  const [chosen, setChosen] = useState<ReadonlyMap<string, BaseItem>>(new Map());
  const play = usePlayQueue();
  const toggle = useCallback((item: BaseItem) => {
    setChosen((m) => {
      const next = new Map(m);
      if (next.has(item.Id)) next.delete(item.Id);
      else next.set(item.Id, item);
      return next;
    });
  }, []);
  const start = useCallback((item?: BaseItem) => {
    setSelecting(true);
    setChosen(item ? new Map([[item.Id, item]]) : new Map());
  }, []);
  const stop = useCallback(() => {
    setSelecting(false);
    setChosen(new Map());
  }, []);
  const scope = useMemo<GridScope>(() => ({
    items, selecting, isSelected: (id) => chosen.has(id), toggle, start, stop,
    cardActions: (item) => [
      { icon: 'checkbox-outline' as IconName, label: t('lists.selection.select'), onPress: () => start(item) },
      ...(isPlayable(item) ? [{ icon: 'play-forward-outline' as IconName, label: t('lists.playFromHere'), onPress: () => play(fromHere(items, item.Id) ?? [item.Id]) }] : []),
      ...(entries?.(item) ?? []),
    ],
  }), [items, selecting, chosen, toggle, start, stop, entries, play]);
  // The ticked ones in the grid's order.
  const ordered = items.filter((i) => chosen.has(i.Id));
  // Over the screens, not in the page that scrolls (ui/OverlayHost.tsx).
  const bar = useOverlay(selecting
    ? <SelectionBar chosen={ordered} total={items.length} onAll={() => setChosen(new Map(items.map((i) => [i.Id, i])))} onCancel={stop} onChanged={onChanged} />
    : null);
  return (
    <Scope.Provider value={scope}>
      {children}
      {/* The bar's room under the grid, so that its last row can come above it. */}
      {selecting ? <View style={{ height: 88 }} /> : null}
      {bar}
    </Scope.Provider>
  );
}

/** « Sélectionner » above a grid; « Annuler » while selecting. */
export function SelectButton() {
  const scope = useGridScope();
  if (!scope || !scope.items.length) return null;
  const on = scope.selecting;
  return (
    <Pressable accessibilityRole="button" aria-pressed={on} onPress={() => (on ? scope.stop() : scope.start())}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md,
        borderWidth: 1, borderColor: on ? colors.accent : colors.border, backgroundColor: hovered ? colors.surfaceHigh : 'transparent', opacity: pressed ? 0.8 : 1,
      })}>
      <Ionicons name={on ? 'close' : 'checkbox-outline'} size={18} color={on ? colors.accent : colors.text} />
      <Text style={{ color: on ? colors.accent : colors.text, fontSize: font.small, fontWeight: '700' }}>{t(on ? 'lists.selection.cancel' : 'lists.selection.select')}</Text>
    </Pressable>
  );
}

function BarButton({ icon, title, onPress, disabled, busy }: { icon: IconName; title: string; onPress(): void; disabled?: boolean; busy?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled || busy} aria-busy={busy}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md,
        backgroundColor: hovered ? colors.surfaceHigh : colors.surface, borderWidth: 1, borderColor: colors.border, opacity: disabled ? 0.45 : pressed || busy ? 0.7 : 1,
      })}>
      <Ionicons name={icon} size={18} color={colors.text} />
      <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{title}</Text>
    </Pressable>
  );
}

/** The bar at the bottom while selecting: how many, then what to do with them. */
function SelectionBar({ chosen, total, onAll, onCancel, onChanged }: {
  chosen: BaseItem[]; total: number; onAll(): void; onCancel(): void; onChanged?(): void;
}) {
  const frame = useNavFrame();
  const wide = useWide();
  const { session } = useSession();
  const admin = session?.user.isAdmin === true;
  const notice = useNotice();
  const play = usePlayQueue();
  const [dialog, setDialog] = useState<'playlist' | 'collection' | null>(null);
  // « Supprimer partout »: the titles it applies to, kept as they were when asked (the grid may load again meanwhile).
  const [deleting, setDeleting] = useState<{ items: BaseItem[]; skipped: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const more = useMenu();
  const lists = useListFeatures();
  const none = chosen.length === 0;
  /** One call per title; how many went through said, a failure said too. */
  const each = async (key: string, call: (item: BaseItem) => Promise<unknown>, done: (count: number) => string, after?: () => void) => {
    setBusy(key);
    const results = await Promise.allSettled(chosen.map(call));
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    setBusy(null);
    notice.show(ok === chosen.length ? done(ok) : t('lists.selection.failed'), ok === chosen.length ? 'ok' : 'error');
    after?.();
    onChanged?.();
  };
  const playChosen = async () => {
    setBusy('play');
    try {
      const ids = await videosOf(jellyfin, chosen);
      if (!ids.length) notice.show(t('lists.selection.nothingToPlay'), 'error');
      else play(ids);
    } catch {
      notice.show(t('lists.selection.failed'), 'error');
    } finally {
      setBusy(null);
    }
  };
  const collectables = chosen.filter(collectable);
  const deletable = chosen.filter(deletableEverywhere);
  return (
    <>
      <View role="region" aria-label={t('lists.selection.region')}
        style={{ position: Platform.OS === 'web' ? 'fixed' : 'absolute', left: frame.left, right: 0, bottom: frame.bottom, zIndex: 15,
          backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.accent, boxShadow: '0 -8px 24px rgba(0,0,0,0.35)' } as object}>
        <ScrollView horizontal={!wide} contentContainerStyle={{ flexDirection: 'row', flexWrap: wide ? 'wrap' : 'nowrap', alignItems: 'center', gap: space.sm,
          paddingVertical: space.sm, paddingHorizontal: space.lg }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('lists.selection.cancel')} onPress={onCancel} hitSlop={6}
            style={({ hovered }: PressState) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
            <Ionicons name="close" size={20} color={colors.text} />
          </Pressable>
          <Text role="status" aria-live="polite" style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '700', marginRight: space.sm }}>
            {none ? t('lists.selection.none') : t('lists.selection.count', { count: chosen.length })}
          </Text>
          {chosen.length < total ? <BarButton icon="checkmark-done-outline" title={t('lists.selection.all')} onPress={onAll} /> : null}
          <View style={{ flexGrow: 1 }} />
          <BarButton icon="play" title={t('lists.play')} disabled={none} busy={busy === 'play'} onPress={() => void playChosen()} />
          {lists.playlists ? <BarButton icon="list-outline" title={t('lists.add.title')} disabled={none} onPress={() => setDialog('playlist')} /> : null}
          <BarButton icon="checkmark-circle-outline" title={t('lists.selection.markPlayed')} disabled={none} busy={busy === 'played'}
            onPress={() => void each('played', (i) => api.setPlayed(jellyfin, i.Id, true), (count) => t('lists.selection.playedDone', { count }))} />
          {/* The rarer ones behind "…": the bar holds on one line. */}
          <Pressable ref={more.trigger} accessibilityRole="button" accessibilityLabel={t('lists.selection.more')} aria-haspopup="menu" aria-expanded={more.open}
            disabled={none} onPress={more.show}
            style={({ hovered }: PressState) => ({ width: 38, height: 38, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
              borderColor: colors.border, backgroundColor: hovered ? colors.surfaceHigh : colors.surface, opacity: none ? 0.45 : busy && !['play', 'played'].includes(busy) ? 0.7 : 1 })}>
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.text} />
          </Pressable>
        </ScrollView>
      </View>
      <Menu open={more.open} anchor={more.anchor} label={t('lists.selection.more')} title={t('lists.selection.count', { count: chosen.length })} onClose={more.hide}>
        <MenuItem icon="ellipse-outline" label={t('lists.selection.markUnplayed')}
          onPress={() => { more.hide(); void each('unplayed', (i) => api.setPlayed(jellyfin, i.Id, false), (count) => t('lists.selection.unplayedDone', { count })); }} />
        <MenuItem icon="heart-outline" label={t('lists.selection.like')}
          onPress={() => { more.hide(); void each('like', (i) => api.setFavorite(jellyfin, i.Id, true), (count) => t('lists.selection.likedDone', { count }), refreshLikes); }} />
        {admin ? <MenuDivider /> : null}
        {admin && lists.collections ? (
          <MenuItem icon="albums-outline" label={t('lists.collections.add')} disabled={!collectables.length} onPress={() => { more.hide(); setDialog('collection'); }} />
        ) : null}
        {admin ? (
          <MenuItem icon="refresh" label={t('lists.selection.refresh')}
            onPress={() => { more.hide(); void each('refresh', (i) => itemAdminApi.refresh(jellyfin, i.Id, refreshQuery('missing', false, false)), (count) => t('lists.selection.refreshDone', { count })); }} />
        ) : null}
        {admin ? (
          <MenuItem icon="trash-outline" label={t('media.admin.deleteEverywhere')} danger disabled={!deletable.length}
            onPress={() => { more.hide(); setDeleting({ items: deletable, skipped: chosen.length - deletable.length }); }} />
        ) : null}
      </Menu>
      {dialog === 'playlist' ? <AddToPlaylistDialog items={chosen} onClose={() => setDialog(null)} onDone={(text) => notice.show(text)} /> : null}
      {dialog === 'collection' ? <AddToCollectionDialog items={collectables} onClose={() => setDialog(null)} onDone={(text) => { notice.show(text); onChanged?.(); }} /> : null}
      {deleting ? (
        <DeleteEverywhereMany items={deleting.items} skipped={deleting.skipped}
          onClose={(deleted) => { setDeleting(null); if (deleted) onChanged?.(); }}
          onDone={(text) => { setDeleting(null); notice.show(text); onChanged?.(); }} />
      ) : null}
      {notice.element}
    </>
  );
}
