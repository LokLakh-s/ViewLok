// Reviews ("Avis"): a 1–10 rating (five stars, half-stars) with an optional text, one per
// member and title, anonymous unless the admin chose to show the authors. Api/
// CommentsController.cs; shown where JellyCrowd shows them: a catalogue title's page
// (Web/catalog.js, buildCommentsSection) and a library title's page (Web/header.js,
// buildDetailReviewsPanel), only when the admin turned reviews on, never for a child
// account (settings.ts). Hidden reviews never come back from the server.

import type { JellyCrowdClient } from './client';
import type { CatalogMediaType } from './types';

/** Models/ReviewView.cs. */
export interface ReviewView {
  Id: string;
  /** 1–10, or 0 for an old text-only comment. */
  Rating: number;
  /** May be empty. */
  Text: string;
  /** UTC. */
  CreatedAt: string;
  /** Only when the viewer is an administrator or the admin shows authors; else anonymous. */
  UserName?: string;
  /** This member's own. */
  Mine: boolean;
  /** ViewLok's own (20/10/2026): a friend's, their name always given. */
  Friend?: boolean;
}

/** Models/MediaReviewsDto.cs: GET Comments/{mediaType}/{tmdbId}. */
export interface MediaReviewsDto {
  /** 1–10, one decimal; 0 without ratings. */
  Average: number;
  /** Ratings counted in the average. */
  Count: number;
  /** Newest first. */
  Reviews: ReviewView[];
}

/** Models/CommentDto.cs: POST Comments. */
export interface CommentDto {
  MediaType: CatalogMediaType;
  TmdbId: number;
  /** Kept for the moderation list. */
  Title: string;
  Text: string;
  /** 1–10. */
  Rating: number;
}

/** Models/MediaComment.cs: what POST Comments answers. */
export interface MediaComment {
  Id: string;
  MediaType: string;
  TmdbId: number;
  Title: string;
  UserId: string;
  UserName: string;
  Text: string;
  Rating: number;
  CreatedAt: string;
  Hidden: boolean;
}

/** The server keeps the first 2000 characters of a review. */
export const MAX_REVIEW_LENGTH = 2000;

export const EMPTY_REVIEWS: MediaReviewsDto = { Average: 0, Count: 0, Reviews: [] };

/** This member's review of the title, if any (the server allows one, posting again updates it). */
export const myReview = (dto: MediaReviewsDto | null | undefined) => dto?.Reviews?.find((r) => r.Mine) ?? null;

/** How much of star `index` (0–4) a 0–10 value fills, in percent (each star is 2 points; an average fills part of one). */
export function starFill(value: number, index: number): number {
  const v = Math.max(0, Math.min(10, Number(value) || 0));
  return Math.max(0, Math.min(100, ((v - index * 2) / 2) * 100));
}

/** The body of a review: the text trimmed and cut where the server cuts it. */
export function reviewPayload(o: { mediaType: CatalogMediaType; tmdbId: number; title: string; text: string; rating: number }): CommentDto {
  return {
    MediaType: o.mediaType,
    TmdbId: o.tmdbId,
    Title: o.title.trim(),
    Text: o.text.trim().slice(0, MAX_REVIEW_LENGTH),
    Rating: Math.max(1, Math.min(10, Math.round(o.rating))),
  };
}

type Signal = AbortSignal | undefined;
const seg = (v: string | number) => encodeURIComponent(String(v));

export const commentsApi = {
  /** GET Comments/{mediaType}/{tmdbId}: the visible reviews; empty when reviews are off. */
  list: (c: JellyCrowdClient, mediaType: string, tmdbId: number, signal?: Signal) =>
    c.get<MediaReviewsDto>(`/Comments/${seg(mediaType)}/${seg(tmdbId)}`, undefined, signal),
  /** POST Comments: creates or updates this member's review; 400 (rating), 403 (reviews off). */
  post: (c: JellyCrowdClient, body: CommentDto, signal?: Signal) => c.post<MediaComment>('/Comments', body, signal),
  /** POST Comments/{id}/DeleteMine: 204; 404 when it is not this member's. */
  deleteMine: (c: JellyCrowdClient, id: string, signal?: Signal) => c.post<void>(`/Comments/${seg(id)}/DeleteMine`, undefined, signal),
};
