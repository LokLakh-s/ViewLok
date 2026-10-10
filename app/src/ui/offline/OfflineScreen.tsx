// « Téléchargements » (the Android app, 21/10/2026, lib/offline/): the films and episodes kept on the phone, to watch
// without the network - each with its state (how far, waiting for Wi-Fi, failed), its size and the days it has left,
// « Regarder », « Retirer » (or « Arrêter » while it comes, « Réessayer » after a failure); the room on the phone,
// « Seulement en Wi-Fi », « Tout retirer ». Opens without the network too: everything here is on the phone.

import { useMemo, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { formatBytes } from '@/lib/jellycrowd/quota';
import { daysLeft } from '@/lib/offline/model';
import { offline, useOfflineCopies, type OfflineView } from '@/lib/offline/store';
import { playerHref } from '@/lib/routes';
import { CheckField } from '../admin/settings/inputs';
import { Confirm } from '../jellycrowd/member/Confirm';
import { Body, Button } from '../kit';
import { useGutter } from '../layout';
import { ScreenHeader } from '../nav/ScreenHeader';
import { colors, font, pill, radius, READABLE, space } from '../theme';
import { offlineStateText } from './OfflineAction';

/** "S1 · É3 · En perspective", or a film's name. */
function copyTitle(c: OfflineView): string {
  const i = c.item;
  if (i.Type !== 'Episode') return i.Name ?? '';
  const number = i.ParentIndexNumber != null && i.IndexNumber != null ? `S${i.ParentIndexNumber} · É${i.IndexNumber} · ` : '';
  return `${number}${i.Name ?? ''}`;
}

function CopyRow({ copy, onAsk }: { copy: OfflineView; onAsk(c: OfflineView, what: 'remove' | 'cancel'): void }) {
  const router = useRouter();
  const title = copyTitle(copy);
  const picture = copy.image ? offline.uri(copy.image) : null;
  const left = daysLeft(copy, Date.now());
  const running = copy.state === 'queued' || copy.state === 'downloading' || copy.state === 'waiting';
  const facts = [
    copy.state === 'done' ? null : offlineStateText(copy),
    copy.size ? formatBytes(copy.size) : null,
    left === null ? null : left === 0 ? t('offline.lastDay') : t('offline.daysLeft', { count: left }),
    copy.origin === 'ahead' ? t('offline.aheadBadge') : null,
  ].filter(Boolean).join(' · ');
  const resume = copy.position && !copy.position.played ? copy.position.ticks : copy.item.UserData?.PlaybackPositionTicks ?? 0;
  return (
    <View role="listitem" aria-label={title}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.surface,
        borderWidth: 1, borderColor: colors.border }}>
      <View style={{ width: 96, height: 54, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
        {picture ? <Image source={{ uri: picture }} style={{ width: 96, height: 54 }} resizeMode="cover" accessibilityIgnoresInvertColors />
          : <Ionicons name="film-outline" size={22} color={colors.textDim} />}
      </View>
      <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
        <Text numberOfLines={2} style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{title}</Text>
        <Text style={{ color: copy.state === 'failed' ? colors.danger : colors.textDim, fontSize: font.small }}>{facts}</Text>
        {running && copy.progress !== null ? (
          <View style={{ height: 4, borderRadius: pill(4), backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
            <View style={{ width: `${Math.round(copy.progress * 100)}%`, height: '100%', backgroundColor: colors.accent }} />
          </View>
        ) : null}
      </View>
      <View style={{ gap: space.xs }}>
        {copy.state === 'done' ? (
          <Button icon="play" title={t('offline.play')} label={t('offline.playOf', { title })} onPress={() => router.push(playerHref(copy.itemId, resume))} />
        ) : null}
        {copy.state === 'failed' ? (
          <Button kind="secondary" icon="refresh" title={t('offline.retry')} label={t('offline.retryOf', { title })}
            onPress={() => void offline.download(copy.item, copy.origin)} />
        ) : null}
        <Button kind="secondary" title={t(running ? 'offline.cancel' : 'offline.remove')} label={t('offline.removeOf', { title })}
          onPress={() => onAsk(copy, running ? 'cancel' : 'remove')} />
      </View>
    </View>
  );
}

export function OfflineScreen() {
  const gutter = useGutter();
  const copies = useOfflineCopies();
  const [wifiOnly, setWifiOnly] = useState(offline.wifiOnly);
  const [asking, setAsking] = useState<{ copy: OfflineView | null; what: 'remove' | 'cancel' | 'all' } | null>(null);
  const movies = copies.filter((c) => c.item.Type !== 'Episode');
  // Episodes by series, the series in the order of their newest copy, the episodes in the series' order.
  const series = useMemo(() => {
    const groups = new Map<string, OfflineView[]>();
    for (const c of copies.filter((x) => x.item.Type === 'Episode')) {
      const key = c.item.SeriesName ?? '';
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    return [...groups.entries()].map(([name, list]) => ({
      name, list: list.sort((a, b) => (a.item.ParentIndexNumber ?? 0) - (b.item.ParentIndexNumber ?? 0) || (a.item.IndexNumber ?? 0) - (b.item.IndexNumber ?? 0)),
    }));
  }, [copies]);
  const used = copies.reduce((sum, c) => sum + (c.state === 'done' ? c.size ?? 0 : 0), 0);
  const ask = (copy: OfflineView, what: 'remove' | 'cancel') => setAsking({ copy, what });
  const name = asking?.copy ? copyTitle(asking.copy) : '';

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.xl }}>
      <ScreenHeader title={t('offline.title')} />
      <View style={{ gap: space.md, maxWidth: READABLE }}>
        <Body dim>{t('offline.intro')}</Body>
        {offline.available ? (
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('offline.space', { used: formatBytes(used), free: formatBytes(offline.freeBytes()) })}</Text>
        ) : null}
        <CheckField label={t('offline.wifiOnly')} hint={t('offline.wifiOnlyHint')} checked={wifiOnly}
          onChange={(on) => { offline.wifiOnly = on; setWifiOnly(on); }} />
      </View>
      {copies.length === 0 ? <Body dim>{t('offline.empty')}</Body> : null}
      {movies.length ? (
        <View style={{ gap: space.sm, maxWidth: READABLE }}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title - 4, fontWeight: '800' }}>{t('offline.movies')}</Text>
          <View role="list" aria-label={t('offline.movies')} style={{ gap: space.sm }}>
            {movies.map((c) => <CopyRow key={c.itemId} copy={c} onAsk={ask} />)}
          </View>
        </View>
      ) : null}
      {series.map((s) => (
        <View key={s.name} style={{ gap: space.sm, maxWidth: READABLE }}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title - 4, fontWeight: '800' }}>{s.name || t('offline.episodes')}</Text>
          <View role="list" aria-label={s.name || t('offline.episodes')} style={{ gap: space.sm }}>
            {s.list.map((c) => <CopyRow key={c.itemId} copy={c} onAsk={ask} />)}
          </View>
        </View>
      ))}
      {copies.length ? (
        <View style={{ alignItems: 'flex-start' }}>
          <Button kind="secondary" icon="trash-outline" title={t('offline.removeAll')} onPress={() => setAsking({ copy: null, what: 'all' })} />
        </View>
      ) : null}
      {asking ? (
        <Confirm
          title={t(asking.what === 'all' ? 'offline.removeAllTitle' : asking.what === 'cancel' ? 'offline.cancelTitle' : 'offline.removeTitle')}
          text={asking.what === 'all' ? t('offline.removeAllText') : t(asking.what === 'cancel' ? 'offline.cancelText' : 'offline.removeText', { title: name })}
          confirm={t(asking.what === 'all' ? 'offline.removeAll' : asking.what === 'cancel' ? 'offline.cancel' : 'offline.remove')}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            const { copy, what } = asking;
            setAsking(null);
            void (what === 'all' || !copy ? offline.removeAll() : offline.remove(copy.itemId));
          }} />
      ) : null}
    </ScrollView>
  );
}
