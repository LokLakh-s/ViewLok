// Statistics: the periods, hours, and the activity chart (Web/admin.js renderStats,
// statsChart; Api/StatsController.cs).

import type { StatsDayDto } from './types';

/** The windows JellyCrowd offers, in days; 0 is all time. */
export const STATS_PERIODS = [7, 30, 90, 365, 0] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];
/** StatsController's default window. */
export const DEFAULT_PERIOD: StatsPeriod = 30;

/** A period from the address (?days=), else the default. */
export function parsePeriod(value: unknown): StatsPeriod {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return (STATS_PERIODS as readonly number[]).includes(n) && String(value ?? '') !== '' ? (n as StatsPeriod) : DEFAULT_PERIOD;
}

/** Whole hours, as JellyCrowd rounds watch time. */
export const watchHours = (minutes: number | undefined) => Math.round((minutes || 0) / 60);

export interface ChartBar {
  date: string;
  plays: number;
  minutes: number;
  /** Bar height in percent of the tallest day; a day with plays always shows a sliver. */
  height: number;
}

export function chartBars(daily: readonly StatsDayDto[]): ChartBar[] {
  const max = Math.max(1, ...daily.map((d) => d.Plays || 0));
  return daily.map((d) => ({
    date: d.Date,
    plays: d.Plays || 0,
    minutes: d.Minutes || 0,
    height: d.Plays > 0 ? Math.max(2, (d.Plays / max) * 100) : 0,
  }));
}
