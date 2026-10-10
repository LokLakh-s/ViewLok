// A titled row of cards that scrolls sideways. On a wide screen, arrows scroll it a
// page at a time (a mouse has no sideways wheel); the keyboard just tabs through the
// cards, the browser bringing each into view. None on a TV (asked 24/11/2026): the remote
// moves from card to card, the row following, and the arrows were stops on its way
// between the rows (a TV bench, run 45312717801). In the desktop app's TV mode (lib/tvMode.ts), room around the
// cards for the ring around the one chosen (ui/webStyles.ts), the row where it was (Banc Steam, 01/12/2026).

import { useRef, useState, type ReactNode } from 'react';
import { ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { TV_LAYOUT } from '@/lib/auth/onTv';
import { WEB_TV } from '@/lib/tvMode';
import { t } from '@/i18n';
import { IconButton, SectionTitle, type PressState } from './kit';
import { useGutter, useWide } from './layout';
import { colors, font, radius, space } from './theme';

/** A link-like action at the end of a row's title ("Voir plus"). */
export interface RowAction {
  title: string;
  /** Accessible name, when it says more than the title. */
  label?: string;
  onPress(): void;
}

export function Row({ title, children, leading, action }: {
  title: string;
  children: ReactNode;
  /** Before the title (a platform's logo). */
  leading?: ReactNode;
  action?: RowAction;
}) {
  const wide = useWide();
  const gutter = useGutter();
  const ref = useRef<ScrollView>(null);
  const [view, setView] = useState({ x: 0, width: 0, content: 0 });
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    setView({ x: contentOffset.x, width: layoutMeasurement.width, content: contentSize.width });
  };
  const page = (dir: -1 | 1) => ref.current?.scrollTo({ x: Math.max(0, view.x + dir * view.width * 0.8), animated: true });
  const canBack = view.x > 4;
  const canForward = view.content - view.width - view.x > 4;
  /** Above and below the cards: the ring's room in the TV mode (3 px apart, 4 px wide). */
  const around = WEB_TV ? space.md : space.xs;
  return (
    <View role="region" aria-label={title} style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: gutter, gap: space.sm }}>
        {leading}
        <View style={{ flexShrink: 1 }}><SectionTitle>{title}</SectionTitle></View>
        {action && (
          <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={6}
            style={({ hovered }: PressState) => ({ paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: radius.sm, backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
            <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '700' }}>{action.title}</Text>
          </Pressable>
        )}
        <View style={{ flex: 1 }} />
        {wide && !TV_LAYOUT && (canBack || canForward) && (
          <>
            <View style={{ opacity: canBack ? 1 : 0.3 }} pointerEvents={canBack ? 'auto' : 'none'}>
              <IconButton icon="chevron-back" size={34} label={t('browse.row.scrollBack', { title })} onPress={() => page(-1)} />
            </View>
            <View style={{ opacity: canForward ? 1 : 0.3 }} pointerEvents={canForward ? 'auto' : 'none'}>
              <IconButton icon="chevron-forward" size={34} label={t('browse.row.scrollForward', { title })} onPress={() => page(1)} />
            </View>
          </>
        )}
      </View>
      <ScrollView
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        onContentSizeChange={(w) => setView((v) => ({ ...v, content: w }))}
        onLayout={(e) => { const w = e.nativeEvent.layout.width; setView((v) => ({ ...v, width: w })); }}
        scrollEventThrottle={64}
        style={{ marginVertical: space.xs - around }}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingVertical: around, gap: wide ? space.lg : space.md }}
      >
        {children}
      </ScrollView>
    </View>
  );
}
