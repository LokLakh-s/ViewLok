// WebVTT, as Jellyfin serves a text subtitle track (…/Subtitles/{index}/Stream.vtt): its cues, for the native
// player, which draws them itself over the video (the web's <video> reads them; ExoPlayer cannot take a separate
// file). Only what Jellyfin writes is read: timings, text lines, and the tags it keeps (<i>, <b>, <u>) dropped
// from the text; cue settings (position, alignment) are ignored - the player draws them at the bottom, as the web.

export interface Cue {
  /** Seconds. */
  start: number;
  end: number;
  text: string;
}

const TIME = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/;

/** "01:02:03.500" or "02:03.500" (or with a comma, as SRT writes) in seconds; NaN otherwise. */
export function parseTime(text: string): number {
  const m = TIME.exec(text.trim());
  if (!m) return NaN;
  const ms = m[4]!.padEnd(3, '0');
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(ms) / 1000;
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&lrm;': '', '&rlm;': '' };

/** A cue's text without its tags (<i>, <c.color>, <v Name>…), entities decoded. */
export function plainText(text: string): string {
  return text.replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|nbsp|lrm|rlm);/g, (e) => ENTITIES[e] ?? e).trim();
}

/** The cues of a WebVTT (or SRT) text, in their order; anything not a cue (header, NOTE, STYLE) left out. */
export function parseVtt(text: string): Cue[] {
  const cues: Cue[] = [];
  const blocks = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [from, rest] = lines[at]!.split('-->');
    const start = parseTime(from ?? '');
    const end = parseTime((rest ?? '').trim().split(/\s+/)[0] ?? '');
    const body = plainText(lines.slice(at + 1).join('\n'));
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && body) cues.push({ start, end, text: body });
  }
  return cues;
}

/** The text shown at `seconds`: the cues covering it (several at once: one per line), with `offset` (later when > 0). */
export function cueTextAt(cues: readonly Cue[], seconds: number, offset = 0): string {
  const at = seconds - offset;
  return cues.filter((c) => c.start <= at && at < c.end).map((c) => c.text).join('\n');
}
