// A card's buttons on a computer (asked 02/10/2026), as jellyfin-web 12.1 shows them over a card under the mouse
// (src/components/cardbuilder/cardBuilder.js, getHoverMenuHtml; desktop only): "Lire" in the middle (resumes where
// it stopped), and at the bottom right "Vu" (Jellyfin's played state: marking it seen or not also puts the
// position back to the start - how a member resets it), « J'aime » (Jellyfin's favorite) and "…". They show
// while the pointer is over the card or the keyboard is in it (Tab: the card's link, then its buttons), and stay
// while its menu is open. Never inside the link: beside it, over its picture (a link holds no button).
//
// "…" (its content left to ViewLok, 02/10): "Lire depuis le début", "Remettre à zéro" (the position wiped, seen or
// not unchanged: asked 02/10, « remettre le média à zéro »), "Informations du média" (everyone, as in
// jellyfin-web), "Rechercher des sous-titres" (a film, an episode), "Signaler un problème" (the catalogue shown to
// the member), then the card's own entries (Reprendre: "Retirer…"). jellyfin-web's administration entries
// (metadata, images, subtitles, identify, refresh) follow for an administrator, and « Supprimer partout » with
// ViewLok's server (item/admin/ItemAdmin.tsx). Asked 20/10/2026: « Ajouter à une liste » for everyone, « Ajouter à une
// collection » for an administrator (ui/lists/ListDialogs.tsx).

import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { View, type ViewStyle } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { refreshLikes } from '@/lib/likes';
import { resumeTicks } from '@/lib/format';
import { api, jellyfin } from '@/lib/jellyfin';
import type { BaseItem, UserItemData } from '@/lib/jellyfin/types';
import { seriesNext } from '@/lib/lastWatched';
import { catalogTitleOf } from '@/lib/jellycrowd/libraryTitle';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { itemHref, playerHref } from '@/lib/routes';
import { canMarkPlayed } from '@/lib/title';
import type { CardAction } from './Cards';
import { ADMIN_DIALOGS, AdminDialogs, adminEntries, type AdminDialog } from './item/admin/ItemAdmin';
import { MediaInfoDialog } from './item/MediaInfoDialog';
import { AddToCollectionDialog, AddToPlaylistDialog } from './lists/ListDialogs';
import { collectable } from '@/lib/collections';
import { useListFeatures } from '@/lib/listFeatures';
import { useNotice } from './admin/Notice';
import { useSession } from '@/lib/session';
import { SubtitleSearch } from './item/SubtitleSearch';
import { ReportDialog } from './jellycrowd/member/ReportDialog';
import type { IconName, PressState } from './kit';
import { Menu, MenuDivider, MenuItem, useMenu } from './Menu';
import { colors } from './theme';

/** A film, an episode, a series, a season or a video: what the buttons are for (not a library, a person…). */
export function hasCardButtons(item: BaseItem): boolean {
  return ['Movie', 'Episode', 'Series', 'Season', 'Video', 'MusicVideo'].includes(String(item.Type));
}

const playable = (item: BaseItem) => item.Type === 'Series' || (!item.IsFolder && item.MediaType === 'Video');
const isVideo = (item: BaseItem) => !item.IsFolder && item.MediaType === 'Video';

// The member's subtitle search ('searchSubtitles') is not the administrator's editor ('subtitles').
type Dialog = 'info' | 'searchSubtitles' | 'report' | 'playlist' | 'collection' | AdminDialog | null;

function RoundButton({ icon, label, onPress, size = 34, tint, pressed, busy, primary, trigger, expanded }: {
  icon: IconName; label: string; onPress(): void; size?: number; tint?: string; pressed?: boolean; busy?: boolean; primary?: boolean;
  trigger?: Ref<View>;
  /** A menu's button: whether its menu is open. */
  expanded?: boolean;
}) {
  return (
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={label} aria-pressed={pressed} disabled={busy} onPress={onPress}
      aria-haspopup={expanded === undefined ? undefined : 'menu'} aria-expanded={expanded}
      {...({ title: label } as object)}
      style={({ hovered, pressed: down }: PressState) => ({
        width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: primary ? colors.accent : hovered || down ? 'rgba(0,0,0,0.9)' : 'rgba(0,0,0,0.6)',
        transform: [{ scale: hovered && !busy ? 1.08 : 1 }], opacity: busy ? 0.6 : 1, transitionDuration: '120ms',
      } as ViewStyle)}>
      {/* White on black whatever the theme: it sits on the picture. */}
      <Ionicons name={icon} size={Math.round(size * (primary ? 0.5 : 0.52))} color={primary ? colors.accentText : tint ?? '#fff'}
        style={primary && icon === 'play' ? { marginLeft: 3 } : undefined} />
    </Pressable>
  );
}

/** The menu of a card's "…": loaded when it opens (the catalogue's access is asked then, not for every card). */
function CardMenuItems({ item, title, extra, close, open, reset, admin }: {
  item: BaseItem; title: string; extra: readonly CardAction[]; close(): void; open(d: Dialog): void; reset(): void; admin: boolean;
}) {
  const router = useRouter();
  const { access } = useCatalogAccess();
  const fromStart = isVideo(item) && resumeTicks(item) > 0;
  const subtitles = item.Type === 'Movie' || item.Type === 'Episode';
  const report = access.kind === 'visible' && !access.isChild && (item.Type === 'Movie' || item.Type === 'Series');
  const lists = useListFeatures();
  const entries: ReactNode[] = [];
  if (fromStart) {
    entries.push(<MenuItem key="start" icon="refresh" label={t('media.menu.fromStart')} onPress={() => { close(); router.push(playerHref(item.Id)); }} />);
    entries.push(<MenuItem key="reset" icon="reload-circle-outline" label={t('media.menu.reset')} onPress={() => { close(); reset(); }} />);
  }
  if (isVideo(item)) entries.push(<MenuItem key="info" icon="information-circle-outline" label={t('media.menu.mediaInfo')} onPress={() => { close(); open('info'); }} />);
  if (subtitles) entries.push(<MenuItem key="subs" icon="chatbox-ellipses-outline" label={t('media.menu.searchSubtitles')} onPress={() => { close(); open('searchSubtitles'); }} />);
  if (report) entries.push(<MenuItem key="report" icon="warning-outline" label={t('media.menu.report')} onPress={() => { close(); open('report'); }} />);
  if (lists.playlists) entries.push(<MenuItem key="playlist" icon="list-outline" label={t('lists.add.title')} onPress={() => { close(); open('playlist'); }} />);
  if (lists.collections && admin && collectable(item)) entries.push(<MenuItem key="collection" icon="albums-outline" label={t('lists.collections.add')} onPress={() => { close(); open('collection'); }} />);
  const managed = adminEntries(item, admin);
  return (
    <>
      {entries}
      {entries.length && extra.length ? <MenuDivider /> : null}
      {extra.map((a) => <MenuItem key={a.label} icon={a.icon} label={a.label} onPress={() => { close(); a.onPress(); }} />)}
      {managed.length && (entries.length || extra.length) ? <MenuDivider /> : null}
      {managed.map((a) => <MenuItem key={a.key} icon={a.icon} label={a.label} onPress={() => { close(); open(a.key); }} />)}
      {!entries.length && !extra.length ? <MenuItem icon="open-outline" label={title} onPress={() => { close(); router.push(itemHref(item.Id)); }} /> : null}
    </>
  );
}

/**
 * A card with jellyfin-web's buttons over its picture (`imageHeight` high, the card `width` wide). `children` draws
 * the card itself (its link) from the item with what the buttons just changed (seen, liked), and `lifted`: the
 * card grows a little under the pointer, buttons included.
 */
export function CardHover({ item, title, width, imageHeight, extra = [], onChanged, onPlayed, children }: {
  item: BaseItem;
  title: string;
  width: number;
  imageHeight: number;
  /** The card's own entries of "…" (Reprendre: "Retirer…"). */
  extra?: readonly CardAction[];
  /** After "Vu" or « J'aime » (a row may want to load again). */
  onChanged?(): void;
  /** After "Vu" or "Non vu": seen now or not (Reprendre lets a seen card go). */
  onPlayed?(played: boolean): void;
  children(state: { item: BaseItem; lifted: boolean }): ReactNode;
}) {
  const router = useRouter();
  const box = useRef<View>(null);
  const menu = useMenu();
  const { session } = useSession();
  const admin = session?.user.isAdmin === true;
  const notice = useNotice();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [userData, setUserData] = useState<UserItemData | null>(null);
  const [busy, setBusy] = useState<'played' | 'favorite' | 'play' | null>(null);
  const [aboutReport, setAboutReport] = useState<Parameters<typeof ReportDialog>[0]['about']>(null);
  useEffect(() => { setUserData(null); }, [item.Id, item.UserData]);
  const shown: BaseItem = userData ? { ...item, UserData: { ...item.UserData, ...userData } } : item;
  const played = shown.UserData?.Played === true;
  const favorite = shown.UserData?.IsFavorite === true;
  const visible = hovered || focused || menu.open;

  const toggle = async (what: 'played' | 'favorite') => {
    setBusy(what);
    try {
      const data = what === 'played' ? await api.setPlayed(jellyfin, item.Id, !played) : await api.setFavorite(jellyfin, item.Id, !favorite);
      // A seen or unseen item starts again from the beginning (Jellyfin resets the position either way).
      setUserData({ ...data, ...(what === 'played' ? { PlaybackPositionTicks: data?.PlaybackPositionTicks ?? 0, PlayedPercentage: data?.PlayedPercentage ?? undefined } : {}) });
      // The catalogue's hearts follow (lib/likes.ts).
      if (what === 'favorite') refreshLikes();
      else onPlayed?.(!played);
      onChanged?.();
    } catch {
      // Left as it was: the server keeps the truth.
    } finally {
      setBusy(null);
    }
  };

  // "Remettre à zéro": the position wiped (POST /UserItems/{id}/UserData), the card's bar gone at once.
  const reset = async () => {
    try {
      const data = await api.resetPosition(jellyfin, item.Id);
      setUserData({ ...data, PlaybackPositionTicks: 0, PlayedPercentage: null });
      onChanged?.();
    } catch {
      // Left as it was.
    }
  };

  const play = async () => {
    if (item.Type !== 'Series') {
      router.push(playerHref(item.Id, resumeTicks(shown)));
      return;
    }
    // A series: its next episode, as its page's "Lecture" (after the one last watched, half seen or not).
    setBusy('play');
    try {
      const next = await seriesNext(jellyfin, item.Id);
      router.push(next ? playerHref(next.Id, resumeTicks(next)) : itemHref(item.Id));
    } catch {
      router.push(itemHref(item.Id));
    } finally {
      setBusy(null);
    }
  };

  const open = (d: Dialog) => {
    if (d !== 'report') {
      setDialog(d);
      return;
    }
    // The catalogue knows a title by its TMDB id, which a card's item does not carry: asked now.
    void api.item(jellyfin, item.Id).then((full) => {
      const found = catalogTitleOf(full);
      setAboutReport(found ? { ...found, title } : null);
      setDialog('report');
    }, () => { setAboutReport(null); setDialog('report'); });
  };

  // Leaving the card with the keyboard: the buttons go once the focus is outside it.
  const onBlur = (e: { nativeEvent?: { relatedTarget?: unknown } }) => {
    const next = e.nativeEvent?.relatedTarget as Node | null | undefined;
    const node = box.current as unknown as HTMLElement | null;
    if (!next || !node || !node.contains(next)) setFocused(false);
  };

  return (
    <View ref={box} style={{ width, transform: [{ scale: visible ? 1.03 : 1 }], transitionDuration: '150ms' } as ViewStyle}
      {...({ onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false), onFocus: () => setFocused(true), onBlur } as object)}>
      {children({ item: shown, lifted: visible })}
      {visible ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, width, height: imageHeight }}>
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.35)' }} />
          {playable(item) ? (
            <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
              <RoundButton primary size={Math.max(40, Math.min(56, Math.round(Math.min(width, imageHeight) * 0.3)))} icon="play" busy={busy === 'play'}
                label={t(resumeTicks(shown) > 0 ? 'media.card.resume' : 'media.card.play', { title })} onPress={() => void play()} />
            </View>
          ) : null}
          <View pointerEvents="box-none" style={{ position: 'absolute', right: 6, bottom: 6, flexDirection: 'row', gap: 4 }}>
            {canMarkPlayed(item) ? (
              <RoundButton icon={played ? 'checkmark-circle' : 'checkmark'} tint={played ? colors.accent : undefined} pressed={played} busy={busy === 'played'}
                label={t(played ? 'media.card.markUnplayed' : 'media.card.markPlayed', { title })} onPress={() => void toggle('played')} />
            ) : null}
            <RoundButton icon={favorite ? 'heart' : 'heart-outline'} tint={favorite ? colors.accent : undefined} pressed={favorite} busy={busy === 'favorite'}
              label={t(favorite ? 'media.card.unfavorite' : 'media.card.favorite', { title })} onPress={() => void toggle('favorite')} />
            <RoundButton trigger={menu.trigger} icon="ellipsis-horizontal" label={t('browse.card.more', { title })} onPress={menu.show} expanded={menu.open} />
          </View>
        </View>
      ) : null}
      <Menu open={menu.open} anchor={menu.anchor} label={title} title={title} onClose={menu.hide}>
        {menu.open ? <CardMenuItems item={shown} title={title} extra={extra} close={menu.hide} open={open} reset={() => void reset()} admin={admin} /> : null}
      </Menu>
      {dialog === 'info' ? <MediaInfoDialog itemId={item.Id} title={title} onClose={() => setDialog(null)} /> : null}
      {dialog === 'searchSubtitles' ? <SubtitleSearch itemId={item.Id} title={title} onClose={() => setDialog(null)} onAdded={() => {}} /> : null}
      {dialog === 'report' ? <ReportDialog about={aboutReport} name={title} onClose={() => setDialog(null)} /> : null}
      {dialog === 'playlist' ? <AddToPlaylistDialog items={[item]} onClose={() => setDialog(null)} onDone={(text) => notice.show(text)} /> : null}
      {dialog === 'collection' ? <AddToCollectionDialog items={[item]} onClose={() => setDialog(null)} onDone={(text) => { notice.show(text); onChanged?.(); }} /> : null}
      <AdminDialogs item={item} title={title} dialog={ADMIN_DIALOGS.includes(dialog as AdminDialog) ? dialog as AdminDialog : null} onClose={() => setDialog(null)}
        onDone={(text) => { notice.show(text); onChanged?.(); }} />
      {notice.element}
    </View>
  );
}
