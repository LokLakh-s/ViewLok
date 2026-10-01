// What JellyCrowd adds to playback in jellyfin-web (Web/header.js), for ViewLok's player:
//
// - the smart "skip the credits" (JellyCrowd's GET Playback/Outro/{itemId}; here from the
//   media segments, outroFromSegments below): during the end credits,
//   either the next episode (the credits run to the end: a short countdown, while
//   playing), or "Passer au bonus" (a post-credits scene remains: never by itself). The
//   decision is catalog.lib.js's outroSkipPlan.
// - the intros before a film or a first episode: JellyCrowd's came through Jellyfin's cinema mode, the server's own
//   are in lib/intros.ts; Jellyfin's (the member's cinema mode) play one after the other (Preroll below).

import type { MediaSegment } from '../jellyfin/types';

/** Models/OutroSkipDto.cs: the end credits detected and the runtime, in Jellyfin ticks. */
export interface OutroSkipDto {
  OutroStartTicks: number;
  OutroEndTicks: number;
  RunTimeTicks: number;
}

const TICKS_PER_SECOND = 10_000_000;
/** Less than this after the credits: only the next episode is left to skip to (catalog.lib.js). */
export const OUTRO_BONUS_MIN_SECONDS = 15;
/** The next episode's countdown, in seconds. */
export const OUTRO_AUTO_SKIP_SECONDS = 5;
/** The control goes this close to the credits' end (header.js, jcOutroPoll). */
const OUTRO_END_MARGIN_SECONDS = 0.4;

export type OutroPlan =
  /** The credits run to the end: the next episode, after a countdown. */
  | { mode: 'next'; autoSkipSeconds: number; seekSeconds: number }
  /** Something remains after the credits: jump to it, never by itself. */
  | { mode: 'bonus'; autoSkipSeconds: 0; seekSeconds: number };

/** What the control does for an outro region; null when the region or the runtime is unusable. */
export function outroSkipPlan(o: OutroSkipDto | null | undefined): OutroPlan | null {
  if (!o) return null;
  const start = Number(o.OutroStartTicks);
  const end = Number(o.OutroEndTicks);
  const runtime = Number(o.RunTimeTicks);
  if (!(end > start) || !(runtime > 0) || end > runtime) return null;
  const tail = (runtime - end) / TICKS_PER_SECOND;
  if (tail <= OUTRO_BONUS_MIN_SECONDS) return { mode: 'next', autoSkipSeconds: OUTRO_AUTO_SKIP_SECONDS, seekSeconds: runtime / TICKS_PER_SECOND };
  return { mode: 'bonus', autoSkipSeconds: 0, seekSeconds: end / TICKS_PER_SECOND };
}

/**
 * The end credits from the media segments (JellyCrowd's Playback/Outro is not served by
 * ViewLok's server, decided 02/10/2026). JellyCrowd answered one region, its
 * fingerprinted one else the first its heuristic found (OutroRegionResolver.cs): here, the first
 * outro of the merged segments (playback/segments.ts). Null without one or without a runtime.
 */
export function outroFromSegments(segments: readonly MediaSegment[], runTimeTicks: number | null | undefined): OutroSkipDto | null {
  const outro = segments.filter((s) => s.Type === 'Outro' && s.EndTicks > s.StartTicks).sort((a, b) => a.StartTicks - b.StartTicks)[0];
  if (!outro || !(Number(runTimeTicks) > 0)) return null;
  return { OutroStartTicks: outro.StartTicks, OutroEndTicks: outro.EndTicks, RunTimeTicks: Number(runTimeTicks) };
}

/** Whether the control shows at `seconds`: inside the credits, until just before they end. */
export function inOutro(o: OutroSkipDto | null | undefined, seconds: number): boolean {
  if (!o) return false;
  const start = o.OutroStartTicks / TICKS_PER_SECOND;
  const end = o.OutroEndTicks / TICKS_PER_SECOND;
  return seconds >= start && seconds < end - OUTRO_END_MARGIN_SECONDS;
}

/** Seconds left on the next episode's countdown (header.js, jcOutroShow), never below 0. */
export const outroSecondsLeft = (deadlineMs: number, nowMs: number) => Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));

/** The intros playing before an item, and which one is on. */
export interface Preroll {
  ids: string[];
  index: number;
}

/** The next intro, or null: the item itself comes now. */
export const nextPreroll = (p: Preroll): Preroll | null => (p.index + 1 < p.ids.length ? { ids: p.ids, index: p.index + 1 } : null);
