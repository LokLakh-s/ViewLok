// "Signaler un problème" (POST Reports, Api/ReportsController.cs): a message to the
// administrators, who are told at once and answer in the member's notifications. About a
// title from its page (Web/catalog.js, buildReportSection), or a general one from the
// account menu (Web/header.js, openReportDialog), which adds "Compte / accès".

import type { JellyCrowdClient } from './client';
import type { CatalogMediaType } from './types';

/** The categories the server knows (anything else is filed as "other"). */
export type ReportType = 'bug' | 'subtitles' | 'audio' | 'quality' | 'account' | 'other';

/** Offered about a title, in JellyCrowd's order. */
export const TITLE_REPORT_TYPES: ReportType[] = ['bug', 'subtitles', 'audio', 'quality', 'other'];
/** Offered from the account menu. */
export const GENERAL_REPORT_TYPES: ReportType[] = ['bug', 'subtitles', 'audio', 'quality', 'account', 'other'];

/** The server keeps the first 2000 characters. */
export const MAX_REPORT_LENGTH = 2000;

/** Models/ReportDto.cs. No media type: a general report. */
export interface ReportDto {
  MediaType?: CatalogMediaType | '';
  TmdbId?: number;
  Title?: string;
  /** The library item of the page it is filed from (JellyCrowd 1.11): the administrators open it from their queue. */
  ItemId?: string;
  Message: string;
  Type: ReportType;
}

/** Models/MediaReport.cs: what POST Reports answers. */
export interface MediaReport {
  Id: string;
  MediaType: string;
  TmdbId: number;
  Title: string;
  UserId: string;
  UserName: string;
  Message: string;
  Type: string;
  CreatedAt: string;
  Resolved: boolean;
  AdminResponse: string;
}

/** The body: about a title when one is given, general otherwise (as header.js sends it: no media fields). */
export function reportPayload(o: {
  message: string;
  type: ReportType;
  title?: { mediaType: CatalogMediaType; tmdbId: number; title: string; itemId?: string } | null;
}): ReportDto {
  const message = o.message.trim().slice(0, MAX_REPORT_LENGTH);
  if (!o.title) return { Message: message, Type: o.type };
  const item = o.title.itemId ? { ItemId: o.title.itemId } : {};
  return { MediaType: o.title.mediaType, TmdbId: o.title.tmdbId, Title: o.title.title, ...item, Message: message, Type: o.type };
}

export const reportsApi = {
  /** POST Reports: the report; 400 without a message. */
  send: (c: JellyCrowdClient, body: ReportDto, signal?: AbortSignal) => c.post<MediaReport>('/Reports', body, signal),
};
