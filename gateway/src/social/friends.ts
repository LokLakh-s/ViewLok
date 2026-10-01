// Friends (asked 19/10/2026, decided 20/10/2026): ViewLok's own, by code - nobody sees anybody by
// default. Each member has a code, random and not guessable, that they give to whom they choose (as text or a link);
// using someone's code makes the two friends, both ways, and they are told. A new code makes the old one useless; a
// friend can be removed at any time. A child account has no friends.
//
// What friendship opens:
//   - the friends' names on the reviews (social/reviews.ts), the others staying anonymous;
//   - what a friend likes and watches - only when they chose to show it (nothing by default): « N amis l'ont aimé /
//     vu » on a title, « Tes amis regardent » on the home page;
//   - recommending a title to a friend: their bell, once a day per title;
//   - watching together (the app, with Jellyfin's SyncPlay).
//
// Routes (member): GET Friends/Mine, POST Friends {Code}, POST Friends/Code, POST Friends/{id}/Remove,
// POST Friends/Sharing {Likes?, Watched?}, GET Friends/Title/{type}/{tmdbId}, GET Friends/Watching,
// POST Friends/{id}/Recommend {MediaType, TmdbId, Title, PosterPath?, ItemId?}, POST Friends/{id}/Invite {GroupId, ItemId,
// Title} (« Regarder ensemble »: Jellyfin's SyncPlay group the friend joins from their bell).

import { randomInt } from 'node:crypto';
import { body, intField, message, noContent, notFound, ok, stringField } from '../api/http.js';
import type { Caller } from '../api/caller.js';
import type { Router } from '../api/router.js';
import type { Db } from '../db.js';
import { normalizeId } from '../jellyfin.js';
import type { UserDirectory } from '../members/directory.js';
import type { NotificationService } from '../notify/service.js';

// 10 characters from 31 unambiguous ones: about 50 bits, not something to find by trying.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 10;
export const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** "K7M2Q-X9PAB": easier to read aloud or type. */
export const prettyCode = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;
const pair = (x: string, y: string) => (x < y ? [x, y] : [y, x]) as [string, string];

/** « Tes amis regardent »: what they watched these last days, at most this many titles. */
const WATCHING_DAYS = 30;
const WATCHING_MAX = 20;
const DAY_MS = 86_400_000;

export interface Sharing {
  likes: boolean;
  watched: boolean;
}

/** A title of the library, as a friend's playback names it. */
export interface WatchedTitle {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  /** The movie's or the series' Jellyfin item. */
  itemId: string;
  title: string;
  friends: string[];
  lastAt: string;
}

interface WatchRow {
  user_id: string;
  at: string;
  media_type: 'movie' | 'tv';
  tmdb_id: number | null;
  item_id: string | null;
  name: string | null;
}

export class FriendStore {
  constructor(private readonly db: Db, private readonly now: () => Date) {}

  private newCode(): string {
    for (;;) {
      const c = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      if (!this.db.prepare('SELECT 1 FROM friend_profiles WHERE code = ?').get(c)) return c;
    }
  }

  /** The member's code, made at the first ask. */
  codeOf(userId: string): string {
    const r = this.db.prepare('SELECT code FROM friend_profiles WHERE user_id = ?').get(userId) as { code: string } | undefined;
    if (r) return r.code;
    const code = this.newCode();
    this.db.prepare('INSERT INTO friend_profiles (user_id, code, created_at) VALUES (?, ?, ?)').run(userId, code, this.now().toISOString());
    return code;
  }

  /** A new code: the old one leads nowhere any more. */
  regenerate(userId: string): string {
    this.codeOf(userId);
    const code = this.newCode();
    this.db.prepare('UPDATE friend_profiles SET code = ? WHERE user_id = ?').run(code, userId);
    return code;
  }

  /** Whose code it is, or null. */
  ownerOf(code: string): string | null {
    const r = this.db.prepare('SELECT user_id FROM friend_profiles WHERE code = ?').get(normCode(code)) as { user_id: string } | undefined;
    return r?.user_id ?? null;
  }

  /** Friends both ways; false when they already were. */
  befriend(x: string, y: string): boolean {
    const [a, b] = pair(x, y);
    return this.db.prepare('INSERT OR IGNORE INTO friendships (a, b, created_at) VALUES (?, ?, ?)').run(a, b, this.now().toISOString()).changes > 0;
  }

  areFriends(x: string, y: string): boolean {
    const [a, b] = pair(x, y);
    return this.db.prepare('SELECT 1 FROM friendships WHERE a = ? AND b = ?').get(a, b) !== undefined;
  }

  remove(x: string, y: string): boolean {
    const [a, b] = pair(x, y);
    return this.db.prepare('DELETE FROM friendships WHERE a = ? AND b = ?').run(a, b).changes > 0;
  }

  /** The member's friends' ids, with since when. */
  friendsOf(userId: string): { userId: string; since: string }[] {
    return (this.db.prepare(`SELECT CASE WHEN a = ? THEN b ELSE a END AS user_id, created_at FROM friendships WHERE a = ? OR b = ? ORDER BY created_at`)
      .all(userId, userId, userId) as { user_id: string; created_at: string }[]).map((r) => ({ userId: r.user_id, since: r.created_at }));
  }

  sharing(userId: string): Sharing {
    const r = this.db.prepare('SELECT share_likes, share_watched FROM friend_profiles WHERE user_id = ?').get(userId) as { share_likes: number; share_watched: number } | undefined;
    return { likes: r?.share_likes === 1, watched: r?.share_watched === 1 };
  }

  setSharing(userId: string, change: Partial<Sharing>): Sharing {
    this.codeOf(userId);
    const next = { ...this.sharing(userId), ...change };
    this.db.prepare('UPDATE friend_profiles SET share_likes = ?, share_watched = ? WHERE user_id = ?').run(next.likes ? 1 : 0, next.watched ? 1 : 0, userId);
    return next;
  }

  /** Those of the member's friends who show what they like (or watch). */
  sharingFriends(userId: string, what: keyof Sharing): string[] {
    return this.friendsOf(userId).map((f) => f.userId).filter((id) => this.sharing(id)[what]);
  }

  /** Who among `users` likes the title. */
  likedBy(users: readonly string[], mediaType: string, tmdbId: number): string[] {
    if (!users.length) return [];
    return (this.db.prepare(`SELECT user_id FROM likes WHERE media_type = ? AND tmdb_id = ? AND user_id IN (${users.map(() => '?').join(', ')})`)
      .all(mediaType, tmdbId, ...users) as { user_id: string }[]).map((r) => r.user_id);
  }

  /** The playbacks of `users` since `sinceIso`, as titles of the library (a movie, or an episode's series). */
  private watchRows(users: readonly string[], sinceIso: string | null): WatchRow[] {
    if (!users.length) return [];
    return this.db.prepare(`
      SELECT h.user_id AS user_id, h.played_at AS at,
        CASE WHEN l.type = 'Movie' THEN 'movie' ELSE 'tv' END AS media_type,
        CASE WHEN l.type = 'Movie' THEN l.tmdb_id ELSE s.tmdb_id END AS tmdb_id,
        CASE WHEN l.type = 'Movie' THEN l.item_id ELSE s.item_id END AS item_id,
        CASE WHEN l.type = 'Movie' THEN l.name ELSE s.name END AS name
      FROM playback_history h
        JOIN library_items l ON l.item_id = h.item_id AND l.type IN ('Movie', 'Episode')
        LEFT JOIN library_items s ON s.item_id = l.series_id AND s.type = 'Series'
      WHERE h.user_id IN (${users.map(() => '?').join(', ')})${sinceIso ? ' AND h.played_at >= ?' : ''}
      ORDER BY h.played_at DESC`).all(...users, ...(sinceIso ? [sinceIso] : [])) as WatchRow[];
  }

  /** Who among `users` watched the title (a series: any of its episodes). */
  watchedBy(users: readonly string[], mediaType: string, tmdbId: number): string[] {
    return [...new Set(this.watchRows(users, null).filter((r) => r.media_type === mediaType && r.tmdb_id === tmdbId).map((r) => r.user_id))];
  }

  /** What `users` watched these last days, a title once, the latest first; `nameOf` gives their names. */
  watching(users: readonly string[], nameOf: (id: string) => string): WatchedTitle[] {
    const since = new Date(this.now().getTime() - WATCHING_DAYS * DAY_MS).toISOString();
    const titles = new Map<string, WatchedTitle>();
    for (const r of this.watchRows(users, since)) {
      if (r.tmdb_id === null || !r.item_id) continue;
      const key = `${r.media_type}:${r.tmdb_id}`;
      const known = titles.get(key);
      const name = nameOf(r.user_id);
      if (known) {
        if (!known.friends.includes(name)) known.friends.push(name);
      } else if (titles.size < WATCHING_MAX) {
        titles.set(key, { mediaType: r.media_type, tmdbId: r.tmdb_id, itemId: r.item_id, title: r.name ?? '', friends: [name], lastAt: r.at });
      }
    }
    return [...titles.values()];
  }

  /** Whether the title was recommended to that friend in the last day; records it otherwise. */
  recommendOnce(from: string, to: string, mediaType: string, tmdbId: number): boolean {
    const since = new Date(this.now().getTime() - DAY_MS).toISOString();
    const sent = this.db.prepare('SELECT 1 FROM recommendations WHERE from_user = ? AND to_user = ? AND media_type = ? AND tmdb_id = ? AND sent_at >= ?')
      .get(from, to, mediaType, tmdbId, since);
    if (sent) return false;
    this.db.prepare('INSERT INTO recommendations (from_user, to_user, media_type, tmdb_id, sent_at) VALUES (?, ?, ?, ?, ?)').run(from, to, mediaType, tmdbId, this.now().toISOString());
    return true;
  }
}

export interface FriendDeps {
  store: FriendStore;
  directory: UserDirectory;
  notifications: NotificationService;
  isChild(userId: string): boolean;
  /** Two members stopped being friends (social/playlists.ts takes the playlists' shares back), with the caller's header. */
  onUnfriended?(caller: Caller, header: string, other: string): Promise<void>;
}

export function friendRoutes(r: Router, d: FriendDeps) {
  const member = { access: 'member' as const };
  const NO_CHILD = 'Friends are not open to child accounts.';
  /** The member's friends whose accounts still exist, by name. */
  const friendList = async (userId: string) => {
    const users = await d.directory.users().catch(() => []);
    const byId = new Map(users.map((u) => [u.id, u.name]));
    return d.store.friendsOf(userId).flatMap((f) => (byId.has(f.userId) ? [{ UserId: f.userId, Name: byId.get(f.userId)!, Since: f.since }] : []))
      .sort((a, b) => a.Name.localeCompare(b.Name, 'fr', { sensitivity: 'base' }));
  };
  const names = async (ids: readonly string[]) => Promise.all(ids.map(async (id) => ({ UserId: id, Name: await d.directory.name(id) })));

  r.get('/Friends/Mine', member, async (_req, reply, caller) => {
    if (d.isChild(caller.id)) return message(reply, 403, NO_CHILD);
    const sharing = d.store.sharing(caller.id);
    return ok(reply, { Code: prettyCode(d.store.codeOf(caller.id)), Friends: await friendList(caller.id), Sharing: { Likes: sharing.likes, Watched: sharing.watched } });
  });

  r.post('/Friends', member, async (req, reply, caller) => {
    if (d.isChild(caller.id)) return message(reply, 403, NO_CHILD);
    const code = normCode(stringField(body(req), 'Code') ?? '');
    const owner = code.length === CODE_LENGTH ? d.store.ownerOf(code) : null;
    if (!owner || !(await d.directory.find(owner).catch(() => null)) || d.isChild(owner)) return message(reply, 404, 'Unknown friend code.');
    if (owner === caller.id) return message(reply, 400, 'This is your own code: give it to your friends.');
    if (d.store.befriend(caller.id, owner)) {
      // The other one learns it from their bell.
      d.notifications.bell(owner, 'Friend', (t) => ({
        title: caller.name, message: t('notif_friend_added').replaceAll('{name}', caller.name),
      }), caller.id);
    }
    return ok(reply, { UserId: owner, Name: await d.directory.name(owner) });
  });

  r.post('/Friends/Code', member, (_req, reply, caller) => {
    if (d.isChild(caller.id)) return message(reply, 403, NO_CHILD);
    return ok(reply, { Code: prettyCode(d.store.regenerate(caller.id)) });
  });

  r.post('/Friends/:id/Remove', member, async (req, reply, caller) => {
    const id = normalizeId((req.params as { id: string }).id);
    if (!id || !d.store.remove(caller.id, id)) return notFound(reply);
    await d.onUnfriended?.(caller, req.headers.authorization ?? '', id).catch((err: Error) => req.log.warn({ err: err.message }, 'friends: shares not taken back yet'));
    return noContent(reply);
  });

  r.post('/Friends/Sharing', member, (req, reply, caller) => {
    if (d.isChild(caller.id)) return message(reply, 403, NO_CHILD);
    const b = (body(req) ?? {}) as { Likes?: unknown; Watched?: unknown };
    const change: Partial<Sharing> = {};
    if (typeof b.Likes === 'boolean') change.likes = b.Likes;
    if (typeof b.Watched === 'boolean') change.watched = b.Watched;
    const next = d.store.setSharing(caller.id, change);
    return ok(reply, { Likes: next.likes, Watched: next.watched });
  });

  /** « N amis l'ont aimé / vu »: those of the caller's friends who show it. */
  r.get('/Friends/Title/:mediaType/:tmdbId', member, async (req, reply, caller) => {
    const { mediaType, tmdbId } = req.params as { mediaType: string; tmdbId: string };
    const id = Number(tmdbId);
    if ((mediaType !== 'movie' && mediaType !== 'tv') || !Number.isInteger(id) || id <= 0) return notFound(reply);
    if (d.isChild(caller.id)) return ok(reply, { Liked: [], Watched: [] });
    return ok(reply, {
      Liked: await names(d.store.likedBy(d.store.sharingFriends(caller.id, 'likes'), mediaType, id)),
      Watched: await names(d.store.watchedBy(d.store.sharingFriends(caller.id, 'watched'), mediaType, id)),
    });
  });

  /** « Tes amis regardent »: what the caller's friends who show it watched these last days. */
  r.get('/Friends/Watching', member, async (_req, reply, caller) => {
    if (d.isChild(caller.id)) return ok(reply, []);
    const users = await d.directory.users().catch(() => []);
    const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? 'Unknown';
    return ok(reply, d.store.watching(d.store.sharingFriends(caller.id, 'watched'), nameOf).map((w) => ({
      MediaType: w.mediaType, TmdbId: w.tmdbId, ItemId: w.itemId, Title: w.title, Friends: w.friends, LastAt: w.lastAt,
    })));
  });

  /**
   * « Regarder ensemble »: a friend invited into the member's SyncPlay group (made by the app with Jellyfin); their
   * bell opens the player in it (RefId "<group>:<item>"). Jellyfin itself checks that they may join and see the item.
   */
  r.post('/Friends/:id/Invite', member, async (req, reply, caller) => {
    const to = normalizeId((req.params as { id: string }).id);
    if (!to || !d.store.areFriends(caller.id, to)) return notFound(reply);
    const b = body(req);
    const groupId = normalizeId(stringField(b, 'GroupId') ?? '');
    const itemId = normalizeId(stringField(b, 'ItemId') ?? '');
    const title = (stringField(b, 'Title') ?? '').trim().slice(0, 300);
    if (!groupId || !itemId || !title) return message(reply, 400, 'GroupId, ItemId and Title.');
    d.notifications.bell(to, 'WatchTogether', (t) => ({
      title, message: t('notif_watch_together').replaceAll('{name}', caller.name).replaceAll('{title}', title),
    }), `${groupId}:${itemId}`);
    return noContent(reply);
  });

  /** A title recommended to a friend: their bell (the title's page from it), once a day per title. */
  r.post('/Friends/:id/Recommend', member, async (req, reply, caller) => {
    const to = normalizeId((req.params as { id: string }).id);
    if (!to || !d.store.areFriends(caller.id, to)) return notFound(reply);
    const b = body(req);
    const mediaType = stringField(b, 'MediaType');
    const tmdbId = intField(b, 'TmdbId') ?? 0;
    const title = (stringField(b, 'Title') ?? '').trim().slice(0, 300);
    const itemId = normalizeId(stringField(b, 'ItemId') ?? '');
    if ((mediaType !== 'movie' && mediaType !== 'tv') || tmdbId <= 0 || !title) return message(reply, 400, 'A title: MediaType, TmdbId and Title.');
    if (!d.store.recommendOnce(caller.id, to, mediaType, tmdbId)) return message(reply, 409, 'Already recommended to this friend today.');
    d.notifications.bell(to, 'Recommendation', (t) => ({
      title, message: t('notif_recommend_body').replaceAll('{name}', caller.name).replaceAll('{title}', title),
    }), itemId ?? `${mediaType}:${tmdbId}`);
    return noContent(reply);
  });
}
