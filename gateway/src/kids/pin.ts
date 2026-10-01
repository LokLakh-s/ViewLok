// The parent's code (decided 02/10/2026: 4 digits, docs/COMPTES-ENFANTS.md): it protects going back from
// a child's profile to the parent's on a device handed to the child. Kept as an scrypt hash with its own
// salt, never the code; five wrong codes in a row lock it for 15 minutes; a right one resets the count.

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Db } from '../db.js';

export const PIN_PATTERN = /^\d{4}$/;
export const MAX_PIN_FAILURES = 5;
export const PIN_LOCKOUT_MS = 15 * 60_000;

export type PinCheck = 'ok' | 'wrong' | 'locked' | 'unset';

interface Row {
  user_id: string;
  hash: string;
  salt: string;
  failures: number;
  locked_until: string | null;
}

const hashOf = (pin: string, salt: Buffer) => scryptSync(pin, salt, 32);

export class PinStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  private row(userId: string): Row | undefined {
    return this.db.prepare('SELECT * FROM parent_pins WHERE user_id = ?').get(userId) as Row | undefined;
  }

  has(userId: string): boolean {
    return this.row(userId) !== undefined;
  }

  /** Sets (or replaces) the code; the count of wrong codes starts again. */
  set(userId: string, pin: string): void {
    if (!PIN_PATTERN.test(pin)) throw new Error('a parent code is 4 digits');
    const salt = randomBytes(16);
    this.db.prepare(`INSERT INTO parent_pins (user_id, hash, salt, failures, locked_until, updated_at) VALUES (?, ?, ?, 0, NULL, ?)
      ON CONFLICT (user_id) DO UPDATE SET hash = excluded.hash, salt = excluded.salt, failures = 0, locked_until = NULL, updated_at = excluded.updated_at`)
      .run(userId, hashOf(pin, salt).toString('hex'), salt.toString('hex'), this.now().toISOString());
  }

  /** Checks a code, counting the wrong ones; a locked code is not even compared. */
  verify(userId: string, pin: string): PinCheck {
    const r = this.row(userId);
    if (!r) return 'unset';
    const now = this.now().getTime();
    if (r.locked_until !== null && Date.parse(r.locked_until) > now) return 'locked';
    const expected = Buffer.from(r.hash, 'hex');
    const given = PIN_PATTERN.test(pin) ? hashOf(pin, Buffer.from(r.salt, 'hex')) : Buffer.alloc(expected.length);
    const right = PIN_PATTERN.test(pin) && timingSafeEqual(given, expected);
    if (right) {
      this.db.prepare('UPDATE parent_pins SET failures = 0, locked_until = NULL WHERE user_id = ?').run(userId);
      return 'ok';
    }
    const failures = (r.locked_until !== null ? 0 : r.failures) + 1;
    const lockedUntil = failures >= MAX_PIN_FAILURES ? new Date(now + PIN_LOCKOUT_MS).toISOString() : null;
    this.db.prepare('UPDATE parent_pins SET failures = ?, locked_until = ? WHERE user_id = ?').run(lockedUntil ? 0 : failures, lockedUntil, userId);
    return lockedUntil ? 'locked' : 'wrong';
  }

  /** Forgets the code (an administrator's reset). */
  clear(userId: string): boolean {
    return this.db.prepare('DELETE FROM parent_pins WHERE user_id = ?').run(userId).changes > 0;
  }
}
