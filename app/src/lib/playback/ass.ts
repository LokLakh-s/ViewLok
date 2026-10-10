// ASS and SSA (SubStation Alpha), the styled subtitles of many films and anime: their lines as cues, for ViewLok to
// draw in the member's own style (Réglages › Sous-titres, asked 21/10/2026) rather than the file's. Jellyfin cannot
// turn them into WebVTT (MediaStream.SupportsSubtitleConversionTo) and burns them in otherwise.
// What is kept: the timings and the text, italics (a style's or a line's: they mean something, a thought, a voice
// off). What is left out: the file's colours, fonts, sizes, places and movements, drawings (\p), the effect lines a
// karaoke template generates (Effect "fx"), and the same line drawn again on another layer (an outline, a glow).

import { plainText, type Cue } from './vtt';

/** ASS's own order of the fields of an event, when the file names none (SSA has "Marked" where ASS has "Layer"). */
const EVENT_FIELDS = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];

/** "0:01:02.50" (hours, minutes, seconds, hundredths) in seconds; NaN otherwise. */
export function parseAssTime(text: string): number {
  const m = /^(\d+):(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(`0.${m[4] ?? '0'}`);
}

/** A line split into its fields, the last one (the text) keeping its commas. */
function fields(line: string, count: number): string[] {
  const parts = line.split(',');
  return [...parts.slice(0, count - 1), parts.slice(count - 1).join(',')];
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * An event's text as WebVTT cue text: override blocks ({…}) read for italics and drawings, then left out; \N and \n
 * line breaks, \h a non-breaking space. Empty when nothing is left to read.
 */
export function assText(raw: string, italicStyle: boolean): string {
  let out = '';
  let italic = italicStyle;
  let open = false;
  let drawing = false;
  const setItalic = (on: boolean) => {
    if (on && !open) out += '<i>';
    if (!on && open) out += '</i>';
    open = on;
  };
  for (const part of raw.split(/(\{[^}]*\})/)) {
    if (part.startsWith('{') && part.endsWith('}')) {
      for (const tag of part.slice(1, -1).split('\\').slice(1)) {
        const i = /^i([01])$/.exec(tag);
        if (i) italic = i[1] === '1';
        // \r (or \rStyle): back to the line's style.
        else if (tag.startsWith('r')) italic = italicStyle;
        const p = /^p(\d+)$/.exec(tag);
        if (p) drawing = p[1] !== '0';
      }
      continue;
    }
    if (drawing || !part) continue;
    const text = escape(part.replace(/\\[Nn]/g, '\n').replace(/\\h/g, '\u00a0'));
    if (!text) continue;
    setItalic(italic);
    out += text;
  }
  setItalic(false);
  // Each line trimmed, the empty ones dropped (an italic tag around nothing too).
  return out.split('\n').map((l) => l.trim()).filter((l) => plainText(l) !== '').join('\n')
    .replace(/<i>\s*<\/i>/g, '');
}

/** The cues of an ASS or SSA file, in time order; their text is WebVTT cue text (escaped, with <i>). */
export function parseAss(text: string): Cue[] {
  const italicStyles = new Set<string>();
  let section = '';
  let styleFields: string[] = [];
  let eventFields = EVENT_FIELDS;
  const seen = new Set<string>();
  const cues: Cue[] = [];
  for (const raw of text.replace(/^﻿/, '').split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (line.startsWith('[') && line.endsWith(']')) {
      section = line.slice(1, -1).toLowerCase();
      continue;
    }
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const kind = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trimStart();
    if (kind === 'format') {
      const names = value.split(',').map((f) => f.trim().toLowerCase());
      if (section.includes('styles')) styleFields = names;
      else if (section === 'events') eventFields = names.map((n) => (n === 'marked' ? 'layer' : n));
    } else if (kind === 'style' && section.includes('styles') && styleFields.length) {
      const f = fields(value, styleFields.length);
      const at = (n: string) => f[styleFields.indexOf(n)]?.trim() ?? '';
      // -1 (ASS) or 1: italic.
      if (at('italic') === '-1' || at('italic') === '1') italicStyles.add(at('name').replace(/^\*/, ''));
    } else if (kind === 'dialogue') {
      const f = fields(value, eventFields.length);
      const at = (n: string) => f[eventFields.indexOf(n)] ?? '';
      if (at('effect').trim().toLowerCase() === 'fx') continue;
      const start = parseAssTime(at('start'));
      const end = parseAssTime(at('end'));
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      const body = assText(at('text'), italicStyles.has(at('style').trim().replace(/^\*/, '')));
      if (!body) continue;
      const key = `${start}|${end}|${body}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cues.push({ start, end, text: body });
    }
  }
  // In time order; lines starting together keep the file's order.
  return cues.map((c, i) => [c, i] as const).sort((a, b) => a[0].start - b[0].start || a[1] - b[1]).map(([c]) => c);
}

const vttTime = (seconds: number) => {
  const ms = Math.round(seconds * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
};

/** An ASS or SSA file as WebVTT, for the web's <track> (which reads nothing else). */
export function assToVtt(text: string): string {
  return ['WEBVTT', '', ...parseAss(text).map((c) => `${vttTime(c.start)} --> ${vttTime(c.end)}\n${c.text}\n`)].join('\n');
}

/** Whether Jellyfin serves a subtitle as ASS or SSA: its address (…/Subtitles/{index}/{ticks}/Stream.ass). */
export const isAssUrl = (url: string) => /\/Stream\.(ass|ssa)(\?|$)/i.test(url);
