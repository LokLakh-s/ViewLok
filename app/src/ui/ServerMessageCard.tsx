// The server's message (lib/serverMessages.ts: the server's dashboard's « Le serveur redémarre dans 2 min… », an administrator's word
// to a session), as a card at the top of every screen, the player's included (its full screen is the whole page's), over
// what is there without moving it (the administrator's choice, 01/11/2026); the player's controls, at the bottom, stay
// free. It stays for the time the sender gives (a minute when the server's dashboard gives none), or until closed.

import { Platform, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@/i18n';
import { serverMessages, useServerMessage } from '@/lib/serverMessages';
import { useTheme } from '@/lib/theme';
import { Appear } from './Appear';
import type { PressState } from './kit';
import { useWide } from './layout';
import { colors, font, radius, space } from './theme';

export function ServerMessageCard() {
  useTheme();
  const message = useServerMessage();
  const wide = useWide();
  const insets = useSafeAreaInsets();
  if (!message) return null;
  return (
    <View pointerEvents="box-none"
      style={{ position: Platform.OS === 'web' ? 'fixed' : 'absolute', top: insets.top + (wide ? space.xl : space.md), left: space.md, right: space.md,
        alignItems: 'center', zIndex: 60 } as object}>
      <Appear key={message.id} kind="pop" style={{ width: '100%', maxWidth: 560 }}>
        <View role="alert" aria-label={t('nav.serverMessage.label')}
          style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.md, paddingLeft: space.lg, paddingRight: space.xs,
            borderRadius: radius.md, backgroundColor: colors.surfaceHigh, borderWidth: 1, borderColor: colors.border,
            boxShadow: '0 12px 32px rgba(0,0,0,0.45)' } as object}>
          <Ionicons name="megaphone" size={20} color={colors.accent} style={{ marginTop: 2 }} />
          <View style={{ flex: 1, gap: 2, paddingTop: 1 }}>
            {message.header ? <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700', lineHeight: 20 }}>{message.header}</Text> : null}
            {message.text ? <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 20 }}>{message.text}</Text> : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('nav.serverMessage.close')} onPress={() => serverMessages.dismiss(message.id)} hitSlop={6}
            style={({ hovered }: PressState) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
              backgroundColor: hovered ? colors.surface : 'transparent' })}>
            <Ionicons name="close" size={18} color={colors.textDim} />
          </Pressable>
        </View>
      </Appear>
    </View>
  );
}
