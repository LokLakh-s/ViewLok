// "Passer l'intro", "Passer le générique": the media segments Jellyfin knows for an item
// (GET /MediaSegments/{itemId}), offered as a button while they play, skipped by themselves or
// left alone, as this device's "Lecture" settings say for each kind (lib/playback/devicePrefs.ts;
// skipped in the controller). The rules are jellyfin-web's (mediaSegmentManager.ts, skipsegment.ts):
// no button for a segment under 3 s, none in its last second, and the button stays 8 s
// unless the controls are shown.
//
// Two providers may give the same part (Chapter Segments from the chapters' names, JellyCrowd from
// its own analysis): GET /MediaSegments answers both, without saying which is which. Decided on
// 02/10/2026: segments of the same type that overlap make one, from the earliest start to the
// latest end, with one button.

import type { Key } from '@/i18n';
import type { MediaSegment } from '../jellyfin/types';
import { TICKS_PER_SECOND } from './progress';

/** The segments offered, and their button. */
export const SKIP_LABELS: Record<string, Key> = {
  Intro: 'player.skip.Intro',
  Outro: 'player.skip.Outro',
  Recap: 'player.skip.Recap',
  Preview: 'player.skip.Preview',
  Commercial: 'player.skip.Commercial',
};

export const MIN_SEGMENT_TICKS = 3 * TICKS_PER_SECOND;
/** The button is not worth it in a segment's last second. */
export const SEGMENT_TAIL_TICKS = TICKS_PER_SECOND;
/** How long the button stays on screen once its segment starts, controls hidden. */
export const SKIP_PROMPT_MS = 8000;

/** Segments of the same type that overlap (or touch) merged into one, in order of start. */
export function mergeSegments(segments: readonly MediaSegment[]): MediaSegment[] {
  const sorted = [...segments].sort((a, b) => a.StartTicks - b.StartTicks || a.EndTicks - b.EndTicks);
  const out: MediaSegment[] = [];
  const last = new Map<string, MediaSegment>();
  for (const s of sorted) {
    const open = last.get(s.Type);
    if (open && s.StartTicks <= open.EndTicks) {
      open.EndTicks = Math.max(open.EndTicks, s.EndTicks);
      continue;
    }
    const copy = { ...s };
    out.push(copy);
    last.set(s.Type, copy);
  }
  return out;
}

/** The segments worth a button, in order: the duplicates merged first. */
export function skippableSegments(segments: MediaSegment[]): MediaSegment[] {
  return mergeSegments(segments.filter((s) => s.Type in SKIP_LABELS))
    .filter((s) => s.EndTicks - s.StartTicks >= MIN_SEGMENT_TICKS)
    .sort((a, b) => a.StartTicks - b.StartTicks);
}

/** The segment whose button applies at `ticks`, if any: from its start to a second before its end. */
export function segmentAt(segments: MediaSegment[], ticks: number): MediaSegment | null {
  return segments.find((s) => s.StartTicks <= ticks && ticks < s.EndTicks - SEGMENT_TAIL_TICKS) ?? null;
}

/** Whether the button shows: always with the controls, else for its first seconds. */
export function skipButtonVisible(o: { enteredAtMs: number; nowMs: number; controlsVisible: boolean }): boolean {
  return o.controlsVisible || o.nowMs - o.enteredAtMs < SKIP_PROMPT_MS;
}
