// A playlist's page (asked 20/10/2026, jellyfin-web's): its name, how many videos and how long, « Lire » and « Lecture
// aléatoire » (lib/playback/queue.ts), then its videos in order - a press plays the playlist from that one. Its owner
// also shares it with friends (ViewLok's server), renames, deletes it, and moves or removes a video ("…" of its line); a
// friend it is shared with only plays it. Jellyfin enforces it all (lib/playlists.ts). Only when the administrator turned
// playlists on (lib/listFeatures.ts).

import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { formatRuntime, progressPercent } from '@/lib/format';
import { friendsApi, type FriendDto } from '@/lib/friends';
import { lokviewServer } from '@/lib/jellycrowd';
import { api, jellyfin, JellyfinError } from '@/lib/jellyfin';
import type { BaseItem } from '@/lib/jellyfin/types';
import { landscapeImage, posterImage, posterShape, shapeBox } from '@/lib/jellyfin/urls';
import { isPlayable, shuffled } from '@/lib/playback/queue';
import { movedIndex, ownsPlaylist, playlistsApi, playlistSharesApi, type PlaylistEntry } from '@/lib/playlists';
import { itemHref, playlistsHref } from '@/lib/routes';
import { useSession } from '@/lib/session';
import { useAsync } from '@/lib/useAsync';
import { useOnReturn } from '@/lib/useOnReturn';
import { useListFeatures } from '@/lib/listFeatures';
import { playlistsChanged, usePlaylistShelf, usePlaylistsVersion } from '@/lib/usePlaylists';
import { useConfirm } from '@/ui/admin/ConfirmDialog';
import { useNotice } from '@/ui/admin/Notice';
import { ProgressBar } from '@/ui/Cards';
import { ItemImage } from '@/ui/ItemImage';
import { cardText } from '@/ui/itemText';
import { Message } from '@/ui/jellycrowd/member/Fields';
import { Modal } from '@/ui/jellycrowd/member/Modal';
import { ErrorBox, Loading, type PressState } from '@/ui/kit';
import { useGutter, useWide } from '@/ui/layout';
import { NameDialog } from '@/ui/lists/ListDialogs';
import { usePlayQueue } from '@/ui/lists/usePlayQueue';
import { Menu, MenuDivider, MenuItem, useMenu } from '@/ui/Menu';
import { ScreenHeader } from '@/ui/nav/ScreenHeader';
import { EmptyGrid } from '@/ui/search/Grid';
import { colors, font, radius, space } from '@/ui/theme';
import { ActionIcon, ActionRow, MoreActions, PrimaryPill } from '@/ui/title/Actions';

/** One video of the playlist: its picture, its names, how long; a press plays from it; its owner's "…". */
function EntryLine({ entry, index, count, owner, onPlay, onMove, onRemove }: {
  entry: PlaylistEntry; index: number; count: number; owner: boolean;
  onPlay(): void; onMove(where: 'up' | 'down' | 'top' | 'bottom'): void; onRemove(): void;
}) {
  const wide = useWide();
  const menu = useMenu();
  const text = cardText(entry);
  const width = wide ? 160 : 112;
  const percent = progressPercent(entry);
  const runtime = formatRuntime(entry.RunTimeTicks);
  const name = text.title;
  const moves = ([['top', 'lists.playlist.moveTop', 'arrow-up-circle-outline'], ['up', 'lists.playlist.moveUp', 'arrow-up'], ['down', 'lists.playlist.moveDown', 'arrow-down'],
    ['bottom', 'lists.playlist.moveBottom', 'arrow-down-circle-outline']] as const).filter(([where]) => movedIndex(index, count, where) !== null);
  return (
    <View role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${t('lists.playFromHere')} · ${[name, text.subtitle].filter(Boolean).join(', ')}`} onPress={onPlay}
        style={({ hovered, pressed }: PressState) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.xs,
          borderRadius: radius.md, backgroundColor: hovered ? colors.surfaceHigh : 'transparent', opacity: pressed ? 0.85 : 1 })}>
        <Text style={{ width: 24, textAlign: 'right', color: colors.textDim, fontSize: font.small, fontVariant: ['tabular-nums'] }}>{index + 1}</Text>
        <View>
          <ItemImage image={landscapeImage(entry) ?? posterImage(entry)} width={width} height={Math.round((width * 9) / 16)} title={name} />
          {percent !== null ? <View style={{ position: 'absolute', left: 6, right: 6, bottom: 6 }}><ProgressBar percent={percent} height={3} /></View> : null}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{name}</Text>
          {text.subtitle ? <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small }}>{text.subtitle}</Text> : null}
          {runtime ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{runtime}</Text> : null}
        </View>
      </Pressable>
      {owner ? (
        <>
          <Pressable ref={menu.trigger} accessibilityRole="button" accessibilityLabel={t('browse.card.more', { title: name })} aria-haspopup="menu" aria-expanded={menu.open}
            onPress={menu.show} hitSlop={6}
            style={({ hovered }: PressState) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
            <Ionicons name="ellipsis-vertical" size={20} color={colors.text} />
          </Pressable>
          <Menu open={menu.open} anchor={menu.anchor} label={name} title={name} onClose={menu.hide}>
            {moves.map(([where, key, icon]) => <MenuItem key={where} icon={icon} label={t(key)} onPress={() => { menu.hide(); onMove(where); }} />)}
            {moves.length ? <MenuDivider /> : null}
            <MenuItem icon="remove-circle-outline" label={t('lists.playlist.remove')} onPress={() => { menu.hide(); onRemove(); }} />
          </Menu>
        </>
      ) : null}
    </View>
  );
}

/** « Partager »: the member's friends, each shared with or not, a press to change it. */
function ShareDialog({ playlistId, name, onClose }: { playlistId: string; name: string; onClose(): void }) {
  const friends = useAsync((signal) => friendsApi.mine(lokviewServer, signal).then((m) => m.Friends), []);
  const shares = useAsync((signal) => playlistSharesApi.shares(lokviewServer, playlistId, signal), [playlistId]);
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const isShared = (f: FriendDto) => changed[f.UserId] ?? (shares.data ?? []).some((s) => s.UserId === f.UserId);
  const flip = async (f: FriendDto) => {
    const on = !isShared(f);
    setBusy(f.UserId);
    setFailed(false);
    try {
      await (on ? playlistSharesApi.share(lokviewServer, playlistId, f.UserId) : playlistSharesApi.unshare(lokviewServer, playlistId, f.UserId));
      setChanged((c) => ({ ...c, [f.UserId]: on }));
      playlistsChanged();
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal title={t('lists.share.title', { name })} onClose={onClose} closeLabel={t('lists.share.close')} width={480}>
      <Text style={{ color: colors.textDim, fontSize: font.body, lineHeight: 21 }}>{t('lists.share.intro')}</Text>
      {friends.error || shares.error ? <ErrorBox message={t('lists.share.failed')} onRetry={() => { friends.reload(); shares.reload(); }} /> : null}
      {!friends.data || !shares.data ? (!friends.error && !shares.error ? <Loading /> : null) : !friends.data.length ? (
        <Message text={t('lists.share.noFriends')} tone="warn" />
      ) : (
        <View role="list" style={{ gap: space.xs }}>
          {friends.data.map((f) => {
            const on = isShared(f);
            return (
              <Pressable key={f.UserId} role="switch" aria-checked={on} accessibilityLabel={t(on ? 'lists.share.stop' : 'lists.share.shareWith', { name: f.Name })}
                disabled={busy !== null} onPress={() => void flip(f)}
                style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md,
                  borderRadius: radius.md, backgroundColor: hovered ? colors.surfaceHigh : 'transparent', opacity: busy === f.UserId ? 0.6 : 1 })}>
                <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: colors.text, fontWeight: '800' }}>{f.Name.slice(0, 1).toUpperCase()}</Text>
                </View>
                <Text style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '600' }}>{f.Name}</Text>
                {on ? <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '700' }}>{t('lists.share.shared')}</Text> : null}
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? colors.accent : colors.textDim} />
              </Pressable>
            );
          })}
        </View>
      )}
      {failed ? <Message text={t('lists.share.failed')} tone="error" /> : null}
    </Modal>
  );
}

export default function PlaylistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const gutter = useGutter();
  const wide = useWide();
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  const version = usePlaylistsVersion();
  const play = usePlayQueue();
  const notice = useNotice();
  const confirm = useConfirm();
  const [dialog, setDialog] = useState<'rename' | 'share' | null>(null);
  const page = useAsync(async (signal) => {
    const [playlist, entries, permission] = await Promise.all([
      api.item(jellyfin, id, signal),
      playlistsApi.entries(jellyfin, id, signal).then((r) => r.Items),
      playlistsApi.permission(jellyfin, id, userId, signal).catch(() => null),
    ]);
    return { playlist, entries, owner: ownsPlaylist(permission, userId) };
  }, [id, userId, version]);
  // Whose it is, when a friend's (their name).
  const shelf = usePlaylistShelf();
  // Back from the player: progress and seen.
  useOnReturn(() => page.reload());
  const videos = useMemo(() => (page.data?.entries ?? []).filter(isPlayable), [page.data]);
  const lists = useListFeatures();

  // Off (the administrator's choice): nothing but that.
  if (lists.ready && !lists.playlists) {
    return <View style={{ padding: gutter, paddingTop: space.xl }}><EmptyGrid icon="list-outline" text={t('lists.playlists.off')} /></View>;
  }

  if (!page.data) {
    if (!page.error) return <Loading />;
    const gone = page.error instanceof JellyfinError && (page.error.status === 404 || page.error.status === 400 || page.error.status === 403);
    return (
      <View style={{ padding: gutter, gap: space.md }}>
        <ErrorBox message={gone ? t('lists.playlist.notFound') : t('lists.playlists.failed')} onRetry={gone ? undefined : page.reload} />
      </View>
    );
  }
  const { playlist, entries, owner } = page.data;
  const name = playlist.Name ?? '';
  const ownerName = owner ? null : shelf.data?.shared.find((s) => s.playlist.Id === playlist.Id)?.ownerName ?? null;
  const total = entries.reduce((sum, e) => sum + (e.RunTimeTicks ?? 0), 0);
  const ids = videos.map((v) => v.Id);
  const change = async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action();
      if (done) notice.show(done);
      playlistsChanged();
    } catch {
      notice.show(t('lists.playlist.failed'), 'error');
    }
  };
  const remove = async () => {
    const ok = await confirm.ask({ title: t('lists.playlist.deleteTitle', { name }), message: t('lists.playlist.deleteText'), confirmLabel: t('lists.playlist.delete'), danger: true });
    if (!ok) return;
    try {
      await playlistsApi.delete(jellyfin, playlist.Id);
      playlistsChanged();
      router.replace(playlistsHref);
    } catch {
      notice.show(t('lists.playlist.failed'), 'error');
    }
  };
  const facts = [t('lists.videos', { count: entries.length }), formatRuntime(total), ownerName ? t('lists.playlists.by', { name: ownerName }) : null].filter(Boolean).join(' · ');
  const cover = shapeBox(posterShape(playlist, posterImage(playlist)), wide ? 160 : 112);
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.xl }}>
      <ScreenHeader title={name} />
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.lg, alignItems: wide ? 'flex-end' : 'flex-start' }}>
        <ItemImage image={posterImage(playlist)} width={cover.width} height={cover.height} title={name} />
        <View style={{ flex: 1, gap: space.md }}>
          <Text style={{ color: colors.textDim, fontSize: font.body }}>{facts}</Text>
          <ActionRow primary={ids.length ? <PrimaryPill label={t('lists.play')} onPress={() => play(ids)} /> : null}>
            {ids.length > 1 ? <ActionIcon icon="shuffle" label={t('lists.shuffle')} onPress={() => play(shuffled(ids))} /> : null}
            {owner ? <ActionIcon icon="share-social-outline" label={t('lists.playlist.share')} onPress={() => setDialog('share')} /> : null}
            {owner ? (
              <MoreActions title={name}>
                {(close) => (
                  <>
                    <MenuItem icon="pencil-outline" label={t('lists.playlist.rename')} onPress={() => { close(); setDialog('rename'); }} />
                    <MenuItem icon="trash-outline" label={t('lists.playlist.delete')} onPress={() => { close(); void remove(); }} />
                  </>
                )}
              </MoreActions>
            ) : null}
          </ActionRow>
        </View>
      </View>
      {entries.length ? (
        <View role="list" aria-label={name} style={{ gap: space.sm }}>
          {entries.map((entry, index) => (
            <EntryLine key={entry.PlaylistItemId ?? `${entry.Id}:${index}`} entry={entry} index={index} count={entries.length} owner={owner}
              onPlay={() => {
                if (isPlayable(entry)) play(ids, Math.max(0, videos.indexOf(entry)));
                else router.push(itemHref(entry.Id));
              }}
              onMove={(where) => {
                const to = movedIndex(index, entries.length, where);
                if (to !== null && entry.PlaylistItemId) void change(() => playlistsApi.move(jellyfin, playlist.Id, entry.PlaylistItemId!, to));
              }}
              onRemove={() => { if (entry.PlaylistItemId) void change(() => playlistsApi.remove(jellyfin, playlist.Id, [entry.PlaylistItemId!]), t('lists.playlist.removed')); }} />
          ))}
        </View>
      ) : (
        <EmptyGrid icon="list-outline" text={t('lists.playlist.empty')} />
      )}
      {dialog === 'rename' ? (
        <NameDialog title={t('lists.playlist.renameTitle')} label={t('lists.add.name')} initial={name} submitLabel={t('lists.playlist.rename')}
          onClose={() => setDialog(null)}
          onSubmit={async (next) => {
            await playlistsApi.rename(jellyfin, playlist.Id, next);
            notice.show(t('lists.playlist.renamed'));
            playlistsChanged();
          }} />
      ) : null}
      {dialog === 'share' ? <ShareDialog playlistId={playlist.Id} name={name} onClose={() => setDialog(null)} /> : null}
      {notice.element}
      {confirm.element}
    </ScrollView>
  );
}
