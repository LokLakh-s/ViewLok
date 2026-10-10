// What is left to know before signing in (lib/servers.ts): the app's server (native app), Jellyfin's address when that
// server does not know it, a server that does not answer, a Jellyfin too old.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { t, type Key } from '@/i18n';
import { OLDEST_JELLYFIN, servers, type AddressError, type ServersState } from '@/lib/servers';
import { Body, Button, ErrorText, Loading } from '@/ui/kit';
import { colors, font, space } from '@/ui/theme';
import { SignInField, TextButton } from './Field';

const ERRORS: Record<AddressError, Key> = {
  no_answer: 'auth.server.errors.noAnswer',
  other_server: 'auth.server.errors.otherServer',
  too_old: 'auth.server.errors.tooOld',
  needs_https: 'auth.server.errors.needsHttps',
};

function Ask({ title, intro, start, placeholder, give }: {
  title: string; intro: string; start: string; placeholder: string; give(address: string): Promise<AddressError | null>;
}) {
  const [address, setAddress] = useState(start);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<AddressError | null>(null);
  const submit = async () => {
    if (busy || !address.trim()) return;
    setBusy(true);
    setFailed(null);
    const refused = await give(address);
    // Accepted: the next question, or the sign-in, takes this one's place.
    setBusy(false);
    setFailed(refused);
  };
  return (
    <View style={{ gap: space.lg }}>
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title, fontWeight: '800', textAlign: 'center' }}>{title}</Text>
      <Body dim center>{intro}</Body>
      <SignInField label={t('auth.server.address')} value={address} onChangeText={setAddress} placeholder={placeholder} url onSubmit={() => void submit()} />
      {failed ? <ErrorText>{t(ERRORS[failed], { oldest: OLDEST_JELLYFIN })}</ErrorText> : null}
      <Button icon="arrow-forward-outline" title={t('auth.server.continue')} busy={busy} disabled={!address.trim()} onPress={() => void submit()} />
    </View>
  );
}

const ChangeServer = () => (
  <View style={{ alignItems: 'center' }}><TextButton title={t('auth.server.change')} onPress={() => void servers.change()} /></View>
);

export function ServerQuestion({ state }: { state: Exclude<ServersState, { step: 'ready' }> }) {
  if (state.step === 'searching') return <Loading />;
  if (state.step === 'site') {
    return <Ask key="site" title={t('auth.server.siteTitle')} intro={t('auth.server.siteIntro')} start="" placeholder="https://…" give={servers.giveSite} />;
  }
  if (state.step === 'jellyfin') {
    return (
      <View style={{ gap: space.md }}>
        <Ask key="jellyfin" title={t('auth.server.jellyfinTitle')} intro={t('auth.server.jellyfinIntro')} start={state.guess} placeholder="https://…" give={servers.giveJellyfin} />
        {servers.picksSite() ? <ChangeServer /> : null}
      </View>
    );
  }
  return (
    <View style={{ gap: space.lg }}>
      <ErrorText>{state.step === 'tooOld' ? t('auth.server.tooOld', { version: state.version, oldest: OLDEST_JELLYFIN }) : t('auth.server.unreachable')}</ErrorText>
      <Button kind="secondary" icon="refresh" title={t('common.retry')} onPress={() => void servers.retry()} />
      {state.step === 'unreachable' && servers.picksSite() ? <ChangeServer /> : null}
    </View>
  );
}
