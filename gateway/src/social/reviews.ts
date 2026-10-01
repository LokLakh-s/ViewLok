// Members' reviews and their moderation (JC/Api/CommentsController.cs, JC/Services/JsonMediaCommentStore.cs).
// One review per member and title: writing again replaces text, rating and name, dates it now and
// shows it again (:54-93); 200 per title at most, the newest kept (:196-206). No child-account
// check on the server (2-membres §3.2).

import { randomUUID } from 'node:crypto';
import { body, intField, message, noContent, notFound, ok, roundEven, routeGuid, routeInt, stringField } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { Db } from '../db.js';
import type { SettingsStore } from '../settings.js';

const MAX_PER_TITLE = 200;
const MAX_TEXT = 2000;

/** JC/Models/MediaComment.cs */
export interface Review {
  Id: string;
  MediaType: string;
  TmdbId: number;
  Title: string;
  UserId: string;
  UserName: string;
  Text: string;
  Rating: number;
  CreatedAt: string;
  Hidden: boolean;
}

interface Row {
  id: string;
  media_type: string;
  tmdb_id: number;
  title: string;
  user_id: string;
  user_name: string;
  text: string;
  rating: number;
  created_at: string;
  hidden: number;
}

const toReview = (r: Row): Review => ({
  Id: r.id, MediaType: r.media_type, TmdbId: r.tmdb_id, Title: r.title, UserId: r.user_id, UserName: r.user_name, Text: r.text,
  Rating: r.rating, CreatedAt: r.created_at, Hidden: r.hidden !== 0,
});

export class ReviewStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /** GetForTitleAsync (:96-113): newest first. */
  forTitle(mediaType: string, tmdbId: number, includeHidden: boolean): Review[] {
    return (this.db.prepare(`SELECT * FROM reviews WHERE tmdb_id = ? AND media_type = ? ${includeHidden ? '' : 'AND hidden = 0'} ORDER BY created_at DESC, rowid ASC`).all(tmdbId, mediaType) as Row[]).map(toReview);
  }

  byId(id: string): Review | null {
    const r = this.db.prepare('SELECT * FROM reviews WHERE id = ?').get(id) as Row | undefined;
    return r ? toReview(r) : null;
  }

  /** GetAllAsync (:175-187): newest first. */
  all(): Review[] {
    return (this.db.prepare('SELECT * FROM reviews ORDER BY created_at DESC, rowid ASC').all() as Row[]).map(toReview);
  }

  /** AddOrUpdateAsync (:54-93). */
  addOrUpdate(review: { mediaType: string; tmdbId: number; title: string; userId: string; userName: string; text: string; rating: number }): Review {
    return this.db.transaction(() => {
      const now = this.now().toISOString();
      const existing = this.db.prepare('SELECT * FROM reviews WHERE user_id = ? AND tmdb_id = ? AND media_type = ? ORDER BY rowid LIMIT 1').get(review.userId, review.tmdbId, review.mediaType) as Row | undefined;
      if (existing) {
        // The title is only backfilled when one is given (:71-74).
        const title = review.title ? review.title : existing.title;
        this.db.prepare('UPDATE reviews SET text = ?, rating = ?, user_name = ?, title = ?, created_at = ?, hidden = 0 WHERE id = ?').run(
          review.text, review.rating, review.userName, title, now, existing.id);
        return this.byId(existing.id)!;
      }
      const id = randomUUID().replace(/-/g, '');
      this.db.prepare('INSERT INTO reviews (id, media_type, tmdb_id, title, user_id, user_name, text, rating, created_at, hidden) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)').run(
        id, review.mediaType, review.tmdbId, review.title, review.userId, review.userName, review.text, review.rating, now);
      // TrimTitle (:196-206).
      this.db.prepare(`DELETE FROM reviews WHERE tmdb_id = ? AND media_type = ? AND id NOT IN (
        SELECT id FROM reviews WHERE tmdb_id = ? AND media_type = ? ORDER BY created_at DESC, rowid ASC LIMIT ${MAX_PER_TITLE})`).run(review.tmdbId, review.mediaType, review.tmdbId, review.mediaType);
      return this.byId(id)!;
    })();
  }

  setHidden(id: string, hidden: boolean): boolean {
    return this.db.prepare('UPDATE reviews SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id).changes > 0;
  }

  delete(id: string): boolean {
    return this.db.prepare('DELETE FROM reviews WHERE id = ?').run(id).changes > 0;
  }

  /** Fills the title of a title's reviews written without one (those taken over from JellyCrowd). */
  backfillTitle(mediaType: string, tmdbId: number, title: string): void {
    this.db.prepare("UPDATE reviews SET title = ? WHERE media_type = ? AND tmdb_id = ? AND title = ''").run(title, mediaType, tmdbId);
  }
}

/** isChild: a child account reads and writes no review (decided 03/10; JellyCrowd left it to the app). */
export function reviewRoutes(r: Router, store: ReviewStore, settings: SettingsStore, isChild: (userId: string) => boolean = () => false,
  areFriends: (x: string, y: string) => boolean = () => false, titleOf: (mediaType: string, tmdbId: number) => Promise<string | null> = async () => null) {
  const member = { access: 'member' as const, filters: true };
  const admin = { access: 'admin' as const, filters: true };
  const enabled = () => settings.get('CommentsEnabled') === true;

  /**
   * GET Comments/{mediaType}/{tmdbId} (:57-93): the visible reviews, their average over the rated
   * ones (rounded to one decimal as .NET does), the author's name for an administrator or when
   * the admin shows them - and, ViewLok's own (20/10/2026), a friend's name always (Friend: true);
   * reviews off: an empty answer.
   */
  r.get('/Comments/:mediaType/:tmdbId', member, (req, reply, caller) => {
    const { mediaType, tmdbId } = req.params as { mediaType: string; tmdbId: string };
    const id = routeInt(tmdbId);
    if (id === null) return notFound(reply);
    const dto = { Average: 0, Count: 0, Reviews: [] as Record<string, unknown>[] };
    if (!enabled() || isChild(caller.id)) return ok(reply, dto);
    const reviews = store.forTitle(mediaType, id, false);
    const rated = reviews.filter((x) => x.Rating > 0);
    if (rated.length > 0) {
      dto.Average = roundEven(rated.reduce((s, x) => s + x.Rating, 0) / rated.length, 1);
      dto.Count = rated.length;
    }
    const showAuthors = caller.isAdmin || settings.get('ShowReviewAuthors') === true;
    for (const x of reviews) {
      const friend = x.UserId !== caller.id && areFriends(caller.id, x.UserId);
      dto.Reviews.push({
        Id: x.Id, Rating: x.Rating, Text: x.Text, CreatedAt: x.CreatedAt, UserName: showAuthors || friend ? x.UserName : null, Mine: x.UserId === caller.id,
        ...(friend ? { Friend: true } : {}),
      });
    }
    return ok(reply, dto);
  });

  /** POST Comments (:104-150): 403 when reviews are off; a rating from 1 to 10; text trimmed, 2 000 characters. */
  r.post('/Comments', member, (req, reply, caller) => {
    if (!enabled()) return message(reply, 403, 'Reviews are disabled.');
    if (isChild(caller.id)) return message(reply, 403, 'Reviews are not open to child accounts.');
    const b = body(req);
    if (b === null) return message(reply, 400, 'A review payload is required.');
    const rating = intField(b, 'Rating') ?? 0;
    if (rating < 1 || rating > 10) return message(reply, 400, 'A rating from 1 to 10 is required.');
    const mediaType = stringField(b, 'MediaType') ?? '';
    if (mediaType !== 'movie' && mediaType !== 'tv') return message(reply, 400, "The 'mediaType' must be 'movie' or 'tv'.");
    const text = (stringField(b, 'Text') ?? '').trim().slice(0, MAX_TEXT);
    return ok(reply, store.addOrUpdate({
      mediaType, tmdbId: intField(b, 'TmdbId') ?? 0, title: (stringField(b, 'Title') ?? '').trim(), userId: caller.id, userName: caller.name, text, rating,
    }));
  });

  /** POST Comments/{id}/DeleteMine (:160-174): 404 unless it is the member's; works with reviews off. */
  r.post('/Comments/:id/DeleteMine', member, (req, reply, caller) => {
    const id = routeGuid((req.params as { id: string }).id);
    const existing = id === null ? null : store.byId(id);
    if (!existing || existing.UserId !== caller.id) return notFound(reply);
    store.delete(existing.Id);
    return noContent(reply);
  });

  /**
   * GET Comments/All (:182-202), administrators: hidden ones included, newest first. A review written without its title
   * (taken over from JellyCrowd) gets it from TMDB, kept for next time (26/10/2026: the list said "Film #438631").
   */
  r.get('/Comments/All', admin, async (_req, reply) => {
    const missing = new Map<string, { mediaType: string; tmdbId: number }>();
    for (const x of store.all()) if (!x.Title && x.TmdbId > 0) missing.set(`${x.MediaType}:${x.TmdbId}`, { mediaType: x.MediaType, tmdbId: x.TmdbId });
    for (const { mediaType, tmdbId } of missing.values()) {
      const title = await titleOf(mediaType, tmdbId).catch(() => null);
      if (title) store.backfillTitle(mediaType, tmdbId, title);
    }
    return ok(reply, store.all().map((x) => ({
      Id: x.Id, MediaType: x.MediaType, TmdbId: x.TmdbId, Title: x.Title, UserName: x.UserName, Rating: x.Rating, Text: x.Text, CreatedAt: x.CreatedAt, Hidden: x.Hidden,
    })));
  });

  for (const [action, hidden] of [['Hide', true], ['Show', false]] as const) {
    /** POST Comments/{id}/Hide and /Show (:212-238). */
    r.post(`/Comments/:id/${action}`, admin, (req, reply) => {
      const id = routeGuid((req.params as { id: string }).id);
      return id !== null && store.setHidden(id, hidden) ? noContent(reply) : notFound(reply);
    });
  }

  /** POST Comments/{id}/Delete (:248-255). */
  r.post('/Comments/:id/Delete', admin, (req, reply) => {
    const id = routeGuid((req.params as { id: string }).id);
    return id !== null && store.delete(id) ? noContent(reply) : notFound(reply);
  });
}
