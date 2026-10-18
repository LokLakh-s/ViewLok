// The disk quota of a member, as JellyCrowd's QuotaService computes it (JC/Services/QuotaService.cs,
// line references below):
//   - used: the member's Available requests at their real size on disk (library index), claims
//     covered by a broader one counted once (lesson 23); plus what the bricks hold of it (hooks.ts, QuotaShare);
//   - reserved: what in-flight requests hold, at the configured estimate times the episodes they
//     cover - a deliberately pessimistic upper bound (lesson 25);
//   - committed = used + reserved: what the gates weigh a new request or a claim against.
// The quota itself (override, group, default) is quota/usage.ts's.

import type { LibraryIndex } from '../library/index.js';
import type { RequestRecord } from '../requests/model.js';
import { deduplicate, isReserving } from '../requests/scope.js';
import type { RequestStore } from '../requests/store.js';
import type { SettingsStore } from '../settings.js';
import type { Db } from '../db.js';
import { Hooks } from '../hooks.js';
import type { QuotaUsage } from './usage.js';

/** JC/Models/QuotaInfo.cs, property order; then the bricks' own fields (QuotaShare.fields). */
export interface QuotaInfo {
  [brickField: string]: number | string | boolean | null;
  UsedBytes: number;
  ReservedBytes: number;
  QuotaBytes: number;
  Unlimited: boolean;
  AdaptiveEnabled: boolean;
  Tier: string | null;
  InProbation: boolean;
  ProbationEndsUtc: string | null;
}

const titleKey = (r: Pick<RequestRecord, 'mediaType' | 'tmdbId' | 'season' | 'episode'>) =>
  `${r.mediaType}:${r.tmdbId}:${r.season ?? '*'}:${r.episode ?? '*'}`;

export class QuotaService {
  constructor(
    private readonly db: Db,
    private readonly store: RequestStore,
    private readonly index: LibraryIndex,
    private readonly settings: SettingsStore,
    private readonly usageOf: QuotaUsage,
    private readonly now: () => Date = () => new Date(),
    /** The bricks' shares of the quota (hooks.ts). */
    private readonly hooks: Hooks = new Hooks(),
  ) {}

  /** GetBaseQuotaBytes (:39-48). */
  baseQuotaBytes(userId: string): number {
    return this.usageOf.baseQuotaBytes(userId);
  }

  /** GetQuotaBytes (:51-61); 0 or less: unlimited. */
  quotaBytes(userId: string): number {
    return this.usageOf.quotaBytes(userId);
  }

  /** EstimateBytes (:263-269): per movie, or per episode for TV. */
  estimateBytes(mediaType: string): number {
    return this.settings.get(mediaType === 'tv' ? 'EstimatedEpisodeSizeBytes' : 'EstimatedMovieSizeBytes') as number;
  }

  /** ReservationBytes (:176-180): estimate × episodes (null reads as one, never below zero). */
  reservationBytes(r: Pick<RequestRecord, 'mediaType' | 'estimatedEpisodes'>): number {
    return this.estimateBytes(r.mediaType) * Math.max(0, r.estimatedEpisodes ?? 1);
  }

  // SizeOf (:246-256): a title's size, looked up once per computation.
  private sizeOf(r: RequestRecord, sizes: Map<string, number>): number {
    const key = titleKey(r);
    let size = sizes.get(key);
    if (size === undefined) {
      size = this.index.getSizeBytes(r.mediaType, r.tmdbId, r.season, r.episode);
      sizes.set(key, size);
    }
    return size;
  }

  /** GetUsageAsync (:84-132). */
  usage(userId: string, sizes = new Map<string, number>()): QuotaInfo {
    const quota = this.quotaBytes(userId);
    const requests = this.store.byUser(userId);
    let used = this.hooks.quotaUsed(userId);
    for (const r of deduplicate(requests.filter((x) => x.status === 'Available'))) used += this.sizeOf(r, sizes);
    const now = this.now();
    let reserved = this.hooks.quotaReserved(userId);
    for (const r of requests) if (isReserving(r, now)) reserved += this.reservationBytes(r);
    const info: QuotaInfo = {
      // AdaptiveEnabled, Tier, InProbation and ProbationEndsUtc stay for the older apps: there is no adaptive quota here.
      UsedBytes: used, ReservedBytes: reserved, QuotaBytes: quota, Unlimited: quota <= 0, AdaptiveEnabled: false, Tier: null,
      InProbation: false, ProbationEndsUtc: null, ...this.hooks.quotaFields(userId),
    };
    return info;
  }

  /** GetUsageAsync for several members (:68-82): one size memo for the whole sweep. */
  usages(userIds: readonly string[]): Map<string, QuotaInfo> {
    const sizes = new Map<string, number>();
    return new Map(userIds.map((id) => [id, this.usage(id, sizes)]));
  }

  /** ComputeCommittedAsync (:197-217): owned titles at their size, plus what in-flight requests reserve. */
  committedBytes(userId: string): number {
    const requests = this.store.byUser(userId);
    let committed = this.hooks.quotaUsed(userId) + this.hooks.quotaReserved(userId);
    for (const r of deduplicate(requests.filter((x) => x.status === 'Available'))) {
      committed += this.index.getSizeBytes(r.mediaType, r.tmdbId, r.season, r.episode);
    }
    const now = this.now();
    for (const r of requests) if (isReserving(r, now)) committed += this.reservationBytes(r);
    return committed;
  }

  /** What the member holds now: committed, plus what waits for room. */
  holdingBytes(userId: string): number {
    let held = 0;
    for (const r of this.store.byUser(userId)) if (r.status === 'Pending' && r.heldForQuota) held += this.reservationBytes(r);
    return this.committedBytes(userId) + held;
  }

  /**
   * What the downloads on their way will take on the disk, every member together (the storage guard, quota/space.ts): each
   * title once, however many asked for it, and the bricks' own.
   */
  reservedTotalBytes(): number {
    const now = this.now();
    let total = this.hooks.quotaReservedTotal();
    for (const r of deduplicate(this.store.all().filter((x) => isReserving(x, now)))) total += this.reservationBytes(r);
    return total;
  }

  /** Whether that many more bytes still fit in the member's quota (a brick's addition: hooks.ts). */
  canAdd(userId: string, bytes: number): boolean {
    const quota = this.quotaBytes(userId);
    if (quota <= 0) return true;
    return this.committedBytes(userId) + Math.max(0, bytes) <= quota;
  }

  /** CanRequestAsync (:135-145): committed + estimate × episodes within the quota. */
  canRequest(userId: string, mediaType: string, episodes: number): boolean {
    const quota = this.quotaBytes(userId);
    if (quota <= 0) return true;
    return this.committedBytes(userId) + this.estimateBytes(mediaType) * Math.max(0, episodes) <= quota;
  }

  /** IsOverQuotaAsync (:148-160): the disk usage alone, strictly above (lesson 24). */
  isOverQuota(userId: string): boolean {
    const quota = this.quotaBytes(userId);
    if (quota <= 0) return false;
    return this.usage(userId).UsedBytes > quota;
  }

  /** IsWithinQuotaAsync (:163-173): committed, nothing new added. */
  isWithinQuota(userId: string): boolean {
    const quota = this.quotaBytes(userId);
    if (quota <= 0) return true;
    return this.committedBytes(userId) <= quota;
  }
}
