// A request, as JellyCrowd keeps it (JC/Models/RequestRecord.cs:8-149) and as its API writes it
// (PascalCase, property order of the model, nulls left out by api/http.ts's toJson). What a member
// owns is a request with status 'Available' (1-demandes §0): there is no separate ownership record.

export type RequestStatus = 'Pending' | 'Approved' | 'Denied' | 'Available';

export const STATUSES: readonly RequestStatus[] = ['Pending', 'Approved', 'Denied', 'Available'];

export interface RequestRecord {
  id: string;
  userId: string;
  tmdbId: number;
  mediaType: string;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  season: number | null;
  episode: number | null;
  /** Episodes still to download; null reads as one (RequestRecord.cs:55-61). */
  estimatedEpisodes: number | null;
  presentEpisodes: number;
  progressAt: string | null;
  status: RequestStatus;
  heldForQuota: boolean;
  /** Held because the space ViewLok has is nearly full (quota/space.ts, 09/12/2026); heldForQuota is set with it. */
  heldForSpace: boolean;
  requestedAt: string;
  desiredAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  jellyfinItemId: string | null;
  availableAt: string | null;
  deletionRequestedAt: string | null;
  dispatchedAt: string | null;
  dispatchError: string | null;
  dispatchAttemptedAt: string | null;
  /** A movie TMDB lists no release date for yet (JellyCrowd 1.7): nothing to search until it has one. */
  awaitingReleaseDate: boolean;
  /** Since when its dispatch keeps failing (JellyCrowd 1.7): the retries space out from there. */
  dispatchFailingSince: string | null;
  notFoundNotifiedAt: string | null;
  /** A movie's expected release at home (movie-release.ts): searched from its cinema release, "not found" only from this. */
  homeReleaseAt: string | null;
}

/** JellyCrowd's RequestRecord JSON (RequestRecord.cs, property order). */
export function requestDto(r: RequestRecord): Record<string, unknown> {
  return {
    Id: r.id, UserId: r.userId, TmdbId: r.tmdbId, MediaType: r.mediaType, Title: r.title, PosterPath: r.posterPath,
    ReleaseDate: r.releaseDate, Season: r.season, Episode: r.episode, EstimatedEpisodes: r.estimatedEpisodes,
    PresentEpisodes: r.presentEpisodes, ProgressAt: r.progressAt, Status: r.status, HeldForQuota: r.heldForQuota, HeldForSpace: r.heldForSpace,
    RequestedAt: r.requestedAt, DesiredAt: r.desiredAt, DecidedAt: r.decidedAt, DecidedBy: r.decidedBy,
    JellyfinItemId: r.jellyfinItemId, AvailableAt: r.availableAt, DeletionRequestedAt: r.deletionRequestedAt,
    DispatchedAt: r.dispatchedAt, DispatchError: r.dispatchError, DispatchAttemptedAt: r.dispatchAttemptedAt,
    AwaitingReleaseDate: r.awaitingReleaseDate, DispatchFailingSince: r.dispatchFailingSince, NotFoundNotifiedAt: r.notFoundNotifiedAt,
    HomeReleaseAt: r.homeReleaseAt,
  };
}

/** A new request's fields; the store fills in the id, the times and the defaults. */
export type NewRequest = Pick<RequestRecord, 'userId' | 'tmdbId' | 'mediaType' | 'title' | 'status'>
  & Partial<Omit<RequestRecord, 'id' | 'requestedAt' | 'userId' | 'tmdbId' | 'mediaType' | 'title' | 'status'>>;

/** The part of a request that names what it covers. */
export interface Scope {
  mediaType: string;
  tmdbId: number;
  season: number | null;
  episode: number | null;
}

export const scopeOf = (r: Scope): Scope => ({ mediaType: r.mediaType, tmdbId: r.tmdbId, season: r.season, episode: r.episode });

/** "movie" or "tv" exactly (RequestCreationService.IsValidMediaType, :316-318). */
export const isValidMediaType = (t: unknown): t is 'movie' | 'tv' => t === 'movie' || t === 'tv';
