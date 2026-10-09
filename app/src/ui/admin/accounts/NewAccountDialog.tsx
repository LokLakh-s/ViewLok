// "Ajouter un utilisateur", as jellyfin-web's page (Dashboard → Utilisateurs → +): a name, a password, its
// libraries. POST /Users/New, then - unless every library - its policy with the libraries chosen. No password
// typed: a random one (an account without one opens to its name alone in the other Jellyfin apps).

import { useState } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { brickSignIn } from '@/bricks/installed';
import { accountsApi, newAccountErrors, newAccountPolicy, randomPassword, toggled, type Account, type NewAccount } from '@/lib/jellyfin/accounts';
import { jellyfin } from '@/lib/jellyfin';
import { Modal } from '../../jellycrowd/member/Modal';
import { colors, font, space } from '../../theme';
import { Checkbox, SmallButton } from '../controls';
import { CheckField, FieldFrame, Input } from '../settings/inputs';

export function NewAccountDialog({ libraries, onClose, onCreated }: {
  libraries: { id: string; name: string }[];
  onClose(): void;
  onCreated(account: Account): void;
}) {
  const [form, setForm] = useState<NewAccount>({ name: '', password: '', confirm: '', allLibraries: true, libraries: [] });
  // Without an identity provider, the password is how the account signs in.
  const needsPassword = !brickSignIn();
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const errors = tried ? newAccountErrors(form, needsPassword) : [];
  const set = (patch: Partial<NewAccount>) => setForm((f) => ({ ...f, ...patch }));

  const create = async () => {
    setTried(true);
    if (newAccountErrors(form, needsPassword).length) return;
    setBusy(true);
    setFailure(null);
    try {
      const created = await accountsApi.create(jellyfin, form.name.trim(), form.password || randomPassword());
      if (!form.allLibraries) await accountsApi.setPolicy(jellyfin, created.Id, newAccountPolicy(created.Policy ?? {}, form));
      onCreated(created);
    } catch (e) {
      setFailure(adminErrorMessage(e, true));
      setBusy(false);
    }
  };

  const err = (key: 'name' | 'password' | 'confirm' | 'libraries') => (errors.includes(key) ? { error: `settings.accounts.new.errors.${key}` as const } : null);
  return (
    <Modal title={t('settings.accounts.new.title')} onClose={onClose} closeLabel={t('admin.common.cancel')} width={520}>
      <View style={{ gap: space.md }}>
        <FieldFrame label={t('settings.accounts.new.name')} hint={needsPassword ? undefined : t('settings.accounts.new.linkHint')} error={err('name')}>
          <Input label={t('settings.accounts.new.name')} value={form.name} onChangeText={(name) => set({ name })} invalid={!!err('name')} autoFocus />
        </FieldFrame>
        <FieldFrame label={t('settings.accounts.new.password')} hint={t('settings.accounts.new.passwordHint')} error={err('password')}>
          <Input label={t('settings.accounts.new.password')} value={form.password} onChangeText={(password) => set({ password })} secure invalid={!!err('password')} />
        </FieldFrame>
        <FieldFrame label={t('settings.accounts.new.confirm')} error={err('confirm')}>
          <Input label={t('settings.accounts.new.confirm')} value={form.confirm} onChangeText={(confirm) => set({ confirm })} secure invalid={!!err('confirm')} />
        </FieldFrame>
        <View role="group" aria-label={t('settings.accounts.new.libraries')} style={{ gap: space.xs }}>
          <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{t('settings.accounts.new.libraries')}</Text>
          <CheckField label={t('settings.accounts.editor.flags.EnableAllFolders')} checked={form.allLibraries} onChange={(allLibraries) => set({ allLibraries })} />
          {!form.allLibraries && libraries.map((l) => (
            <View key={l.id} style={{ marginLeft: 28 }}>
              <Checkbox label={l.name} checked={form.libraries.includes(l.id)} onChange={(on) => set({ libraries: toggled(form.libraries, l.id, on) })} />
            </View>
          ))}
          {err('libraries') ? <Text role="alert" style={{ color: colors.danger, fontSize: font.small }}>{t('settings.accounts.new.errors.libraries')}</Text> : null}
        </View>
        {failure ? <Text role="alert" style={{ color: colors.danger, fontSize: font.small + 1, lineHeight: 20 }}>{failure}</Text> : null}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
          <SmallButton title={t('admin.common.cancel')} disabled={busy} onPress={onClose} />
          <SmallButton title={t('settings.accounts.new.create')} kind="primary" icon="person-add" busy={busy} onPress={() => void create()} />
        </View>
      </View>
    </Modal>
  );
}
