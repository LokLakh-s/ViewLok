// Form controls of the member's pages, in the look of the catalogue's search field: a
// labelled text field (one line or several), a day picker and a choice among many (the
// browser's own on the web, the phone's in the app: Pickers.tsx), a switch, and a message
// that a screen reader hears when it changes.

import { useState, type ReactNode } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import type { IconName, PressState } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { Label } from './FieldLabel';

const outline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

export { Label } from './FieldLabel';
// A day and a choice among many: the browser's own controls on the web, the phone's (Pickers.native.tsx) in the app.
export { DateField, SelectField } from './Pickers';

export function TextField({ label, hint, value, onChange, placeholder, multiline = false, type = 'text', invalid, maxLength, disabled }: {
  label: string;
  hint?: string | null;
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  multiline?: boolean;
  /** 'pin': a parent code, four digits, hidden as typed. */
  type?: 'text' | 'email' | 'pin';
  /** Said under the field, in red. */
  invalid?: string | null;
  maxLength?: number;
  disabled?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: space.sm, maxWidth: 560, opacity: disabled ? 0.5 : 1 }}>
      <Label hint={hint}>{label}</Label>
      <TextInput
        value={value}
        onChangeText={type === 'pin' ? (v) => onChange(v.replace(/\D/g, '').slice(0, 4)) : onChange}
        secureTextEntry={type === 'pin'}
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={colors.textDim}
        multiline={multiline}
        numberOfLines={multiline ? 4 : 1}
        maxLength={type === 'pin' ? 4 : maxLength}
        editable={!disabled}
        autoCapitalize={type === 'text' ? 'sentences' : 'none'}
        autoCorrect={type === 'text'}
        inputMode={type === 'email' ? 'email' : type === 'pin' ? 'numeric' : 'text'}
        {...(type === 'pin' ? { autoComplete: 'off' as const } : {})}
        aria-invalid={invalid ? true : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[{
          color: colors.text, fontSize: font.body, paddingVertical: space.md, paddingHorizontal: space.md, borderRadius: radius.md,
          backgroundColor: colors.bg, borderWidth: 1, borderColor: invalid ? colors.danger : focused ? colors.accent : colors.border,
          minHeight: multiline ? 104 : undefined, textAlignVertical: multiline ? 'top' : 'center',
        }, outline]}
      />
      {invalid ? <Text role="alert" style={{ color: colors.danger, fontSize: font.small }}>{invalid}</Text> : null}
    </View>
  );
}

/** A switch: its label, a hint, on or off. */
export function Toggle({ label, hint, value, onChange, disabled = false }: {
  label: string;
  hint?: string | null;
  value: boolean;
  onChange(v: boolean): void;
  disabled?: boolean;
}) {
  return (
    <Pressable role="switch" aria-checked={value} aria-disabled={disabled} accessibilityLabel={label} disabled={disabled}
      onPress={() => onChange(!value)}
      style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.sm, opacity: disabled ? 0.45 : 1,
        borderRadius: radius.sm, backgroundColor: hovered && !disabled ? colors.surfaceHigh : 'transparent', paddingHorizontal: space.xs })}>
      <View style={{ width: 40, height: 22, borderRadius: 11, padding: 2, marginTop: 1, backgroundColor: value ? colors.accent : colors.border, alignItems: value ? 'flex-end' : 'flex-start' }}>
        <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: value ? colors.accentText : colors.textDim }} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: font.body }}>{label}</Text>
        {hint ? <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

export type Tone = 'ok' | 'warn' | 'error';

/** A message after an action, always in the page so a screen reader hears it change. */
export function Message({ text, tone = 'ok' }: { text: string | null; tone?: Tone }) {
  const color = tone === 'error' ? colors.danger : tone === 'warn' ? colors.gold : colors.accent;
  return (
    <View aria-live="polite" role={tone === 'error' ? 'alert' : 'status'}>
      {text ? (
        <View style={{ flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: `${color}66`, backgroundColor: `${color}14`, maxWidth: 720 }}>
          <Ionicons name={tone === 'error' ? 'alert-circle' : tone === 'warn' ? 'information-circle' : 'checkmark-circle'} size={20} color={color} />
          <Text style={{ flex: 1, color: colors.text, fontSize: font.body, lineHeight: 21 }}>{text}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** A small text button (a secondary action in a row). */
export function TextButton({ title, onPress, icon, label, danger = false, disabled = false }: {
  title: string;
  onPress(): void;
  icon?: IconName;
  label?: string;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? colors.danger : colors.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled}
      style={({ hovered, pressed }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: space.sm, paddingHorizontal: space.md,
        borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignSelf: 'flex-start',
        backgroundColor: hovered && !disabled ? colors.surfaceHigh : 'transparent', opacity: disabled ? 0.45 : pressed ? 0.8 : 1 })}>
      {icon ? <Ionicons name={icon} size={16} color={color} /> : null}
      <Text style={{ color, fontSize: font.small, fontWeight: '700' }}>{title}</Text>
    </Pressable>
  );
}
