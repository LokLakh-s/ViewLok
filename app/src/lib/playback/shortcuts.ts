// The player's keyboard, wheel and steps, as jellyfin-web 12.1 has them (asked 02/10/2026: « remets les raccourcis
// clavier », « la molette doit monter et descendre le volume »). Read in jellyfin-web, tag v12.1:
//   - src/apps/legacy/controllers/playback/video/index.js: onKeyDown, onWheel (no key with Ctrl, Alt or Meta);
//   - src/components/playback/playbackmanager.js: rewind, fastForward, seekFrames, seekPercent, nextChapter,
//     previousChapter, increase/decreasePlaybackRate;
//   - src/plugins/htmlVideoPlayer/plugin.js: getSupportedPlaybackRates (volumeUp/Down: volume.ts);
//   - src/scripts/settings/userSettings.js: skipBackLength 10 s, skipForwardLength 30 s, kept by Jellyfin in the
//     member's "usersettings" display preferences of the "emby" client (5 to 30 s in jellyfin-web's settings).
//
// One difference, on purpose: jellyfin-web reads letters by their place on a QWERTY keyboard (KeyboardEvent.code),
// so on a French keyboard its M is the "," key. ViewLok reads the letter printed on the key (KeyboardEvent.key), and
// its place only when the key gives a letter of another alphabet. Digits, "," and "." go by their place, as there:
// the digit row needs no Shift, and on a French keyboard "," and "." are the ";" and ":" keys.

import { TICKS_PER_SECOND } from '../format';
import type { ChapterInfo } from '../jellyfin/types';

export type PlayerCommand =
  | { kind: 'togglePlay' }
  /** Enter: the controls show; the key goes on (a focused button still presses). */
  | { kind: 'showControls' }
  | { kind: 'escape' }
  | { kind: 'rewind' }
  | { kind: 'fastForward' }
  | { kind: 'volume'; steps: 1 | -1 }
  | { kind: 'mute' }
  | { kind: 'fullscreen' }
  | { kind: 'seekPercent'; percent: number }
  /** One picture back or on, while paused. */
  | { kind: 'frame'; frames: 1 | -1 }
  | { kind: 'rate'; steps: 1 | -1 }
  | { kind: 'previousEpisode' }
  | { kind: 'nextEpisode' }
  | { kind: 'previousChapter' }
  | { kind: 'nextChapter' }
  | { kind: 'subtitleOffset'; seconds: number };

export interface KeyInput {
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** The letter a key stands for, in lower case: the one printed on it, or its QWERTY place for another alphabet. */
export function keyLetter(e: Pick<KeyInput, 'key' | 'code'>): string | null {
  if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase();
  if (e.key.length === 1 && /\p{L}/u.test(e.key) && /^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
  return null;
}

/** What a key does in the player, or null (the key is left alone). */
export function commandForKey(e: KeyInput): PlayerCommand | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  if (e.key === ' ' || e.code === 'Space') return { kind: 'togglePlay' };
  // 0 to 9: that many tenths of the video (the start, 10 %… 90 %).
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
  if (digit) return { kind: 'seekPercent', percent: Number(digit[1]) * 10 };
  if (e.code === 'Comma') return e.shiftKey ? { kind: 'rate', steps: -1 } : { kind: 'frame', frames: -1 };
  if (e.code === 'Period') return e.shiftKey ? { kind: 'rate', steps: 1 } : { kind: 'frame', frames: 1 };
  switch (e.key) {
    case 'Enter': return { kind: 'showControls' };
    case 'Escape': return { kind: 'escape' };
  }
  if (e.shiftKey) {
    const letter = keyLetter(e);
    if (letter === 'p') return { kind: 'previousEpisode' };
    if (letter === 'n') return { kind: 'nextEpisode' };
    return null;
  }
  switch (e.key) {
    case 'ArrowUp': return { kind: 'volume', steps: 1 };
    case 'ArrowDown': return { kind: 'volume', steps: -1 };
    case 'ArrowLeft': return { kind: 'rewind' };
    case 'ArrowRight': return { kind: 'fastForward' };
    case 'Home': return { kind: 'seekPercent', percent: 0 };
    case 'End': return { kind: 'seekPercent', percent: 100 };
    case 'PageUp': return { kind: 'nextChapter' };
    case 'PageDown': return { kind: 'previousChapter' };
    // A remote's channel keys (a TV's browser, Android TV): the next or previous channel, episode otherwise.
    case 'ChannelUp': return { kind: 'nextEpisode' };
    case 'ChannelDown': return { kind: 'previousEpisode' };
  }
  switch (keyLetter(e)) {
    case 'k': return { kind: 'togglePlay' };
    case 'j': return { kind: 'rewind' };
    case 'l': return { kind: 'fastForward' };
    case 'f': return { kind: 'fullscreen' };
    case 'm': return { kind: 'mute' };
    // The subtitles a tenth of a second earlier or later (the step of jellyfin-web's slider, and VLC's keys).
    case 'g': return { kind: 'subtitleOffset', seconds: -0.1 };
    case 'h': return { kind: 'subtitleOffset', seconds: 0.1 };
  }
  return null;
}

/** What the wheel does: the volume up when it turns up, down when it turns down (jellyfin-web: one step a turn). */
export function commandForWheel(deltaY: number): PlayerCommand | null {
  if (deltaY < 0) return { kind: 'volume', steps: 1 };
  if (deltaY > 0) return { kind: 'volume', steps: -1 };
  return null;
}

/** The shortcut shown beside a button's name (jellyfin-web's tooltips: "Rembobiner (J)"). */
export const SHORTCUTS = {
  playPause: 'K',
  rewind: 'J',
  fastForward: 'L',
  mute: 'M',
  fullscreen: 'F',
  previousEpisode: 'Shift+P',
  nextEpisode: 'Shift+N',
  previousChapter: 'PageDown',
  nextChapter: 'PageUp',
} as const;

// ------------------------------------------------------------------ speed

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** jellyfin-web's speeds (htmlVideoPlayer getSupportedPlaybackRates). */
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4] as const;

/** The speed `steps` steps faster (or slower) than `rate`, within the list; from the nearest one if `rate` is not in it. */
export function steppedRate(rate: number, steps: number): number {
  let at = PLAYBACK_RATES.findIndex((r) => r === rate);
  if (at === -1) at = PLAYBACK_RATES.reduce((best, r, i) => (Math.abs(r - rate) < Math.abs(PLAYBACK_RATES[best]! - rate) ? i : best), 0);
  return PLAYBACK_RATES[clamp(at + steps, 0, PLAYBACK_RATES.length - 1)]!;
}

// ------------------------------------------------------------------ jumps

export interface SkipLengths {
  /** Seconds. */
  back: number;
  forward: number;
}

export const DEFAULT_SKIP_LENGTHS: SkipLengths = { back: 10, forward: 30 };

/** The member's jump lengths from jellyfin-web's "usersettings" preferences (milliseconds, as strings). */
export function skipLengthsFrom(customPrefs: Record<string, string | null | undefined> | null | undefined): SkipLengths {
  const read = (value: string | null | undefined, fallback: number) => {
    const ms = Number(value);
    return value && Number.isFinite(ms) && ms > 0 ? Math.round(ms / 100) / 10 : fallback;
  };
  return { back: read(customPrefs?.skipBackLength, DEFAULT_SKIP_LENGTHS.back), forward: read(customPrefs?.skipForwardLength, DEFAULT_SKIP_LENGTHS.forward) };
}

/** One picture, in seconds: the video's frame rate, else 24 images a second (playbackmanager.js seekFrames). */
export function frameSeconds(referenceFrameRate: number | null | undefined): number {
  return 1 / (referenceFrameRate && referenceFrameRate > 0 ? referenceFrameRate : 24);
}

/** Where the next chapter starts (seconds), or null: none after this point (then the next episode). */
export function nextChapterStart(chapters: ChapterInfo[] | null | undefined, positionSeconds: number): number | null {
  const at = positionSeconds * TICKS_PER_SECOND;
  const next = (chapters ?? []).find((c) => (c.StartPositionTicks ?? 0) > at);
  return next ? (next.StartPositionTicks ?? 0) / TICKS_PER_SECOND : null;
}

/**
 * Where the previous chapter starts (seconds): the last one starting at least 10 s before this point, so a press
 * in a chapter's first seconds goes to the one before (playbackmanager.js previousChapter). Never before the start:
 * the video is the first of its queue in jellyfin-web when it is played from its page. Null without chapters.
 */
export function previousChapterStart(chapters: ChapterInfo[] | null | undefined, positionSeconds: number): number | null {
  if (!chapters?.length) return null;
  const at = Math.max(0, positionSeconds - 10) * TICKS_PER_SECOND;
  const before = chapters.filter((c) => (c.StartPositionTicks ?? 0) <= at);
  return before.length ? (before[before.length - 1]!.StartPositionTicks ?? 0) / TICKS_PER_SECOND : null;
}
