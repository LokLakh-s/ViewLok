// A slider for a level (the subtitles' place and offset in the player's sheets, in "Réglages"): a finger presses or
// slides along it; a screen reader moves it a step at a time (an "adjustable" element). The web's: LevelSlider.tsx.

import { useRef, useState } from 'react';
import { View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import type { LevelSliderProps } from './levelSliderProps';
import { colors, playerColors } from './theme';

/** Dragged within this share of the track from the mark: held on it. */
const MARK_PULL = 0.03;

export function LevelSlider({ label, value, min = 0, max, step, bigStep, mark, valueText, onScrub, onCommit, player }: LevelSliderProps) {
  const width = useRef(1);
  const [drag, setDrag] = useState<number | null>(null);
  const c = player ? playerColors : colors;
  const span = max > min ? max - min : 0;
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  // The touch is the track's own (its parts take none): its x is from the track's left.
  const at = (e: GestureResponderEvent) => {
    const v = clamp(min + (e.nativeEvent.locationX / width.current) * span);
    return mark !== undefined && Math.abs(v - mark) <= span * MARK_PULL ? mark : v;
  };
  const ratio = (v: number) => (span ? (clamp(v) - min) / span : 0);
  const pct = ratio(drag ?? value) * 100;
  const from = mark !== undefined && min < 0 ? ratio(mark) * 100 : 0;
  const by = (delta: number) => onCommit(clamp(Math.round((value + delta) * 1000) / 1000));
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label}
      accessibilityValue={{ min, max, now: Math.round(clamp(drag ?? value) * 100) / 100, text: valueText }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => by((e.nativeEvent.actionName === 'increment' ? 1 : -1) * (bigStep ?? step))}
      onLayout={(e: LayoutChangeEvent) => { width.current = Math.max(1, e.nativeEvent.layout.width); }}
      onStartShouldSetResponder={() => span > 0} onMoveShouldSetResponder={() => span > 0}
      // Dragged sideways in a sheet that scrolls: the slider keeps the finger.
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => { const v = at(e); setDrag(v); onScrub?.(v); }}
      onResponderMove={(e) => { const v = at(e); setDrag(v); onScrub?.(v); }}
      onResponderRelease={(e) => { const v = at(e); setDrag(null); onCommit(v); }}
      onResponderTerminate={() => setDrag(null)}
      style={{ height: 36, justifyContent: 'center' }}>
      <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: player ? 'rgba(255,255,255,0.25)' : c.border }}>
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: `${Math.min(pct, from)}%`, width: `${Math.abs(pct - from)}%`, borderRadius: 2, backgroundColor: c.accent }} />
      </View>
      {mark !== undefined && span > 0 ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: `${ratio(mark) * 100}%`, marginLeft: -1, width: 2, height: 12, borderRadius: 1,
          backgroundColor: player ? 'rgba(255,255,255,0.6)' : c.textDim }} />
      ) : null}
      <View pointerEvents="none" style={{ position: 'absolute', left: `${pct}%`, marginLeft: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: c.accent,
        borderWidth: 3, borderColor: player ? 'rgba(0,0,0,0.35)' : c.bg }} />
    </View>
  );
}
