// Recherche's grids, both modes: the posters' shapes while a page loads (rather than a
// spinner), and an empty grid that says why and what to do next (a music app's empty states).

import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Appear } from '../Appear';
import type { IconName } from '../kit';
import { Bone, Pulse } from '../Skeleton';
import { colors, font, radius, space } from '../theme';

/** Poster-shaped placeholders, in the grid's own columns (`row`: one line, cut at the edge, as a row of cards). */
export function GridSkeleton({ count, cardWidth, gap, label, row = false }: { count: number; cardWidth: number; gap: number; label: string; row?: boolean }) {
  return (
    <Pulse label={label}>
      <View style={{ flexDirection: 'row', flexWrap: row ? 'nowrap' : 'wrap', overflow: 'hidden', columnGap: gap, rowGap: gap + space.sm }}>
        {Array.from({ length: count }, (_, i) => (
          <View key={i} style={{ width: cardWidth, gap: space.xs + 2 }}>
            <Bone width={cardWidth} height={Math.round(cardWidth * 1.5)} rounded={radius.sm} />
            <Bone width="78%" height={11} />
            <Bone width="42%" height={9} />
          </View>
        ))}
      </View>
    </Pulse>
  );
}

/** Nothing to show: an icon, why, and the ways out. */
export function EmptyGrid({ icon, text, hint, children }: { icon: IconName; text: string; hint?: string | null; children?: ReactNode }) {
  return (
    <Appear>
      <View role="group" aria-label={text} style={{ alignItems: 'center', gap: space.md, paddingVertical: space.xxl, paddingHorizontal: space.lg,
        borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={28} color={colors.accent} />
        </View>
        <Text style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700', lineHeight: 22, textAlign: 'center', maxWidth: 440 }}>{text}</Text>
        {hint ? <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19, textAlign: 'center', maxWidth: 440 }}>{hint}</Text> : null}
        {children ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm, paddingTop: space.xs }}>{children}</View> : null}
      </View>
    </Appear>
  );
}
