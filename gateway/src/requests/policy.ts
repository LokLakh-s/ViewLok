// Who may request what, and whether a request skips the approval queue: JellyCrowd's
// RequestPolicy (JC/Services/RequestPolicy.cs) over ViewLok's settings and the overrides, groups
// and child accounts of members/policy.ts. A member's override wins over their group, which wins
// over the global setting (:63-82).

import type { MemberPolicy } from '../members/policy.js';
import type { Settings } from '../settings.js';

export class RequestPolicy {
  constructor(private readonly members: MemberPolicy) {}

  /** CanRequest (:63-64): override, then group, then yes. */
  canRequest(userId: string): boolean {
    return this.members.overrideOf(userId)?.canRequest ?? this.members.groupOf(userId)?.canRequest ?? true;
  }

  /** MaxRequestsPerPeriod (:72-73): override, then group, then the setting; 0 = no limit. */
  maxRequestsPerPeriod(s: Settings, userId: string): number {
    return this.members.overrideOf(userId)?.maxRequestsPerPeriod ?? this.members.groupOf(userId)?.maxRequestsPerPeriod ?? (s.MaxRequestsPerPeriod as number);
  }

  /** IsTrusted (:81-82): override, then group, then no. */
  isTrusted(userId: string): boolean {
    return this.members.overrideOf(userId)?.autoApprove ?? this.members.groupOf(userId)?.autoApprove ?? false;
  }

  /**
   * ShouldAutoApprove (:244-278): trusted; else the size rule (the estimate of ONE movie or ONE
   * episode, whatever the scope, at most the threshold), narrowed by the genre list when set
   * (genres compared without regard to case).
   */
  shouldAutoApprove(s: Settings, userId: string, mediaType: string, genres: readonly string[] | null): boolean {
    if (this.isTrusted(userId)) return true;
    const threshold = s.AutoApproveMaxSizeBytes as number;
    if (threshold <= 0) return false;
    const estimate = (mediaType === 'tv' ? s.EstimatedEpisodeSizeBytes : s.EstimatedMovieSizeBytes) as number;
    if (estimate > threshold) return false;
    const wanted = s.AutoApproveGenres as string[];
    if (wanted.length === 0) return true;
    if (!genres || genres.length === 0) return false;
    return genres.some((g) => wanted.some((a) => a.toLowerCase() === g.toLowerCase()));
  }

  /** Whether the member is a child account (ChildAccountPolicy.IsChild, :33). */
  isChild(userId: string): boolean {
    return this.members.childOf(userId) !== null;
  }

  /** Whether any child account exists (DeletionTask's one or two expiry passes, :143-152). */
  hasChildAccounts(): boolean {
    return this.members.hasChildAccounts();
  }

  /** ChildAccountPolicy.IsParentOf (:56-57): a child is never its own parent. */
  isParentOf(parentId: string, childId: string): boolean {
    return this.members.childrenOf(parentId).some((c) => c.userId === childId);
  }
}

/** IsMediaTypeEnabled (:180-194): unknown types are not gated here. */
export function isMediaTypeEnabled(s: Settings, mediaType: string): boolean {
  if (mediaType === 'movie') return s.MoviesEnabled === true;
  if (mediaType === 'tv') return s.SeriesEnabled === true;
  return true;
}

/**
 * IsRequestGranularityAllowed (:208-232): only TV is gated (series, season, episode); with all
 * three off, everything is allowed rather than TV blocked entirely.
 */
export function isRequestGranularityAllowed(s: Settings, mediaType: string, season: number | null, episode: number | null): boolean {
  if (mediaType !== 'tv') return true;
  if (s.AllowSeriesRequests !== true && s.AllowSeasonRequests !== true && s.AllowEpisodeRequests !== true) return true;
  if (episode !== null) return s.AllowEpisodeRequests === true;
  if (season !== null) return s.AllowSeasonRequests === true;
  return s.AllowSeriesRequests === true;
}

/** PeriodToSpan (RequestCreationService.cs:320-325): day 1, month 30, else (week) 7 days. */
export function periodMs(period: unknown): number {
  const days = period === 'Day' ? 1 : period === 'Month' ? 30 : 7;
  return days * 86_400_000;
}
