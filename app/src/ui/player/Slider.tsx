// A horizontal slider for the player (position, volume, the subtitles' place and offset): a role="slider" element
// that a mouse drags, a finger slides and the keyboard moves (arrows, Page Up/Down, Home/End). Web only. Its keys stay
// its own: the player's shortcuts do not see them. In a menu, Up and Down are the menu's (to the next item).

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
// The player stays dark whatever the theme (ui/theme.ts playerColors).
import { playerColors as colors } from '../theme';
import { toLayout } from '@/lib/uiScale';
import { WEB_TV } from '@/lib/tvMode';

export interface SliderProps {
  label: string;
  value: number;
  /** 0 unless said (the subtitles' offset: −60). */
  min?: number;
  max: number;
  /** Arrow keys move by this much; Page Up/Down by `bigStep`. */
  step: number;
  bigStep?: number;
  valueText: string;
  /** Parts already loaded (seek bar). */
  buffered?: { start: number; end: number }[];
  /** A value the thumb holds to when dragged close to it (the usual place, no offset), marked on the track. */
  mark?: number;
  /** A tooltip over the pointer while hovering or dragging (seek bar: the time). */
  hoverText?: (value: number) => string;
  /** Above the tooltip (seek bar: the picture of that moment), `width` points wide: kept within the track. */
  preview?: { width: number; render(value: number): ReactNode };
  /** While dragging. */
  onScrub?: (value: number) => void;
  /** The value chosen (end of a drag, a key, a click). */
  onCommit: (value: number) => void;
  /** Pointer moving over it (keeps the controls on screen). */
  onActivity?: () => void;
  /** An item of a player's menu (ui/player/Menu.tsx): reached by its arrows, Up and Down left to it. */
  menuItem?: boolean;
  /** The track and thumb, for a page in the app's theme (the player's own by default). */
  tone?: { track: string; fill: string; ring: string; tick: string };
  height?: number;
  style?: CSSProperties;
}

/** Dragged within this share of the track from the mark: held on it. */
const MARK_PULL = 0.02;

export function Slider({ label, value, min = 0, max, step, bigStep, valueText, buffered, mark, hoverText, preview, onScrub, onCommit, onActivity, menuItem,
  tone = { track: 'rgba(255,255,255,0.22)', fill: colors.accent, ring: 'rgba(0,0,0,0.35)', tick: 'rgba(255,255,255,0.6)' }, height = 4, style }: SliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  /** Under the mouse: where (the page's units), and how far along the track - its value read at each render (a
   *  video's length may come after the pointer stopped). */
  const [hover, setHover] = useState<{ x: number; ratio: number } | null>(null);
  /** The track's width in the page's units, where the preview must stay. */
  const [trackWidth, setTrackWidth] = useState(0);
  const span = max > min && Number.isFinite(max - min) ? max - min : 0;
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const ratio = (v: number) => (span ? (clamp(v) - min) / span : 0);
  const shown = drag ?? value;
  const pct = ratio(shown) * 100;
  const active = drag !== null || hover !== null;

  /** The value at a share of the track, held on the mark when close to it. */
  const valueOfRatio = (share: number) => {
    const v = clamp(min + share * span);
    return mark !== undefined && Math.abs(v - mark) <= span * MARK_PULL ? mark : v;
  };
  const hovered = hover ? valueOfRatio(hover.ratio) : null;

  const valueAt = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || !r.width || !span) return min;
    return valueOfRatio((clientX - r.left) / r.width);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!span || e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = track.current?.getBoundingClientRect();
    if (r) setTrackWidth(toLayout(r.width));
    const v = valueAt(e.clientX);
    setDrag(v);
    onScrub?.(v);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    onActivity?.();
    const v = valueAt(e.clientX);
    const r = track.current?.getBoundingClientRect();
    // On screen, then in the page's units for the bubble's position (lib/uiScale.ts).
    if (e.pointerType === 'mouse' && r) {
      setHover({ x: toLayout(e.clientX - r.left), ratio: r.width ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0 });
      setTrackWidth(toLayout(r.width));
    }
    if (drag !== null) {
      setDrag(v);
      onScrub?.(v);
    }
  };
  const end = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (drag === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const v = valueAt(e.clientX);
    setDrag(null);
    if (commit) onCommit(v);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const big = bigStep ?? step * 6;
    const moves: Record<string, number> = { ArrowLeft: -step, ArrowRight: step, PageDown: -big, PageUp: big };
    // ⬆ ⬇ move the value, except in a menu, and in the TV mode, where they move among the controls (ui/TvRemote.tsx).
    if (!menuItem && !WEB_TV) Object.assign(moves, { ArrowDown: -step, ArrowUp: step });
    let next: number | null = null;
    if (e.key in moves) next = value + moves[e.key]!;
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = max;
    if (next === null || !span) return;
    e.preventDefault();
    e.stopPropagation();
    // Free of float dust (0.1 + 0.2).
    onCommit(clamp(Math.round(next * 1000) / 1000));
  };

  /** Where the tooltip stands: over the pointer, or the thumb while dragged; with a preview, kept within the track. */
  const bubbleLeft = (): number | string => {
    if (!preview || trackWidth <= preview.width) return drag !== null ? `${pct}%` : hover!.x;
    const at = drag !== null ? (pct / 100) * trackWidth : hover!.x;
    const half = preview.width / 2;
    return Math.min(trackWidth - half, Math.max(half, at));
  };

  const bar = active ? height + 2 : height;
  const round = (v: number) => Math.round(v * 100) / 100;
  return (
    <div
      ref={track}
      role="slider"
      tabIndex={menuItem ? -1 : 0}
      data-menu-item={menuItem || undefined}
      aria-label={label}
      aria-valuemin={round(min)}
      aria-valuemax={round(span ? max : min)}
      aria-valuenow={round(clamp(shown))}
      aria-valuetext={valueText}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => end(e, true)}
      onPointerCancel={(e) => end(e, false)}
      onPointerLeave={() => setHover(null)}
      onKeyDown={onKeyDown}
      className={menuItem ? 'lv-menu-slider' : undefined}
      style={{ position: 'relative', height: 24, display: 'flex', alignItems: 'center', cursor: 'pointer', touchAction: 'none', outline: 'none', borderRadius: 4, ...style }}
    >
      <div style={{ position: 'relative', width: '100%', height: bar, borderRadius: bar, background: tone.track, overflow: 'hidden', transition: 'height 120ms' }}>
        {span > 0 && buffered?.map((r) => (
          <div key={`${r.start}`} style={{ position: 'absolute', top: 0, bottom: 0, left: `${ratio(r.start) * 100}%`,
            width: `${(ratio(r.end) - ratio(r.start)) * 100}%`, background: 'rgba(255,255,255,0.38)' }} />
        ))}
        {/* Filled from the mark when there is one (an offset either way), else from the start. */}
        <div style={{ position: 'absolute', top: 0, bottom: 0, background: tone.fill,
          left: `${Math.min(pct, mark !== undefined && min < 0 ? ratio(mark) * 100 : 0)}%`,
          width: `${Math.abs(pct - (mark !== undefined && min < 0 ? ratio(mark) * 100 : 0))}%` }} />
      </div>
      {mark !== undefined && span > 0 && (
        <div aria-hidden style={{ position: 'absolute', left: `${ratio(mark) * 100}%`, top: '50%', width: 2, height: 10, marginLeft: -1, marginTop: -5, borderRadius: 1,
          background: tone.tick, pointerEvents: 'none' }} />
      )}
      <div style={{ position: 'absolute', left: `${pct}%`, top: '50%', width: 14, height: 14, marginLeft: -7, marginTop: -7, borderRadius: 7,
        background: tone.fill, boxShadow: `0 0 0 3px ${tone.ring}`, transform: active ? 'scale(1.15)' : 'scale(1)', transition: 'transform 120ms' }} />
      {hoverText && (hover || drag !== null) && span > 0 && (
        <div aria-hidden style={{ position: 'absolute', bottom: 26, left: bubbleLeft(), transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column',
          alignItems: 'center', gap: 6, pointerEvents: 'none' }}>
          {preview?.render(drag ?? hovered!)}
          <div style={{ background: 'rgba(7,13,10,0.92)', color: colors.text, fontSize: 13, fontWeight: 600, padding: '4px 8px', borderRadius: 6, whiteSpace: 'nowrap' }}>
            {hoverText(drag ?? hovered!)}
          </div>
        </div>
      )}
    </div>
  );
}
