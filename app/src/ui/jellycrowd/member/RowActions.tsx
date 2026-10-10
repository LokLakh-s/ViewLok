// The actions of a row of « Mes médias », in sight rather than behind a « … » (asked 01/11/2026): small round icon
// buttons at the end of the row, their name under the mouse or the keyboard's focus (a bubble) and for screen readers.
// The group keeps one width whatever it holds, so that the columns of a list line up; a spinner in its place while
// the row's action runs.

import { useId, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import type { IconName, PressState } from '../../kit';
import { colors, radius, space } from '../../theme';

export const ACTION_SIZE = 44;
const GAP = 2;

/** The room `slots` buttons take (the group's fixed width). */
export const actionsWidth = (slots: number) => slots * ACTION_SIZE + Math.max(0, slots - 1) * GAP;

export interface RowActionProps {
  icon: IconName;
  /** Its name, in the bubble. */
  label: string;
  /** The accessible name (the name and the row's title: each button of a list says which row it acts on). */
  accessibilityLabel: string;
  onPress(): void;
  danger?: boolean;
  /** Another action runs: it waits. */
  disabled?: boolean;
  /** Why it cannot be done (over the quota): disabled, says why in its bubble and to screen readers. */
  blocked?: string | null;
}

export function RowAction({ icon, label, accessibilityLabel, onPress, danger = false, disabled = false, blocked = null }: RowActionProps) {
  const tipId = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const off = disabled || !!blocked;
  const color = danger ? colors.danger : colors.text;
  return (
    // The mouse is followed on the wrapper: a disabled button hears nothing, and the bubble must still say why.
    <View {...({ onPointerEnter: () => setHovered(true), onPointerLeave: () => setHovered(false) } as object)}>
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} aria-describedby={blocked ? tipId : undefined}
        disabled={off} onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={({ pressed }: PressState) => ({
          width: ACTION_SIZE, height: ACTION_SIZE, borderRadius: ACTION_SIZE / 2, alignItems: 'center', justifyContent: 'center',
          backgroundColor: (hovered || pressed) && !off ? (danger ? `${colors.danger}1f` : colors.surfaceHigh) : 'transparent',
          opacity: off ? 0.45 : 1, cursor: off ? 'default' : 'pointer',
        } as object)}>
        <Ionicons name={icon} size={20} color={hovered && !off ? color : danger ? colors.danger : colors.textDim} />
      </Pressable>
      {/* Always there for aria-describedby (a hidden node still describes), shown under the mouse or the focus. */}
      <Text id={tipId} role="tooltip"
        style={{ display: hovered || focused ? 'flex' : 'none', position: 'absolute', bottom: '100%', right: 0, marginBottom: space.xs, zIndex: 10,
          width: 'max-content', maxWidth: 240, padding: space.sm, borderRadius: radius.sm, backgroundColor: colors.surfaceHigh, borderWidth: 1, borderColor: colors.border,
          color: colors.text, fontSize: 12, lineHeight: 17, pointerEvents: 'none', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' } as object}>
        {blocked ? `${label} · ${blocked}` : label}
      </Text>
    </View>
  );
}

/**
 * The row's buttons, at the end of a group `slots` wide (the last one at the edge; null: as wide as what it holds, a
 * phone's room going to the title); a spinner while its action runs.
 */
export function RowActions({ actions, slots, busy, busyLabel }: { actions: readonly (RowActionProps | null)[]; slots: number | null; busy: boolean; busyLabel: string }) {
  const shown = actions.filter((a): a is RowActionProps => a !== null);
  const width = actionsWidth(slots ?? Math.max(shown.length, busy ? 1 : 0));
  if (busy) {
    return (
      <View role="progressbar" aria-label={busyLabel} style={{ width, height: ACTION_SIZE, alignItems: 'flex-end', justifyContent: 'center', paddingRight: (ACTION_SIZE - 20) / 2 }}>
        <ActivityIndicator size="small" color={colors.textDim} />
      </View>
    );
  }
  return (
    <View style={{ width, flexDirection: 'row', justifyContent: 'flex-end', gap: GAP }}>
      {shown.map((a) => <RowAction key={a.icon} {...a} />)}
    </View>
  );
}
