// What members downloaded, day by day (asked 20/10/2026): a number of files a day, the day as Paris has it (the
// daily limit too), the same file again that day not counted twice. A month is kept; older days are forgotten.

import type { Db } from '../db.js';

const KEEP_DAYS = 31;

const PARIS_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The day in Paris at that time, "2026-10-20". */
export const parisDay = (at: Date): string => PARIS_DAY.format(at);

export class DownloadStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /** How many files the member downloaded today. */
  count(userId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM downloads WHERE user_id = ? AND day = ?').get(userId, parisDay(this.now())) as { n: number }).n;
  }

  /** Whether the member already downloaded this file today (then it does not count again). */
  has(userId: string, itemId: string): boolean {
    return this.db.prepare('SELECT 1 FROM downloads WHERE user_id = ? AND day = ? AND item_id = ?').get(userId, parisDay(this.now()), itemId) !== undefined;
  }

  /** Records the download; true when it is the file's first today. */
  record(userId: string, itemId: string): boolean {
    const now = this.now();
    const added = this.db.prepare('INSERT OR IGNORE INTO downloads (user_id, day, item_id, first_at) VALUES (?, ?, ?, ?)')
      .run(userId, parisDay(now), itemId, now.toISOString()).changes > 0;
    if (added) this.db.prepare('DELETE FROM downloads WHERE day < ?').run(parisDay(new Date(now.getTime() - KEEP_DAYS * 86_400_000)));
    return added;
  }
}
