// The announcement members see in JellyCrowd's header (Api/SettingsController.cs
// SetAnnouncement; edited from Web/header.js openAnnouncementEditor). The server replaces
// the text, the level AND the audience on every save: the audience must always be sent
// back, or a targeted announcement would turn into one for everyone.

import type { AnnouncementDto } from './types';

export type AnnouncementLevel = 'green' | 'yellow' | 'red';
export const ANNOUNCEMENT_LEVELS: AnnouncementLevel[] = ['green', 'yellow', 'red'];

/** A level as stored (anything unknown is green, as the server does). */
export function normalizeLevel(level: unknown): AnnouncementLevel {
  const l = String(level ?? '').toLowerCase();
  return (ANNOUNCEMENT_LEVELS as string[]).includes(l) ? (l as AnnouncementLevel) : 'green';
}

/**
 * The body of POST /JellyCrowd/Settings/Announcement; empty text clears the announcement. `lastDay` (ViewLok's own,
 * 19/10/2026): the last day it shows ("yyyy-MM-dd"), so it ends at the next midnight of this device; '' none; undefined:
 * not sent (JellyCrowd's server knows no end).
 */
export function announcementPayload(text: string, level: AnnouncementLevel, groupIds: readonly string[], lastDay?: string): AnnouncementDto {
  const body: AnnouncementDto = { Text: text.trim(), Level: normalizeLevel(level), GroupIds: [...new Set(groupIds)] };
  if (lastDay !== undefined) body.EndsAt = endOfDay(lastDay);
  return body;
}

/** The next midnight after the day ("yyyy-MM-dd", this device's time), ISO; null for no day. */
export function endOfDay(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1).toISOString() : null;
}

/** The last day an end time shows ("yyyy-MM-dd", this device's time): the day before its midnight; '' for none. */
export function lastDayOf(endsAt: string | null | undefined): string {
  const t = Date.parse(endsAt ?? '');
  if (Number.isNaN(t)) return '';
  const d = new Date(t - 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
