// Signing in with a Jellyfin account (app/login.tsx): which server first, when the app does not know it
// (ServerQuestion), then the accounts the server shows, a name and a password, « Connexion rapide » (a code approved on
// a device already signed in; first on a TV, where typing is slow) and « Mot de passe oublié ? ».

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Image, Text, TextInput, View } from 'react-native';
import { t } from '@/i18n';
import { signInErrorMessage, SignInFailure } from '@/lib/auth/errors';
import { createJellyfinSignIn, type ForgottenPassword, type PublicUser } from '@/lib/auth/jellyfin';
import { TV_LAYOUT } from '@/lib/auth/onTv';
import { jellyfinUrl } from '@/lib/config';
import { deviceInfo } from '@/lib/device';
import { avatarUrl } from '@/lib/jellyfin/accounts';
import { buildAuthorizationHeader } from '@/lib/jellyfin/header';
import type { AuthenticationResult } from '@/lib/jellyfin/types';
import { servers } from '@/lib/servers';
import { useSession } from '@/lib/session';
import { useAsync } from '@/lib/useAsync';
import { Body, Button, ErrorText, Loading, type PressState } from '@/ui/kit';
import { Pressable } from '@/ui/Pressable';
import { colors, font, pill, radius, space } from '@/ui/theme';
import { SignInField, TextButton } from './Field';
import { ServerQuestion } from './ServerQuestion';

const account = createJellyfinSignIn({ server: jellyfinUrl, authorization: () => buildAuthorizationHeader(deviceInfo()) });

/** How often a code waiting for approval is asked about. */
const POLL_MS = 3_000;
const PICTURE = 64;

const codeOf = (e: unknown) => (e instanceof SignInFailure ? e.code : 'network');

type Mode = 'password' | 'quickConnect' | 'forgot';

export function JellyfinSignIn() {
  const step = useSyncExternalStore(servers.subscribe, servers.get);
  if (step.step !== 'ready') return <ServerQuestion state={step} />;
  // Another server: nothing of the former one stays.
  return <Account key={jellyfinUrl()} />;
}

function Account() {
  const { signInWith } = useSession();
  const quick = useAsync(() => account.quickConnectEnabled(), []);
  const [mode, setMode] = useState<Mode | null>(null);
  const [name, setName] = useState('');
  const open = (auth: AuthenticationResult) => {
    if (!signInWith(auth)) throw new SignInFailure('jellyfin_unavailable');
  };
  const canQuick = quick.data === true;
  // A TV starts with the code, once the server said it gives some.
  if (TV_LAYOUT && mode === null && quick.loading) return <Loading />;
  const shown = mode ?? (TV_LAYOUT && canQuick ? 'quickConnect' : 'password');
  return (
    <>
      {shown === 'quickConnect' ? <QuickConnect onOpen={open} onBack={() => setMode('password')} />
        : shown === 'forgot' ? <Forgotten name={name} onName={setName} onBack={() => setMode('password')} />
          : <Password name={name} onName={setName} onOpen={open} onQuickConnect={canQuick ? () => setMode('quickConnect') : undefined} onForgot={() => setMode('forgot')} />}
      {servers.canChange() ? (
        <View style={{ alignItems: 'center', gap: space.xs }}>
          <Body dim center>{t('auth.server.current', { server: jellyfinUrl().replace(/^https?:\/\//, '') })}</Body>
          <TextButton title={t('auth.server.change')} onPress={() => void servers.change()} />
        </View>
      ) : null}
    </>
  );
}

function UserTile({ user, onPress, disabled }: { user: PublicUser; onPress(): void; disabled: boolean }) {
  const picture = avatarUrl({ Id: user.id, PrimaryImageTag: user.pictureTag }, PICTURE * 2);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={user.hasPassword ? t('auth.jellyfin.userWithPassword', { name: user.name }) : user.name}
      disabled={disabled} onPress={onPress}
      style={({ pressed, hovered }: PressState) => ({
        width: 92, alignItems: 'center', gap: space.xs, padding: space.sm, borderRadius: radius.md,
        backgroundColor: hovered ? colors.surfaceHigh : 'transparent', opacity: pressed ? 0.8 : 1,
      })}>
      <View style={{ width: PICTURE, height: PICTURE, borderRadius: pill(PICTURE), overflow: 'hidden', backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
        {picture ? <Image source={{ uri: picture }} style={{ width: PICTURE, height: PICTURE }} />
          : <Text style={{ color: colors.text, fontSize: 26, fontWeight: '800' }}>{user.name.slice(0, 1).toUpperCase()}</Text>}
      </View>
      <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small, fontWeight: '600', maxWidth: '100%' }}>{user.name}</Text>
    </Pressable>
  );
}

function Password({ name, onName, onOpen, onQuickConnect, onForgot }: {
  name: string; onName(name: string): void; onOpen(auth: AuthenticationResult): void; onQuickConnect?: () => void; onForgot(): void;
}) {
  const users = useAsync(() => account.publicUsers(), []);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const passwordField = useRef<TextInput>(null);

  const signIn = async (as: string, pw: string) => {
    if (busy) return;
    if (!as.trim()) return setFailed(t('auth.jellyfin.needName'));
    setBusy(true);
    setFailed(null);
    try {
      // The screen goes once signed in.
      onOpen(await account.withPassword(as.trim(), pw));
    } catch (e) {
      setFailed(signInErrorMessage(codeOf(e)));
      setBusy(false);
    }
  };
  const pick = (user: PublicUser) => {
    onName(user.name);
    setPassword('');
    setFailed(null);
    if (user.hasPassword) passwordField.current?.focus();
    else void signIn(user.name, '');
  };

  return (
    <View style={{ gap: space.lg }}>
      {users.data?.length ? (
        <View role="list" aria-label={t('auth.jellyfin.users')} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm }}>
          {users.data.map((u) => <View key={u.id} role="listitem"><UserTile user={u} disabled={busy} onPress={() => pick(u)} /></View>)}
        </View>
      ) : null}
      <View style={{ gap: space.md }}>
        <SignInField label={t('auth.jellyfin.name')} value={name} onChangeText={onName} autoComplete="username" onSubmit={() => passwordField.current?.focus()} />
        <SignInField ref={passwordField} label={t('auth.jellyfin.password')} value={password} onChangeText={setPassword} autoComplete="current-password" secret
          onSubmit={() => void signIn(name, password)} />
      </View>
      {failed ? <ErrorText>{failed}</ErrorText> : null}
      <View style={{ gap: space.md }}>
        <Button icon="log-in-outline" title={t('auth.signIn')} busy={busy} onPress={() => void signIn(name, password)} />
        {onQuickConnect ? <Button kind="secondary" icon="flash-outline" title={t('auth.jellyfin.quickConnect')} disabled={busy} onPress={onQuickConnect} /> : null}
      </View>
      <View style={{ alignItems: 'center' }}><TextButton title={t('auth.jellyfin.forgot')} onPress={onForgot} /></View>
    </View>
  );
}

const Title = ({ children }: { children: string }) => (
  <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title, fontWeight: '800', textAlign: 'center' }}>{children}</Text>
);

function QuickConnect({ onOpen, onBack }: { onOpen(auth: AuthenticationResult): void; onBack(): void }) {
  const [code, setCode] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  const opened = useRef(onOpen);
  opened.current = onOpen;

  useEffect(() => {
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pause = () => new Promise<void>((done) => { timer = setTimeout(done, POLL_MS); });
    setCode(null);
    setFailed(null);
    void (async () => {
      try {
        const request = await account.startQuickConnect();
        if (over) return;
        setCode(request.code);
        for (;;) {
          await pause();
          if (over) return;
          let approved = false;
          try {
            approved = await account.quickConnectApproved(request.secret);
          } catch (e) {
            // A network that drops for a moment: the code still holds.
            if (!['network', 'jellyfin_unavailable'].includes(codeOf(e))) throw e;
          }
          if (over) return;
          if (approved) break;
        }
        const auth = await account.withQuickConnect(request.secret);
        if (!over) opened.current(auth);
      } catch (e) {
        if (over) return;
        setCode(null);
        setFailed(signInErrorMessage(codeOf(e)));
      }
    })();
    return () => { over = true; clearTimeout(timer); };
  }, [asked]);

  return (
    <View style={{ gap: space.lg }}>
      <Title>{t('auth.quickConnect.title')}</Title>
      <Body dim center>{t('auth.quickConnect.intro')}</Body>
      {code ? (
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <Text accessibilityLabel={code.split('').join(' ')} style={{ color: colors.accent, fontSize: 48, fontWeight: '800', letterSpacing: 4 }}>
            {code.replace(/(\d{3})(?=\d)/g, '$1 ')}
          </Text>
          <Body dim center>{t('auth.quickConnect.waiting')}</Body>
        </View>
      ) : failed ? <ErrorText>{failed}</ErrorText> : <Loading label={t('auth.quickConnect.asking')} />}
      {code || failed ? <Button kind={failed ? 'primary' : 'secondary'} icon="refresh-outline" title={t('auth.quickConnect.renew')} onPress={() => setAsked((n) => n + 1)} /> : null}
      <View style={{ alignItems: 'center' }}><TextButton title={t('auth.jellyfin.withPassword')} onPress={onBack} /></View>
    </View>
  );
}

function Forgotten({ name, onName, onBack }: { name: string; onName(name: string): void; onBack(): void }) {
  const [answer, setAnswer] = useState<ForgottenPassword | 'done' | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const run = async (act: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      await act();
    } catch (e) {
      setFailed(signInErrorMessage(codeOf(e)));
    }
    setBusy(false);
  };
  const ask = () => (name.trim() ? run(async () => setAnswer(await account.forgotPassword(name.trim()))) : setFailed(t('auth.jellyfin.needName')));
  const confirm = () => run(async () => {
    if (await account.usePin(pin.trim())) setAnswer('done');
    else setFailed(t('auth.forgot.wrongPin'));
  });

  return (
    <View style={{ gap: space.lg }}>
      <Title>{t('auth.forgot.title')}</Title>
      {answer === null ? (
        <>
          <Body dim center>{t('auth.forgot.intro')}</Body>
          <SignInField label={t('auth.jellyfin.name')} value={name} onChangeText={onName} autoComplete="username" onSubmit={() => void ask()} />
        </>
      ) : <Body center>{t(`auth.forgot.${answer}`)}</Body>}
      {answer === 'pin' ? <SignInField label={t('auth.forgot.pinLabel')} value={pin} onChangeText={setPin} autoComplete="one-time-code" onSubmit={() => void confirm()} /> : null}
      {failed ? <ErrorText>{failed}</ErrorText> : null}
      {answer === null ? <Button title={t('auth.forgot.send')} busy={busy} onPress={() => void ask()} /> : null}
      {answer === 'pin' ? <Button title={t('auth.forgot.usePin')} busy={busy} disabled={!pin.trim()} onPress={() => void confirm()} /> : null}
      <View style={{ alignItems: 'center' }}><TextButton title={t('auth.jellyfin.back')} onPress={onBack} /></View>
    </View>
  );
}
