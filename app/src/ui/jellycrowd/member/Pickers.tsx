// A day, a day and a time, and a choice among many, on the web: the browser's own controls (an <input type="date"> or
// "datetime-local", a <select>).
// The app has its own (Pickers.native.tsx): React Native draws no HTML element, and stops the app on one.

import { createElement } from 'react';
import { View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { PressState } from '../../kit';
import { colors, font, isLight, radius, space } from '../../theme';
import { Label } from './FieldLabel';

/** A day ("yyyy-MM-dd"), with the browser's own picker (web). */
export function DateField({ label, hint, value, onChange, min, compact = false }: {
  label: string;
  hint?: string | null;
  value: string;
  onChange(v: string): void;
  min?: string;
  compact?: boolean;
}) {
  const input = createElement('input', {
    type: 'date',
    value,
    min,
    'aria-label': label,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    style: {
      colorScheme: isLight() ? 'light' : 'dark', background: colors.bg, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: radius.md,
      padding: compact ? '6px 10px' : '10px 12px', fontSize: font.body, fontFamily: 'inherit', maxWidth: '100%',
    },
  });
  if (compact) return input;
  return (
    <View style={{ gap: space.sm }}>
      <Label hint={hint}>{label}</Label>
      <View style={{ alignSelf: 'flex-start' }}>{input}</View>
    </View>
  );
}

/** A choice among many (the browser's own list, web): a label and the options. */
export function SelectField({ label, hint, value, onChange, options }: {
  label: string;
  hint?: string | null;
  value: string;
  onChange(v: string): void;
  options: { value: string; label: string }[];
}) {
  const select = createElement('select', {
    value,
    'aria-label': label,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    style: {
      colorScheme: isLight() ? 'light' : 'dark', background: colors.bg, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: radius.md,
      padding: '10px 12px', fontSize: font.body, fontFamily: 'inherit', maxWidth: '100%', minWidth: 200,
    },
  }, options.map((o) => createElement('option', { key: o.value, value: o.value }, o.label)));
  return (
    <View style={{ gap: space.sm }}>
      <Label hint={hint}>{label}</Label>
      <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>{select}</View>
    </View>
  );
}

/** A day and a time ("yyyy-MM-ddTHH:mm", this device's time), with the browser's own picker (web); a value set may be cleared. */
export function DateTimeField({ label, hint, value, onChange, min, bare = false }: {
  label: string;
  hint?: string | null;
  value: string;
  onChange(v: string): void;
  min?: string;
  /** Without its label and hint (the form draws its own): the field and its clearing only. */
  bare?: boolean;
}) {
  const input = createElement('input', {
    type: 'datetime-local',
    value,
    min,
    'aria-label': label,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    style: {
      colorScheme: isLight() ? 'light' : 'dark', background: colors.bg, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: radius.md,
      padding: '10px 12px', fontSize: font.body, fontFamily: 'inherit', maxWidth: '100%',
    },
  });
  const field = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start', maxWidth: '100%' }}>
      {input}
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.clearDate', { label })} hitSlop={8} onPress={() => onChange('')}
          style={({ pressed, hovered }: PressState) => ({ padding: space.xs, borderRadius: radius.sm, opacity: pressed ? 0.6 : hovered ? 0.8 : 1 })}>
          <Ionicons name="close-circle" size={20} color={colors.textDim} />
        </Pressable>
      ) : null}
    </View>
  );
  if (bare) return field;
  return (
    <View style={{ gap: space.sm }}>
      <Label hint={hint}>{label}</Label>
      {field}
    </View>
  );
}
