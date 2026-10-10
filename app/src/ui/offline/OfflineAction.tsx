// The Android app's « Télécharger » (lib/offline/, 21/10/2026): on a film or an episode, the copy kept on the phone -
// its state under the button (in the queue, how far, waiting for Wi-Fi, on the phone, failed), a press to start it,
// stop it or remove it; a season at once; "the next 3 episodes" of a series. Only for an account allowed to download
// (the rules of « Télécharger »), and only in the Android app.

import { useState } from 'react';
import { t, type Key } from '@/i18n';
import { downloadable } from '@/lib/downloads';
import { jellyfin } from '@/lib/jellyfin';
import { api } from '@/lib/jellyfin/api';
import type { BaseItem } from '@/lib/jellyfin/types';
import { offline, useOfflineCopies, useOfflineCopy, type OfflineError, type OfflineView } from '@/lib/offline/store';
import { useCanDownload } from '@/lib/useMyPolicy';
import type { IconName } from '../kit';
import { Confirm } from '../jellycrowd/member/Confirm';
import { colors } from '../theme';
import { ActionIcon } from '../title/Actions';

/** The Android app, an account allowed to download. */
export function useOfflineAllowed(): boolean {
  const right = useCanDownload();
  return offline.available && right;
}

export const offlineErrorText = (error: OfflineError | string) => t(`offline.errors.${error}` as Key);

/** A copy's state in words: "45 %", "En attente du Wi-Fi", "Sur le téléphone"… */
export function offlineStateText(copy: Pick<OfflineView, 'state' | 'progress' | 'origin'>): string {
  switch (copy.state) {
    case 'downloading':
      return copy.progress === null ? t('offline.states.downloadingPlain') : t('offline.states.downloading', { percent: Math.floor(copy.progress * 100) });
    case 'waiting':
      return t(offline.wifiOnly || copy.origin === 'ahead' ? 'offline.states.waitingWifi' : 'offline.states.waiting');
    default:
      return t(`offline.states.${copy.state}` as Key);
  }
}

const ICONS: Record<OfflineView['state'], IconName> = {
  queued: 'hourglass-outline', downloading: 'cloud-download-outline', waiting: 'time-outline', done: 'phone-portrait', failed: 'alert-circle-outline',
};

/** Starts a copy; tells how it went. */
export async function startOffline(item: BaseItem, title: string, notify: (text: string, tone?: 'error') => void): Promise<void> {
  const error = await offline.download(item);
  if (error) notify(offlineErrorText(error), 'error');
  else notify(t(offline.wifiOnly ? 'offline.startedWifi' : 'offline.started', { title }));
}

/** The title page's button for a film or an episode. */
export function OfflineAction({ item, title, notify }: { item: BaseItem; title: string; notify(text: string, tone?: 'error'): void }) {
  const copy = useOfflineCopy(item.Id);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<'remove' | 'cancel' | null>(null);
  if (!downloadable(item)) return null;
  const start = async () => {
    setBusy(true);
    await startOffline(item, title, notify);
    setBusy(false);
  };
  const running = copy && (copy.state === 'queued' || copy.state === 'downloading' || copy.state === 'waiting');
  const press = () => {
    if (!copy || copy.state === 'failed') void start();
    else setAsking(running ? 'cancel' : 'remove');
  };
  const label = copy ? offlineStateText(copy) : t('offline.button');
  return (
    <>
      <ActionIcon icon={copy ? ICONS[copy.state] : 'download-outline'} label={label} hint={copy ? undefined : t('offline.hint')}
        accessibilityLabel={copy ? t('offline.stateOf', { title, state: label }) : t('offline.buttonOf', { title })}
        pressed={copy?.state === 'done'} tint={copy?.state === 'done' ? colors.accent : copy?.state === 'failed' ? colors.danger : null}
        busy={busy} onPress={press} />
      {asking ? (
        <Confirm title={t(asking === 'remove' ? 'offline.removeTitle' : 'offline.cancelTitle')}
          text={t(asking === 'remove' ? 'offline.removeText' : 'offline.cancelText', { title })}
          confirm={t(asking === 'remove' ? 'offline.remove' : 'offline.cancel')}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            void offline.remove(item.Id).then(() => { if (asking === 'remove') notify(t('offline.removed', { title })); });
          }} />
      ) : null}
    </>
  );
}

/** "The next 3 episodes on the phone" for a series: a button that stays pressed. */
export function AheadAction({ series, notify }: { series: BaseItem; notify(text: string): void }) {
  useOfflineCopies();
  const on = offline.aheadSeries().includes(series.Id);
  const title = series.Name ?? '';
  return (
    <ActionIcon icon={on ? 'phone-portrait' : 'phone-portrait-outline'} label={t('offline.button')} hint={t('offline.aheadHint')}
      accessibilityLabel={t('offline.ahead')} pressed={on} tint={on ? colors.accent : null}
      onPress={() => {
        void offline.setAhead(series.Id, !on);
        notify(t(on ? 'offline.aheadOff' : 'offline.aheadOn', { title }));
      }} />
  );
}

/** A season's episodes, those not on the phone yet, one after the other; tells how many started. */
export async function downloadSeason(series: BaseItem, season: BaseItem, notify: (text: string, tone?: 'error') => void): Promise<void> {
  let episodes: BaseItem[];
  try {
    episodes = (await api.episodes(jellyfin, series.Id, season.Id)).Items ?? [];
  } catch {
    notify(offlineErrorText('network'), 'error');
    return;
  }
  let started = 0;
  for (const e of episodes.filter((x) => downloadable(x) && !offline.copy(x.Id))) {
    const error = await offline.download(e);
    if (error) {
      notify(offlineErrorText(error), 'error');
      if (started === 0) return;
      break;
    }
    started += 1;
  }
  notify(started ? t('offline.seasonStarted', { count: started }) : t('offline.seasonNone'));
}
