// "Notifications": how JellyCrowd reaches the member beyond the bell, as its preferences
// page (Web/preferences.js) and the e-mail field it adds to Jellyfin's profile page
// (Web/header.js, buildProfileEmailBlock) offer it: an e-mail, the main switch (locked off
// without an e-mail), an ntfy topic, and what to be told about. GET / POST
// Notifications/Mine/Prefs. (JellyCrowd's own pages offer no "send a test": nor does this one.)
// On ViewLok's server, when a brick keeps the account's e-mail (bricks/types.ts, AccountEmailSource; since 20/11/2026,
// « que les users puissent définir leur email à n'importe quel endroit, et que ça soit répercuté dans le compte
// the provider »; one address, the administrator's choice), the field is the account's e-mail: changed here, it
// is written on the account by the brick, and ViewLok writes to it; a member who had an address of ViewLok's own keeps
// it until they change it. Without such a brick, the field is ViewLok's own address.

import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { t } from '@/i18n';
import { jellycrowd } from '@/lib/jellycrowd';
import { JellyCrowdError } from '@/lib/jellycrowd/client';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import { brickAccountEmail, bricks } from '@/bricks/installed';
import { deliveryOn, isEmailish, notificationsApi, prefsForm, prefsPayload, type PrefsForm } from '@/lib/jellycrowd/notifications';
import { discoverHref, myMediaHref } from '@/lib/jellycrowd/routes';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { useAsync } from '@/lib/useAsync';
import { Message, TextField, Toggle, type Tone } from '@/ui/jellycrowd/member/Fields';
import { Group } from '@/ui/jellycrowd/member/Group';
import { MemberPage } from '@/ui/jellycrowd/member/Page';
import { Button, ErrorBox, Loading } from '@/ui/kit';
import { space } from '@/ui/theme';
import { Columns } from '@/ui/Columns';

function PrefsFormView() {
  const prefs = useAsync((signal) => notificationsApi.prefs(jellycrowd, signal), []);
  const [form, setForm] = useState<PrefsForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: Tone } | null>(null);
  // ViewLok's server: the address as typed (null: untouched, the one in use shows).
  const [typed, setTyped] = useState<string | null>(null);
  // The account's e-mail kept by a brick, on ViewLok's server.
  const account = brickAccountEmail();
  useEffect(() => { if (prefs.data) setForm(prefsForm(prefs.data)); }, [prefs.data]);

  if (!form) return prefs.error ? <ErrorBox message={catalogErrorMessage(prefs.error)} onRetry={prefs.reload} /> : <Loading />;
  const set = (patch: Partial<PrefsForm>) => { setForm({ ...form, ...patch }); setMessage(null); };
  // In use: ViewLok's own address when the member kept one, else the account's.
  const accountField = form.lokview && !!account;
  const inUse = form.email || form.accountEmail;
  const address = accountField ? (typed ?? inUse) : form.email;
  const email = address.trim();
  const emailInvalid = email && !isEmailish(email) ? t('member.prefs.emailInvalid') : null;
  const on = deliveryOn(form);

  const save = async () => {
    if (emailInvalid) return;
    setSaving(true);
    setMessage(null);
    try {
      let next = form;
      if (accountField && account && email && email.toLowerCase() !== inUse.trim().toLowerCase()) {
        // A new address: the account's, everywhere (and ViewLok's own gives way to it).
        const answer = await account.give(email);
        if (!answer.ok) {
          setMessage({ text: account.errorText(answer.error), tone: 'error' });
          return;
        }
        next = { ...form, email: '', accountEmail: email.toLowerCase() };
      } else if (accountField) {
        // Unchanged (ViewLok's own kept), or emptied (the account's, as before).
        next = { ...form, email: email ? form.email : '' };
      }
      const saved = await notificationsApi.savePrefs(jellycrowd, prefsPayload(next));
      setForm(prefsForm(saved));
      setTyped(null);
      setMessage({ text: t('member.prefs.saved'), tone: 'ok' });
    } catch (e) {
      setMessage({ text: t(e instanceof JellyCrowdError && e.status === 400 ? 'member.prefs.rejected' : 'member.prefs.failed'), tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: space.lg }}>
      {/* The two groups side by side as the room allows (asked 02/10/2026). */}
      <Columns min={520} max={2} gap={space.lg}>
      <Group title={t('member.prefs.deliveryTitle')}>
        {/* ViewLok's server with a brick keeping the account's e-mail: that e-mail (20/11/2026), never greyed out (it is
            the account's too: a lost password); "By e-mail" turns ViewLok's e-mails off altogether (16/10/2026).
            Otherwise: ViewLok's own field. */}
        {accountField && account ? (
          <TextField label={t(account.words.label)} type="email" value={address} placeholder="toi@exemple.fr"
            hint={form.email && form.accountEmail && form.email.toLowerCase() !== form.accountEmail.toLowerCase()
              ? t(account.words.ownHint, { account: form.accountEmail }) : t(account.words.hint)}
            onChange={(v) => { setTyped(v); setMessage(null); }} invalid={emailInvalid} />
        ) : (
          <TextField label={t('member.prefs.email')} hint={form.accountEmail ? t('member.prefs.emailHintAccount') : t('member.prefs.emailHint')} type="email" value={form.email}
            placeholder={form.accountEmail || 'toi@exemple.fr'} onChange={(v) => set({ email: v })} invalid={emailInvalid} />
        )}
        {form.lokview ? <Toggle label={t('member.prefs.byEmail')} hint={t('member.prefs.byEmailHint')} value={form.byEmail} onChange={(v) => set({ byEmail: v })} /> : null}
        <Toggle label={t('member.prefs.enabled')} hint={form.lokview || email ? t('member.prefs.enabledHint') : t('member.prefs.emailRequired')} value={form.lokview ? form.enabled : on}
          disabled={!form.lokview && !email}
          onChange={(v) => set({ enabled: v })} />
        <TextField label={t('member.prefs.ntfy')} hint={t('member.prefs.ntfyHint')} value={form.ntfyTopic} placeholder="mon-sujet" disabled={form.lokview ? !form.enabled : !on}
          onChange={(v) => set({ ntfyTopic: v })} />
      </Group>
      <Group title={t('member.prefs.categoriesTitle')} hint={t('member.prefs.categoriesHint')}>
        <Toggle label={t('member.prefs.unreleased')} value={form.unreleased} disabled={!on} onChange={(v) => set({ unreleased: v })} />
        <Toggle label={t('member.prefs.released')} value={form.released} disabled={!on} onChange={(v) => set({ released: v })} />
        <Toggle label={t('member.prefs.decisions')} value={form.decisions} disabled={!on} onChange={(v) => set({ decisions: v })} />
        <Toggle label={t('member.prefs.quota')} value={form.quota} disabled={!on} onChange={(v) => set({ quota: v })} />
        {form.lokview ? (
          <Toggle label={t('member.prefs.likedNotify')} value={form.likedNotify} disabled={!on || !form.likedReleases} onChange={(v) => set({ likedNotify: v })} />
        ) : null}
      </Group>
      {/* « Sorties de ce que j'aime » (10/11/2026): on for everyone, and the one switch that silences the bell too. */}
      {form.lokview ? (
        <Group title={t('member.prefs.likedTitle')}>
          <Toggle label={t('member.prefs.likedReleases')} hint={t('member.prefs.likedReleasesHint')} value={form.likedReleases} onChange={(v) => set({ likedReleases: v })} />
        </Group>
      ) : null}
      </Columns>
      <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button icon="save-outline" title={t('member.common.save')} busy={saving} disabled={!!emailInvalid} onPress={() => void save()} />
      </View>
      <Message text={message?.text ?? null} tone={message?.tone} />
    </View>
  );
}

export default function NotificationSettingsScreen() {
  const { access, retry } = useCatalogAccess();
  return (
    <MemberPage title={t('member.prefs.title')} intro={t('member.prefs.intro')} access={access} retry={retry}
      links={[{ href: myMediaHref, title: t('member.nav.myMedia'), icon: 'library-outline' }, { href: discoverHref(), title: t('catalog.nav.discover'), icon: 'compass-outline' }]}>
      {bricks.map(({ name, NotificationsSection }) => (NotificationsSection ? <NotificationsSection key={name} /> : null))}
      {access.kind === 'visible' ? <PrefsFormView /> : null}
    </MemberPage>
  );
}
