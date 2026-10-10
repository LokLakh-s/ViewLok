// Scheduled tasks as jellyfin-web 12.1 shows them (src/apps/dashboard/features/tasks/utils): grouped by category, a
// trigger in words ("Tous les jours à 3:00"), and the choices of a new trigger.

import { locale, t } from '@/i18n';
import type { DayOfWeek, TaskInfo, TaskTrigger, TaskTriggerType } from './types';

export const TICKS_PER_MS = 10_000;
const HOUR_TICKS = 3600 * 1000 * TICKS_PER_MS;

/** jellyfin-web's intervals: 15, 30, 45 minutes, 1, 2, 3, 4, 6, 8, 12, 24 hours (in ticks). */
export const INTERVALS = [0.25, 0.5, 0.75, 1, 2, 3, 4, 6, 8, 12, 24].map((h) => h * HOUR_TICKS);

export const TRIGGER_TYPES: TaskTriggerType[] = ['DailyTrigger', 'WeeklyTrigger', 'IntervalTrigger', 'StartupTrigger'];
export const WEEK: DayOfWeek[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** A time of day ("03:00", "15:45") from ticks after midnight. */
export function timeOfDay(ticks: number): string {
  const minutes = Math.round(ticks / TICKS_PER_MS / 60_000);
  const d = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
}

/** Every quarter of an hour of a day, as jellyfin-web offers them. */
export const TIMES_OF_DAY = Array.from({ length: 96 }, (_, i) => i * 15 * 60_000 * TICKS_PER_MS);

/** A day's name in the interface's language ("lundi"). */
export function dayName(day: DayOfWeek): string {
  // 2024-01-01 was a Monday.
  const d = new Date(2024, 0, 1 + WEEK.indexOf(day));
  return d.toLocaleDateString(locale(), { weekday: 'long' });
}

export function intervalText(ticks: number): string {
  const hours = ticks / HOUR_TICKS;
  if (hours < 1) return t('server.tasks.everyMinutes', { count: Math.round(hours * 60) });
  if (hours === 1) return t('server.tasks.everyHour');
  return t('server.tasks.everyHours', { count: hours });
}

/** A trigger in words (getTriggerFriendlyName). */
export function triggerText(trigger: TaskTrigger): string {
  switch (trigger.Type) {
    case 'DailyTrigger':
      return t('server.tasks.dailyAt', { time: timeOfDay(trigger.TimeOfDayTicks ?? 0) });
    case 'WeeklyTrigger':
      return t('server.tasks.weeklyAt', { day: trigger.DayOfWeek ? dayName(trigger.DayOfWeek) : '', time: timeOfDay(trigger.TimeOfDayTicks ?? 0) });
    case 'IntervalTrigger':
      return intervalText(trigger.IntervalTicks ?? 0);
    case 'StartupTrigger':
      return t('server.tasks.onStartup');
    default:
      return String(trigger.Type);
  }
}

/** "Durée maximale : 2 h", or null without a limit. */
export function timeLimitText(trigger: TaskTrigger): string | null {
  if (!trigger.MaxRuntimeTicks) return null;
  return t('server.tasks.timeLimit', { count: trigger.MaxRuntimeTicks / HOUR_TICKS });
}

/** A new trigger from the form's choices; `hours`: its time limit, blank for none. */
export function newTrigger(type: TaskTriggerType, timeTicks: number, day: DayOfWeek, intervalTicks: number, hours: string): TaskTrigger | null {
  const h = hours.trim().replace(',', '.');
  if (h && !(Number(h) > 0)) return null;
  const limit = h ? { MaxRuntimeTicks: Math.round(Number(h) * HOUR_TICKS) } : {};
  switch (type) {
    case 'DailyTrigger':
      return { Type: type, TimeOfDayTicks: timeTicks, ...limit };
    case 'WeeklyTrigger':
      return { Type: type, TimeOfDayTicks: timeTicks, DayOfWeek: day, ...limit };
    case 'IntervalTrigger':
      return { Type: type, IntervalTicks: intervalTicks, ...limit };
    default:
      return { Type: type, ...limit };
  }
}

/** The tasks by category, both in name order. */
export function byCategory(tasks: readonly TaskInfo[]): { category: string; tasks: TaskInfo[] }[] {
  const categories = [...new Set(tasks.map((x) => x.Category ?? ''))].sort((a, b) => a.localeCompare(b));
  return categories.map((category) => ({
    category,
    tasks: tasks.filter((x) => (x.Category ?? '') === category).sort((a, b) => (a.Name ?? '').localeCompare(b.Name ?? '')),
  }));
}
