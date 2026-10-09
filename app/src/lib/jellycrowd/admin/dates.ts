// Dates as JellyCrowd sends them, and as the admin screens show them.
//
// Jellyfin's JsonDateTimeConverter (src/Jellyfin.Extensions/Json/Converters, v12.1)
// writes a DateTime with no milliseconds as "yyyy-MM-ddTHH:mm:ss.fffffffZ" (always a Z),
// and any other one through System.Text.Json, which adds a "Z" only when the value's
// Kind is UTC. JellyCrowd stores UTC times, but a value read back without its Kind would
// come out with no offset at all: such a string is taken as UTC here, never as local
// time (which a plain `new Date()` would do).

import { locale } from '@/i18n';

/** A server timestamp as a Date (UTC when it carries no offset); null when absent or unreadable. */
export function parseServerDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const hasTime = value.includes('T');
  const hasOffset = /(Z|[+-]\d\d:?\d\d)$/i.test(value);
  const date = new Date(hasTime && !hasOffset ? `${value}Z` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "12/09/2026" (fr) or "9/12/2026" (en), in the viewer's time zone; '' when unknown. */
export function formatDay(value: string | null | undefined): string {
  const date = parseServerDate(value);
  return date ? date.toLocaleDateString(locale()) : '';
}

/** Day and time, without seconds. */
export function formatDayTime(value: string | null | undefined): string {
  const date = parseServerDate(value);
  return date ? date.toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) : '';
}

/** The year of a TMDB date ("2021-10-22" → "2021"); '' when absent. */
export function yearOf(releaseDate: string | null | undefined): string {
  return releaseDate && /^\d{4}/.test(releaseDate) ? releaseDate.slice(0, 4) : '';
}
