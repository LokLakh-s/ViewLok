// The dashboard's blocks, also used by the Appareils and Activité pages: a framed block with its heading, a member's
// or the server's activity line, and a session as jellyfin-web's DeviceCard shows it (what plays, how, its controls).

import { useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { jellyfin } from '@/lib/jellyfin';
import { serverApi } from '@/lib/jellyfin/server/api';
import { dateTime, displayPlayMethod, nowPlaying, relativeTime, sessionPercent, streamLine } from '@/lib/jellyfin/server/dashboard';
import type { ActivityEntry, Session } from '@/lib/jellyfin/server/types';
import { posterImage, posterShape, shapeBox } from '@/lib/jellyfin/urls';
import { formatClock } from '@/lib/format';
import { Modal } from '../../jellycrowd/member/Modal';
import { ItemImage } from '../../ItemImage';
import { LinkBox } from '../../LinkBox';
import type { Href } from 'expo-router';
import { colors, font, radius, space, themed } from '../../theme';
import { Badge, SmallButton } from '../controls';
import { Input } from '../settings/inputs';
import { Avatar } from '../accounts/Avatar';

/** A framed block with its heading, and "Tout voir" to its page. */
export function Widget({ title, href, children, actions }: { title: string; href?: Href; children: ReactNode; actions?: ReactNode }) {
  return (
    <View role="region" aria-label={title}
      style={{ backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: space.lg, gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Text accessibilityRole="header" style={{ flex: 1, color: colors.text, fontSize: font.body + 2, fontWeight: '700' }}>{title}</Text>
        {actions}
        {href ? (
          <LinkBox href={href} label={`${t('server.dashboard.seeAll')} : ${title}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Text style={{ color: colors.accent, fontSize: font.small + 1, fontWeight: '600' }}>{t('server.dashboard.seeAll')}</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.accent} />
          </LinkBox>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const SEVERITY_ICON: Record<string, { name: 'alert-circle' | 'warning' | 'information-circle'; color: string }> = themed(() => ({
  Error: { name: 'alert-circle', color: colors.danger },
  Critical: { name: 'alert-circle', color: colors.danger },
  Warning: { name: 'warning', color: colors.gold },
}));

/** One entry of the activity log: who (or the server's mark), what, when; its detail under it. */
export function ActivityRow({ entry, now, detailed = false }: { entry: ActivityEntry; now: number; detailed?: boolean }) {
  const member = entry.UserId && !/^0+$/.test(entry.UserId.replace(/-/g, '')) ? entry.UserId : null;
  const icon = SEVERITY_ICON[entry.Severity ?? ''] ?? { name: 'information-circle' as const, color: colors.textDim };
  return (
    <View role="listitem" style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
      {member ? <Avatar account={{ Id: member, Name: entry.Name ?? '?', PrimaryImageTag: entry.UserPrimaryImageTag }} size={32} />
        : <View style={{ width: 32, alignItems: 'center', paddingTop: 4 }}><Ionicons name={icon.name} size={20} color={icon.color} /></View>}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: font.small + 1, lineHeight: 19 }}>{entry.Name}</Text>
        {(detailed ? entry.Overview || entry.ShortOverview : entry.ShortOverview) ? (
          <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{detailed ? entry.Overview || entry.ShortOverview : entry.ShortOverview}</Text>
        ) : null}
        <Text style={{ color: colors.textDim, fontSize: font.small - 1 }} {...({ title: dateTime(entry.Date) } as object)}>
          {detailed ? `${dateTime(entry.Date)} · ${relativeTime(entry.Date, now)}` : relativeTime(entry.Date, now)}
        </Text>
      </View>
    </View>
  );
}

const METHOD_TEXT: Record<string, Key> = {
  Remux: 'server.sessions.method.remux',
  DirectStream: 'server.sessions.method.directStream',
  DirectPlay: 'server.sessions.method.directPlay',
  Transcode: 'server.sessions.method.transcode',
};

/** "Lecture directe", "Transcodage"… and what it means, with a transcode's stream and reasons. */
function PlaybackInfo({ session, onClose }: { session: Session; onClose(): void }) {
  const method = displayPlayMethod(session);
  if (!method) return null;
  const reasons = session.TranscodingInfo?.TranscodeReasons ?? [];
  const known = (r: string) => (t(`server.reasons.${r}` as Key) === `server.reasons.${r}` ? r : t(`server.reasons.${r}` as Key));
  return (
    <Modal title={t(METHOD_TEXT[method]!)} onClose={onClose} closeLabel={t('admin.common.close')}>
      <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{t(`server.sessions.help.${method}` as Key)}</Text>
      {method === 'Transcode' ? (
        <View style={{ gap: space.sm }}>
          {streamLine(session) ? <Text style={{ color: colors.text, fontFamily: 'monospace', fontSize: font.small + 1 }}>{streamLine(session)}</Text> : null}
          {session.TranscodingInfo?.Framerate ? <Text style={{ color: colors.textDim }}>{t('server.sessions.framerate', { fps: session.TranscodingInfo.Framerate })}</Text> : null}
          {session.TranscodingInfo?.HardwareAccelerationType && session.TranscodingInfo.HardwareAccelerationType !== 'none' ? (
            <Text style={{ color: colors.textDim }}>{t('server.sessions.hardware', { type: session.TranscodingInfo.HardwareAccelerationType })}</Text>
          ) : null}
          {reasons.length ? (
            <View style={{ gap: 2 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{t('server.sessions.reasons')}</Text>
              {reasons.map((r) => <Text key={r} style={{ color: colors.textDim, lineHeight: 20 }}>{`• ${known(r)}`}</Text>)}
            </View>
          ) : null}
        </View>
      ) : null}
    </Modal>
  );
}

function MessageDialog({ session, onClose }: { session: Session; onClose(): void }) {
  const [text, setText] = useState('');
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const send = async () => {
    setState({ busy: true, error: null });
    try {
      await serverApi.sendMessage(jellyfin, session.Id, text.trim());
      onClose();
    } catch (e) {
      setState({ busy: false, error: adminErrorMessage(e, true) });
    }
  };
  return (
    <Modal title={t('server.sessions.messageTitle', { device: session.DeviceName ?? '' })} onClose={onClose} closeLabel={t('admin.common.close')}>
      <Input label={t('server.sessions.messageText')} value={text} onChangeText={setText} autoFocus />
      {state.error ? <Text role="alert" style={{ color: colors.danger }}>{state.error}</Text> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
        <SmallButton title={t('admin.common.cancel')} onPress={onClose} />
        <SmallButton title={t('server.sessions.send')} kind="primary" icon="send" busy={state.busy} disabled={!text.trim()} onPress={() => void send()} />
      </View>
    </Modal>
  );
}

/** A session: the app and device, the member, what plays and where it is, how, and its controls. */
export function SessionCard({ session, now, onChanged }: { session: Session; now: number; onChanged(): void }) {
  const [dialog, setDialog] = useState<'info' | 'message' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const item = session.NowPlayingItem;
  const method = displayPlayMethod(session);
  const percent = sessionPercent(session);
  const playing = item ? nowPlaying(item) : null;
  const poster = item ? posterImage(item) : null;
  const canMessage = (session.SupportedCommands ?? []).includes('DisplayMessage');
  const command = async (c: 'PlayPause' | 'Stop') => {
    setError(null);
    try {
      await serverApi.playing(jellyfin, session.Id, c);
      onChanged();
    } catch (e) {
      setError(adminErrorMessage(e, true));
    }
  };
  const device = [session.DeviceName, [session.Client, session.ApplicationVersion].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  return (
    <View role="group" aria-label={device}
      style={{ flexDirection: 'row', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg }}>
      {poster && item ? <ItemImage image={poster} {...shapeBox(posterShape(item, poster), 56)} title={item.Name ?? ''} /> : (
        <View style={{ width: 56, height: 84, borderRadius: radius.sm, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="phone-portrait-outline" size={24} color={colors.textDim} />
        </View>
      )}
      <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '700' }}>{device}</Text>
        <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small }}>
          {[session.UserName, session.RemoteEndPoint].filter(Boolean).join(' · ')}
        </Text>
        {playing ? (
          <>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small + 1 }}>{playing.top}</Text>
            {playing.bottom ? <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small }}>{playing.bottom}</Text> : null}
            {percent !== null ? (
              <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
                <View style={{ width: `${Math.max(2, percent)}%`, height: 4, backgroundColor: colors.accent }} />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' }}>
              {session.PlayState?.PositionTicks !== undefined && session.PlayState?.PositionTicks !== null && item?.RunTimeTicks ? (
                <Text style={{ color: colors.textDim, fontSize: font.small, fontVariant: ['tabular-nums'] }}>
                  {`${formatClock(session.PlayState.PositionTicks)} / ${formatClock(item.RunTimeTicks)}`}
                </Text>
              ) : null}
              {session.PlayState?.IsPaused ? <Badge text={t('server.sessions.paused')} /> : null}
              {method ? <Badge text={t(METHOD_TEXT[method]!)} tone={method === 'Transcode' ? 'gold' : 'accent'} /> : null}
            </View>
          </>
        ) : (
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('server.sessions.lastSeen', { when: relativeTime(session.LastActivityDate, now) })}</Text>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: 2 }}>
          {item && session.SupportsRemoteControl ? (
            <>
              <SmallButton title="" icon={session.PlayState?.IsPaused ? 'play' : 'pause'} label={t(session.PlayState?.IsPaused ? 'server.sessions.resume' : 'server.sessions.pause', { device })}
                onPress={() => void command('PlayPause')} />
              <SmallButton title="" icon="stop" label={t('server.sessions.stop', { device })} onPress={() => void command('Stop')} />
            </>
          ) : null}
          {method ? <SmallButton title="" icon="information-circle-outline" label={t('server.sessions.info', { device })} onPress={() => setDialog('info')} /> : null}
          {canMessage ? <SmallButton title="" icon="chatbox-ellipses-outline" label={t('server.sessions.message', { device })} onPress={() => setDialog('message')} /> : null}
        </View>
        {error ? <Text role="alert" style={{ color: colors.danger, fontSize: font.small }}>{error}</Text> : null}
      </View>
      {dialog === 'info' && <PlaybackInfo session={session} onClose={() => setDialog(null)} />}
      {dialog === 'message' && <MessageDialog session={session} onClose={() => setDialog(null)} />}
    </View>
  );
}
