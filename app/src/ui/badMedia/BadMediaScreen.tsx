// Réglages › Médias signalés (12/11/2026, lib/badMedia.ts): the bad media the member reported, and theirs another
// reported; each undone from its card. Shown only while ViewLok's server offers « Mauvais média » (Settings/Visibility).

import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@/i18n';
import { badMediaApi, type BadMediaReport } from '@/lib/badMedia';
import { Body, ErrorBox, Loading } from '../kit';
import { PrefsPage } from '../prefs/PrefsPage';
import { Toast, type ToastMessage } from '../Toast';
import { BadMediaList } from './BadMediaList';

export function BadMediaScreen() {
  const [reports, setReports] = useState<BadMediaReport[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const id = useRef(0);
  const load = useCallback((signal?: AbortSignal) => {
    setFailed(false);
    badMediaApi.mine(signal).then((r) => setReports(r.Reports), () => {
      if (!signal?.aborted) setFailed(true);
    });
  }, []);
  useEffect(() => {
    const ctl = new AbortController();
    load(ctl.signal);
    return () => ctl.abort();
  }, [load]);
  const notify = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => setToast({ text, tone, id: ++id.current }), []);
  const dismiss = useCallback(() => setToast(null), []);

  return (
    <>
      <PrefsPage title={t('badMedia.screen.title')} subtitle={t('badMedia.screen.intro')}>
        {failed ? <ErrorBox message={t('badMedia.screen.loadFailed')} onRetry={() => load()} />
          : reports === null ? <Loading />
          : reports.length === 0 ? <Body dim>{t('badMedia.screen.empty')}</Body>
          : <BadMediaList reports={reports} notify={notify} onChanged={(r) => setReports((list) => (list ?? []).map((x) => (x.Id === r.Id ? r : x)))} />}
      </PrefsPage>
      <Toast message={toast} onDismiss={dismiss} dismissLabel={t('nav.update.dismiss')} />
    </>
  );
}
