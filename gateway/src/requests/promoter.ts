// Requests held for quota (or, since 09/12/2026, for the space ViewLok has: quota/space.ts) resume by themselves once space
// frees up, as JellyCrowd's
// QuotaHoldPromoter does (JC/Services/QuotaHoldPromoter.cs:47-95): per member, oldest first, ONE
// AT A TIME against a running total - a held request reserves nothing, so releasing them all at
// once would put the member straight back over quota - and one that does not fit is skipped
// without blocking those behind it (lesson 19). A request decided meanwhile is left alone.

import type { FastifyBaseLogger } from 'fastify';
import type { NotificationService } from '../notify/service.js';
import type { QuotaService } from '../quota/service.js';
import type { SpaceGuard } from '../quota/space.js';
import type { DownloadDispatcher } from './dispatcher.js';
import type { RequestRecord } from './model.js';
import type { RequestStore } from './store.js';

export class QuotaHoldPromoter {
  constructor(
    private readonly store: RequestStore,
    private readonly quota: QuotaService,
    private readonly dispatcher: DownloadDispatcher,
    private readonly notifications: NotificationService,
    private readonly log: FastifyBaseLogger,
    /** The storage guard (quota/space.ts, 09/12/2026): every member's held requests together within the space; none: no check. */
    private readonly space?: Pick<SpaceGuard, 'allows'>,
  ) {}

  /** PromoteAsync: resolves with how many resumed. */
  async promote(): Promise<number> {
    const held = this.store.all().filter((r) => r.status === 'Pending' && r.heldForQuota);
    if (held.length === 0) return 0;
    const byUser = new Map<string, RequestRecord[]>();
    for (const r of held) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
    let promoted = 0;
    // What the requests resumed in this pass will take (they reserve from now on, the guard's reading not yet).
    let resumedBytes = 0;
    for (const [userId, requests] of byUser) {
      const quota = this.quota.quotaBytes(userId);
      let committed = this.quota.committedBytes(userId);
      // Oldest first (a stable OrderBy(RequestedAt)).
      const ordered = requests.map((r, i) => ({ r, i })).sort((a, b) => Date.parse(a.r.requestedAt) - Date.parse(b.r.requestedAt) || a.i - b.i).map((x) => x.r);
      for (const r of ordered) {
        const reservation = this.quota.reservationBytes(r);
        if (quota > 0 && committed + reservation > quota) {
          this.store.setHeldForSpace(r.id, false);
          continue;
        }
        if (this.space && !this.space.allows(resumedBytes + reservation)) {
          this.store.setHeldForSpace(r.id, true);
          continue;
        }
        const updated = this.store.promoteFromQuotaHold(r.id);
        if (!updated) continue;
        committed += reservation;
        resumedBytes += reservation;
        await this.notifications.requestEvent(updated, 'Approved').catch(() => undefined);
        void this.dispatcher.dispatch(updated).catch(() => undefined);
        promoted++;
      }
    }
    if (promoted > 0) this.log.info({ count: promoted }, 'quota hold: requests resumed after quota freed up');
    return promoted;
  }
}
