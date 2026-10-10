// The genres above a grid (Recherche's two modes, the libraries, "J'aime"), several at once; "Tous" (on when none is)
// takes them all off. On a computer they wrap, two lines at first and "Tous les genres" for the rest (asked
// 15/10/2026: on a low screen, a single line cut most of them off, with nothing to scroll it by a mouse); on a
// phone, one line that the finger scrolls sideways.

import { useState } from 'react';
import { ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { PressState } from '../kit';
import { finePointer, useWide } from '../layout';
import { colors, font, radius, space } from '../theme';
import { CheckChip } from './Choices';

export interface GenreOption<T extends string | number> {
  value: T;
  label: string;
}

/** Lines shown before "Tous les genres". */
const LINES = 2;

export function GenreRow<T extends string | number>({ label, allLabel, options, selected, onToggle, onAll }: {
  /** The group's name for a screen reader. */
  label: string;
  /** "Tous". */
  allLabel: string;
  options: readonly GenreOption<T>[];
  selected: readonly T[];
  onToggle(value: T): void;
  onAll(): void;
}) {
  const wide = useWide();
  const [open, setOpen] = useState(false);
  // One chip's height and the whole group's, to know whether it goes beyond two lines.
  const [chip, setChip] = useState(0);
  const [height, setHeight] = useState(0);
  const chips = [
    <CheckChip key="all" label={allLabel} on={selected.length === 0} onPress={onAll} onFocus={() => setOpen(true)} />,
    ...options.map((o) => (
      <CheckChip key={String(o.value)} label={o.label} on={selected.includes(o.value)} onPress={() => onToggle(o.value)} onFocus={() => setOpen(true)} />
    )),
  ];
  if (!wide && !finePointer) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} role="group" aria-label={label}
        contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs }}>
        {chips}
      </ScrollView>
    );
  }
  const gap = space.sm;
  const folded = chip > 0 ? chip * LINES + gap * (LINES - 1) : null;
  const overflows = folded !== null && height > folded + 1;
  return (
    <View style={{ gap: space.xs, paddingVertical: space.xs }}>
      <View style={{ maxHeight: open || folded === null ? undefined : folded, overflow: 'hidden' }}>
        <View role="group" aria-label={label} onLayout={(e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height)}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
          <View onLayout={(e: LayoutChangeEvent) => setChip(e.nativeEvent.layout.height)}>{chips[0]}</View>
          {chips.slice(1)}
        </View>
      </View>
      {overflows ? (
        <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen((v) => !v)}
          style={({ hovered }: PressState) => ({ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4,
            paddingHorizontal: space.sm, marginLeft: -space.sm, borderRadius: radius.sm, backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
          <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '700' }}>
            {open ? t('search.filters.lessGenres') : `${t('search.filters.moreGenres')} (${options.length})`}
          </Text>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={colors.accent} />
        </Pressable>
      ) : null}
    </View>
  );
}
