// "Actualiser les métadonnées", as jellyfin-web 12.1's dialog (src/components/refreshdialog/refreshdialog.js): a
// mode, and with a full refresh the images and the trickplay pictures replaced or not (lib/jellyfin/itemAdmin.ts).

import { useState } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import { jellyfin } from '@/lib/jellyfin';
import { itemAdminApi, refreshQuery, type RefreshMode } from '@/lib/jellyfin/itemAdmin';
import { Message, SelectField, Toggle } from '../../jellycrowd/member/Fields';
import { Modal } from '../../jellycrowd/member/Modal';
import { Button } from '../../kit';
import { colors, font, space } from '../../theme';

export function RefreshDialog({ itemId, title, onClose, onDone }: {
  itemId: string; title: string; onClose(): void;
  /** Asked: what to tell (jellyfin-web's toast « Actualisation mise en file d'attente »). */
  onDone(text: string): void;
}) {
  const [mode, setMode] = useState<RefreshMode>('scan');
  const [images, setImages] = useState(false);
  const [trickplay, setTrickplay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const submit = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await itemAdminApi.refresh(jellyfin, itemId, refreshQuery(mode, images, trickplay));
      onDone(t('media.refresh.queued', { title }));
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <Modal title={t('media.refresh.title', { title })} onClose={onClose} closeLabel={t('media.refresh.close')} width={560}>
      <SelectField label={t('media.refresh.mode')} value={mode} onChange={(v) => setMode(v as RefreshMode)}
        options={(['scan', 'missing', 'all'] as const).map((m) => ({ value: m, label: t(`media.refresh.${m}`) }))} />
      {mode !== 'scan' ? (
        <View style={{ gap: space.sm }}>
          <Toggle label={t('media.refresh.replaceImages')} value={images} onChange={setImages} />
          <Toggle label={t('media.refresh.replaceTrickplay')} value={trickplay} onChange={setTrickplay} />
        </View>
      ) : null}
      <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19 }}>{t('media.refresh.help')}</Text>
      <Message text={failed ? t('media.refresh.failed') : null} tone="error" />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Button title={t('media.refresh.submit')} icon="refresh" busy={busy} onPress={() => void submit()} />
      </View>
    </Modal>
  );
}
