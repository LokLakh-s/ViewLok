// What a notification says, built as JellyCrowd builds it: the request events
// (JC/Services/NotificationMessages.cs), the Discord embeds (NotificationEmbeds.cs) and which
// personal category an event falls in (PersonalDelivery.cs). Pure functions over a Translate.

import type { Translate } from './strings.js';

/** JC/Models/NotificationEvent.cs */
export type RequestEvent = 'Created' | 'Approved' | 'Denied' | 'Available' | 'Failed';

/** JC/Models/PersonalNotifyKind.cs */
export type PersonalKind = 'None' | 'AvailableUnreleased' | 'AvailableReleased' | 'Decision' | 'QuotaExpiry'
  /** ViewLok's (10/11/2026): a release of a title the member likes (social/liked-releases.ts). */
  | 'LikedRelease';

/** The part of a request (JC/Models/RequestRecord.cs) a notification reads. */
export interface RequestLike {
  userId: string;
  title: string;
  mediaType: string;
  tmdbId: number;
  season: number | null;
  episode: number | null;
  posterPath: string | null;
  /** ISO times. */
  requestedAt: string;
  desiredAt: string | null;
  /** The title in the library once there (an e-mail's button opens it); absent: its catalogue page. */
  jellyfinItemId?: string | null;
}

/**
 * NotificationMessages.TitleOf (:79-92): "{title} (Season {n})" for a season, and "{title} (Season {n}, episode {e})"
 * for one episode (unlike JellyCrowd: a season followed episode by episode said the same words at each one, 26/10/2026).
 */
export function titleOf(request: RequestLike, t: Translate): string {
  if (request.season === null) return request.title;
  const key = request.episode !== null ? 'notif_title_episode' : 'notif_title_season';
  return t(key).replaceAll('{title}', request.title).replaceAll('{n}', String(request.season)).replaceAll('{e}', String(request.episode));
}

const fill = (template: string, title: string, kind: string) => template.replaceAll('{title}', title).replaceAll('{kind}', kind);

/** NotificationMessages.Build (:23-47): the subject and body of a request event. */
export function buildRequestMessage(request: RequestLike, event: RequestEvent, t: Translate): { subject: string; body: string } {
  const kind = t(request.mediaType === 'tv' ? 'notif_kind_show' : 'notif_kind_movie');
  const title = titleOf(request, t);
  const prefix = { Created: 'notif_created', Approved: 'notif_approved', Denied: 'notif_denied', Available: 'notif_available', Failed: 'notif_failed' }[event];
  if (!prefix) return { subject: fill(t('notif_generic_subject'), title, kind), body: title };
  return { subject: fill(t(`${prefix}_subject`), title, kind), body: fill(t(`${prefix}_body`), title, kind) };
}

/** FormatEpisodeRanges (:101-124): [1,2,3,5] → "1–3, 5". */
export function formatEpisodeRanges(episodes: number[]): string {
  const sorted = [...episodes].sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    const start = sorted[i]!;
    let end = start;
    while (i + 1 < sorted.length && sorted[i + 1] === end + 1) end = sorted[++i]!;
    parts.push(start === end ? String(start) : `${start}–${end}`);
    i++;
  }
  return parts.join(', ');
}

/** BuildAvailableBatch (:57-70): one message for several episodes of a group. */
export function buildAvailableBatch(representative: RequestLike, episodes: number[], t: Translate): { subject: string; body: string } {
  const title = titleOf({ ...representative, episode: null }, t);
  const body = t('notif_batch_body').replaceAll('{n}', String(episodes.length)).replaceAll('{title}', title).replaceAll('{episodes}', formatEpisodeRanges(episodes));
  return { subject: fill(t('notif_available_subject'), title, ''), body };
}

/** RequestScheduling.WasUnreleasedRequest (JC/Services/RequestScheduling.cs:40-44): asked more than 12 h before its date. */
export function wasUnreleasedRequest(request: RequestLike): boolean {
  if (!request.desiredAt) return false;
  return Date.parse(request.desiredAt) > Date.parse(request.requestedAt) + 12 * 3600_000;
}

/** PersonalDelivery.KindFor (JC/Services/PersonalDelivery.cs:22-33). */
export function kindFor(event: RequestEvent, request: RequestLike): PersonalKind {
  if (event === 'Available') return wasUnreleasedRequest(request) ? 'AvailableUnreleased' : 'AvailableReleased';
  if (event === 'Approved' || event === 'Denied' || event === 'Failed') return 'Decision';
  return 'None';
}

// ---- Discord (NotificationEmbeds.cs)

export const TEST_COLOR = 0x3b82f6; // :17
export const REPORT_COLOR = 0xf59e0b; // NotificationService.cs:39
const POSTER_BASE = 'https://image.tmdb.org/t/p/w600_and_h900_bestv2'; // :19
const DEFAULT_COLORS: Record<RequestEvent, number> = { Created: 0x3b82f6, Approved: 0x6366f1, Available: 0x10b981, Denied: 0xef4444, Failed: 0x3b82f6 }; // :21-24, 135-142

export const defaultColorFor = (event: RequestEvent) => DEFAULT_COLORS[event];

/** ParseColor (:150-161): hexadecimal, an optional "#", the low 24 bits; the default otherwise. */
export function parseColor(hex: string | null | undefined, fallback: number): number {
  if (!hex || !hex.trim()) return fallback;
  const trimmed = hex.trim().replace(/^#+/, '');
  if (!/^\s*[0-9a-fA-F]{1,8}\s*$/.test(trimmed)) return fallback;
  return Number.parseInt(trimmed.trim(), 16) & 0xffffff;
}

/** TmdbUrl (:32-33). */
export const tmdbUrl = (mediaType: string, tmdbId: number) => `https://www.themoviedb.org/${mediaType}/${tmdbId}`;

/** DateTime.ToString("o") of a UTC time: seven fraction digits and a Z. */
export function roundTrip(date: Date): string {
  return date.toISOString().replace(/\.(\d{3})Z$/, '.$10000Z');
}

export interface DiscordOptions {
  color: number;
  showPoster: boolean;
  showSynopsis: boolean;
  showRequestedBy: boolean;
  showStatus: boolean;
  showSeason: boolean;
  showLink: boolean;
  mention: string | null;
}

/** StatusText (:163-170). */
export function statusText(event: RequestEvent, t: Translate): string {
  const key = { Created: 'notif_status_pending', Approved: 'notif_status_approved', Available: 'notif_status_available', Denied: 'notif_status_denied' }[event as string];
  return t(key ?? 'notif_status_attention');
}

/** BuildRequest (:49-107): the embed of a request event. */
export function discordRequestPayload(request: RequestLike, event: RequestEvent, subject: string, body: string, overview: string | null,
  posterPath: string | null, username: string, at: Date, options: DiscordOptions, t: Translate): Record<string, unknown> {
  const fields: Record<string, unknown>[] = [];
  if (options.showRequestedBy) fields.push({ name: t('notif_field_requested_by'), value: username, inline: true });
  if (options.showStatus) fields.push({ name: t('notif_field_status'), value: statusText(event, t), inline: true });
  if (options.showSeason && request.season !== null) fields.push({ name: t('notif_field_season'), value: String(request.season), inline: true });
  const embed: Record<string, unknown> = {
    title: subject,
    description: options.showSynopsis && overview && overview.trim() ? overview : body,
    color: options.color,
    timestamp: roundTrip(at),
    fields,
  };
  if (options.showLink) embed.url = tmdbUrl(request.mediaType, request.tmdbId);
  if (options.showPoster && posterPath && posterPath.trim()) embed.thumbnail = { url: POSTER_BASE + posterPath };
  const payload: Record<string, unknown> = { embeds: [embed] };
  if (options.mention && options.mention.trim()) payload.content = options.mention;
  return payload;
}

/** BuildSimple (:117-128): a report, a reminder or a test. */
export function discordSimplePayload(subject: string, body: string, color: number, at: Date): Record<string, unknown> {
  return { embeds: [{ title: subject, description: body, color, timestamp: roundTrip(at) }] };
}
