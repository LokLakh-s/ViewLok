// What the JellyCrowd rows of the home take from the pages they come from: "Mes demandes"
// (requests.ts, the same rows) and the calendar (calendar.ts, this week). Pure functions.

import { groupByReleaseDate, viewRange } from './calendar';
import { buildRequestRows, type RequestRow } from './requests';
import type { CatalogItem, DownloadStatusDto, RequestRecord } from './types';

/** Still on its way: waiting, approved, downloading or planned, or a season partly there; not there, refused, nor being deleted. */
export function inProgress(row: RequestRow): boolean {
  if (row.status.kind === 'deletion') return false;
  if (row.status.kind === 'partial') return true;
  return row.status.status !== 'available' && row.status.status !== 'denied';
}

/** "Mes demandes en cours": the rows of "Mes demandes" (same grouping and order), those still on their way. */
export function requestsInProgress(requests: readonly RequestRecord[], statuses: readonly DownloadStatusDto[], nowMs: number): RequestRow[] {
  return buildRequestRows(requests, statuses, nowMs).filter(inProgress);
}

/** This week, Monday to Sunday (the calendar's week view). */
export const thisWeek = (now: Date) => viewRange('week', now);

/** A week's releases by day, in the server's order within a day; undated ones left out (as the calendar). */
export function releasesByDate(items: readonly CatalogItem[]): CatalogItem[] {
  const byDay = groupByReleaseDate(items);
  return [...byDay.keys()].sort().flatMap((day) => byDay.get(day)!);
}
