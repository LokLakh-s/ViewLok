// « Mauvais média » (12/11/2026): from a movie's or an episode's menu, or the player's. ViewLok's server says first
// whether the file is one it downloaded (and a pack's other episodes); then a reason, a word, and the pack's other
// episodes if the whole torrent is wrong. Sent: the file is gone, its torrent banned, another looked for
// (lib/badMedia.ts); the caller is told, to leave the page or the player.

import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { t } from '@/i18n';
import {
  BAD_MEDIA_REASONS, MAX_BAD_MEDIA_NOTE, badMediaApi, badMediaRefusal, episodeCode, reasonKey,
  type BadMediaCheck, type BadMediaReason,
} from '@/lib/badMedia';
import { Body, Button, Loading } from '../kit';
import { space } from '../theme';
import { Chips } from '../jellycrowd/Controls';
import { Label, Message, TextField, Toggle } from '../jellycrowd/member/Fields';
import { Modal } from '../jellycrowd/member/Modal';

/** A few episodes named, the rest counted: « S1E3, S1E4, S1E5… ». */
function listOf(codes: string[]): string {
  return codes.length > 4 ? `${codes.slice(0, 4).join(', ')}…` : codes.join(', ');
}

export function BadMediaDialog({ itemId, title, onClose, onDone }: {
  itemId: string;
  /** « Dune », « Dark · S1E2 ». */
  title: string;
  onClose(): void;
  /** Reported: what to say (the page and the player then leave the media, now gone). */
  onDone(text: string): void;
}) {
  const [check, setCheck] = useState<BadMediaCheck | 'failed' | null>(null);
  const [reason, setReason] = useState<BadMediaReason>(BAD_MEDIA_REASONS[0]);
  const [note, setNote] = useState('');
  const [withOthers, setWithOthers] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    badMediaApi.check(itemId, ctl.signal).then(setCheck, (e: unknown) => {
      if (!ctl.signal.aborted) setCheck('failed');
      return e;
    });
    return () => ctl.abort();
  }, [itemId]);

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await badMediaApi.report(itemId, reason, note, withOthers);
      onDone(t('badMedia.dialog.sent'));
    } catch (e) {
      const why = badMediaRefusal(e);
      setError(t(why === 'already' ? 'badMedia.dialog.already' : why === 'no_torrent' ? 'badMedia.dialog.noTorrent'
        : why === 'not_downloaded' ? 'badMedia.dialog.notDownloaded' : why === 'unavailable' ? 'badMedia.dialog.unavailable' : 'badMedia.dialog.failed'));
    } finally {
      setSending(false);
    }
  };

  const closeOnly = (text: string, tone: 'warn' | 'error') => (
    <>
      <Message text={text} tone={tone} />
      <View style={{ alignItems: 'flex-end' }}><Button title={t('member.common.close')} onPress={onClose} /></View>
    </>
  );
  const others = check && check !== 'failed' ? (check.Others ?? []).map(episodeCode).filter(Boolean) : [];

  return (
    <Modal title={t('badMedia.dialog.title', { title })} onClose={onClose} closeLabel={t('member.common.close')}>
      {check === null ? <Loading label={t('badMedia.dialog.checking')} />
        : check === 'failed' ? closeOnly(t('badMedia.dialog.unavailable'), 'error')
        : !check.Reportable ? closeOnly(t(check.Why === 'no_torrent' ? 'badMedia.dialog.noTorrent' : 'badMedia.dialog.notDownloaded'), 'warn')
        : (
          <>
            <Body dim>{t('badMedia.dialog.intro')}</Body>
            <View style={{ gap: space.sm }}>
              <Label>{t('badMedia.dialog.reason')}</Label>
              <Chips<BadMediaReason> label={t('badMedia.dialog.reason')} value={reason} onChange={setReason}
                options={BAD_MEDIA_REASONS.map((v) => ({ value: v, label: t(reasonKey(v)) }))} />
            </View>
            <TextField label={t('badMedia.dialog.note')} value={note} onChange={setNote} placeholder={t('badMedia.dialog.notePlaceholder')}
              multiline maxLength={MAX_BAD_MEDIA_NOTE} />
            {others.length ? (
              <Toggle label={t('badMedia.dialog.others', { count: others.length, list: listOf(others) })} hint={t('badMedia.dialog.othersHint')}
                value={withOthers} onChange={setWithOthers} />
            ) : null}
            {error ? <Message text={error} tone="error" /> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'flex-end' }}>
              <Button kind="secondary" title={t('member.common.cancel')} onPress={onClose} />
              <Button icon="trash-outline" title={t('badMedia.dialog.send')} busy={sending} disabled={sending} onPress={() => void send()} />
            </View>
          </>
        )}
    </Modal>
  );
}
