// "À voir", the member's list (JC/Api/WatchlistController.cs, JC/Services/JsonWatchlistStore.cs),
// which is also a child account's wish list. One entry per member and title; the title and poster
// are the client's, unchecked. JellyCrowd checked no age (2-membres §3.1); since 03/10 a child account
// cannot add a title above its age limit (the app's catalogue already hides those from it).

import { randomUUID } from 'node:crypto';
import { body, intField, message, noContent, ok, stringField } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { Db } from '../db.js';

export interface WatchlistEntry {
  Id: string;
  UserId: string;
  TmdbId: number;
  MediaType: string;
  Title: string;
  PosterPath?: string | null;
  ReleaseDate?: string | null;
  AddedAt: string;
}

interface Row {
  id: string;
  user_id: string;
  tmdb_id: number;
  media_type: string;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  added_at: string;
}

const toEntry = (r: Row): WatchlistEntry => ({
  Id: r.id, UserId: r.user_id, TmdbId: r.tmdb_id, MediaType: r.media_type, Title: r.title, PosterPath: r.poster_path, ReleaseDate: r.release_date, AddedAt: r.added_at,
});

export class WatchlistStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /** GetByUserAsync (:88-100): newest first. */
  mine(userId: string): WatchlistEntry[] {
    return (this.db.prepare('SELECT * FROM watchlist WHERE user_id = ? ORDER BY added_at DESC, rowid ASC').all(userId) as Row[]).map(toEntry);
  }

  /** AddAsync (:34-61): the existing entry when the title is already there. */
  add(e: { userId: string; tmdbId: number; mediaType: string; title: string; posterPath: string | null; releaseDate: string | null }): WatchlistEntry {
    return this.db.transaction(() => {
      const existing = this.db.prepare('SELECT * FROM watchlist WHERE user_id = ? AND tmdb_id = ? AND media_type = ? ORDER BY rowid LIMIT 1').get(e.userId, e.tmdbId, e.mediaType) as Row | undefined;
      if (existing) return toEntry(existing);
      const row: Row = {
        id: randomUUID().replace(/-/g, ''), user_id: e.userId, tmdb_id: e.tmdbId, media_type: e.mediaType, title: e.title,
        poster_path: e.posterPath, release_date: e.releaseDate, added_at: this.now().toISOString(),
      };
      this.db.prepare('INSERT INTO watchlist (id, user_id, tmdb_id, media_type, title, poster_path, release_date, added_at) VALUES (@id, @user_id, @tmdb_id, @media_type, @title, @poster_path, @release_date, @added_at)').run(row);
      return toEntry(row);
    })();
  }

  /** RemoveAsync (:64-85). */
  remove(userId: string, tmdbId: number, mediaType: string): boolean {
    return this.db.prepare('DELETE FROM watchlist WHERE user_id = ? AND tmdb_id = ? AND media_type = ?').run(userId, tmdbId, mediaType).changes > 0;
  }
}

const MEDIA_TYPE = "The 'mediaType' must be 'movie' or 'tv'.";
const isType = (t: string | undefined) => t === 'movie' || t === 'tv';

/** Whether a title is within a child account's age limit: null when the member is not a child; throws when the rating cannot be read. */
export type ChildAgeCheck = (userId: string, mediaType: string, tmdbId: number) => Promise<boolean | null>;

export function watchlistRoutes(r: Router, store: WatchlistStore, childAllows: ChildAgeCheck = async () => null) {
  const member = { access: 'member' as const, filters: true };

  r.get('/Watchlist', member, (_req, reply, caller) => ok(reply, store.mine(caller.id)));

  /** POST Watchlist (:61-89): 400 without a title or with another type. */
  r.post('/Watchlist', member, async (req, reply, caller) => {
    const b = body(req);
    const title = stringField(b, 'Title') ?? '';
    if (b === null || !title.trim()) return message(reply, 400, 'A title is required.');
    const mediaType = stringField(b, 'MediaType');
    if (!isType(mediaType)) return message(reply, 400, MEDIA_TYPE);
    const tmdbId = intField(b, 'TmdbId') ?? 0;
    try {
      if ((await childAllows(caller.id, mediaType!, tmdbId)) === false) return message(reply, 403, 'This title is above your parental rating limit.');
    } catch {
      return message(reply, 503, "The title's rating cannot be checked right now.");
    }
    return ok(reply, store.add({
      userId: caller.id, tmdbId, mediaType: mediaType!, title,
      posterPath: stringField(b, 'PosterPath') ?? null, releaseDate: stringField(b, 'ReleaseDate') ?? null,
    }));
  });

  /** POST Watchlist/Remove (:99-112): 204 even when nothing was there. */
  r.post('/Watchlist/Remove', member, (req, reply, caller) => {
    const b = body(req);
    const mediaType = stringField(b, 'MediaType');
    if (b === null || !isType(mediaType)) return message(reply, 400, MEDIA_TYPE);
    store.remove(caller.id, intField(b, 'TmdbId') ?? 0, mediaType!);
    return noContent(reply);
  });
}
