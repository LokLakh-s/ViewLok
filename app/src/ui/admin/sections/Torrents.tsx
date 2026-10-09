// "Téléchargements", a tab of Demandes (asked 29/10/2026): the torrents the site's Sonarr and Radarr sent to the torrent
// client, each with the request it serves, where it stands (its download; then, when the client tells it apart, the copy
// of the files kept to the storage: a second bar), its error, and "⋯": pause, resume or retry, delete (through Sonarr or
// Radarr, which look for another release). Read again every 10 s. The gateway lists the site's torrents alone.

import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { formatDay } from '@/lib/jellycrowd/admin/dates';
import { arrName, torrentActions, torrentOrder, torrentState, torrentTitle, type TorrentAction } from '@/lib/jellycrowd/admin/torrents';
import type { TorrentDto, TorrentsDto } from '@/lib/jellycrowd/admin/types';
import { formatBytesDecimal } from '@/lib/jellycrowd/quota';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { Loading, type PressState } from '../../kit';
import { useWide } from '../../layout';
import { Menu, MenuItem, useMenu } from '../../Menu';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Badge, Meta } from '../controls';
import { useNotice } from '../Notice';
import { AdminPage, Empty, LoadError } from '../Shell';

const REFRESH_MS = 10_000;

const rate = (bytesPerSecond: number) => `${formatBytesDecimal(bytesPerSecond)}/s`;
const percent = (share: number) => `${Math.floor(Math.max(0, Math.min(1, share)) * 100)} %`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** A duration in seconds, short: 12 min, 2 h 05. */
function span(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${h} h`;
}

/** One step: its name, a bar, how far and how fast. */
function Step({ label, share, on, extra }: { label: string; share: number; on: boolean; extra: string }) {
  const wide = useWide();
  const value = `${percent(share)}${extra ? ` · ${extra}` : ''}`;
  const bar = (
    <View aria-hidden style={{ flex: wide ? 1 : undefined, height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(share > 0 ? 1 : 0, Math.min(100, share * 100))}%`, height: 6, backgroundColor: on ? colors.accent : colors.textDim }} />
    </View>
  );
  const name = <Text style={{ width: wide ? 150 : undefined, color: on ? colors.text : colors.textDim, fontSize: font.small, fontWeight: on ? '700' : '500' }}>{label}</Text>;
  const text = <Text numberOfLines={wide ? 1 : 2} style={{ width: wide ? 240 : undefined, flexShrink: 1, color: colors.textDim, fontSize: font.small, textAlign: wide ? 'left' : 'right' }}>{value}</Text>;
  return wide ? (
    <View accessibilityLabel={`${label} : ${value}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>{name}{bar}{text}</View>
  ) : (
    <View accessibilityLabel={`${label} : ${value}`} style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>{name}{text}</View>
      {bar}
    </View>
  );
}

/** "⋯": pause, resume or retry, delete. */
function TorrentMenu({ torrent, title, busy, onAction }: { torrent: TorrentDto; title: string; busy: boolean; onAction(a: TorrentAction): void }) {
  const menu = useMenu();
  const label = t('admin.torrents.moreOf', { title });
  const item = (a: TorrentAction) =>
    a === 'stop' ? <MenuItem key={a} icon="pause-outline" label={t('admin.torrents.pause')} onPress={() => { menu.hide(); onAction(a); }} />
    : a === 'start' ? <MenuItem key={a} icon="play-outline" label={t('admin.torrents.resume')} onPress={() => { menu.hide(); onAction(a); }} />
    : a === 'retry' ? <MenuItem key={a} icon="refresh" label={t('admin.torrents.retry')} onPress={() => { menu.hide(); onAction(a); }} />
    : <MenuItem key={a} icon="trash-outline" danger label={t('admin.torrents.remove')} onPress={() => { menu.hide(); onAction(a); }} />;
  return (
    <View ref={menu.trigger} collapsable={false}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} aria-busy={busy || undefined} disabled={busy} onPress={menu.show} hitSlop={4}
        style={({ hovered, pressed }: PressState) => ({ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5,
          borderColor: colors.border, backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent' })}>
        {busy ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name="ellipsis-horizontal" size={18} color={colors.text} />}
      </Pressable>
      <Menu open={menu.open} anchor={menu.anchor} label={label} title={title} onClose={menu.hide}>{torrentActions(torrent).map(item)}</Menu>
    </View>
  );
}

function TorrentLine({ torrent: x, busy, onAction }: { torrent: TorrentDto; busy: boolean; onAction(a: TorrentAction): void }) {
  const title = torrentTitle(x);
  const state = torrentState(x);
  // Its files counted when the client counts them (the copy's), never "0 fichier".
  const files = !x.Files && !x.FilesTotal ? ''
    : x.Files === x.FilesTotal || !x.FilesTotal ? t('admin.torrents.files', { count: x.Files || x.FilesTotal }) : t('admin.torrents.filesOf', { count: x.Files, total: x.FilesTotal });
  const meta = [
    x.Request ? t('admin.torrents.requestedBy', { name: x.Request.UserName }) : t('admin.torrents.noRequest'),
    x.Arr ? arrName(x.Arr) : x.Category,
    files,
    formatBytesDecimal(x.SizeBytes),
    t('admin.torrents.added', { date: formatDay(x.AddedAt) }),
  ].filter(Boolean).join(' · ');
  // The time left, in the step under way: the copy when there is one, else the download.
  const left = x.EtaSeconds ? t('admin.torrents.left', { time: span(x.EtaSeconds) }) : '';
  const remote = x.Phase === 'remote'
    ? [x.RemoteSpeed ? rate(x.RemoteSpeed) : '', x.Seeds ? t('admin.torrents.seeds', { count: x.Seeds }) : '', x.Copy ? '' : left].filter(Boolean).join(' · ') : '';
  const local = x.Phase === 'local' && x.LocalSpeed ? [rate(x.LocalSpeed), left].filter(Boolean).join(' · ') : '';
  return (
    <View role="listitem" aria-label={title} style={{ paddingVertical: space.md, paddingHorizontal: space.md, gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text numberOfLines={2} style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{title}</Text>
          {x.Title || x.Request ? <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small - 1 }}>{x.Name}</Text> : null}
          <Meta>{meta}</Meta>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Badge text={t(`admin.torrents.state.${state.key}`)} tone={state.tone} />
          <TorrentMenu torrent={x} title={title} busy={busy} onAction={onAction} />
        </View>
      </View>
      <View style={{ gap: space.xs }}>
        <Step label={t('admin.torrents.remote')} share={x.RemoteProgress} on={x.Phase === 'remote'} extra={remote} />
        {x.Copy ? <Step label={t('admin.torrents.local')} share={x.LocalProgress} on={x.Phase === 'local'} extra={local} /> : null}
      </View>
      {x.Error ? (
        <Text style={{ color: colors.danger, fontSize: font.small }}>
          ⚠ {x.Error}{x.RetryAt ? ` · ${t('admin.torrents.retryAt', { time: clock(x.RetryAt) })}` : ''}
        </Text>
      ) : null}
    </View>
  );
}

export function TorrentsList() {
  const load = useAsync((signal) => adminApi.torrents(jellyfin, signal), []);
  const [view, setView] = useState<TorrentsDto | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const notice = useNotice();
  const confirm = useConfirm();
  useEffect(() => { if (load.data) setView(load.data); }, [load.data]);
  // Read again every 10 s while the page is shown.
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') load.reload();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => [...(view?.Items ?? [])].sort(torrentOrder), [view]);
  const title = t('admin.sections.torrents');

  const act = async (x: TorrentDto, a: TorrentAction) => {
    const arr = arrName(x.Arr);
    if (a === 'delete') {
      const ok = await confirm.ask({
        title: t('admin.torrents.removeTitle'), message: torrentTitle(x), danger: true, confirmLabel: t('admin.torrents.remove'),
        details: [x.Arr ? t('admin.torrents.removeArr', { arr }) : t('admin.torrents.removeLoose')],
      });
      if (!ok) return;
    }
    setBusy(x.Hash);
    try {
      const answer = await adminApi.torrentAction(jellyfin, x.Hash, a === 'stop' ? 'Stop' : a === 'delete' ? 'Delete' : 'Start');
      setView(answer);
      notice.show(a === 'stop' ? t('admin.torrents.paused') : a === 'delete' ? t(`admin.torrents.removed.${answer.Outcome === 'replaced' ? 'replaced' : 'removed'}`, { arr }) : t('admin.torrents.resumed'));
    } catch (err) {
      const gone = typeof err === 'object' && err !== null && (err as { status?: number }).status === 404;
      notice.show(gone ? t('admin.torrents.gone') : t('admin.torrents.failed', { arr }), 'error');
      load.reload();
    } finally {
      setBusy(null);
    }
  };

  if (!view) return <AdminPage title={title}>{load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />}</AdminPage>;
  return (
    <AdminPage title={title} subtitle={t('admin.torrents.intro')}>
      <View style={{ gap: space.lg }}>
        {!view.Configured ? (
          <Empty>{t('admin.torrents.notConfigured')}</Empty>
        ) : !view.Reachable ? (
          <Empty>{t('admin.torrents.unreachable')}</Empty>
        ) : items.length === 0 ? (
          <Empty>{t('admin.torrents.empty')}</Empty>
        ) : (
          <View role="list" aria-label={title}
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, overflow: 'hidden' }}>
            {items.map((x, i) => (
              <View key={x.Hash} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                <TorrentLine torrent={x} busy={busy === x.Hash} onAction={(a) => void act(x, a)} />
              </View>
            ))}
          </View>
        )}
        {confirm.element}
        {notice.element}
      </View>
    </AdminPage>
  );
}
