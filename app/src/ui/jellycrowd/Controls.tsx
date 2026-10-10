// Controls of the catalogue page: a search field, and a row of choice chips (films or
// series, the genres), in the look of the library's sort choice.

import { forwardRef, useState, type ReactNode } from 'react';
import { Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import type { PressState } from '../kit';
import { colors, font, pill, radius, space } from '../theme';

export const SearchField = forwardRef<TextInput, {
  value: string;
  onChange(text: string): void;
  onSubmit(): void;
  label: string;
  placeholder: string;
  onClear?(): void;
  clearLabel?: string;
}>(function SearchField({ value, onChange, onSubmit, label, placeholder, onClear, clearLabel }, ref) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: 720, backgroundColor: colors.surface,
      borderColor: focused ? colors.accent : colors.border, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md }}>
      <Ionicons name="search" size={20} color={colors.textDim} />
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChange}
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={colors.textDim}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        inputMode="search"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSubmitEditing={onSubmit}
        style={[{ flex: 1, color: colors.text, fontSize: font.body + 2, paddingVertical: space.md },
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
      />
      {onClear && value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={clearLabel} onPress={onClear} hitSlop={8}>
          <Ionicons name="close-circle" size={20} color={colors.textDim} />
        </Pressable>
      ) : null}
    </View>
  );
});

export function Chips<T extends string | number>({ label, options, value, onChange, scroll = false, leading }: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange(v: T): void;
  /** One line that scrolls sideways (many genres on a phone), rather than wrapping. */
  scroll?: boolean;
  /** Before a choice's label (a platform's logo). */
  leading?(value: T): ReactNode;
}) {
  const chips = options.map((o) => {
    const on = o.value === value;
    const before = leading?.(o.value) ?? null;
    return (
      <Pressable key={String(o.value)} role="radio" aria-checked={on} aria-label={o.label} onPress={() => onChange(o.value)}
        style={({ hovered }: PressState) => ({
          flexDirection: 'row', alignItems: 'center', gap: 6,
          paddingVertical: space.xs + 2, paddingLeft: before ? 5 : space.md, paddingRight: space.md, borderRadius: pill(999),
          backgroundColor: on ? colors.accent : hovered ? colors.surfaceHigh : colors.surface,
          borderWidth: 1, borderColor: on ? colors.accent : colors.border,
        })}>
        {before}
        <Text style={{ color: on ? colors.accentText : colors.text, fontSize: font.small, fontWeight: '600' }}>{o.label}</Text>
      </Pressable>
    );
  });
  if (scroll) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} role="radiogroup" aria-label={label}
        contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs }}>
        {chips}
      </ScrollView>
    );
  }
  return (
    <View role="radiogroup" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {chips}
    </View>
  );
}
