// Choices of a filter panel, in a music app's chips: several at once (genres, languages,
// studios…), each a checkbox; a long list shows its first ones (and every chosen one) with
// "Afficher tout", and a field to narrow it down.

import { useState, type ReactNode } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { PressState } from '../kit';
import { colors, font, pill, radius, space } from '../theme';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  /** Before the label (a platform's logo). */
  leading?: ReactNode;
}

/** One choice that is on or off. */
export function CheckChip({ label, on, onPress, leading, onFocus }: {
  label: string;
  on: boolean;
  onPress(): void;
  leading?: ReactNode;
  /** Focused (from the keyboard): a folded row unfolds so that it is seen. */
  onFocus?(): void;
}) {
  return (
    <Pressable role="checkbox" aria-checked={on} aria-label={label} onPress={onPress} onFocus={onFocus}
      style={({ hovered }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: space.xs + 2, paddingLeft: leading ? 5 : on ? space.sm + 2 : space.md, paddingRight: space.md,
        borderRadius: pill(999), borderWidth: 1, borderColor: on ? colors.accent : colors.border,
        backgroundColor: on ? colors.accent : hovered ? colors.surfaceHigh : colors.surface,
      })}>
      {leading}
      {on && !leading ? <Ionicons name="checkmark" size={14} color={colors.accentText} /> : null}
      <Text numberOfLines={1} style={{ color: on ? colors.accentText : colors.text, fontSize: font.small, fontWeight: '600', maxWidth: 240 }}>{label}</Text>
    </Pressable>
  );
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function MultiChips<T extends string>({ label, options, selected, onToggle, collapseAfter = 16 }: {
  /** The group's name (the section's title). */
  label: string;
  options: readonly ChoiceOption<T>[];
  selected: readonly T[];
  onToggle(value: T): void;
  /** How many show before "Afficher tout"; a field to narrow them down comes with it. */
  collapseAfter?: number;
}) {
  const [all, setAll] = useState(false);
  const [needle, setNeedle] = useState('');
  const [focused, setFocused] = useState(false);
  const long = options.length > collapseAfter;
  const matching = needle.trim() ? options.filter((o) => fold(o.label).includes(fold(needle.trim()))) : options;
  const folded = long && !all && !needle.trim();
  // Folded: the first ones, and every chosen one (a choice is never out of sight).
  const shown = folded ? matching.filter((o, i) => i < collapseAfter || selected.includes(o.value)) : matching;
  return (
    <View style={{ gap: space.sm }}>
      {long && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.bg, borderRadius: radius.md, paddingHorizontal: space.md,
          borderWidth: 1, borderColor: focused ? colors.accent : colors.border }}>
          <Ionicons name="search" size={16} color={colors.textDim} />
          <TextInput value={needle} onChangeText={setNeedle} accessibilityLabel={t('search.filters.find', { name: label })}
            placeholder={t('search.filters.findPlaceholder')} placeholderTextColor={colors.textDim} autoCapitalize="none" autoCorrect={false}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            style={[{ flex: 1, color: colors.text, fontSize: font.small, paddingVertical: space.sm }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]} />
        </View>
      )}
      <View role="group" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {shown.map((o) => <CheckChip key={o.value} label={o.label} leading={o.leading} on={selected.includes(o.value)} onPress={() => onToggle(o.value)} />)}
      </View>
      {needle.trim() && !matching.length ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('search.filters.noMatch')}</Text> : null}
      {long && !needle.trim() ? (
        <Pressable accessibilityRole="button" onPress={() => setAll((v) => !v)} aria-expanded={all}
          style={({ hovered }: PressState) => ({ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: space.sm,
            marginLeft: -space.sm, borderRadius: radius.sm, backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
          <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '700' }}>
            {all ? t('search.filters.showLess') : t('search.filters.showAll', { count: options.length })}
          </Text>
          <Ionicons name={all ? 'chevron-up' : 'chevron-down'} size={14} color={colors.accent} />
        </Pressable>
      ) : null}
    </View>
  );
}
