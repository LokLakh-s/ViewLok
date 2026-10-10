// How items read on screen: durations, positions, years, episode numbers, progress.
// Jellyfin counts time in ticks: 10,000,000 per second.

import { t } from '@/i18n';
import type { BaseItem } from './jellyfin/types';

export const TICKS_PER_SECOND = 10_000_000;

/** A running time: "52 min", "2 h", "1 h 52 min". Null under a minute or unknown. */
export function formatRuntime(ticks: number | undefined): string | null {
  if (!ticks || ticks < 0) return null;
  const minutes = Math.round(ticks / TICKS_PER_SECOND / 60);
  if (minutes < 1) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return t('browse.format.minutes', { m });
  return m ? t('browse.format.hoursMinutes', { h, m }) : t('browse.format.hours', { h });
}

/** A position in a video, as a clock: "12:05", "1:02:13". */
export function formatClock(ticks: number): string {
  const total = Math.max(0, Math.floor(ticks / TICKS_PER_SECOND));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** "S1 · É3" for an episode with both numbers, else null. */
export function episodeLabel(item: Pick<BaseItem, 'ParentIndexNumber' | 'IndexNumber'>): string | null {
  if (item.ParentIndexNumber == null || item.IndexNumber == null) return null;
  return t('browse.format.episodeLabel', { season: item.ParentIndexNumber, episode: item.IndexNumber });
}

/** The year a title came out; for a series, its span ("2015 – 2019", "depuis 2021"). */
export function yearLabel(item: Pick<BaseItem, 'Type' | 'ProductionYear' | 'EndDate' | 'Status'>): string | null {
  const start = item.ProductionYear;
  if (!start) return null;
  if (item.Type !== 'Series') return String(start);
  const end = item.EndDate ? new Date(item.EndDate).getUTCFullYear() : null;
  if (item.Status === 'Ended') {
    return end && end !== start ? t('browse.format.yearRange', { start: String(start), end: String(end) }) : String(start);
  }
  if (item.Status === 'Continuing') return t('browse.format.yearOngoing', { start: String(start) });
  return String(start);
}

/** Where the member stopped, in ticks (0: not started, or finished). */
export function resumeTicks(item: BaseItem): number {
  const ticks = item.UserData?.PlaybackPositionTicks ?? 0;
  return ticks > 0 ? ticks : 0;
}

/** How much of a started video was watched, 0–100; null when not started. */
export function progressPercent(item: BaseItem): number | null {
  const position = resumeTicks(item);
  if (!position) return null;
  const pct = item.UserData?.PlayedPercentage ?? (item.RunTimeTicks ? (position / item.RunTimeTicks) * 100 : null);
  if (pct == null || !Number.isFinite(pct)) return null;
  return Math.min(100, Math.max(0, pct));
}
