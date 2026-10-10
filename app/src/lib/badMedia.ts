// « Mauvais média » (12/11/2026): a movie or an episode Radarr/Sonarr downloaded that is the wrong one, reported by a
// member. ViewLok's server (gateway/src/requests/bad-media.ts) bans its torrent, removes the file and looks for another;
// the report is kept, to undo it: Réglages › Médias signalés (the member's own, and theirs another reported), Modération
// (everyone's, for the administrators).

import type { Key } from '@/i18n';
import { lokviewServer } from './jellycrowd';

export const BAD_MEDIA_REASONS = ['wrong_title', 'language', 'quality', 'broken'] as const;
export type BadMediaReason = (typeof BAD_MEDIA_REASONS)[number];
export type BadMediaStatus = 'searching' | 'replaced' | 'cancelled';
export const MAX_BAD_MEDIA_NOTE = 500;

export interface BadMediaEpisode { Season?: number | null; Episode?: number | null }

/** Whether a media can be reported; why not; its torrent's other episodes (a pack). */
export interface BadMediaCheck {
  Reportable: boolean;
  Why?: 'not_downloaded' | 'no_torrent';
  Others?: BadMediaEpisode[];
}

/** A report, as ViewLok's server writes it (null fields left out). */
export interface BadMediaReport {
  Id: number;
  Title: string;
  MediaType: 'movie' | 'tv';
  TmdbId: number;
  Season?: number | null;
  Episode?: number | null;
  PosterPath?: string | null;
  SeriesItemId?: string | null;
  /** The pack's other episodes taken out with it. */
  Others: BadMediaEpisode[];
  Reason: BadMediaReason;
  Note?: string | null;
  ReportedAt: string;
  ReportedBy: string;
  ByMe: boolean;
  Owner: boolean;
  Status: BadMediaStatus;
  ReplacedAt?: string | null;
  CancelledAt?: string | null;
  CancelledBy?: string | null;
  CanUndo: boolean;
  /** The administrators': the torrent's name, an error, files still to delete. */
  Torrent?: string;
  Error?: string | null;
  Pending?: boolean;
}

/** « S1E2 ». */
export const episodeCode = (e: BadMediaEpisode) => (e.Season != null && e.Episode != null ? `S${e.Season}E${e.Episode}` : '');

/** « Dune », « Dark · S1E2 ». */
export function badMediaTitle(r: Pick<BadMediaReport, 'Title' | 'Season' | 'Episode'>): string {
  const code = episodeCode(r);
  return code ? `${r.Title} · ${code}` : r.Title;
}

export const reasonKey = (reason: BadMediaReason): Key => `badMedia.reasons.${reason}` as Key;

/** What a refused report means: another just did it, it is not one Radarr/Sonarr downloaded, its torrent unknown, Radarr/Sonarr away. */
export type BadMediaRefusal = 'already' | 'not_downloaded' | 'no_torrent' | 'unavailable' | 'other';

export function badMediaRefusal(e: unknown): BadMediaRefusal {
  const status = (e as { status?: number })?.status;
  const text = String((e as { detail?: unknown })?.detail ?? (e as Error)?.message ?? '');
  if (status === 409) return 'already';
  if (/no_torrent/.test(text)) return 'no_torrent';
  if (status === 422 || /not_downloaded/.test(text)) return 'not_downloaded';
  if (status === 503) return 'unavailable';
  return 'other';
}

export const badMediaApi = {
  check: (itemId: string, signal?: AbortSignal) => lokviewServer.get<BadMediaCheck>('/BadMedia/Check', { ItemId: itemId }, signal),
  report: (itemId: string, reason: BadMediaReason, note: string, withOthers: boolean) =>
    lokviewServer.post<{ Report: BadMediaReport }>('/BadMedia', { ItemId: itemId, Reason: reason, ...(note.trim() ? { Note: note.trim() } : {}), WithOthers: withOthers }),
  mine: (signal?: AbortSignal) => lokviewServer.get<{ Reports: BadMediaReport[] }>('/BadMedia/Mine', undefined, signal),
  admin: (signal?: AbortSignal) => lokviewServer.get<{ Reports: BadMediaReport[] }>('/BadMedia/Admin', undefined, signal),
  undo: (id: number) => lokviewServer.post<{ Report: BadMediaReport }>(`/BadMedia/${id}/Undo`, {}),
};
