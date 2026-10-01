// "Mon activité": the member's own statistics and viewing history, as JellyCrowd's
// dashboard shows them (Web/dashboard.js: an overview and a history tab). GET Stats/Me
// (Api/StatsController.cs) and the History endpoints (Api/HistoryController.cs: Mine,
// Mine/Hidden, Mine/Clear, Mine/{id}/Delete). Hiding the history only hides it from the
// member: the server keeps recording for its statistics.

import { t } from '@/i18n';
import { partOf } from '../sagas';
import type { JellyCrowdClient } from './client';

/** Models/StatsItemDto.cs. */
export interface StatsItemDto {
  /** The movie, the series (a top), the library. */
  ItemId: string;
  Name: string;
  Plays: number;
  Minutes: number;
}

/** Models/StatsRecentDto.cs. */
export interface StatsRecentDto {
  UserName: string;
  /** "Dune" or "The Office · S2E5". */
  Label: string;
  Type: string;
  PlayedAtUtc: string;
  Minutes: number;
  /** ViewLok's server only (15/10/2026): the item and its series, for their pictures. */
  ItemId?: string | null;
  SeriesId?: string | null;
}

/** Models/StatsDayDto.cs. */
export interface StatsDayDto {
  /** UTC day, "yyyy-MM-dd". */
  Date: string;
  Plays: number;
  Minutes: number;
}

/** Models/UserDashboardDto.cs: GET Stats/Me?windowDays=. */
export interface UserDashboardDto {
  /** 0: all time. */
  WindowDays: number;
  TotalPlays: number;
  TotalMinutes: number;
  TopMovies: StatsItemDto[];
  TopShows: StatsItemDto[];
  Recent: StatsRecentDto[];
  RequestsTotal: number;
  RequestsPending: number;
  RequestsApproved: number;
  RequestsAvailable: number;
  RequestsDenied: number;
  QuotaUsedBytes: number;
  /** 0 when unlimited. */
  QuotaTotalBytes: number;
  QuotaUnlimited: boolean;
  /** The oldest play recorded on the server. */
  DataSinceUtc?: string;
  /** 1 = most watch time; 0 without plays in the window. */
  RankByMinutes: number;
  RankedUsers: number;
  /** Oldest first. */
  Daily: StatsDayDto[];
  /** Name = the library's. */
  ByLibrary: StatsItemDto[];
}

/** Models/PlaybackHistoryEntryDto.cs. */
export interface PlaybackHistoryEntryDto {
  Id: string;
  /** The episode's name for a series. */
  Title: string;
  ItemType: string;
  /** Empty for a film. */
  SeriesName: string;
  Season?: number;
  Episode?: number;
  LibraryName: string;
  PlayedAtUtc: string;
  Minutes: number;
  /** ViewLok's server only (15/10/2026): the item and its series, for their pictures. */
  ItemId?: string | null;
  SeriesId?: string | null;
}

/** Models/MyHistoryDto.cs: GET History/Mine (no entries when hidden). */
export interface MyHistoryDto {
  Hidden: boolean;
  /** Newest first, at most 1000. */
  Entries: PlaybackHistoryEntryDto[];
}

/** The periods dashboard.js offers (days; 0 = all time). */
export const STATS_PERIODS = [7, 30, 90, 365, 0] as const;
export const DEFAULT_STATS_PERIOD = 30;

/** Whole hours, as dashboard.js shows watch time. */
export const hours = (minutes: number | null | undefined) => Math.round((minutes || 0) / 60);

/** A history line: "Severance · S1E2 · Titre", or a film's title (catalog.lib.js, historyEntryLabel). */
export function historyEntryLabel(e: Pick<PlaybackHistoryEntryDto, 'Title' | 'SeriesName' | 'Season' | 'Episode'> & { ItemId?: string | null }): string {
  if (e.SeriesName) {
    let label = e.SeriesName;
    // A saga's part (lib/sagas.ts): « Partie 2 », not an episode.
    const part = e.ItemId ? partOf({ Id: e.ItemId, Type: 'Episode' }) : null;
    if (part) label += ` · ${t('catalog.card.part', { n: part.part.Number })}`;
    else if (e.Season != null && e.Episode != null) label += ` · S${e.Season}E${e.Episode}`;
    if (e.Title && e.Title !== e.SeriesName) label += ` · ${e.Title}`;
    return label;
  }
  return e.Title || '';
}

export interface HistoryFilters {
  query: string;
  /** "yyyy-MM-dd", inclusive; empty: open. */
  from: string;
  to: string;
}

/** Filters by words (title, series, library) and local days, both ends included (catalog.lib.js, filterHistory). */
export function filterHistory(entries: readonly PlaybackHistoryEntryDto[], f: HistoryFilters): PlaybackHistoryEntryDto[] {
  const q = f.query.trim().toLowerCase();
  const fromMs = f.from ? new Date(`${f.from}T00:00:00`).getTime() : NaN;
  const toMs = f.to ? new Date(`${f.to}T23:59:59.999`).getTime() : NaN;
  return entries.filter((e) => {
    if (q && !`${e.Title} ${e.SeriesName} ${e.LibraryName}`.toLowerCase().includes(q)) return false;
    if (!Number.isNaN(fromMs) || !Number.isNaN(toMs)) {
      const when = new Date(e.PlayedAtUtc).getTime();
      if (Number.isNaN(when)) return false;
      if (!Number.isNaN(fromMs) && when < fromMs) return false;
      if (!Number.isNaN(toMs) && when > toMs) return false;
    }
    return true;
  });
}

/** Bar heights for the activity chart, 0–1 of the busiest day, for minutes or plays. */
export function dailyBars(daily: readonly StatsDayDto[], metric: 'minutes' | 'plays'): number[] {
  const values = daily.map((d) => (metric === 'plays' ? d.Plays : d.Minutes) || 0);
  const max = Math.max(1, ...values);
  return values.map((v) => v / max);
}

type Signal = AbortSignal | undefined;

export const activityApi = {
  /** GET Stats/Me?windowDays= (0: all time; the server defaults to 30). */
  stats: (c: JellyCrowdClient, windowDays: number, signal?: Signal) => c.get<UserDashboardDto>('/Stats/Me', { windowDays }, signal),
  /** GET History/Mine */
  history: (c: JellyCrowdClient, signal?: Signal) => c.get<MyHistoryDto>('/History/Mine', undefined, signal),
  /** POST History/Mine/Hidden?hidden=: 204. */
  setHidden: (c: JellyCrowdClient, hidden: boolean, signal?: Signal) => c.post<void>('/History/Mine/Hidden', undefined, signal, { hidden }),
  /** POST History/Mine/Clear: how many entries went. */
  clear: (c: JellyCrowdClient, signal?: Signal) => c.post<number>('/History/Mine/Clear', undefined, signal),
  /** POST History/Mine/{id}/Delete: 204; 404. */
  deleteOne: (c: JellyCrowdClient, id: string, signal?: Signal) => c.post<void>(`/History/Mine/${encodeURIComponent(id)}/Delete`, undefined, signal),
};
