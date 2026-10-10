// A range on one track with two thumbs (years, rating, seasons), as JellyCrowd's catalogue
// offers them (Web/catalog.js, dualSlider): each thumb a role="slider" that a mouse drags, a
// finger slides and the keyboard moves (arrows, Page Up/Down, Home/End), never past the other
// one. The range is committed once (end of a drag, a key), not at every pixel: each commit
// asks the catalogue again. The web's (HTML elements); the Android app's: RangeSlider.native.tsx, the arithmetic of both
// in rangeSliderMath.ts.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Text, View } from 'react-native';
import { colors, font, space } from '../../theme';
import { nearerThumb, nudged, percentOf, placeThumb as place, valueAtRatio, type RangeSliderProps, type Which } from './rangeSliderMath';

export type { RangeSliderProps } from './rangeSliderMath';

export function RangeSlider({ label, min, max, step, bigStep, low, high, format, rangeText, lowLabel, highLabel, onCommit }: RangeSliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ which: Which; low: number; high: number } | null>(null);
  const [focused, setFocused] = useState<Which | null>(null);
  // The last range committed, until the page gives it back (keys pressed in a row build on it).
  const [pending, setPending] = useState<{ low: number; high: number } | null>(null);
  useEffect(() => setPending((p) => (p && p.low === low && p.high === high ? null : p)), [low, high]);
  const base = pending ?? { low, high };
  const lo = drag?.low ?? base.low;
  const hi = drag?.high ?? base.high;
  const t = { min, max, step };
  const pct = (v: number) => percentOf(v, t);

  const valueAt = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || !r.width) return min;
    return valueAtRatio((clientX - r.left) / r.width, t);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button > 0) return;
    const v = valueAt(e.clientX);
    const which = nearerThumb(v, { low: lo, high: hi });
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ which, ...place(which, v, { low: lo, high: hi }) });
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const v = valueAt(e.clientX);
    setDrag({ which: drag.which, ...place(drag.which, v, base) });
  };
  const end = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setDrag(null);
    if (commit && (drag.low !== base.low || drag.high !== base.high)) {
      setPending({ low: drag.low, high: drag.high });
      onCommit(drag.low, drag.high);
    }
  };
  const onKey = (which: Which) => (e: KeyboardEvent<HTMLDivElement>) => {
    const current = which === 'low' ? base.low : base.high;
    const moves: Record<string, number> = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -bigStep, PageUp: bigStep };
    let next: number | null = null;
    if (e.key in moves) next = current + moves[e.key]!;
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = max;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    const placed = nudged(which, next, base, t);
    if (placed) {
      setPending(placed);
      onCommit(placed.low, placed.high);
    }
  };

  const thumb = (which: Which, v: number) => (
    <div
      role="slider"
      tabIndex={0}
      aria-label={which === 'low' ? lowLabel : highLabel}
      aria-valuemin={which === 'low' ? min : lo}
      aria-valuemax={which === 'low' ? hi : max}
      aria-valuenow={v}
      aria-valuetext={format(v)}
      onKeyDown={onKey(which)}
      onFocus={() => setFocused(which)}
      onBlur={() => setFocused((f) => (f === which ? null : f))}
      style={{
        position: 'absolute', left: `${pct(v)}%`, top: '50%', width: 22, height: 22, marginLeft: -11, marginTop: -11, borderRadius: 11,
        background: colors.text, border: `3px solid ${colors.accent}`, boxSizing: 'border-box',
        boxShadow: focused === which ? `0 0 0 3px ${colors.bg}, 0 0 0 5px ${colors.accent}` : '0 2px 8px rgba(0,0,0,0.45)',
        transform: drag?.which === which ? 'scale(1.12)' : 'scale(1)', transition: 'transform 120ms', zIndex: drag?.which === which ? 2 : 1,
        cursor: 'grab', outline: 'none',
      }}
    />
  );

  return (
    <View role="group" aria-label={label} style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md }}>
        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{label}</Text>
        <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{rangeText(format(lo), format(hi))}</Text>
      </View>
      <div
        ref={track}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => end(e, true)}
        onPointerCancel={(e) => end(e, false)}
        style={{ position: 'relative', height: 32, margin: '0 11px', cursor: 'pointer', touchAction: 'pan-y' }}
      >
        <div style={{ position: 'absolute', left: 0, right: 0, top: 14, height: 4, borderRadius: 2, background: colors.border }} />
        <div style={{ position: 'absolute', left: `${pct(lo)}%`, width: `${pct(hi) - pct(lo)}%`, top: 14, height: 4, borderRadius: 2, background: colors.accent }} />
        {thumb('low', lo)}
        {thumb('high', hi)}
      </div>
    </View>
  );
}
