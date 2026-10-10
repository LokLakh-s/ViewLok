// What the dashboard says about the server, as jellyfin-web 12.1's widgets compute it
// (src/apps/dashboard/features/sessions, features/storage, components/playback/playmethodhelper.js).

import { locale, t } from '@/i18n';
import type { BaseItem } from '../types';
import type { FolderStorage, Session, TaskInfo } from './types';

/** A session is shown while it was active in the last 95 seconds and plays something or has a member (filterSessions.ts). */
export const ACTIVE_SECONDS = 95;

export function activeSessions(sessions: readonly Session[], now: number): Session[] {
  return sessions.filter((s) => {
    const last = s.LastActivityDate ? Date.parse(s.LastActivityDate) : NaN;
    return Number.isFinite(last) && last >= now - ACTIVE_SECONDS * 1000 && (!!s.NowPlayingItem || !!s.UserId);
  });
}

export type DisplayPlayMethod = 'Remux' | 'DirectStream' | 'DirectPlay' | 'Transcode';

/** How a session plays, in jellyfin-web's four words (getDisplayPlayMethod). */
export function displayPlayMethod(s: Session): DisplayPlayMethod | null {
  if (!s.NowPlayingItem) return null;
  const tr = s.TranscodingInfo;
  if ((tr?.IsVideoDirect || !tr?.VideoCodec) && tr?.IsAudioDirect) return 'Remux';
  if (tr?.IsVideoDirect) return 'DirectStream';
  const method = s.PlayState?.PlayMethod;
  if (method === 'Transcode') return 'Transcode';
  if (method === 'DirectStream' || method === 'DirectPlay') return 'DirectPlay';
  return null;
}

/** What plays: the series, album or artist above, the title under it (getNowPlayingName). */
export function nowPlaying(item: BaseItem & { Artists?: string[] | null; Album?: string | null }): { top: string; bottom: string } {
  const name = item.Type === 'Episode' && item.IndexNumber !== undefined && item.IndexNumber !== null
    ? `${item.ParentIndexNumber ?? '?'}×${String(item.IndexNumber).padStart(2, '0')} · ${item.Name ?? ''}`
    : item.Name ?? '';
  if (item.Artists?.length) return { top: item.Artists[0]!, bottom: name };
  if (item.SeriesName || item.Album) return { top: (item.SeriesName || item.Album)!, bottom: name };
  return { top: name, bottom: item.ProductionYear ? String(item.ProductionYear) : '' };
}

/** A transcode's stream: "8.2 Mbps HLS H264 AAC" (getSessionNowPlayingStreamInfo). */
export function streamLine(s: Session): string {
  const tr = s.TranscodingInfo;
  if (!tr) return '';
  const parts: string[] = [];
  if (tr.Bitrate) parts.push(tr.Bitrate > 1e6 ? `${(tr.Bitrate / 1e6).toFixed(1)} Mbps` : `${Math.floor(tr.Bitrate / 1e3)} Kbps`);
  if (tr.Container) parts.push(tr.Container.toUpperCase());
  if (tr.VideoCodec) parts.push(tr.VideoCodec.toUpperCase());
  if (tr.AudioCodec && tr.AudioCodec !== tr.Container) parts.push(tr.AudioCodec.toUpperCase());
  if (tr.Width && tr.Height) parts.push(`${tr.Width}×${tr.Height}`);
  return parts.join(' ');
}

/** Where the session is in what it plays, in percent, or null. */
export function sessionPercent(s: Session): number | null {
  const pos = s.PlayState?.PositionTicks;
  const total = s.NowPlayingItem?.RunTimeTicks;
  return pos && total ? Math.min(100, (pos / total) * 100) : null;
}

/** A disk's total and used share (features/storage/utils/space.ts): -1 when unknown. */
export function storageTotal(f?: FolderStorage): number {
  if (f?.UsedSpace === undefined || f.UsedSpace < 0) return -1;
  return Math.max(0, f.FreeSpace ?? 0) + Math.max(0, f.UsedSpace);
}

export function storagePercent(f?: FolderStorage): number {
  const total = storageTotal(f);
  return total <= 0 ? 0 : Math.min(100, ((f?.UsedSpace ?? 0) / total) * 100);
}

/** Red from 90 %, gold from 80 % (getStatusColor). */
export const storageTone = (percent: number): 'danger' | 'warning' | 'ok' => (percent >= 90 ? 'danger' : percent >= 80 ? 'warning' : 'ok');

export const runningTasks = (tasks: readonly TaskInfo[]) => tasks.filter((t) => t.State === 'Running' || t.State === 'Cancelling');

/** "il y a 5 min", "dans 2 h"… (jellyfin-web's formatDistanceToNow). */
export function relativeTime(iso: string | null | undefined, now: number): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(at)) return '';
  const seconds = Math.round((at - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return relative(seconds, 'second');
  if (abs < 3600) return relative(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return relative(Math.round(seconds / 3600), 'hour');
  if (abs < 30 * 86_400) return relative(Math.round(seconds / 86_400), 'day');
  if (abs < 365 * 86_400) return relative(Math.round(seconds / (30 * 86_400)), 'month');
  return relative(Math.round(seconds / (365 * 86_400)), 'year');
}

type TimeUnit = 'second' | 'minute' | 'hour' | 'day' | 'month' | 'year';

/**
 * Intl's words where the engine has them (browsers, the desktop app), the app's own otherwise: Hermes, the Android
 * app's engine, has no Intl.RelativeTimeFormat, and every screen showing such a time failed there (the dashboard,
 * the sign-in's open devices; seen 28/11/2026).
 */
function relative(value: number, unit: TimeUnit): string {
  if (typeof Intl.RelativeTimeFormat === 'function') {
    return new Intl.RelativeTimeFormat(locale(), { numeric: 'auto', style: 'short' }).format(value, unit);
  }
  if (value === 0) return t('common.relative.now');
  const when = t(`common.relative.${unit}`, { count: Math.abs(value) });
  return t(value < 0 ? 'common.relative.ago' : 'common.relative.in', { when });
}

/** A date and time, short: "10 oct. 2026, 14:05". */
export function dateTime(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** A duration: "3 s", "4 min 12 s", "1 h 05 min". */
export function durationText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min${s % 60 ? ` ${s % 60} s` : ''}`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
