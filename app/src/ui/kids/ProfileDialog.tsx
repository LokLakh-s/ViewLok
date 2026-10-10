// Switching profiles on this device (docs/COMPTES-ENFANTS.md, decided 02/10/2026): to a child's,
// once the parent chose a 4-digit code (asked here the first time), and back to the parent's with
// that code. The gateway answers a new session (lib/kids.ts); the app starts again from it.

import { useState } from 'react';
import { View } from 'react-native';
import { t, type Key } from '@/i18n';
import { isPin, kids, KidsError, type KidView } from '@/lib/kids';
import { useSession } from '@/lib/session';
import { Message, TextField } from '../jellycrowd/member/Fields';
import { Modal } from '../jellycrowd/member/Modal';
import { Body, Button } from '../kit';
import { space } from '../theme';

export type ProfileFlow =
  | { kind: 'switch'; child: KidView; hasPin: boolean }
  | { kind: 'return'; parent: { UserId: string; Name: string } };

/** A refusal of the gateway in plain words. */
export function kidsErrorText(e: unknown): string {
  const code = e instanceof KidsError ? e.code : 'network';
  const key = `kids.errors.${code}` as Key;
  const text = t(key);
  return text === key ? t('kids.errors.default') : text;
}

export function ProfileDialog({ flow, onClose }: { flow: ProfileFlow; onClose(): void }) {
  const { switchSession } = useSession();
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const run = async (work: () => Promise<{ Session: Parameters<typeof switchSession>[0] }>) => {
    setBusy(true);
    setError(null);
    try {
      const answer = await work();
      if (!switchSession(answer.Session)) throw new KidsError(500, 'default');
    } catch (e) {
      setError(kidsErrorText(e));
      setBusy(false);
    }
  };

  if (flow.kind === 'return') {
    const name = flow.parent.Name;
    const invalid = tried && !isPin(pin) ? t('kids.dialog.pinInvalid') : null;
    const submit = () => {
      setTried(true);
      if (isPin(pin)) void run(() => kids.returnToParent(pin));
    };
    return (
      <Modal title={t('kids.dialog.returnTitle', { name })} onClose={onClose} closeLabel={t('kids.dialog.close')} width={440}>
        <Body dim>{t('kids.dialog.returnText', { name })}</Body>
        <TextField type="pin" label={t('kids.dialog.pin')} value={pin} onChange={(v) => { setPin(v); setError(null); }} invalid={invalid} />
        <Message text={error} tone="error" />
        <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap' }}>
          <Button icon="arrow-undo-outline" title={t('kids.dialog.returnConfirm')} busy={busy} onPress={submit} />
          <Button kind="secondary" title={t('kids.dialog.cancel')} onPress={onClose} />
        </View>
      </Modal>
    );
  }

  const name = flow.child.Name;
  if (!flow.hasPin) {
    const invalid = tried && !isPin(pin) ? t('kids.dialog.pinInvalid') : null;
    const mismatch = tried && isPin(pin) && pin !== again ? t('kids.dialog.pinMismatch') : null;
    const submit = () => {
      setTried(true);
      if (!isPin(pin) || pin !== again) return;
      void run(async () => {
        await kids.setPin(pin);
        return kids.switchTo(flow.child.UserId);
      });
    };
    return (
      <Modal title={t('kids.dialog.pinCreateTitle')} onClose={onClose} closeLabel={t('kids.dialog.close')} width={480}>
        <Body dim>{t('kids.dialog.pinCreateText', { name })}</Body>
        <TextField type="pin" label={t('kids.dialog.pin')} value={pin} onChange={(v) => { setPin(v); setError(null); }} invalid={invalid} />
        <TextField type="pin" label={t('kids.dialog.pinAgain')} value={again} onChange={(v) => { setAgain(v); setError(null); }} invalid={mismatch} />
        <Message text={error} tone="error" />
        <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap' }}>
          <Button icon="person-outline" title={t('kids.dialog.pinCreate')} busy={busy} onPress={submit} />
          <Button kind="secondary" title={t('kids.dialog.cancel')} onPress={onClose} />
        </View>
      </Modal>
    );
  }

  return (
    <Modal title={t('kids.dialog.switchTitle', { name })} onClose={onClose} closeLabel={t('kids.dialog.close')} width={460}>
      <Body dim>{t('kids.dialog.switchText', { name })}</Body>
      <Message text={error} tone="error" />
      <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap' }}>
        <Button icon="person-outline" title={t('kids.dialog.switchConfirm')} busy={busy} onPress={() => void run(() => kids.switchTo(flow.child.UserId))} />
        <Button kind="secondary" title={t('kids.dialog.cancel')} onPress={onClose} />
      </View>
    </Modal>
  );
}
