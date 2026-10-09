// The intros' videos, under their switches (Administration › Réglages › Apparence, "Intros avant le contenu"; asked
// 29/12/2026): « Envoyer une vidéo » with its progress, then each video with its length and size, an inline preview,
// on or off, up or down, removed after a question. Each change is the server's at once (no "Enregistrer"): the list
// shown is the one it answered. A file is checked before it is sent (lib/jellycrowd/admin/intros.ts): its type, its
// size, and that this browser plays it; a refusal says what to do.

import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { t } from '@/i18n';
import { forgetLocalIntros } from '@/lib/intros';
import { formatBytes } from '@/lib/jellycrowd/admin/quotas';
import {
  INTRO_ACCEPT, introFileProblem, introLength, introRefusal, introsAdminApi, IntroUploadError, readIntroFile, uploadIntro, type IntroAdminDto, type IntrosAdminView,
} from '@/lib/jellycrowd/admin/intros';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { Loading } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Actions, Badge, Meta, SmallButton } from '../controls';
import { IntroPreview } from './IntroPreview';
import { pickFile } from './inputs';

const COMMAND = 'ffmpeg -i video.mkv -c:v libx264 -c:a aac -movflags +faststart intro.mp4';

type Note = { tone: 'ok' | 'error'; text: string };

export function IntrosCard() {
  const load = useAsync((signal) => introsAdminApi.list(jellyfin, signal), []);
  const [view, setView] = useState<IntrosAdminView | null>(null);
  const [sending, setSending] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const confirm = useConfirm();
  const shown = view ?? load.data ?? null;

  const changed = (next: IntrosAdminView) => {
    setView(next);
    // This device plays the new list at once.
    forgetLocalIntros();
  };
  const problemText = (why: NonNullable<ReturnType<typeof introFileProblem>> | 'unplayable', v: IntrosAdminView) => t(`settings.introVideos.errors.${why}`, {
    size: formatBytes(v.MaxBytes), max: v.MaxCount, command: COMMAND,
  });

  const send = async () => {
    if (!shown) return;
    const file = await pickFile(INTRO_ACCEPT);
    if (!file) return;
    setNote(null);
    const problem = introFileProblem(file, shown);
    if (problem) return setNote({ tone: 'error', text: problemText(problem, shown) });
    const read = await readIntroFile(file);
    if (!read) return setNote({ tone: 'error', text: problemText('unplayable', shown) });
    setSending(0);
    try {
      changed(await uploadIntro(file, read.durationSeconds, (share) => setSending(share)));
      setNote({ tone: 'ok', text: t('settings.introVideos.sent', { name: file.name }) });
    } catch (err) {
      const why = err instanceof IntroUploadError ? introRefusal(err.status) : null;
      setNote({ tone: 'error', text: why ? problemText(why, shown) : t('settings.introVideos.failed') });
    } finally {
      setSending(null);
    }
  };

  const act = async (x: IntroAdminDto, what: 'toggle' | 'up' | 'down' | 'remove') => {
    if (what === 'remove' && !(await confirm.ask({
      title: t('settings.introVideos.removeTitle'), message: t('settings.introVideos.removeMessage', { name: x.Name }),
      confirmLabel: t('settings.introVideos.remove'), danger: true,
    }))) return;
    setBusy(`${x.Id}:${what}`);
    setNote(null);
    try {
      const next = what === 'remove' ? await introsAdminApi.remove(jellyfin, x.Id)
        : await introsAdminApi.update(jellyfin, x.Id, what === 'toggle' ? { Enabled: !x.Enabled } : { Move: what });
      changed(next);
      if (what === 'remove') {
        if (preview === x.Id) setPreview(null);
        setNote({ tone: 'ok', text: t('settings.introVideos.removed', { name: x.Name }) });
      }
    } catch {
      setNote({ tone: 'error', text: t('settings.introVideos.failed') });
    } finally {
      setBusy(null);
    }
  };

  if (!shown) {
    return load.error
      ? <Text role="alert" style={{ color: colors.danger, fontSize: font.small + 1 }}>{t('settings.introVideos.loadFailed')}</Text>
      : <Loading />;
  }
  const web = Platform.OS === 'web';
  return (
    <View role="group" aria-label={t('settings.introVideos.title', { count: shown.Intros.length, max: shown.MaxCount })} style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>
          {t('settings.introVideos.title', { count: shown.Intros.length, max: shown.MaxCount })}
        </Text>
        {web ? (
          <SmallButton title={sending === null ? t('settings.introVideos.send') : t('settings.introVideos.sending', { percent: Math.round(sending * 100) })}
            kind="primary" icon="cloud-upload-outline" busy={sending !== null} disabled={!shown.Editable || shown.Intros.length >= shown.MaxCount}
            onPress={() => void send()} />
        ) : null}
      </View>
      <Meta>{web ? t('settings.introVideos.rules', { size: formatBytes(shown.MaxBytes) }) : t('settings.introVideos.onComputer')}</Meta>
      {!shown.Editable ? <Text role="alert" style={{ color: colors.gold, fontSize: font.small + 1, lineHeight: 20 }}>{problemText('notEditable', shown)}</Text> : null}
      {note ? (
        <Text role={note.tone === 'error' ? 'alert' : 'status'} style={{ color: note.tone === 'error' ? colors.danger : colors.text, fontSize: font.small + 1, lineHeight: 20 }}>
          {note.text}
        </Text>
      ) : null}
      {shown.Intros.length === 0 ? <Meta>{t('settings.introVideos.none')}</Meta> : null}
      <View role="list" style={{ gap: space.sm }}>
        {shown.Intros.map((x, i) => (
          <View role="listitem" key={x.Id} aria-label={x.Name}
            style={{ gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.body, fontWeight: '600', flexShrink: 1 }}>{x.Name}</Text>
              <Badge tone={x.Enabled ? 'gold' : 'neutral'} text={x.Enabled ? t('settings.introVideos.on') : t('settings.introVideos.off')} />
            </View>
            <Meta>{`${introLength(x.DurationSeconds) ?? t('settings.introVideos.lengthUnknown')} · ${formatBytes(x.Size)}`}</Meta>
            {web && preview === x.Id ? <IntroPreview id={x.Id} name={x.Name} /> : null}
            <Actions>
              {web ? (
                <SmallButton title={preview === x.Id ? t('settings.introVideos.closePreview') : t('settings.introVideos.preview')} icon="play-outline"
                  onPress={() => setPreview(preview === x.Id ? null : x.Id)} />
              ) : null}
              <SmallButton title={x.Enabled ? t('settings.introVideos.turnOff') : t('settings.introVideos.turnOn')} busy={busy === `${x.Id}:toggle`}
                label={`${x.Enabled ? t('settings.introVideos.turnOff') : t('settings.introVideos.turnOn')} : ${x.Name}`} onPress={() => void act(x, 'toggle')} />
              <SmallButton title="↑" label={t('settings.introVideos.up', { name: x.Name })} disabled={i === 0} busy={busy === `${x.Id}:up`} onPress={() => void act(x, 'up')} />
              <SmallButton title="↓" label={t('settings.introVideos.down', { name: x.Name })} disabled={i === shown.Intros.length - 1} busy={busy === `${x.Id}:down`}
                onPress={() => void act(x, 'down')} />
              <SmallButton title={t('settings.introVideos.remove')} kind="danger" icon="trash-outline" busy={busy === `${x.Id}:remove`}
                label={`${t('settings.introVideos.remove')} : ${x.Name}`} onPress={() => void act(x, 'remove')} />
            </Actions>
          </View>
        ))}
      </View>
      {confirm.element}
    </View>
  );
}
