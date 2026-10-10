// "Signaler un problème": about a title (its page, Web/catalog.js buildReportSection) or
// general (the account menu, Web/header.js openReportDialog): a kind, a message, sent to
// the administrators, then a thank-you. Where a brick writes « Donner mon avis » in the app (16/12/2026, bricks/types.ts
// FeedbackSource), its dialog instead, on a problem.

import { useState } from 'react';
import { View } from 'react-native';
import { t, type Key } from '@/i18n';
import { jellycrowd } from '@/lib/jellycrowd';
import { GENERAL_REPORT_TYPES, MAX_REPORT_LENGTH, reportPayload, reportsApi, TITLE_REPORT_TYPES, type ReportType } from '@/lib/jellycrowd/reports';
import type { CatalogMediaType } from '@/lib/jellycrowd/types';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { feedbackFor } from '@/bricks/installed';
import { Body, Button } from '../../kit';
import { space } from '../../theme';
import { Chips } from '../Controls';
import { Label, Message, TextField } from './Fields';
import { Modal } from './Modal';

interface ReportProps {
  /** The title concerned (and the library item whose page it is filed from); absent: a general report. */
  about?: { mediaType: CatalogMediaType; tmdbId: number; title: string; itemId?: string } | null;
  /** The title's name, even when the catalogue does not know it. */
  name?: string;
  onClose(): void;
}

export function ReportDialog(p: ReportProps) {
  const { access } = useCatalogAccess();
  const feedback = feedbackFor(access);
  if (feedback) return <feedback.Dialog kind="bug" about={p.about?.title ?? p.name} onClose={p.onClose} />;
  return <KeptReport {...p} />;
}

/** The report the server keeps itself (Administration, Modération). */
function KeptReport({ about, onClose }: ReportProps) {
  const types = about ? TITLE_REPORT_TYPES : GENERAL_REPORT_TYPES;
  const [type, setType] = useState<ReportType>(types[0]!);
  const [message, setMessage] = useState('');
  const [phase, setPhase] = useState<'form' | 'sending' | 'sent'>('form');
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    if (!message.trim()) {
      setError(t('member.report.required'));
      return;
    }
    setPhase('sending');
    setError(null);
    try {
      await reportsApi.send(jellycrowd, reportPayload({ message, type, title: about ?? null }));
      setPhase('sent');
    } catch {
      setPhase('form');
      setError(t('member.report.failed'));
    }
  };

  const title = about ? t('member.report.titleAbout', { title: about.title }) : t('member.report.title');
  return (
    <Modal title={title} onClose={onClose} closeLabel={t('member.common.close')}>
      {phase === 'sent' ? (
        <>
          <Message text={t('member.report.thanks')} />
          <View style={{ alignItems: 'flex-end' }}><Button title={t('member.common.close')} onPress={onClose} /></View>
        </>
      ) : (
        <>
          <Body dim>{t('member.report.intro')}</Body>
          <View style={{ gap: space.sm }}>
            <Label>{t('member.report.type')}</Label>
            <Chips<ReportType> label={t('member.report.type')} value={type} onChange={setType}
              options={types.map((v) => ({ value: v, label: t(`member.report.types.${v}` as Key) }))} />
          </View>
          <TextField label={t('member.report.message')} value={message} onChange={(v) => { setMessage(v); if (v.trim()) setError(null); }}
            placeholder={t('member.report.placeholder')} multiline maxLength={MAX_REPORT_LENGTH} invalid={error === t('member.report.required') ? error : null} />
          {error && error !== t('member.report.required') ? <Message text={error} tone="error" /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'flex-end' }}>
            <Button kind="secondary" title={t('member.common.cancel')} onPress={onClose} />
            <Button icon="send" title={t('member.report.send')} busy={phase === 'sending'} onPress={() => void send()} />
          </View>
        </>
      )}
    </Modal>
  );
}
