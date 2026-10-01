// "Retirer de Continuer à regarder" (JC/Api/ContinueWatchingController.cs, JC/Services/JsonHiddenResumeStore.cs,
// HiddenResumeEntryPoint.cs). A movie is removed by itself, an episode by its show (removing one
// episode removes the show); 200 per member, the oldest dropped. Any playback of the item or of
// its show, in any app, puts it back.
//
// JellyCrowd also filtered Jellyfin's own resume and next-up answers for every app
// (HiddenResumeFilter); ViewLok keeps the list and filters its own rows (decided, step 4).

import type { Db } from '../db.js';
import type { PlaybackEvent } from '../watch/playback.js';

export const HIDDEN_RESUME_MAX = 200;

/** JC/Models/HiddenResumeEntry.cs */
export interface HiddenResumeEntry {
  UserId: string;
  ItemId: string;
  SeriesId?: string | null;
  Title: string;
  HiddenAtUtc: string;
}

interface Row {
  user_id: string;
  item_id: string;
  series_id: string | null;
  title: string;
  hidden_at: string;
}

const toEntry = (r: Row): HiddenResumeEntry => ({ UserId: r.user_id, ItemId: r.item_id, SeriesId: r.series_id, Title: r.title, HiddenAtUtc: r.hidden_at });

export class HiddenResumeStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /** GetByUserAsync (:36-48): newest first. */
  mine(userId: string): HiddenResumeEntry[] {
    return (this.db.prepare('SELECT * FROM hidden_resume WHERE user_id = ? ORDER BY hidden_at DESC, rowid ASC').all(userId) as Row[]).map(toEntry);
  }

  /** HideAsync (:51-72): replaces the same target (a movie by its id, an episode by its show), then the cap. */
  hide(userId: string, itemId: string, seriesId: string | null, title: string): void {
    this.db.transaction(() => {
      if (seriesId !== null) this.db.prepare('DELETE FROM hidden_resume WHERE user_id = ? AND series_id = ?').run(userId, seriesId);
      else this.db.prepare('DELETE FROM hidden_resume WHERE user_id = ? AND series_id IS NULL AND item_id = ?').run(userId, itemId);
      // The table's key is (member, item): an entry of the same item for another target goes too.
      this.db.prepare('DELETE FROM hidden_resume WHERE user_id = ? AND item_id = ?').run(userId, itemId);
      this.db.prepare('INSERT INTO hidden_resume (user_id, item_id, series_id, title, hidden_at) VALUES (?, ?, ?, ?, ?)').run(userId, itemId, seriesId, title, this.now().toISOString());
      this.db.prepare(`DELETE FROM hidden_resume WHERE user_id = ? AND rowid NOT IN (
        SELECT rowid FROM hidden_resume WHERE user_id = ? ORDER BY hidden_at DESC, rowid DESC LIMIT ${HIDDEN_RESUME_MAX})`).run(userId, userId);
    })();
  }

  /** UnhideAsync (:75-93): the entries of that item or of that show. */
  unhide(userId: string, id: string): boolean {
    return this.db.prepare('DELETE FROM hidden_resume WHERE user_id = ? AND (item_id = ? OR series_id = ?)').run(userId, id, id).changes > 0;
  }

  /** UnhideForPlaybackAsync (:96-115): the item played, and any entry of its show. */
  unhideForPlayback(userId: string, itemId: string, seriesId: string | null): number {
    return seriesId !== null
      ? this.db.prepare('DELETE FROM hidden_resume WHERE user_id = ? AND (item_id = ? OR series_id = ?)').run(userId, itemId, seriesId).changes
      : this.db.prepare('DELETE FROM hidden_resume WHERE user_id = ? AND item_id = ?').run(userId, itemId).changes;
  }

  /** HiddenResumeEntryPoint.OnPlaybackStart (:49-58): a playback in any app puts the title back. */
  onPlayback(e: PlaybackEvent): void {
    if (e.kind !== 'playback-started') return;
    this.unhideForPlayback(e.userId, e.item.id, e.item.type === 'Episode' ? e.item.seriesId : null);
  }
}
