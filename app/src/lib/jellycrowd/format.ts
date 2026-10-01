// Dates of the catalogue as they read. TMDB's dates are days ("2026-03-14": a local day,
// not UTC midnight, or it would show the day before west of Greenwich); JellyCrowd's own
// are instants ("2026-09-30T18:04:11.0000000Z").

import { locale } from '@/i18n';

export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const d = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "14 mars 2026", or the raw value when it is not a date. */
export function formatDate(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const d = typeof value === 'number' ? new Date(value) : parseDate(value);
  if (!d) return String(value);
  return d.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
}
