// The administration's activity log (JC/Services/JsonActivityLog.cs, JC/Models/ActivityEntry.cs):
// a line per notable action, kept 30 days and 2 000 lines at most, pruned on each write
// (:19-20, 105-115); read newest first with optional filters (:63-91).

import { randomUUID } from 'node:crypto';
import type { Db } from '../db.js';

export const ACTIVITY_MAX = 2000;
export const ACTIVITY_RETENTION_MS = 30 * 86_400_000;
/** The category of the administrators' own actions (a brick may show them elsewhere, and hide them here: hooks.ts). */
export const ADMIN_CATEGORY = 'admin';

export interface ActivityEntry {
  Id: string;
  Timestamp: string;
  Level: string;
  Category: string;
  User?: string;
  Message: string;
}

const blank = (v: string | null | undefined) => !v || !v.trim();

export class ActivityLog {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /** LogAsync (:38-58): empty level "info", empty category "system", empty user none. */
  log(level: string, category: string, message: string, user?: string | null): void {
    const now = this.now();
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO activity_log (id, at, level, category, user, message) VALUES (?, ?, ?, ?, ?, ?)').run(
        randomUUID().replace(/-/g, ''), now.toISOString(), blank(level) ? 'info' : level, blank(category) ? 'system' : category,
        blank(user) ? null : user, message ?? '',
      );
      this.db.prepare('DELETE FROM activity_log WHERE at < ?').run(new Date(now.getTime() - ACTIVITY_RETENTION_MS).toISOString());
      this.db.prepare(`DELETE FROM activity_log WHERE id NOT IN (SELECT id FROM activity_log ORDER BY at DESC, rowid ASC LIMIT ${ACTIVITY_MAX})`).run();
    })();
  }

  /**
   * QueryAsync (:63-91): filters without regard to case, the term within the message; newest first. `hide`: categories
   * left out (hooks.ts, hiddenActivity).
   */
  query(filters: { term?: string; category?: string; level?: string; user?: string; hide?: readonly string[] }, limit: number): ActivityEntry[] {
    const rows = this.db.prepare('SELECT * FROM activity_log ORDER BY at DESC, rowid ASC').all() as {
      id: string; at: string; level: string; category: string; user: string | null; message: string;
    }[];
    const same = (a: string | null, b: string) => (a ?? '').toLowerCase() === b.toLowerCase() && a !== null;
    const out: ActivityEntry[] = [];
    for (const r of rows) {
      if (filters.hide?.some((c) => same(r.category, c))) continue;
      if (!blank(filters.category) && !same(r.category, filters.category!)) continue;
      if (!blank(filters.level) && !same(r.level, filters.level!)) continue;
      if (!blank(filters.user) && !same(r.user, filters.user!)) continue;
      if (!blank(filters.term) && !r.message.toLowerCase().includes(filters.term!.toLowerCase())) continue;
      out.push({ Id: r.id, Timestamp: r.at, Level: r.level, Category: r.category, ...(r.user !== null ? { User: r.user } : {}), Message: r.message });
      if (out.length >= (limit <= 0 ? 200 : limit)) break;
    }
    return out;
  }
}
