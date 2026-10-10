// A row's small action button: an icon and a word, raised in the accent for the main one (a brick's rows and the
// audiobooks' first, 2026).

import { ActivityIndicator, Pressable, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { IconName, PressState } from './kit';
import { colors, font, radius, space } from './theme';

/** A row's action: an icon and a word, raised in the accent for the main one. */
export function RowAction({ icon, title, label, onPress, accent = false, danger = false, busy = false }: {
  icon: IconName;
  title: string;
  /** Its accessible name: the action and the video's title. */
  label: string;
  onPress(): void;
  accent?: boolean;
  danger?: boolean;
  busy?: boolean;
}) {
  const fg = accent ? colors.accentText : danger ? colors.danger : colors.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={busy}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: space.md, borderRadius: radius.md,
        backgroundColor: accent ? colors.accent : hovered ? colors.surfaceHigh : 'transparent',
        borderWidth: accent ? 0 : 1, borderColor: colors.border, opacity: pressed ? 0.8 : 1,
      })}>
      {busy ? <ActivityIndicator size="small" color={fg} /> : <Ionicons name={icon} size={16} color={fg} />}
      <Text style={{ color: fg, fontSize: font.small, fontWeight: '700' }}>{title}</Text>
    </Pressable>
  );
}
