// The releases calendar (GET Catalog/Calendar, Api/CatalogController.cs): films coming out
// in the period (several regions), episodes of the series the member requested or follows,
// and the requests scheduled on a day. JellyCrowd's own page (Web/calendar.js): a month
// grid, a week, a day; previous, next, a date to jump to; the original language and the
// country as filters. A title someone asked for is marked (anyone's: no name is given).

import type { Query } from '../jellyfin/urls';
import type { JellyCrowdClient } from './client';
import type { ContentLocale } from './locale';
import type { CatalogItem } from './types';

export type CalendarView = 'month' | 'week' | 'day';
export const CALENDAR_VIEWS: CalendarView[] = ['month', 'week', 'day'];

/** The filters calendar.js offers (labels from Intl.DisplayNames). */
export const FILTER_LANGUAGES = ['en', 'fr', 'es', 'it', 'de', 'pt', 'ja', 'ko', 'zh', 'hi'] as const;
export const FILTER_COUNTRIES = ['US', 'FR', 'ES', 'IT', 'GB', 'DE', 'JP', 'KR', 'CA', 'IN'] as const;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** A local day as "yyyy-MM-dd" (the calendar's days are the reader's). */
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** "yyyy-MM-dd" as a local day, or null. */
export function parseDay(value: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The Monday of the week of `d`. */
export function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

/** The days a week or day view spans. */
export function viewDays(view: CalendarView, anchor: Date): Date[] {
  if (view === 'day') return [new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())];
  const start = weekStart(anchor);
  return Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

/** The dates asked of the server: the whole month, the week, the day. */
export function viewRange(view: CalendarView, anchor: Date): { from: string; to: string } {
  if (view === 'month') {
    const y = anchor.getFullYear();
    const m = anchor.getMonth();
    return { from: isoDay(new Date(y, m, 1)), to: isoDay(new Date(y, m + 1, 0)) };
  }
  const days = viewDays(view, anchor);
  return { from: isoDay(days[0]!), to: isoDay(days[days.length - 1]!) };
}

/** The anchor moved one month, week or day. */
export function stepAnchor(view: CalendarView, anchor: Date, delta: number): Date {
  const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  if (view === 'month') {
    // From the 1st: 31 January + 1 month must land in February.
    return new Date(d.getFullYear(), d.getMonth() + delta, 1);
  }
  d.setDate(d.getDate() + delta * (view === 'week' ? 7 : 1));
  return d;
}

export interface MonthCell {
  day: number;
  iso: string;
}

/** A Monday-first month grid: weeks of seven cells, null outside the month (catalog.lib.js, buildMonthMatrix). */
export function monthMatrix(year: number, month: number): (MonthCell | null)[][] {
  const first = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (MonthCell | null)[] = Array.from({ length: first }, () => null);
  for (let day = 1; day <= days; day++) cells.push({ day, iso: `${year}-${pad2(month + 1)}-${pad2(day)}` });
  while (cells.length % 7) cells.push(null);
  const weeks: (MonthCell | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Releases by day ("yyyy-MM-dd"), in the server's order; undated ones left out (catalog.lib.js, groupByReleaseDate). */
export function groupByReleaseDate(items: readonly CatalogItem[]): Map<string, CatalogItem[]> {
  const byDay = new Map<string, CatalogItem[]>();
  for (const item of items) {
    const day = (item.ReleaseDate ?? '').slice(0, 10);
    if (day.length !== 10) continue;
    const list = byDay.get(day);
    if (list) list.push(item); else byDay.set(day, [item]);
  }
  return byDay;
}

/** An episode's tag: " S2E5" (as calendar.js writes it), or empty. */
export const episodeTag = (item: Pick<CatalogItem, 'SeasonNumber' | 'EpisodeNumber'>) =>
  item.EpisodeNumber ? `S${item.SeasonNumber ?? 0}E${item.EpisodeNumber}` : '';

export interface CalendarFilters {
  originalLanguage?: string;
  originCountry?: string;
}

export function calendarQuery(range: { from: string; to: string }, locale: ContentLocale, filters: CalendarFilters = {}): Query {
  return {
    language: locale.language,
    region: locale.region,
    from: range.from,
    to: range.to,
    originalLanguage: filters.originalLanguage || undefined,
    originCountry: filters.originCountry || undefined,
  };
}

export const calendarApi = {
  /** GET Catalog/Calendar?from=&to=: the period's releases, by date (503: TMDB down). */
  releases: (c: JellyCrowdClient, range: { from: string; to: string }, locale: ContentLocale, filters?: CalendarFilters, signal?: AbortSignal) =>
    c.get<CatalogItem[]>('/Catalog/Calendar', calendarQuery(range, locale, filters), signal),
};
