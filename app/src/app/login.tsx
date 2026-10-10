// The sign-in screen: the member's Jellyfin account (ui/signIn/), or an identity provider's button when a brick signs in
// (bricks/types.ts, SignInSource) - shown then only once a silent sign-in found no session there (or after a deliberate
// sign-out, or a failure), and while one runs, the provider's own screen if it has one (a TV's code). A sign-in refused
// for too many sessions lists the member's devices instead, each with « Fermer »: its session closed, the app opens here
// (21/10/2026). Behind it, the picture the site's administrator set (lib/siteBrand.ts), when there is one.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { brickSignIn } from '@/bricks/installed';
import { t } from '@/i18n';
import { signInErrorMessage, type OpenDevice } from '@/lib/auth/errors';
import { deviceInfo } from '@/lib/device';
import { relativeTime } from '@/lib/jellyfin/server/dashboard';
import { deviceIcon } from '@/lib/jellyfin/server/devices';
import { useSession } from '@/lib/session';
import { pictureUrl, useSiteBrand } from '@/lib/siteBrand';
import { BrandName, Mark } from '@/ui/Brand';
import { Body, Button, ErrorText, Screen } from '@/ui/kit';
import { JellyfinSignIn } from '@/ui/signIn/JellyfinSignIn';
import { colors, font, pill, radius, space } from '@/ui/theme';

function DeviceRow({ device, busy, onClose }: { device: OpenDevice; busy: boolean; onClose(): void }) {
  const name = device.DeviceName ?? t('auth.devices.unnamed');
  const here = device.DeviceId === deviceInfo().deviceId;
  const when = relativeTime(device.LastActivityDate, Date.now());
  return (
    <View role="listitem" aria-label={name}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface,
        borderWidth: 1, borderColor: colors.border }}>
      <Ionicons name={deviceIcon({ AppName: device.Client, Name: device.DeviceName }) as keyof typeof Ionicons.glyphMap} size={22} color={colors.textDim} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{name}</Text>
          {here ? (
            <View style={{ paddingVertical: 1, paddingHorizontal: space.sm, borderRadius: pill(20), borderWidth: 1, borderColor: colors.accent }}>
              <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>{t('auth.devices.thisDevice')}</Text>
            </View>
          ) : null}
        </View>
        <Text style={{ color: colors.textDim, fontSize: font.small }}>
          {[device.Client, when ? t('auth.devices.lastActive', { when }) : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Button kind="secondary" title={t('auth.devices.close')} label={t('auth.devices.closeOf', { name })} busy={busy} onPress={onClose} />
    </View>
  );
}

function OpenDevices({ devices }: { devices: OpenDevice[] }) {
  const { closeDevice } = useSession();
  const [closing, setClosing] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const close = async (id: string) => {
    setClosing(id);
    setFailed(null);
    const code = await closeDevice(id);
    setClosing(null);
    if (code) setFailed(code);
  };
  return (
    <View style={{ gap: space.md, alignSelf: 'stretch' }}>
      <View style={{ gap: space.xs }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 2, fontWeight: '800', textAlign: 'center' }}>{t('auth.devices.title')}</Text>
        <Body dim center>{t('auth.devices.hint')}</Body>
      </View>
      <View role="list" aria-label={t('auth.devices.list')} style={{ gap: space.sm }}>
        {devices.map((d) => <DeviceRow key={d.DeviceId} device={d} busy={closing === d.DeviceId} onClose={() => void close(d.DeviceId)} />)}
      </View>
      {failed ? <ErrorText>{signInErrorMessage(failed)}</ErrorText> : null}
    </View>
  );
}

export default function Login() {
  const { signIn, error, status, signedOutEverywhere, openDevices } = useSession();
  const blocked = error === 'too_many_sessions' && openDevices.length > 0;
  const source = brickSignIn();
  const site = useSiteBrand();
  if (source?.Waiting && status === 'redirecting') return <source.Waiting />;
  return (
    <Screen background={pictureUrl('SignInBackground', site)}>
      <View style={{ alignItems: 'center', gap: space.lg, paddingBottom: space.md }}>
        <Mark height={96} />
        <View accessibilityRole="header"><BrandName size={44} /></View>
        <Body dim center>{t('auth.tagline')}</Body>
      </View>
      {signedOutEverywhere && !error ? <Body center>{t('auth.signedOutEverywhere')}</Body> : null}
      {blocked ? <OpenDevices devices={openDevices} /> : error ? <ErrorText>{signInErrorMessage(error)}</ErrorText> : null}
      {source ? (
        <>
          <Button icon="log-in-outline" title={t('auth.signIn')} kind={blocked ? 'secondary' : 'primary'} busy={status === 'redirecting'} onPress={signIn} />
          <Body dim center>{t('auth.note')}</Body>
        </>
      ) : <JellyfinSignIn />}
    </Screen>
  );
}
