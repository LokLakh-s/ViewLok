// Creating a request, the one path every request takes - a member's own, an administrator's on
// a member's behalf, a parent's for a child, the automatic next season - as JellyCrowd's
// RequestCreationService does it (JC/Services/RequestCreationService.cs, line references below).

import type { FastifyBaseLogger } from 'fastify';
import { parseDetails, parseEpisodes, parseSeasons, type Season } from '../catalog/parse.js';
import { isRestricted, type ContentRestriction, type ContentRestrictionService } from '../catalog/restriction.js';
import type { LibraryIndex } from '../library/index.js';
import type { NotificationService } from '../notify/service.js';
import type { QuotaService } from '../quota/service.js';
import type { SpaceGuard } from '../quota/space.js';
import type { SettingsStore } from '../settings.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { DownloadDispatcher } from './dispatcher.js';
import type { KeyedLock } from './locks.js';
import { isValidMediaType, type RequestRecord, type RequestStatus } from './model.js';
import { homeRelease, isUnannounced, parseMovieRelease, searchFrom } from './movie-release.js';
import { isMediaTypeEnabled, isRequestGranularityAllowed, periodMs, type RequestPolicy } from './policy.js';
import { contains, episodeKey, episodesCovered, evaluateCoverage, resolveDesiredAt, type CoverageDecision, type EpisodeKey } from './scope.js';
import type { RequestStore } from './store.js';

/** JC/Models/CreateRequestDto.cs (and the request fields of AdminCreateRequestDto, ChildRequestDto). */
export interface CreateRequest {
  tmdbId: number;
  mediaType: string;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  season: number | null;
  episode: number | null;
  /** ISO time; null: now. */
  desiredAt: string | null;
}

/** JC/Models/RequestCreationResult.cs: Created, or a refusal with its HTTP meaning. */
export type CreationOutcome = 'Created' | 'Invalid' | 'Forbidden' | 'AlreadyCovered' | 'TooLarge' | 'RateLimited' | 'Unavailable';

export type CreationResult = { outcome: 'Created'; request: RequestRecord } | { outcome: Exclude<CreationOutcome, 'Created'>; message: string };

const refused = (outcome: Exclude<CreationOutcome, 'Created'>, message: string): CreationResult => ({ outcome, message });

export interface CreationDeps {
  store: RequestStore;
  quota: QuotaService;
  policy: RequestPolicy;
  settings: SettingsStore;
  notifications: NotificationService;
  dispatcher: DownloadDispatcher;
  index: LibraryIndex;
  tmdb: CachingTmdbClient;
  restrictions: ContentRestrictionService;
  /** The parental restriction of a member (Jellyfin's policy and the child account's age). */
  restrictionOf: (userId: string) => Promise<ContentRestriction>;
  users: KeyedLock;
  log: FastifyBaseLogger;
  now?: () => Date;
  /** The storage guard (quota/space.ts): a member's request waits while the space is short; none: never. */
  space?: Pick<SpaceGuard, 'allows'>;
}

const blank = (v: string | null | undefined) => !v || !v.trim();

export class RequestCreationService {
  private readonly now: () => Date;

  constructor(private readonly d: CreationDeps) {
    this.now = d.now ?? (() => new Date());
  }

  /** CreateAsync (:62-71): a child account requests nothing itself (403). An administrator's goes through the storage guard. */
  create(userId: string, dto: CreateRequest, isAdmin = false): Promise<CreationResult> {
    if (this.d.policy.isChild(userId)) return Promise.resolve(refused('Forbidden', "Child accounts don't request: a parent requests for them."));
    return this.createCore(userId, dto, false, isAdmin);
  }

  /** CreateForChildAsync (:74-82): only a parent of the child; the request is the child's. */
  createForChild(parentId: string, childId: string, dto: CreateRequest): Promise<CreationResult> {
    if (!this.d.policy.isParentOf(parentId, childId)) return Promise.resolve(refused('Forbidden', 'You can only request for your own children.'));
    return this.createCore(childId, dto, true);
  }

  // CreateCoreAsync (:87-225): the order of the checks is JellyCrowd's.
  private async createCore(userId: string, dto: CreateRequest, forChild: boolean, isAdmin = false): Promise<CreationResult> {
    if (blank(dto.title)) return refused('Invalid', 'A title is required.');
    if (!isValidMediaType(dto.mediaType)) return refused('Invalid', "The 'mediaType' must be 'movie' or 'tv'.");
    const s = this.d.settings.all();
    // A parent's request skips only the child's own "may request" switch (:84-86, :102).
    if (!forChild && !this.d.policy.canRequest(userId)) return refused('Forbidden', 'Requests are disabled for your account.');
    if (!isMediaTypeEnabled(s, dto.mediaType)) return refused('Forbidden', 'This media type is not available on this server.');
    if (!isRequestGranularityAllowed(s, dto.mediaType, dto.season, dto.episode)) return refused('Forbidden', 'This request granularity is not allowed on this server.');
    const parental = await this.checkParental(userId, dto.mediaType, dto.tmdbId);
    if (parental) return parental;

    // One member at a time: the duplicate check and the write are one step (:123-125, lesson 16).
    return this.d.users.run(userId, async () => {
      const coverage = await this.evaluate(userId, dto.mediaType, dto.tmdbId, dto.season, dto.episode);
      if (coverage.alreadyCovered) return refused('AlreadyCovered', 'You already have this title, or it is already on its way.');
      // Larger than the whole quota: it could never download (lesson 22).
      if (this.exceedsWholeQuota(userId, dto.mediaType, coverage.episodesToReserve)) return refused('TooLarge', 'This request is larger than your whole disk quota.');

      const cap = this.d.policy.maxRequestsPerPeriod(s, userId);
      if (cap > 0) {
        const since = new Date(this.now().getTime() - periodMs(s.RequestPeriod));
        if (this.d.store.countUserRequestsSince(userId, since) >= cap) return refused('RateLimited', 'You have reached your request limit for this period.');
      }

      // Genres from TMDB (en-US) only when a genre list narrows the auto-approval (:161-172).
      let genres: string[] = [];
      if ((s.AutoApproveGenres as string[]).length > 0 && !this.d.policy.isTrusted(userId)) {
        const details = parseDetails(await this.d.tmdb.details(dto.mediaType, dto.tmdbId, 'en-US'), dto.mediaType);
        genres = details?.Genres ?? [];
      }
      const autoApprove = this.d.policy.shouldAutoApprove(s, userId, dto.mediaType, genres);
      const requireApproval = s.RequireApproval === true && !autoApprove;

      // A title not out yet reserves nothing and is not weighed against the quota until it is
      // due (:176-184); the dispatcher checks it then.
      const now = this.now();
      const releaseDate = await this.resolveReleaseDate(dto.mediaType, dto.tmdbId, dto.season, dto.episode, dto.releaseDate);
      const { desiredAt, awaitingReleaseDate, homeReleaseAt } = await this.schedule(dto.mediaType, dto.tmdbId, releaseDate, dto.desiredAt, now);
      const downloadableNow = desiredAt.getTime() <= now.getTime();
      const episodes = coverage.episodesToReserve;
      const withinQuota = !downloadableNow || this.d.quota.canRequest(userId, dto.mediaType, episodes);
      // The storage guard (09/12/2026): the space ViewLok has must keep its free share; an administrator goes through.
      const hasRoom = !downloadableNow || isAdmin || !this.d.space
        || this.d.space.allows(this.d.quota.reservationBytes({ mediaType: dto.mediaType, estimatedEpisodes: episodes }));
      const status: RequestStatus = requireApproval || !withinQuota || !hasRoom ? 'Pending' : 'Approved';
      // Held by the quota or the space alone: it resumes by itself once space frees up (:187-189).
      const heldForQuota = (!withinQuota || !hasRoom) && !requireApproval;
      const heldForSpace = heldForQuota && withinQuota;

      const created = this.d.store.create({
        userId, tmdbId: dto.tmdbId, mediaType: dto.mediaType, title: dto.title, posterPath: dto.posterPath, releaseDate,
        season: dto.season, episode: dto.episode, estimatedEpisodes: episodes, desiredAt: desiredAt.toISOString(), status, heldForQuota, heldForSpace,
        awaitingReleaseDate, homeReleaseAt,
      });
      this.after(created, heldForQuota, status);
      return { outcome: 'Created', request: created };
    });
  }

  /**
   * CreateOnBehalfAsync (:228-314): the type, the granularity, the duplicates and the whole-quota
   * rule apply; neither the right to request, nor the period limit, nor parental control, nor
   * the child status (1-demandes §2.3, reproduced). An approved request that does not fit waits
   * for space.
   */
  async createOnBehalf(targetUserId: string | null, dto: CreateRequest, wantedStatus: RequestStatus | null): Promise<CreationResult> {
    if (blank(dto.title)) return refused('Invalid', 'A title is required.');
    if (!isValidMediaType(dto.mediaType)) return refused('Invalid', "The 'mediaType' must be 'movie' or 'tv'.");
    if (!targetUserId) return refused('Invalid', 'A target user is required.');
    const s = this.d.settings.all();
    if (!isMediaTypeEnabled(s, dto.mediaType)) return refused('Forbidden', 'This media type is not available on this server.');
    if (!isRequestGranularityAllowed(s, dto.mediaType, dto.season, dto.episode)) return refused('Forbidden', 'This request granularity is not allowed on this server.');

    return this.d.users.run(targetUserId, async () => {
      const coverage = await this.evaluate(targetUserId, dto.mediaType, dto.tmdbId, dto.season, dto.episode);
      if (coverage.alreadyCovered) return refused('AlreadyCovered', 'This user already has this title, or it is already on its way.');
      if (this.exceedsWholeQuota(targetUserId, dto.mediaType, coverage.episodesToReserve)) return refused('TooLarge', "This request is larger than the user's whole disk quota.");
      const now = this.now();
      const releaseDate = await this.resolveReleaseDate(dto.mediaType, dto.tmdbId, dto.season, dto.episode, dto.releaseDate);
      const { desiredAt, awaitingReleaseDate, homeReleaseAt } = await this.schedule(dto.mediaType, dto.tmdbId, releaseDate, null, now);
      let status: RequestStatus = wantedStatus ?? 'Approved';
      const heldForQuota = status === 'Approved' && desiredAt.getTime() <= now.getTime()
        && !this.d.quota.canRequest(targetUserId, dto.mediaType, coverage.episodesToReserve);
      if (heldForQuota) status = 'Pending';
      const created = this.d.store.create({
        userId: targetUserId, tmdbId: dto.tmdbId, mediaType: dto.mediaType, title: dto.title, posterPath: dto.posterPath, releaseDate,
        season: dto.season, episode: dto.episode, estimatedEpisodes: coverage.episodesToReserve, desiredAt: desiredAt.toISOString(), status, heldForQuota,
        awaitingReleaseDate, homeReleaseAt,
      });
      this.after(created, heldForQuota, status);
      return { outcome: 'Created', request: created };
    });
  }

  // :209-222, :302-311: "Created" to the administrators' channels, the quota notice, the dispatch.
  private after(created: RequestRecord, heldForQuota: boolean, status: RequestStatus): void {
    void this.d.notifications.requestEvent(created, 'Created').catch((err: unknown) => this.d.log.debug({ err: (err as Error).message }, 'request notification failed'));
    if (heldForQuota) {
      const space = created.heldForSpace;
      void this.d.notifications.personal(created.userId, 'QuotaExpiry', (t) => ({
        title: created.title, subject: t(space ? 'notif_space_held_subject' : 'notif_quota_held_subject'),
        body: t(space ? 'notif_space_held_request_body' : 'notif_quota_held_request_body').replaceAll('{title}', created.title),
      }), created.posterPath).catch(() => undefined);
    }
    if (status === 'Approved') void this.d.dispatcher.dispatch(created).catch((err: unknown) => this.d.log.warn({ err: (err as Error).message }, 'dispatch failed'));
  }

  /**
   * CheckParentalRestrictionAsync (:359-378): refused above the limit (403); a rating that cannot
   * be read refuses too (503) - never a guess (lesson 36).
   */
  async checkParental(userId: string, mediaType: string, tmdbId: number): Promise<CreationResult | null> {
    const r = await this.d.restrictionOf(userId);
    if (!isRestricted(r)) return null;
    try {
      return (await this.d.restrictions.isAllowed(r, mediaType, tmdbId)) ? null : refused('Forbidden', 'This title is above your parental rating limit.');
    } catch {
      return refused('Unavailable', "The title's rating cannot be checked right now.");
    }
  }

  /** ExceedsWholeQuota (:505-509). */
  exceedsWholeQuota(userId: string, mediaType: string, episodes: number): boolean {
    const quota = this.d.quota.quotaBytes(userId);
    return quota > 0 && this.d.quota.reservationBytes({ mediaType, estimatedEpisodes: episodes }) > quota;
  }

  /**
   * EvaluateCreationAsync (:393-440): what the member already has, on disk or on its way. A movie
   * is covered by any of their requests for it (reserving one, even if on disk); one episode by
   * the library and their requests (reserving one); a season or series episode by episode
   * against TMDB's list, or by comparing scopes when TMDB cannot list them.
   */
  async evaluate(userId: string, mediaType: string, tmdbId: number, season: number | null, episode: number | null): Promise<CoverageDecision> {
    const wantedScope = { mediaType, tmdbId, season, episode };
    const active = this.d.store.byUser(userId).filter((r) => r.status !== 'Denied');
    if (mediaType !== 'tv') return { alreadyCovered: active.some((r) => contains(r, wantedScope)), episodesToReserve: 1 };

    if (season !== null && episode !== null) {
      const wanted = [{ season, episode }];
      const present = this.d.index.findEpisodeItemId(tmdbId, season, episode) === null ? [] : wanted;
      const decision = evaluateCoverage(wanted, present, coveredBy(active, inFlight, wanted, tmdbId), coveredBy(active, owned, wanted, tmdbId));
      return { ...decision, episodesToReserve: 1 };
    }

    const episodes = await this.wantedEpisodes(tmdbId, season);
    if (episodes === null) {
      if (active.some((r) => contains(r, wantedScope))) return { alreadyCovered: true, episodesToReserve: 0 };
      let seasons: Season[] | null = null;
      try {
        seasons = parseSeasons(await this.d.tmdb.show(tmdbId, 'en-US'));
      } catch {
        // Unknown counts reserve one episode (RequestFootprint).
      }
      return { alreadyCovered: false, episodesToReserve: episodesCovered(mediaType, season, null, seasons) };
    }
    const inLibrary = this.d.index.listEpisodeKeys(tmdbId, season);
    return evaluateCoverage(episodes, inLibrary, coveredBy(active, inFlight, episodes, tmdbId), coveredBy(active, owned, episodes, tmdbId));
  }

  // ListWantedEpisodesAsync (:444-479): TMDB's episodes of the season, or of every real season; null when it cannot say.
  private async wantedEpisodes(tmdbId: number, season: number | null): Promise<EpisodeKey[] | null> {
    try {
      const numbers = season !== null ? [season] : parseSeasons(await this.d.tmdb.show(tmdbId, 'en-US')).filter((x) => x.SeasonNumber > 0).map((x) => x.SeasonNumber);
      const keys = new Map<string, EpisodeKey>();
      for (const n of numbers) {
        for (const e of parseEpisodes(await this.d.tmdb.seasonEpisodes(tmdbId, n, 'en-US'))) {
          const k = { season: n, episode: e.EpisodeNumber };
          keys.set(episodeKey(k), k);
        }
      }
      return keys.size === 0 ? null : [...keys.values()];
    } catch {
      return null;
    }
  }

  /**
   * When a request is due, and whether its title has no release date yet (JellyCrowd 1.7's ScheduleAsync): a movie on
   * its first release anywhere, its cinema release included (movie-release.ts, 21/12/2026), with its expected release
   * at home kept for the "not found" clock; a show, or without TMDB, on the release date as before.
   */
  private async schedule(mediaType: string, tmdbId: number, releaseDate: string | null, requestedDesired: string | null, now: Date): Promise<{ desiredAt: Date; awaitingReleaseDate: boolean; homeReleaseAt: string | null }> {
    const desiredAt = resolveDesiredAt(releaseDate, requestedDesired, now);
    if (mediaType !== 'movie') return { desiredAt, awaitingReleaseDate: false, homeReleaseAt: null };
    try {
      const release = parseMovieRelease(await this.d.tmdb.movieRelease(tmdbId));
      const first = searchFrom(release);
      const home = homeRelease(release);
      return {
        desiredAt: first === null ? desiredAt : resolveDesiredAt(new Date(first).toISOString().slice(0, 10), requestedDesired, now),
        awaitingReleaseDate: isUnannounced(release),
        homeReleaseAt: home === null ? null : new Date(home).toISOString(),
      };
    } catch {
      return { desiredAt, awaitingReleaseDate: false, homeReleaseAt: null };
    }
  }

  /**
   * ResolveReleaseDateAsync (:485-502): an episode takes its air date from TMDB (the client sends
   * the series' first air date, lesson 33); a movie, a season or a series keeps what the client
   * sent (1-demandes §20 B 8, reproduced).
   */
  private async resolveReleaseDate(mediaType: string, tmdbId: number, season: number | null, episode: number | null, sent: string | null): Promise<string | null> {
    if (mediaType !== 'tv' || season === null || episode === null) return sent;
    try {
      const listed = parseEpisodes(await this.d.tmdb.seasonEpisodes(tmdbId, season, 'en-US')).find((e) => e.EpisodeNumber === episode);
      return listed ? (listed.AirDate ?? null) : sent;
    } catch {
      return sent;
    }
  }
}

const inFlight = (r: RequestRecord) => r.status === 'Pending' || r.status === 'Approved';
const owned = (r: RequestRecord) => r.status === 'Available';

// CoveredBy (:332-354): the wanted episodes one of the member's TV requests in that state covers.
function coveredBy(requests: readonly RequestRecord[], inState: (r: RequestRecord) => boolean, wanted: readonly EpisodeKey[], tmdbId: number): EpisodeKey[] {
  const scopes = requests.filter((r) => inState(r) && r.tmdbId === tmdbId && r.mediaType === 'tv');
  if (scopes.length === 0) return [];
  return wanted.filter((k) => scopes.some((s) => contains(s, { mediaType: 'tv', tmdbId, season: k.season, episode: k.episode })));
}
