// A range on one track with two thumbs (years, rating, length, seasons) in the Android app: a finger presses or slides
// along the track and the nearer thumb follows, never past the other one; a screen reader moves each thumb on its own
// (two "adjustable" elements). The range is committed once, when the finger lifts: each commit asks the catalogue again.
// The web's: RangeSlider.tsx (HTML elements, which the Android app cannot draw: a member's crash of 10/11/2026); the
// arithmetic of both in rangeSliderMath.ts.

import { useEffect, useRef, useState } from 'react';
import { Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { colors, font, space } from '../../theme';
import { nearerThumb, nudged, percentOf, placeThumb, valueAtRatio, type Range, type RangeSliderProps, type Which } from './rangeSliderMath';

export type { RangeSliderProps } from './rangeSliderMath';

/** The thumb's size: the track runs between the centres of the thumbs at its ends. */
const THUMB = 22;
const INSET = THUMB / 2;

export function RangeSlider({ label, min, max, step, bigStep, low, high, format, rangeText, lowLabel, highLabel, onCommit }: RangeSliderProps) {
  const width = useRef(1);
  const [drag, setDrag] = useState<({ which: Which } & Range) | null>(null);
  // The responder's handlers read the drag as it is now, not as the last render saw it.
  const dragRef = useRef(drag);
  // The last range committed, until the screen gives it back (as the web's).
  const [pending, setPending] = useState<Range | null>(null);
  useEffect(() => setPending((p) => (p && p.low === low && p.high === high ? null : p)), [low, high]);
  const base = pending ?? { low, high };
  const lo = drag?.low ?? base.low;
  const hi = drag?.high ?? base.high;
  const t = { min, max, step };
  const movable = max > min;

  const show = (d: typeof drag) => { dragRef.current = d; setDrag(d); };
  // The touch is the slider's own (its parts take none): its x is from the slider's left, the track inset by INSET.
  const valueAt = (e: GestureResponderEvent) => valueAtRatio((e.nativeEvent.locationX - INSET) / width.current, t);
  const commit = (r: Range) => {
    if (r.low === base.low && r.high === base.high) return;
    setPending(r);
    onCommit(r.low, r.high);
  };
  const by = (which: Which, delta: number) => {
    const placed = nudged(which, (which === 'low' ? base.low : base.high) + delta, base, t);
    if (placed) commit(placed);
  };

  const thumb = (which: Which, v: number) => (
    <View pointerEvents="none" accessible accessibilityRole="adjustable" accessibilityLabel={which === 'low' ? lowLabel : highLabel}
      accessibilityValue={{ min: which === 'low' ? min : lo, max: which === 'low' ? hi : max, now: v, text: format(v) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => by(which, (e.nativeEvent.actionName === 'increment' ? 1 : -1) * bigStep)}
      style={{
        position: 'absolute', left: `${percentOf(v, t)}%`, top: (32 - THUMB) / 2, width: THUMB, height: THUMB, marginLeft: -INSET, borderRadius: INSET,
        backgroundColor: colors.text, borderWidth: 3, borderColor: colors.accent, elevation: 3,
        transform: [{ scale: drag?.which === which ? 1.12 : 1 }], zIndex: drag?.which === which ? 2 : 1,
      }} />
  );

  return (
    <View role="group" aria-label={label} style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md }}>
        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{label}</Text>
        <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{rangeText(format(lo), format(hi))}</Text>
      </View>
      <View
        onLayout={(e: LayoutChangeEvent) => { width.current = Math.max(1, e.nativeEvent.layout.width - THUMB); }}
        onStartShouldSetResponder={() => movable} onMoveShouldSetResponder={() => movable}
        // Dragged sideways in a sheet that scrolls: the slider keeps the finger.
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          const v = valueAt(e);
          const which = nearerThumb(v, base);
          show({ which, ...placeThumb(which, v, base) });
        }}
        onResponderMove={(e) => {
          const d = dragRef.current;
          if (d) show({ which: d.which, ...placeThumb(d.which, valueAt(e), base) });
        }}
        onResponderRelease={() => {
          const d = dragRef.current;
          show(null);
          if (d) commit({ low: d.low, high: d.high });
        }}
        onResponderTerminate={() => show(null)}
        style={{ height: 32 }}>
        <View pointerEvents="none" style={{ position: 'absolute', left: INSET, right: INSET, top: 14, height: 4 }}>
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 2, backgroundColor: colors.border }} />
          <View style={{ position: 'absolute', left: `${percentOf(lo, t)}%`, width: `${percentOf(hi, t) - percentOf(lo, t)}%`, top: 0, bottom: 0, borderRadius: 2, backgroundColor: colors.accent }} />
        </View>
        <View pointerEvents="box-none" style={{ position: 'absolute', left: INSET, right: INSET, top: 0, bottom: 0 }}>
          {thumb('low', lo)}
          {thumb('high', hi)}
        </View>
      </View>
    </View>
  );
}
