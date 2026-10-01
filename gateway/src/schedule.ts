// Jellyfin's parental access schedule, checked the way Jellyfin checks it for a
// password sign-in (User.IsParentalScheduleAllowed): one schedule must cover the
// current day and hour, in the server's local time (TZ).

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEKDAYS = [1, 2, 3, 4, 5];
const WEEKEND = [0, 6];

// Jellyfin's DynamicDayOfWeek, by name or by value (Sunday = 0 … Saturday = 6,
// Everyday = 7, Weekday = 8, Weekend = 9). Null for anything else.
function daysOf(value: unknown): number[] | null {
  const key = typeof value === 'string' ? value.trim().toLowerCase() : value;
  if (key === 'everyday' || key === 7) return [0, 1, 2, 3, 4, 5, 6];
  if (key === 'weekday' || key === 8) return WEEKDAYS;
  if (key === 'weekend' || key === 9) return WEEKEND;
  if (typeof key === 'number' && Number.isInteger(key) && key >= 0 && key <= 6) return [key];
  const index = typeof key === 'string' ? DAYS.indexOf(key) : -1;
  return index >= 0 ? [index] : null;
}

function allows(schedule: unknown, day: number, hour: number): boolean {
  if (typeof schedule !== 'object' || schedule === null) return false;
  const { DayOfWeek, StartHour, EndHour } = schedule as Record<string, unknown>;
  if (typeof StartHour !== 'number' || typeof EndHour !== 'number') return false;
  return (daysOf(DayOfWeek)?.includes(day) ?? false) && hour >= StartHour && hour <= EndHour;
}

/** Whether the schedules (Policy.AccessSchedules) allow a sign-in at `now`; none means always. */
export function isAccessAllowed(schedules: unknown, now: Date): boolean {
  if (!Array.isArray(schedules) || schedules.length === 0) return true;
  // Fractional hours, both ends included, as Jellyfin's TimeOfDay.TotalHours comparison.
  const hour = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600 + now.getMilliseconds() / 3_600_000;
  return schedules.some((s) => allows(s, now.getDay(), hour));
}
