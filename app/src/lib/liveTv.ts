// "TV en direct" (asked 18/10/2026: a screen in ViewLok, its entry only for those who have the access): the channels
// in the TNT's order, what each shows now and next, and the guide - every channel on a time line, as jellyfin-web's.
// The channels come from Jellyfin's tuner (the gateway's live TV switch, gateway/src/private/livetv/), their programmes from its
// guide (xmltvfr.fr). Pure, tested (test/live-tv.test.ts); the screens: ui/liveTv/.

import type { BaseItem } from './jellyfin/types';
import type { Query } from './jellyfin/urls';

export const MINUTE_MS = 60_000;
const HALF_HOUR_MS = 30 * MINUTE_MS;

/** GET /LiveTv/Channels: every channel, its logo, what it shows now. */
export function channelsQuery(userId: string): Query {
  return { userId, addCurrentProgram: true, enableImages: true, imageTypeLimit: 1, enableImageTypes: ['Primary'], enableUserData: true };
}

/** GET /LiveTv/Programs: the programmes on the air between `from` and `to`, by start; no picture, no overview. */
export function programsQuery(o: { userId: string; from: number; to: number; channelIds?: readonly string[] }): Query {
  return {
    userId: o.userId,
    minEndDate: new Date(o.from).toISOString(),
    maxStartDate: new Date(o.to).toISOString(),
    channelIds: o.channelIds,
    sortBy: ['StartDate'],
    sortOrder: ['Ascending'],
    enableImages: false,
    enableUserData: false,
    enableTotalRecordCount: false,
  };
}

const numberOf = (c: BaseItem): number => {
  const n = Number.parseFloat(c.ChannelNumber ?? '');
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
};

/** The channels in the TNT's order: by number (1, 2, … 112), then by name; those without one last. */
export function sortChannels(channels: readonly BaseItem[]): BaseItem[] {
  return [...channels].sort((a, b) => numberOf(a) - numberOf(b) || (a.Name ?? '').localeCompare(b.Name ?? '', 'fr'));
}

const startOf = (p: BaseItem) => Date.parse(p.StartDate ?? '');
const endOf = (p: BaseItem) => Date.parse(p.EndDate ?? '');

/** Each channel's programmes, by start; those without a channel or valid times left out. */
export function programsByChannel(programs: readonly BaseItem[]): Map<string, BaseItem[]> {
  const out = new Map<string, BaseItem[]>();
  for (const p of programs) {
    if (!p.ChannelId || !(endOf(p) > startOf(p))) continue;
    const list = out.get(p.ChannelId) ?? [];
    list.push(p);
    out.set(p.ChannelId, list);
  }
  for (const list of out.values()) list.sort((a, b) => startOf(a) - startOf(b));
  return out;
}

/** What a channel shows at `now`, and what comes after (the first to start later). */
export function nowAndNext(programs: readonly BaseItem[], now: number): { now: BaseItem | null; next: BaseItem | null } {
  const current = programs.find((p) => startOf(p) <= now && now < endOf(p)) ?? null;
  const next = programs.find((p) => startOf(p) >= (current ? endOf(current) : now)) ?? null;
  return { now: current, next };
}

/** How far into a programme `now` is: 0 to 1. */
export function progressOf(p: BaseItem, now: number): number {
  const start = startOf(p);
  const length = endOf(p) - start;
  return length > 0 ? Math.min(1, Math.max(0, (now - start) / length)) : 0;
}

export interface GuideWindow { start: number; end: number }

/** The guide's span: from the half hour that began before `now`, for `hours`. */
export function guideWindow(now: number, hours: number): GuideWindow {
  const start = Math.floor(now / HALF_HOUR_MS) * HALF_HOUR_MS;
  return { start, end: start + hours * 60 * MINUTE_MS };
}

/** The window's width, at `perMinute` points a minute. */
export const guideWidth = (w: GuideWindow, perMinute: number) => ((w.end - w.start) / MINUTE_MS) * perMinute;

/** Where a moment is on the guide, in points from its left edge. */
export const guideX = (w: GuideWindow, at: number, perMinute: number) => ((at - w.start) / MINUTE_MS) * perMinute;

export interface GuideCell {
  program: BaseItem;
  left: number;
  width: number;
  /** Begun before the window, or going on after it: the cell is cut there. */
  cutStart: boolean;
  cutEnd: boolean;
}

/** A channel's row: its programmes placed on the window (gaps kept), cut at its edges; none outside it. */
export function guideRow(programs: readonly BaseItem[], w: GuideWindow, perMinute: number): GuideCell[] {
  const out: GuideCell[] = [];
  for (const p of programs) {
    const start = Math.max(startOf(p), w.start);
    const end = Math.min(endOf(p), w.end);
    if (!(end > start)) continue;
    const left = guideX(w, start, perMinute);
    out.push({ program: p, left, width: guideX(w, end, perMinute) - left, cutStart: startOf(p) < w.start, cutEnd: endOf(p) > w.end });
  }
  return out;
}

/** The time line's marks: every `stepMinutes` from the window's start. */
export function timeMarks(w: GuideWindow, stepMinutes: number): number[] {
  const out: number[] = [];
  for (let t = w.start; t < w.end; t += stepMinutes * MINUTE_MS) out.push(t);
  return out;
}

/** The channels before and after one, in the guide's order, going round (the player's channel up and down). */
export function neighbours(channels: readonly BaseItem[], channelId: string): { previous: BaseItem | null; next: BaseItem | null } {
  const i = channels.findIndex((c) => c.Id === channelId);
  if (i < 0 || channels.length < 2) return { previous: null, next: null };
  return { previous: channels[(i - 1 + channels.length) % channels.length]!, next: channels[(i + 1) % channels.length]! };
}
