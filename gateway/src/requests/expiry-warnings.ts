// The notices sent before an ownership lapses (ViewLok's own, decided 03/10/2026; table expiry_warnings,
// migrations.ts v9): one per request and period of ownership. A renewal moves the request's AvailableAt, so
// the new period is told again.

import type { Db } from '../db.js';

export class ExpiryWarnings {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /** Whether the owner was told about this period (AvailableAt as it was then). */
  told(requestId: string, availableAt: string): boolean {
    return this.db.prepare('SELECT 1 FROM expiry_warnings WHERE request_id = ? AND available_at = ?').get(requestId, availableAt) !== undefined;
  }

  record(requestId: string, availableAt: string): void {
    this.db.prepare('INSERT OR REPLACE INTO expiry_warnings (request_id, available_at, warned_at) VALUES (?, ?, ?)')
      .run(requestId, availableAt, this.now().toISOString());
  }

  /** Forgets the notices of requests that are gone. */
  prune(): void {
    this.db.prepare('DELETE FROM expiry_warnings WHERE request_id NOT IN (SELECT id FROM requests)').run();
  }
}
