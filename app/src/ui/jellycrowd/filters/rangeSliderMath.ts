// What RangeSlider takes and its arithmetic, shared by the web's (RangeSlider.tsx: a mouse, a finger, the keyboard) and
// the Android app's (RangeSlider.native.tsx: a finger, a screen reader). A thumb never passes the other one.

export interface RangeSliderProps {
  /** The group's name (shown, and the thumbs' context). */
  label: string;
  min: number;
  max: number;
  step: number;
  /** Page Up / Page Down on the web; a screen reader's swipe on Android. */
  bigStep: number;
  low: number;
  high: number;
  format(v: number): string;
  /** The range as said under the label ("1990 – 2010"). */
  rangeText(low: string, high: string): string;
  lowLabel: string;
  highLabel: string;
  onCommit(low: number, high: number): void;
}

export type Which = 'low' | 'high';

export interface Range {
  low: number;
  high: number;
}

export interface Track {
  min: number;
  max: number;
  step: number;
}

/** Whole steps from `min`, within the track, free of float dust (0.1 + 0.2). */
export function snapValue(v: number, t: Track): number {
  return Math.min(t.max, Math.max(t.min, Number((Math.round((v - t.min) / t.step) * t.step + t.min).toFixed(4))));
}

/** Where a value sits on the track, from 0 (its left end) to 100 (its right end). */
export const percentOf = (v: number, t: Track) => ((v - t.min) / (t.max - t.min || 1)) * 100;

/** The value under a point of the track, given as its share of the track's width (0 to 1). */
export const valueAtRatio = (ratio: number, t: Track) => snapValue(t.min + ratio * (t.max - t.min), t);

/** A thumb moved to `v`, held back by the other one. */
export function placeThumb(which: Which, v: number, bounds: Range): Range {
  return which === 'low' ? { low: Math.min(v, bounds.high), high: bounds.high } : { low: bounds.low, high: Math.max(v, bounds.low) };
}

/** The thumb a press at `v` moves: the nearer one; on a tie (both at one end), the one that can go that way. */
export function nearerThumb(v: number, r: Range): Which {
  return Math.abs(v - r.low) < Math.abs(v - r.high) || (r.low === r.high && v < r.low) ? 'low' : 'high';
}

/** A thumb sent to `to` (a key, a screen reader's swipe): the range to commit, or null when nothing moves. */
export function nudged(which: Which, to: number, base: Range, t: Track): Range | null {
  const placed = placeThumb(which, snapValue(to, t), base);
  return placed.low !== base.low || placed.high !== base.high ? placed : null;
}
