// Child accounts in ViewLok's database: JellyCrowd 1.6's model (JC/Models/ChildAccount.cs:12-26 -
// the child's Jellyfin user, one or more parents, an age of 0, 10, 12 or 16) in child_accounts and
// child_parents, plus ViewLok's own: the provider account a child signs in with, and the devices a
// parent handed to a child (child_device_locks). Ids are normalized; provider user names lowercased.

import type { Db } from '../db.js';

export interface Child {
  userId: string;
  parentIds: string[];
  maxAge: number;
  /** The provider account the child signs in with, lowercased; null: through a parent's profile only. */
  providerUsername: string | null;
  createdAt: string | null;
}

export interface DeviceLock {
  deviceId: string;
  parentId: string;
  childId: string;
  lockedAt: string;
}

const isUniqueViolation = (err: unknown) => /^SQLITE_CONSTRAINT/.test((err as { code?: string }).code ?? '');

export class ChildStore {
  constructor(private readonly db: Db) {}

  child(userId: string): Child | null {
    const r = this.db.prepare('SELECT * FROM child_accounts WHERE user_id = ?').get(userId) as
      { user_id: string; max_age: number; provider_username: string | null; created_at: string | null } | undefined;
    if (!r) return null;
    const parents = (this.db.prepare('SELECT parent_id FROM child_parents WHERE child_id = ? ORDER BY position, rowid').all(userId) as { parent_id: string }[]).map((p) => p.parent_id);
    return { userId: r.user_id, parentIds: parents, maxAge: r.max_age, providerUsername: r.provider_username, createdAt: r.created_at };
  }

  children(): Child[] {
    return (this.db.prepare('SELECT user_id FROM child_accounts ORDER BY rowid').all() as { user_id: string }[]).flatMap((r) => this.child(r.user_id) ?? []);
  }

  /** ChildAccountPolicy.ChildrenOf (:41-47): never the parent themselves. */
  childrenOf(parentId: string): Child[] {
    return this.children().filter((c) => c.parentIds.includes(parentId) && c.userId !== parentId);
  }

  childByProviderUsername(username: string): Child | null {
    const r = this.db.prepare('SELECT user_id FROM child_accounts WHERE provider_username = ?').get(username.toLowerCase()) as { user_id: string } | undefined;
    return r ? this.child(r.user_id) : null;
  }

  /** Adds a child; false when the user is a child already or the provider account is another child's. */
  add(c: Child): boolean {
    try {
      this.db.transaction(() => {
        this.db.prepare('INSERT INTO child_accounts (user_id, max_age, provider_username, created_at) VALUES (?, ?, ?, ?)')
          .run(c.userId, c.maxAge, c.providerUsername?.toLowerCase() ?? null, c.createdAt);
        this.setParents(c.userId, c.parentIds);
      })();
      return true;
    } catch (err) {
      if (isUniqueViolation(err)) return false;
      throw err;
    }
  }

  private setParents(childId: string, parentIds: readonly string[]): void {
    this.db.prepare('DELETE FROM child_parents WHERE child_id = ?').run(childId);
    const insert = this.db.prepare('INSERT INTO child_parents (child_id, parent_id, position) VALUES (?, ?, ?)');
    [...new Set(parentIds)].filter((p) => p !== childId).forEach((p, i) => insert.run(childId, p, i));
  }

  /** Changes a child; false when the provider account is another child's. */
  update(userId: string, changes: { maxAge?: number; parentIds?: string[]; providerUsername?: string | null }): boolean {
    try {
      this.db.transaction(() => {
        if (changes.maxAge !== undefined) this.db.prepare('UPDATE child_accounts SET max_age = ? WHERE user_id = ?').run(changes.maxAge, userId);
        if (changes.providerUsername !== undefined) this.db.prepare('UPDATE child_accounts SET provider_username = ? WHERE user_id = ?').run(changes.providerUsername?.toLowerCase() ?? null, userId);
        if (changes.parentIds !== undefined) this.setParents(userId, changes.parentIds);
      })();
      return true;
    } catch (err) {
      if (isUniqueViolation(err)) return false;
      throw err;
    }
  }

  remove(userId: string): void {
    this.db.prepare('DELETE FROM child_accounts WHERE user_id = ?').run(userId);
  }

  /** The child's own quota (its override's QuotaBytes; null: the group's or the default). */
  quotaBytes(userId: string): number | null {
    const r = this.db.prepare('SELECT quota_bytes FROM quota_overrides WHERE user_id = ?').get(userId) as { quota_bytes: number | null } | undefined;
    return r?.quota_bytes ?? null;
  }

  /** Sets the child's own quota, the override's other fields kept. */
  setQuotaBytes(userId: string, bytes: number | null): void {
    this.db.prepare(`INSERT INTO quota_overrides (user_id, quota_bytes) VALUES (?, ?)
      ON CONFLICT (user_id) DO UPDATE SET quota_bytes = excluded.quota_bytes`).run(userId, bytes);
  }

  lock(deviceId: string): DeviceLock | null {
    const r = this.db.prepare('SELECT * FROM child_device_locks WHERE device_id = ?').get(deviceId) as
      { device_id: string; parent_id: string; child_id: string; locked_at: string } | undefined;
    return r ? { deviceId: r.device_id, parentId: r.parent_id, childId: r.child_id, lockedAt: r.locked_at } : null;
  }

  /** Hands the device to a child, replacing any earlier lock of the device. */
  setLock(l: DeviceLock): void {
    this.db.prepare(`INSERT INTO child_device_locks (device_id, parent_id, child_id, locked_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (device_id) DO UPDATE SET parent_id = excluded.parent_id, child_id = excluded.child_id, locked_at = excluded.locked_at`)
      .run(l.deviceId, l.parentId, l.childId, l.lockedAt);
  }

  removeLock(deviceId: string): void {
    this.db.prepare('DELETE FROM child_device_locks WHERE device_id = ?').run(deviceId);
  }

  /** Every device handed to that child goes back to no one. */
  removeLocksOf(childId: string): void {
    this.db.prepare('DELETE FROM child_device_locks WHERE child_id = ?').run(childId);
  }
}
