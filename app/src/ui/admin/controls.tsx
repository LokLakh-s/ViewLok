// Small controls of the admin screens: chips, tabs, compact buttons, badges, text
// fields, checkboxes, a drop-down list, and cards. Same look as the rest of the app
// (ui/theme.ts); every control has its role and accessible name.

import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import type { IconName, PressState } from '../kit';
import { colors, font, pill, radius, space, themed } from '../theme';

const webOnly = (style: object) => (Platform.OS === 'web' ? style : null);

/** One choice among a few, as a row of chips (a radio group). */
export function ChoiceChips<T extends string | number>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange(value: T): void;
}) {
  return (
    <View role="radiogroup" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} role="radio" aria-checked={on} onPress={() => onChange(o.value)}
            style={({ hovered }: PressState) => ({
              paddingVertical: space.xs + 2, paddingHorizontal: space.md, borderRadius: pill(999), borderWidth: 1,
              backgroundColor: on ? colors.accent : hovered ? colors.surfaceHigh : colors.surface,
              borderColor: on ? colors.accent : colors.border,
            })}>
            <Text style={{ color: on ? colors.accentText : colors.text, fontSize: font.small, fontWeight: '600' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Sub-views of a section (a tab list); the content below is the selected tab's. */
export function SubTabs<T extends string>({ label, value, tabs, onChange }: {
  label: string;
  value: T;
  tabs: { value: T; label: string }[];
  onChange(value: T): void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
      <View role="tablist" aria-label={label} style={{ flexDirection: 'row', gap: space.xs, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        {tabs.map((tab) => {
          const on = tab.value === value;
          return (
            <Pressable key={tab.value} role="tab" aria-selected={on} onPress={() => onChange(tab.value)}
              style={({ hovered }: PressState) => ({
                paddingVertical: space.sm, paddingHorizontal: space.md, marginBottom: -1,
                borderBottomWidth: 2, borderBottomColor: on ? colors.accent : 'transparent',
                backgroundColor: hovered && !on ? colors.surface : 'transparent', borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm,
              })}>
              <Text style={{ color: on ? colors.text : colors.textDim, fontSize: font.body, fontWeight: on ? '700' : '500' }}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

export type ButtonKind = 'primary' | 'secondary' | 'danger' | 'ok';

/** A compact button for a row of actions. */
export function SmallButton({ title, onPress, kind = 'secondary', icon, busy = false, disabled = false, label }: {
  title: string;
  onPress(): void;
  kind?: ButtonKind;
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  /** Accessible name when the title alone is not enough (which row it acts on). */
  label?: string;
}) {
  const filled = kind === 'primary' || kind === 'ok';
  const fg = filled ? colors.accentText : kind === 'danger' ? colors.danger : colors.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? title} aria-disabled={busy || disabled} disabled={busy || disabled} onPress={onPress}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, minHeight: 36,
        paddingVertical: space.xs + 2, paddingHorizontal: space.md, borderRadius: radius.sm, borderWidth: 1,
        backgroundColor: filled ? colors.accent : hovered ? colors.surfaceHigh : 'transparent',
        borderColor: filled ? colors.accent : kind === 'danger' ? `${colors.danger}88` : colors.border,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
      })}>
      {busy ? <ActivityIndicator size="small" color={fg} /> : icon ? <Ionicons name={icon} size={16} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: font.small, fontWeight: '700' }}>{title}</Text>
    </Pressable>
  );
}

export type Tone = 'gold' | 'accent' | 'danger' | 'neutral' | 'solid';

const TONES: Record<Tone, { bg: string; fg: string; border: string }> = themed(() => ({
  gold: { bg: `${colors.gold}22`, fg: colors.gold, border: `${colors.gold}66` },
  accent: { bg: `${colors.accent}1f`, fg: colors.accent, border: `${colors.accent}66` },
  danger: { bg: `${colors.danger}1f`, fg: colors.danger, border: `${colors.danger}66` },
  neutral: { bg: colors.surfaceHigh, fg: colors.textDim, border: colors.border },
  solid: { bg: colors.accent, fg: colors.accentText, border: colors.accent },
}));

/** A short state label (a request's status, "Hidden"…). */
export function Badge({ text, tone = 'neutral', hint }: { text: string; tone?: Tone; hint?: string }) {
  const c = TONES[tone];
  return (
    <View accessibilityLabel={hint ? `${text}. ${hint}` : undefined}
      style={{ paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: pill(999), backgroundColor: c.bg, borderWidth: 1, borderColor: c.border, alignSelf: 'flex-start' }}>
      <Text style={{ color: c.fg, fontSize: font.small - 1, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

/** A labelled text field (the label is visible and is its accessible name). */
export function TextField({ label, value, onChangeText, placeholder, hint, multiline = false, hideLabel = false, onSubmit, autoFocus }: {
  label: string;
  value: string;
  onChangeText(text: string): void;
  placeholder?: string;
  hint?: string;
  multiline?: boolean;
  /** For a field whose purpose shows around it (a filter): the label stays its accessible name. */
  hideLabel?: boolean;
  onSubmit?(): void;
  autoFocus?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: space.xs, flexGrow: 1 }}>
      {!hideLabel && <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{label}</Text>}
      <TextInput value={value} onChangeText={onChangeText} accessibilityLabel={label} placeholder={placeholder} placeholderTextColor={colors.textDim}
        multiline={multiline} numberOfLines={multiline ? 4 : 1} autoFocus={autoFocus} onSubmitEditing={onSubmit}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={[{ color: colors.text, fontSize: font.body, backgroundColor: colors.surface, borderWidth: 1, borderRadius: radius.sm,
          borderColor: focused ? colors.accent : colors.border, paddingVertical: space.sm, paddingHorizontal: space.md,
          minHeight: multiline ? 96 : 40, textAlignVertical: multiline ? 'top' : 'center' }, webOnly({ outlineStyle: 'none' })]} />
      {hint ? <Text style={{ color: colors.textDim, fontSize: font.small - 1 }}>{hint}</Text> : null}
    </View>
  );
}

/** `hideLabel`: the label read aloud only, where a column's header already says it (Utilisateurs › Stockage's Verrouillé). */
export function Checkbox({ label, checked, onChange, hideLabel = false }: { label: string; checked: boolean; onChange(checked: boolean): void; hideLabel?: boolean }) {
  return (
    <Pressable role="checkbox" aria-checked={checked} accessibilityLabel={label} onPress={() => onChange(!checked)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs }}>
      <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 2, alignItems: 'center', justifyContent: 'center',
        borderColor: checked ? colors.accent : colors.textDim, backgroundColor: checked ? colors.accent : 'transparent' }}>
        {checked && <Ionicons name="checkmark" size={14} color={colors.accentText} />}
      </View>
      {hideLabel ? null : <Text style={{ color: colors.text, fontSize: font.body, flexShrink: 1 }}>{label}</Text>}
    </Pressable>
  );
}

/**
 * A drop-down list: a button showing the choice, opening the options right under it (in
 * the flow of the page, so a list near the bottom is never cut off). Escape or a click
 * elsewhere closes it. The options scroll inside the page: on Android only with
 * nestedScrollEnabled, else the page takes the finger and the list never moves (a member,
 * 15/11/2026: the audio languages of Réglages › Lecture).
 */
export function SelectMenu({ label, value, options, onChange, placeholder, minWidth = 200 }: {
  label: string;
  value: string | null;
  options: { value: string; label: string }[];
  onChange(value: string): void;
  placeholder: string;
  minWidth?: number;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <View style={{ zIndex: open ? 20 : 1, minWidth }}>
      {open && <Pressable accessible={false} onPress={() => setOpen(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, cursor: 'default' } as object} />}
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} : ${current?.label ?? placeholder}`} aria-haspopup="true" aria-expanded={open}
        onPress={() => setOpen((o) => !o)}
        style={({ hovered }: PressState) => ({
          flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.sm,
          borderWidth: 1, borderColor: open ? colors.accent : colors.border, backgroundColor: hovered ? colors.surfaceHigh : colors.surface,
        })}>
        <Text numberOfLines={1} style={{ flex: 1, color: current ? colors.text : colors.textDim, fontSize: font.body }}>{current?.label ?? placeholder}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textDim} />
      </Pressable>
      {open && (
        <View role="radiogroup" aria-label={label}
          style={{ marginTop: space.xs, backgroundColor: colors.surface, borderColor: colors.border,
            borderWidth: 1, borderRadius: radius.sm, boxShadow: '0 12px 32px rgba(0,0,0,0.5)', overflow: 'hidden' } as object}>
          <ScrollView style={{ maxHeight: 278 }} nestedScrollEnabled>
            {options.map((o) => {
              const on = o.value === value;
              return (
                <Pressable key={o.value} role="radio" aria-checked={on} onPress={() => { setOpen(false); onChange(o.value); }}
                  style={({ hovered }: PressState) => ({ paddingVertical: space.sm, paddingHorizontal: space.md,
                    backgroundColor: on ? colors.surfaceHigh : hovered ? colors.border : 'transparent' })}>
                  <Text style={{ color: colors.text, fontSize: font.body, fontWeight: on ? '700' : '400' }}>{o.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

/** A framed block (a request, a poll…). */
export function Card({ children, dim = false, label }: { children: ReactNode; dim?: boolean; label?: string }) {
  return (
    <View role={label ? 'group' : undefined} aria-label={label}
      style={{ backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: space.lg, gap: space.sm,
        opacity: dim ? 0.6 : 1 }}>
      {children}
    </View>
  );
}

/** Secondary text (who, when, how much). */
export function Meta({ children }: { children: ReactNode }) {
  return <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19 }}>{children}</Text>;
}

/** A row of actions that wraps on a narrow screen. */
export function Actions({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>{children}</View>;
}

export function Heading({ children, level = 2 }: { children: ReactNode; level?: 2 | 3 }) {
  return (
    <Text accessibilityRole="header"
      style={{ color: colors.text, fontSize: level === 2 ? font.title - 2 : font.body + 2, fontWeight: '700' }}>
      {children}
    </Text>
  );
}
