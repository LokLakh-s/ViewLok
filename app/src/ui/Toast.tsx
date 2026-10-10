// A short word after an action ("« Dune » est conservé.", or why it failed), at the bottom
// of the window for a few seconds. Always in the page, so a screen reader hears it change;
// a failure is an alert, and stays longer. Fixed to the window on the web; in the Android app (no `fixed` there),
// over the bottom of the screen it is drawn in.

import { useEffect } from 'react';
import { Platform, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { Appear } from './Appear';
import type { PressState } from './kit';
import { useNavFrame, useWide } from './layout';
import { colors, font, radius, space } from './theme';

export interface ToastMessage {
  text: string;
  tone: 'ok' | 'error';
  /** A new one with the same text still shows again. */
  id: number;
  /** A button beside the text ("Annuler"); pressing it also closes the message. */
  action?: { label: string; onPress(): void };
}

export function Toast({ message, onDismiss, dismissLabel }: { message: ToastMessage | null; onDismiss(): void; dismissLabel: string }) {
  const wide = useWide();
  // Over the screens' part of the window: right of the sidebar, above the phone's tab bar.
  const frame = useNavFrame();
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDismiss, message.tone === 'error' ? 7000 : 4000);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);
  const error = message?.tone === 'error';
  return (
    <View role="status" aria-live="polite" pointerEvents="box-none"
      style={{ position: Platform.OS === 'web' ? 'fixed' : 'absolute', left: frame.left + space.lg, right: space.lg, bottom: frame.bottom + (wide ? space.xl : space.lg), alignItems: 'center', zIndex: 20 } as object}>
      {message ? (
        <Appear key={message.id} kind="pop" style={{ maxWidth: 520, width: wide ? undefined : '100%' }}>
          <View role={error ? 'alert' : undefined}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingLeft: space.lg, paddingRight: space.xs,
              borderRadius: radius.md, backgroundColor: colors.surfaceHigh, borderWidth: 1, borderColor: error ? `${colors.danger}88` : colors.border,
              boxShadow: '0 12px 32px rgba(0,0,0,0.5)' } as object}>
            <Ionicons name={error ? 'alert-circle' : 'checkmark-circle'} size={20} color={error ? colors.danger : colors.accent} />
            <Text style={{ flexShrink: 1, color: colors.text, fontSize: font.body, lineHeight: 20 }}>{message.text}</Text>
            {message.action ? (
              <Pressable accessibilityRole="button" onPress={() => { message.action!.onPress(); onDismiss(); }} hitSlop={6}
                style={({ hovered }: PressState) => ({ paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.sm,
                  backgroundColor: hovered ? colors.surface : 'transparent' })}>
                <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '700' }}>{message.action.label}</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel={dismissLabel} onPress={onDismiss} hitSlop={6}
              style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="close" size={18} color={colors.textDim} />
            </Pressable>
          </View>
        </Appear>
      ) : null}
    </View>
  );
}
