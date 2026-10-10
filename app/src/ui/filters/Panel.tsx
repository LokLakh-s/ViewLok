// A panel of filters (Recherche, both modes): on a computer a drawer from the right (the
// grid stays in sight, it follows each change), on a phone a sheet from the bottom. Each
// change applies at once and goes in the address; Escape, the close button, the button at
// the bottom or a click outside close it. Its sections are the caller's.
//
// On a low screen (asked 15/10/2026: a member had to zoom out to see them), the sections sit
// closer, and while more of them are below, "Plus de filtres" says so over the panel's foot
// (and scrolls to them).

import { useRef, useState, type ReactNode } from 'react';
import { Modal, ScrollView, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { TextButton } from '../jellycrowd/member/Fields';
import { Button, IconButton, type PressState } from '../kit';
import { useWide } from '../layout';
import { colors, font, pill, radius, space } from '../theme';
import { useViewport } from '@/lib/uiScale';

/** Below this window height, the sections sit closer. */
const LOW = 720;

/** The panel's entrance (react-native-web's CSS keyframes). */
const enter = (wide: boolean) => ({
  animationKeyframes: [{ from: { opacity: 0, transform: wide ? 'translateX(32px)' : 'translateY(48px)' }, to: { opacity: 1, transform: 'none' } }],
  animationDuration: '200ms',
  animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
}) as object;

/** A titled block of the panel (its control carries the name for a screen reader). */
export function PanelSection({ title, note, children }: { title: string; note?: string | null; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{title}</Text>
      {children}
      {note ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{note}</Text> : null}
    </View>
  );
}

export function FilterPanel({ title, onClose, onReset, doneLabel, children }: {
  title: string;
  onClose(): void;
  /** "Réinitialiser", when something can be reset. */
  onReset?: (() => void) | null;
  /** The bottom button ("Voir les résultats", "Voir les 24 titres"). */
  doneLabel: string;
  children: ReactNode;
}) {
  const wide = useWide();
  const { height } = useViewport();
  const insets = useSafeAreaInsets();
  const low = height < LOW;
  const scroller = useRef<ScrollView>(null);
  // How far down the reader is, and how much there is: "Plus de filtres" while more is below.
  const [view, setView] = useState({ y: 0, height: 0, content: 0 });
  const below = view.height > 0 && view.content - (view.y + view.height) > 24;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    setView({ y: contentOffset.y, height: layoutMeasurement.height, content: contentSize.height });
  };
  const panel = wide
    ? { position: 'absolute', top: insets.top, right: insets.right, bottom: insets.bottom, width: 400, maxWidth: '100%', borderLeftWidth: 1 }
    : { width: '100%', maxHeight: Math.min(height * 0.9, height - insets.top), borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderTopWidth: 1 };
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose} {...({ 'aria-label': title } as object)}>
      <View style={{ flex: 1, backgroundColor: wide ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.6)', justifyContent: 'flex-end',
        paddingLeft: wide ? 0 : insets.left, paddingRight: wide ? 0 : insets.right }}>
        <Pressable accessible={false} onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, cursor: 'default' } as object} />
        <View style={[{ backgroundColor: colors.surface, borderColor: colors.border, boxShadow: '0 24px 64px rgba(0,0,0,0.6)', overflow: 'hidden' } as object, panel as object, enter(wide)]}>
          {!wide && (
            <View style={{ alignItems: 'center', paddingTop: space.sm }}>
              <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border }} />
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md, paddingLeft: space.lg, paddingRight: space.md,
            borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text accessibilityRole="header" style={{ flex: 1, color: colors.text, fontSize: font.title - 4, fontWeight: '800' }}>{title}</Text>
            {onReset ? <TextButton icon="refresh" title={t('explore.filters.reset')} onPress={onReset} /> : null}
            <IconButton icon="close" label={t('explore.filters.close')} onPress={onClose} />
          </View>
          <View style={{ flexShrink: 1 }}>
            <ScrollView ref={scroller} style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" scrollEventThrottle={64} onScroll={onScroll}
              onLayout={(e: LayoutChangeEvent) => { const h = e.nativeEvent.layout.height; setView((v) => ({ ...v, height: h })); }}
              onContentSizeChange={(_w: number, h: number) => setView((v) => ({ ...v, content: h }))}
              contentContainerStyle={{ padding: low ? space.md : space.lg, gap: low ? space.lg : space.xl }}>
              {children}
            </ScrollView>
            {below ? (
              <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', paddingBottom: space.sm, paddingTop: space.xl,
                backgroundImage: `linear-gradient(to bottom, ${colors.surface}00, ${colors.surface})` } as object}>
                <Pressable accessibilityRole="button" accessibilityLabel={t('explore.filters.moreBelowLabel')}
                  onPress={() => scroller.current?.scrollTo({ y: view.y + view.height * 0.7, animated: true })}
                  style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: space.md,
                    borderRadius: pill(999), borderWidth: 1, borderColor: colors.border, backgroundColor: hovered ? colors.surfaceHigh : colors.bg,
                    boxShadow: '0 4px 14px rgba(0,0,0,0.35)' } as object)}>
                  <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{t('explore.filters.moreBelow')}</Text>
                  <Ionicons name="chevron-down" size={15} color={colors.accent} />
                </Pressable>
              </View>
            ) : null}
          </View>
          {/* Above Android's navigation bar, the panel's colour going on under it (as ui/jellycrowd/member/Modal.tsx). */}
          <View style={{ padding: space.lg, paddingTop: space.md, paddingBottom: space.lg + (wide ? 0 : insets.bottom), borderTopWidth: 1, borderTopColor: colors.border }}>
            <Button title={doneLabel} onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
