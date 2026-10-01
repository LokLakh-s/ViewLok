// The bell: each member's in-app notifications (JC/Services/JsonUserNotificationStore.cs,
// JC/Models/UserNotification.cs). A member keeps their 50 latest of the last 30 days, pruned when one
// is added for them (:18-20, 34-50, 127-138) and, since 03/10, every hour (JellyCrowd left a quiet
// member's old ones there).
//
// A listener hears of each entry added and of those a member reads or clears: a brick's relay (bricks.ts), which
// marks them read there too.

import { randomUUID } from 'node:crypto';
import type { Db } from '../db.js';

export const BELL_MAX_PER_MEMBER = 50;
export const BELL_RETENTION_MS = 30 * 86_400_000;

export interface BellEntry {
  Id: string;
  UserId: string;
  Event: string;
  Title: string;
  Message: string;
  PosterPath?: string | null;
  RefId?: string | null;
  CreatedAt: string;
  Read: boolean;
}

interface Row {
  id: string;
  user_id: string;
  event: string;
  title: string;
  message: string;
  poster_path: string | null;
  ref_id: string | null;
  created_at: string;
  read: number;
}

/** Told of the bell's changes; never awaited, and its failures never reach the bell. */
export interface BellListener {
  added(entry: BellEntry): void;
  /** What the relay's entries are called there (relay_id), of a member's just read or cleared while unread. */
  read(userId: string, relayIds: number[]): void;
}

const toEntry = (r: Row): BellEntry => ({
  Id: r.id, UserId: r.user_id, Event: r.event, Title: r.title, Message: r.message, PosterPath: r.poster_path, RefId: r.ref_id,
  CreatedAt: r.created_at, Read: r.read !== 0,
});

export class Bell {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date(), private readonly listener: BellListener | null = null) {}

  /** AddAsync (:34-50), then the member's prune (Prune, :127-138). */
  add(entry: { userId: string; event: string; title: string; message: string; posterPath?: string | null; refId?: string | null }): BellEntry {
    const now = this.now();
    const row: Row = {
      id: randomUUID().replace(/-/g, ''), user_id: entry.userId, event: entry.event, title: entry.title ?? '', message: entry.message ?? '',
      poster_path: entry.posterPath ?? null, ref_id: entry.refId ?? null, created_at: now.toISOString(), read: 0,
    };
    this.db.transaction(() => {
      this.db.prepare('INSERT INTO notifications (id, user_id, event, title, message, poster_path, ref_id, created_at, read) VALUES (@id, @user_id, @event, @title, @message, @poster_path, @ref_id, @created_at, @read)').run(row);
      this.db.prepare('DELETE FROM notifications WHERE user_id = ? AND created_at < ?').run(entry.userId, new Date(now.getTime() - BELL_RETENTION_MS).toISOString());
      this.db.prepare(`DELETE FROM notifications WHERE user_id = ? AND id NOT IN (
        SELECT id FROM notifications WHERE user_id = ? ORDER BY created_at DESC, rowid ASC LIMIT ${BELL_MAX_PER_MEMBER})`).run(entry.userId, entry.userId);
    })();
    const added = toEntry(row);
    this.tell((l) => l.added(added));
    return added;
  }

  /** Every member's notifications older than the retention go (the hourly prune). */
  pruneExpired(): number {
    return this.db.prepare('DELETE FROM notifications WHERE created_at < ?').run(new Date(this.now().getTime() - BELL_RETENTION_MS).toISOString()).changes;
  }

  /** GetByUserAsync (:55-64): newest first. */
  mine(userId: string): BellEntry[] {
    return (this.db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, rowid ASC').all(userId) as Row[]).map(toEntry);
  }

  /** MarkReadAsync (:70-95), for every unread one of the member. */
  markAllRead(userId: string): number {
    const rows = this.db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0 RETURNING relay_id').all(userId) as { relay_id: number | null }[];
    this.toldRead(userId, rows);
    return rows.length;
  }

  /** One of the member's read (a tap on the phone's notification, its app link): whether it was unread. */
  markRead(userId: string, id: string): boolean {
    const rows = this.db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND id = ? AND read = 0 RETURNING relay_id').all(userId, id) as { relay_id: number | null }[];
    this.toldRead(userId, rows);
    return rows.length > 0;
  }

  /** ClearAsync (:100-119): all of the member's, or one of them. */
  clear(userId: string, id: string | null): number {
    const rows = (id === null
      ? this.db.prepare('DELETE FROM notifications WHERE user_id = ? RETURNING read, relay_id').all(userId)
      : this.db.prepare('DELETE FROM notifications WHERE user_id = ? AND id = ? RETURNING read, relay_id').all(userId, id)) as { read: number; relay_id: number | null }[];
    this.toldRead(userId, rows.filter((r) => r.read === 0));
    return rows.length;
  }

  private toldRead(userId: string, rows: { relay_id: number | null }[]): void {
    const ids = rows.flatMap((r) => (r.relay_id === null ? [] : [r.relay_id]));
    if (ids.length) this.tell((l) => l.read(userId, ids));
  }

  private tell(what: (listener: BellListener) => void): void {
    if (!this.listener) return;
    try {
      what(this.listener);
    } catch {
      // The listener's own business: the bell is done.
    }
  }
}
