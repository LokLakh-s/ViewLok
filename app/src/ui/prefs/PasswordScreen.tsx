// "Mot de passe" of "Réglages": the current password, then the new one twice (lib/jellyfin/ownPassword.ts). Only where the
// members sign in with their Jellyfin account, and not for a child (its parents open its profile): the address leads
// back to "Réglages" otherwise.

import { useRef, useState } from 'react';
import { Text, View, type TextInput } from 'react-native';
import { Redirect } from 'expo-router';
import { brickSignIn } from '@/bricks/installed';
import { t, type Key } from '@/i18n';
import { jellyfin } from '@/lib/jellyfin';
import { accountsApi } from '@/lib/jellyfin/accounts';
import { errorMessage } from '@/lib/jellyfin/client';
import { changeOwnPassword, hasOwnPassword, ownPasswordErrors, type OwnPassword, type OwnPasswordError } from '@/lib/jellyfin/ownPassword';
import { accountHrefs } from '@/lib/nav';
import { useSession } from '@/lib/session';
import { useAsync } from '@/lib/useAsync';
import { SmallButton } from '../admin/controls';
import { Loading } from '../kit';
import { useNav } from '../nav/NavState';
import { SignInField } from '../signIn/Field';
import { colors, font, radius, space } from '../theme';
import { PrefsPage } from './PrefsPage';

const EMPTY: OwnPassword = { current: '', next: '', confirm: '' };
const ERRORS: Record<OwnPasswordError, Key> = { current: 'prefs.password.needCurrent', next: 'prefs.password.needNext', confirm: 'prefs.password.mismatch' };

export function PasswordScreen() {
  const { rights } = useNav();
  if (brickSignIn() || rights.child) return <Redirect href={accountHrefs.settings} />;
  return <PasswordForm />;
}

function PasswordForm() {
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  const account = useAsync((signal) => accountsApi.get(jellyfin, userId, signal), [userId]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  // Set once the account had none and got one: what was read at the start no longer holds.
  const [changed, setChanged] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const nextField = useRef<TextInput>(null);
  const confirmField = useRef<TextInput>(null);
  const hasPassword = changed || hasOwnPassword(account.data);

  const set = (key: keyof OwnPassword) => (text: string) => setForm((f) => ({ ...f, [key]: text }));
  const save = async () => {
    if (busy) return;
    const problem = ownPasswordErrors(form, hasPassword)[0];
    if (problem) return setNote({ text: t(ERRORS[problem]), error: true });
    setBusy(true);
    setNote(null);
    try {
      const answer = await changeOwnPassword(jellyfin, userId, form);
      if (answer === 'changed') {
        setForm(EMPTY);
        setChanged(true);
      }
      setNote({ text: t(`prefs.password.${answer}`), error: answer !== 'changed' });
    } catch (e) {
      setNote({ text: errorMessage(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PrefsPage title={t('prefs.password.title')} subtitle={t('prefs.password.intro')}>
      {account.data === undefined && !account.error ? <Loading /> : (
        <View style={{ gap: space.lg, maxWidth: 480, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
          {hasPassword ? (
            <SignInField label={t('prefs.password.current')} value={form.current} onChangeText={set('current')} autoComplete="current-password" secret
              onSubmit={() => nextField.current?.focus()} />
          ) : null}
          <SignInField ref={nextField} label={t('prefs.password.next')} value={form.next} onChangeText={set('next')} autoComplete="new-password" secret
            onSubmit={() => confirmField.current?.focus()} />
          <SignInField ref={confirmField} label={t('prefs.password.confirm')} value={form.confirm} onChangeText={set('confirm')} autoComplete="new-password" secret
            onSubmit={() => void save()} />
          <View style={{ alignItems: 'flex-start' }}>
            <SmallButton title={t('prefs.password.save')} kind="primary" icon="key-outline" busy={busy} onPress={() => void save()} />
          </View>
          {note ? (
            <Text role={note.error ? 'alert' : 'status'} style={{ color: note.error ? colors.danger : colors.accent, fontSize: font.body, lineHeight: 22 }}>{note.text}</Text>
          ) : null}
        </View>
      )}
    </PrefsPage>
  );
}
