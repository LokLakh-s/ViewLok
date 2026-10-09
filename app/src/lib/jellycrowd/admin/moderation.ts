// Moderation: members' problem reports and their reviews. Same order and filters as
// JellyCrowd's admin page (Web/admin.js renderReports and renderReviews,
// Web/catalog.lib.js orderReports).

import type { MediaReport, ModeratedReviewDto, ResolveReportDto } from './types';

export type ReportFilter = 'open' | 'resolved' | 'all';
export const REPORT_FILTERS: ReportFilter[] = ['open', 'resolved', 'all'];

export const isReportFilter = (value: unknown): value is ReportFilter =>
  typeof value === 'string' && (REPORT_FILTERS as string[]).includes(value);

/**
 * The reports to show: open ones first, and within each group the OLDEST first (the
 * backlog is what needs attention). The input is left untouched.
 */
export function orderReports(reports: readonly MediaReport[], filter: ReportFilter): MediaReport[] {
  const time = (r: MediaReport) => new Date(r.CreatedAt || 0).getTime() || 0;
  return reports
    .filter((r) => filter === 'all' || (filter === 'resolved' ? r.Resolved : !r.Resolved))
    .sort((a, b) => (a.Resolved === b.Resolved ? time(a) - time(b) : a.Resolved ? 1 : -1));
}

export function reportCounts(reports: readonly MediaReport[]): Record<ReportFilter, number> {
  const open = reports.filter((r) => !r.Resolved).length;
  return { open, resolved: reports.length - open, all: reports.length };
}

/** The report categories JellyCrowd files (ReportsController.KnownTypes); anything else is "other". */
export type ReportType = 'bug' | 'subtitles' | 'audio' | 'quality' | 'account' | 'other';
const REPORT_TYPES: ReportType[] = ['bug', 'subtitles', 'audio', 'quality', 'account', 'other'];

export function reportType(type: string | null | undefined): ReportType {
  const key = String(type ?? '').toLowerCase();
  return REPORT_TYPES.find((t) => t === key) ?? 'other';
}

/** A report with no title is a general one (playback, account…). */
export const isGeneralReport = (report: Pick<MediaReport, 'Title'>) => !report.Title;

/**
 * What a report is about: "Dark · S2E5", "Dark · S2", the title, or `general` for a general report (MediaReport.TitleOf,
 * JellyCrowd 1.11; SxEy untranslated, as there).
 */
export function reportTitle(report: Pick<MediaReport, 'Title' | 'Season' | 'Episode'>, general: string): string {
  if (isGeneralReport(report)) return general;
  if (report.Season === undefined || report.Season === null) return report.Title;
  return `${report.Title} · S${report.Season}${report.Episode !== undefined && report.Episode !== null ? `E${report.Episode}` : ''}`;
}

/** The body of a resolution: the note for the member, left out when there is none. */
export function resolvePayload(note: string): ResolveReportDto {
  const response = note.trim();
  return response ? { Response: response } : {};
}

/** A review's title: "Dune (film)", or "Film #438631" for an old review without its title. */
export function reviewTitle(review: Pick<ModeratedReviewDto, 'Title' | 'MediaType' | 'TmdbId'>, typeLabel: (mediaType: string) => string): string {
  const type = typeLabel(review.MediaType);
  return review.Title ? `${review.Title} (${type})` : `${type} #${review.TmdbId}`;
}

/** The list after one item changed on the server (hidden, resolved…). */
export function replaceById<T extends { Id: string }>(list: readonly T[], updated: T): T[] {
  return list.map((item) => (item.Id === updated.Id ? updated : item));
}

export function removeById<T extends { Id: string }>(list: readonly T[], id: string): T[] {
  return list.filter((item) => item.Id !== id);
}
