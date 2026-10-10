// "Are you sure?" before an action that cannot be taken back (cancel a request, clear the
// history, ask for a deletion): the safe answer first, as JellyCrowd's own dialog does
// (catalog.lib.js, buildConfirmDialog).

import { View } from 'react-native';
import { t } from '@/i18n';
import { Body, Button } from '../../kit';
import { space } from '../../theme';
import { Modal } from './Modal';

export function Confirm({ title, text, confirm, cancel, busy = false, onConfirm, onCancel }: {
  title: string;
  text: string;
  confirm: string;
  cancel?: string;
  busy?: boolean;
  onConfirm(): void;
  onCancel(): void;
}) {
  return (
    <Modal title={title} onClose={onCancel} width={460} closeLabel={t('member.common.close')}>
      <Body>{text}</Body>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'flex-end' }}>
        <Button kind="secondary" title={cancel ?? t('member.common.cancel')} onPress={onCancel} />
        <Button title={confirm} busy={busy} onPress={onConfirm} />
      </View>
    </Modal>
  );
}
