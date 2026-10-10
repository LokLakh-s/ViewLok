// "Connecter une TV" of "Réglages", as jellyfin-web's "Connexion rapide" page (lib/jellyfin/userSettings.ts): a Quick
// Connect code typed here signs a Jellyfin app in to this account, without a password (members may have none, so
// a Jellyfin password is not theirs to type). Since 21/10/2026, what to do on the TV step by step beside the code,
// typed large. The profile photo has no screen since 21/10/2026: a press on it in
// Réglages changes it (ui/photo/ProfilePhoto.tsx).

import { useState } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { jellyfinUrl } from '@/lib/config';
import { jellyfin, JellyfinError } from '@/lib/jellyfin';
import { quickConnectCode, userSettingsApi } from '@/lib/jellyfin/userSettings';
import { errorMessage } from '@/lib/jellyfin/client';
import { useSession } from '@/lib/session';
import { useAsync } from '@/lib/useAsync';
import { SmallButton } from '../admin/controls';
import { Loading } from '../kit';
import { colors, font, radius, space } from '../theme';
import { PrefsPage } from './PrefsPage';

type Note = { text: string; error: boolean } | null;

function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return <Text role={note.error ? 'alert' : 'status'} style={{ color: note.error ? colors.danger : colors.accent, fontSize: font.body, lineHeight: 22 }}>{note.text}</Text>;
}

export function QuickConnectScreen() {
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  const enabled = useAsync((signal) => userSettingsApi.quickConnectEnabled(jellyfin, signal), []);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const authorize = async () => {
    const digits = quickConnectCode(code);
    if (!digits) {
      setNote({ text: t('prefs.quickConnect.invalid'), error: true });
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      await userSettingsApi.authorizeQuickConnect(jellyfin, digits, userId);
      setNote({ text: t('prefs.quickConnect.authorized'), error: false });
      setCode('');
    } catch (e) {
      const status = e instanceof JellyfinError ? e.status : 0;
      setNote({ text: status === 404 ? t('prefs.quickConnect.unknown') : status === 403 ? t('prefs.quickConnect.disabled') : errorMessage(e), error: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <PrefsPage title={t('prefs.quickConnect.title')} subtitle={t('prefs.quickConnect.intro')}>
      {enabled.data === undefined && !enabled.error ? <Loading /> : enabled.data === false ? (
        <NoteLine note={{ text: t('prefs.quickConnect.disabled'), error: true }} />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
          {/* On the TV: what to do there, step by step (21/10/2026). */}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 340, minWidth: 0, gap: space.md, padding: space.lg, backgroundColor: colors.surfaceHigh }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Ionicons name="tv-outline" size={24} color={colors.accent} />
              <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 3, fontWeight: '800' }}>{t('prefs.quickConnect.onTv')}</Text>
            </View>
            <View role="list" style={{ gap: space.sm }}>
              {(['a', 'b', 'c'] as const).map((key, i) => (
                <View key={key} role="listitem" style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
                  <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent }}>
                    <Text style={{ color: colors.accentText, fontSize: font.small, fontWeight: '800' }}>{i + 1}</Text>
                  </View>
                  <Text style={{ flex: 1, color: colors.text, fontSize: font.body, lineHeight: 22 }}>{t(`prefs.quickConnect.steps.${key}`, { server: jellyfinUrl().replace(/^https?:\/\//, '') })}</Text>
                </View>
              ))}
            </View>
          </View>
          {/* Here: the code, large, and « Autoriser ». */}
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 300, minWidth: 0, gap: space.md, padding: space.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Ionicons name="keypad-outline" size={22} color={colors.accent} />
              <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 3, fontWeight: '800' }}>{t('prefs.quickConnect.here')}</Text>
            </View>
            <TextInput value={code} onChangeText={setCode} accessibilityLabel={t('prefs.quickConnect.code')} placeholder="123 456" placeholderTextColor={colors.textDim}
              keyboardType="number-pad" autoComplete="one-time-code" maxLength={9} onSubmitEditing={() => void authorize()}
              style={{ alignSelf: 'stretch', maxWidth: 320, paddingVertical: space.md, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 2,
                borderColor: colors.border, backgroundColor: colors.bg, color: colors.text, fontSize: 30, fontWeight: '700', letterSpacing: 6, textAlign: 'center',
                fontFamily: Platform.OS === 'web' ? 'ui-monospace, Menlo, Consolas, monospace' : 'monospace' }} />
            <View style={{ alignItems: 'flex-start' }}>
              <SmallButton title={t('prefs.quickConnect.authorize')} kind="primary" icon="checkmark-circle-outline" busy={busy} disabled={!code.trim()} onPress={() => void authorize()} />
            </View>
            <NoteLine note={note} />
          </View>
        </View>
      )}
    </PrefsPage>
  );
}
