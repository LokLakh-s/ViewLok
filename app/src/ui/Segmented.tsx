// Two to four mutually exclusive choices side by side (a music app's Segmented): the chosen one
// raised on a recessed track, each with an optional count.

import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import type { PressState } from './kit';
import { colors, font, radius, space } from './theme';

export function Segmented<T extends string>({ label, value, options, onChange, stretch = false }: {
  /** The group's accessible name. */
  label: string;
  value: T;
  options: { value: T; label: string; count?: number; a11y?: string }[];
  onChange(v: T): void;
  /** Takes the whole width (a phone). */
  stretch?: boolean;
}) {
  return (
    <View role="radiogroup" aria-label={label}
      style={{ flexDirection: 'row', alignSelf: stretch ? 'stretch' : 'flex-start', backgroundColor: colors.surface, borderRadius: radius.md, padding: 3,
        borderWidth: 1, borderColor: colors.border }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} role="radio" aria-checked={on} aria-label={o.a11y ?? o.label} onPress={() => onChange(o.value)}
            style={({ hovered }: PressState) => ({
              flex: stretch ? 1 : undefined, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
              minHeight: 36, paddingHorizontal: space.md, borderRadius: Math.max(0, radius.md - 3),
              backgroundColor: on ? colors.surfaceHigh : hovered ? `${colors.surfaceHigh}88` : 'transparent',
              boxShadow: on ? '0 1px 2px rgba(0,0,0,0.35)' : undefined,
            } as object)}>
            <Text style={{ color: on ? colors.text : colors.textDim, fontSize: font.small, fontWeight: '600' }}>{o.label}</Text>
            {o.count !== undefined ? (
              <Text style={{ color: on ? colors.accent : colors.textDim, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'], opacity: on ? 1 : 0.75 }}>{o.count}</Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
