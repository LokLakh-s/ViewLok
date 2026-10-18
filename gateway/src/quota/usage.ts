// A member's quota as the statistics show it (UserDashboardDto's QuotaUsedBytes, QuotaTotalBytes,
// QuotaUnlimited): the read-only part of JC/Services/QuotaService.cs that step 2 needs. Step 3
// (requests and quotas) owns the rest: reservations, the gate.
//   - quota: the member's override, else the group's, else what a brick gives them (hooks.ts, memberQuota; not for a
//     child), else DefaultUserQuotaBytes (:39-48); 0 or less: unlimited. JellyCrowd's adaptive quota is not taken over;
//   - used: the member's available requests at their size in the library, a claim covered by a
//     broader one counted once (QuotaClaims.Deduplicate, RequestScope.Contains); plus what the bricks hold of it
//     (hooks.ts, QuotaShare).

import type { Db } from '../db.js';
import type { LibraryIndex } from '../library/index.js';
import type { MemberPolicy } from '../members/policy.js';
import type { SettingsStore } from '../settings.js';
import { Hooks } from '../hooks.js';

// Shared with the requests (requests/scope.ts): RequestScope.Contains, QuotaClaims.Deduplicate.
export { contains, deduplicate } from '../requests/scope.js';
import { deduplicate } from '../requests/scope.js';

export class QuotaUsage {
  constructor(private readonly db: Db, private readonly settings: SettingsStore, private readonly policy: MemberPolicy, private readonly index: LibraryIndex,
    /** The bricks' shares of the quota (hooks.ts). */
    private readonly hooks: Hooks = new Hooks()) {}

  /** GetBaseQuotaBytes (:39-48), with a brick's before the default. */
  baseQuotaBytes(userId: string): number {
    const own = this.policy.overrideOf(userId)?.quotaBytes ?? this.policy.groupOf(userId)?.quotaBytes ?? null;
    if (own !== null) return own;
    if (!this.policy.childOf(userId)) {
      const given = this.hooks.memberQuotaOf(userId);
      if (given !== null) return given;
    }
    return this.settings.get('DefaultUserQuotaBytes') as number;
  }

  /** Whether the member's quota is their own (an override's, a group's) or a child's: a brick gives them none. */
  hasOwnQuota(userId: string): boolean {
    return (this.policy.overrideOf(userId)?.quotaBytes ?? this.policy.groupOf(userId)?.quotaBytes ?? null) !== null || this.policy.childOf(userId) !== null;
  }

  /** GetQuotaBytes (:51-61): the base quota, without an adaptive one. */
  quotaBytes(userId: string): number {
    return this.baseQuotaBytes(userId);
  }

  /** The usage (GetUsageAsync :84-132, its first lines): used bytes, quota, unlimited. */
  usage(userId: string): { usedBytes: number; quotaBytes: number; unlimited: boolean } {
    const fulfilled = (this.db.prepare("SELECT media_type, tmdb_id, season, episode FROM requests WHERE user_id = ? AND status = 'Available' ORDER BY requested_at DESC, rowid").all(userId) as
      { media_type: string; tmdb_id: number; season: number | null; episode: number | null }[])
      .map((r) => ({ mediaType: r.media_type, tmdbId: r.tmdb_id, season: r.season, episode: r.episode }));
    let used = this.hooks.quotaUsed(userId);
    for (const c of deduplicate(fulfilled)) used += this.index.getSizeBytes(c.mediaType, c.tmdbId, c.season, c.episode);
    const quota = this.quotaBytes(userId);
    return { usedBytes: used, quotaBytes: quota, unlimited: quota <= 0 };
  }
}
