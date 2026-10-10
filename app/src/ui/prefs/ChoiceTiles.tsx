// Choices as tiles (21/10/2026, asked: settings pages less bare than a list of round buttons): each one a card with
// what it looks like on top ("Bonjour", "Aa" at its size…), its name and a line under it; the chosen one framed in
// the accent with a tick. A radio group to screen readers. Réglages › Langue and › Taille de l'interface.

import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import type { PressState } from '../kit';
import { colors, font, radius, space } from '../theme';

export function ChoiceTiles({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View role="radiogroup" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
      {children}
    </View>
  );
}

export function ChoiceTile({ label, detail, checked, onPress, width = 200, lang, children }: {
  label: string;
  detail?: string;
  checked: boolean;
  onPress(): void;
  /** The tile's width (it grows to share a row). */
  width?: number;
  /** The label's language, when it is a language's own name. */
  lang?: string;
  /** What the choice looks like. */
  children: ReactNode;
}) {
  return (
    <Pressable role="radio" aria-checked={checked} accessibilityLabel={detail ? `${label}. ${detail}` : label} onPress={onPress}
      style={({ hovered, pressed }: PressState) => ({
        flexGrow: 1, flexShrink: 1, flexBasis: width, minWidth: Math.min(width, 140), maxWidth: width * 1.6,
        borderRadius: radius.md, overflow: 'hidden', borderWidth: 2,
        borderColor: checked ? colors.accent : hovered ? colors.textDim : colors.border,
        backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1,
      })}>
      <View style={{ height: 88, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceHigh }}>
        {children}
        {checked ? (
          <View style={{ position: 'absolute', top: 8, right: 8, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent }}>
            <Ionicons name="checkmark" size={15} color={colors.accentText} />
          </View>
        ) : null}
      </View>
      <View style={{ gap: 2, paddingHorizontal: space.md, paddingVertical: space.sm }}>
        <Text {...(lang ? { lang } : null)} style={{ color: colors.text, fontSize: font.body, fontWeight: checked ? '800' : '600' }}>{label}</Text>
        {detail ? <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{detail}</Text> : null}
      </View>
    </Pressable>
  );
}
