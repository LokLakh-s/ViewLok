// The sign-in screen's fields and its small text buttons.

import { forwardRef, useState } from 'react';
import { Platform, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { PressState } from '@/ui/kit';
import { Pressable } from '@/ui/Pressable';
import { colors, font, radius, space } from '@/ui/theme';

const webOnly = (style: object) => (Platform.OS === 'web' ? style : null);

/** A labelled field; `secret`: a password, hidden until its eye is pressed. */
export const SignInField = forwardRef<TextInput, {
  label: string;
  value: string;
  onChangeText(text: string): void;
  onSubmit(): void;
  autoComplete?: TextInputProps['autoComplete'];
  placeholder?: string;
  secret?: boolean;
  url?: boolean;
}>(function SignInField({ label, value, onChangeText, onSubmit, autoComplete, placeholder, secret = false, url = false }, ref) {
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  return (
    <View style={{ gap: space.xs }}>
      <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderRadius: radius.md, borderColor: focused ? colors.accent : colors.border }}>
        <TextInput ref={ref} value={value} onChangeText={onChangeText} accessibilityLabel={label} placeholder={placeholder} placeholderTextColor={colors.textDim}
          autoCapitalize="none" autoCorrect={false} autoComplete={autoComplete} secureTextEntry={secret && !visible} inputMode={url ? 'url' : undefined}
          onSubmitEditing={onSubmit} submitBehavior="submit" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          style={[{ flex: 1, minWidth: 0, minHeight: 46, color: colors.text, fontSize: font.body, paddingHorizontal: space.md }, webOnly({ outlineStyle: 'none' })]} />
        {secret ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t(visible ? 'auth.jellyfin.hidePassword' : 'auth.jellyfin.showPassword')} onPress={() => setVisible((v) => !v)}
            style={{ padding: space.md }}>
            <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.textDim} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

export function TextButton({ title, onPress }: { title: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6} style={({ pressed }: PressState) => ({ padding: space.xs, opacity: pressed ? 0.7 : 1 })}>
      {({ hovered }: PressState) => (
        <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '600', textDecorationLine: hovered ? 'underline' : 'none' }}>{title}</Text>
      )}
    </Pressable>
  );
}
