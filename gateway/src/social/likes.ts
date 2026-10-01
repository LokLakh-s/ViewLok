// « J'aime » on any title of the catalogue (asked 15/10/2026: telling "Pour toi" one liked a film seen elsewhere,
// without requesting it). One notion for the member, kept where it belongs:
//   - a title on ViewLok that the member sees: Jellyfin's favorite, the heart of its page and cards, set here in the
//     member's name (POST/DELETE /UserFavoriteItems/{id}?userId= with the API key: checked on Jellyfin 12.1);
//   - a title not on ViewLok: a row of `likes`, which becomes the favorite once the title arrives (the watch's
//     title-added, or the member's next GET Likes) and goes.
// GET Likes answers both: the rows, newest first, then the library's movies and series the member liked, most recently
// played first; each says ItemId when the title is on ViewLok. They seed "Pour toi" (catalog/service.ts).
// ViewLok's own routes: they answer before the changeover too (the app calls them on ViewLok's server).

import type { FastifyBaseLogger } from 'fastify';
import { body, intField, message, noContent, ok, problem, stringField } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { MemberLibrary } from '../catalog/member-library.js';
import type { Db } from '../db.js';
import { normalizeId, type JellyfinClient, type JellyfinItem, type UserPolicy } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import { shownTmdbId, type TitleRef } from '../library/sync.js';

export type LikedType = 'movie' | 'tv';

/** A liked title, as GET Likes lists it. */
export interface LikeEntry {
  TmdbId: number;
  MediaType: LikedType;
  Title: string;
  PosterPath: string | null;
  ReleaseDate: string | null;
  /** When it was liked; null for a title of the library (Jellyfin keeps no date). */
  AddedAt: string | null;
  /** The movie or series on ViewLok (the like is its favorite there); null: not on ViewLok. */
  ItemId: string | null;
}

/** A title as "Pour toi" takes it. */
export interface TitleKey {
  mediaType: LikedType;
  tmdbId: number;
}

interface Row {
  user_id: string;
  media_type: LikedType;
  tmdb_id: number;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  added_at: string;
}

/** The member who asks, as the guard knows them (api/caller.ts). */
interface Viewer {
  id: string;
  policy: UserPolicy | null | undefined;
}

const rowEntry = (r: Row): LikeEntry => ({
  TmdbId: r.tmdb_id, MediaType: r.media_type, Title: r.title, PosterPath: r.poster_path, ReleaseDate: r.release_date, AddedAt: r.added_at, ItemId: null,
});

const keyOf = (t: { MediaType: string; TmdbId: number }) => `${t.MediaType}:${t.TmdbId}`;

export class LikeStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /** The member's titles not on ViewLok, newest first. */
  mine(userId: string): Row[] {
    return this.db.prepare('SELECT * FROM likes WHERE user_id = ? ORDER BY added_at DESC, rowid DESC').all(userId) as Row[];
  }

  /** The row, kept as it was when the title is liked already. */
  add(userId: string, t: { mediaType: LikedType; tmdbId: number; title: string; posterPath: string | null; releaseDate: string | null }): Row {
    this.db.prepare(`INSERT OR IGNORE INTO likes (user_id, media_type, tmdb_id, title, poster_path, release_date, added_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(userId, t.mediaType, t.tmdbId, t.title, t.posterPath, t.releaseDate, this.now().toISOString());
    return this.db.prepare('SELECT * FROM likes WHERE user_id = ? AND media_type = ? AND tmdb_id = ?').get(userId, t.mediaType, t.tmdbId) as Row;
  }

  remove(userId: string, mediaType: string, tmdbId: number): boolean {
    return this.db.prepare('DELETE FROM likes WHERE user_id = ? AND media_type = ? AND tmdb_id = ?').run(userId, mediaType, tmdbId).changes > 0;
  }

  /** The members who like this title while it is not on ViewLok. */
  members(mediaType: string, tmdbId: number): string[] {
    return (this.db.prepare('SELECT user_id FROM likes WHERE media_type = ? AND tmdb_id = ?').all(mediaType, tmdbId) as { user_id: string }[]).map((r) => r.user_id);
  }
}

/** A movie or series of the library liked, as an entry; null without a TMDB id. */
export function favoriteEntry(item: JellyfinItem): LikeEntry | null {
  const tmdb = shownTmdbId(item.ProviderIds) ?? 0;
  if (!Number.isInteger(tmdb) || tmdb <= 0 || (item.Type !== 'Movie' && item.Type !== 'Series')) return null;
  const premiere = typeof item.PremiereDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(item.PremiereDate) ? item.PremiereDate.slice(0, 10) : null;
  return {
    TmdbId: tmdb, MediaType: item.Type === 'Series' ? 'tv' : 'movie', Title: item.Name ?? '', PosterPath: null, ReleaseDate: premiere,
    AddedAt: null, ItemId: normalizeId(item.Id) ?? item.Id,
  };
}

export interface LikeDeps {
  store: LikeStore;
  index: LibraryIndex;
  jellyfin: JellyfinClient;
  library: MemberLibrary;
  /** A member's policy (what they see of the library), for a title arriving while they are not calling; null: unknown. */
  policyOf(userId: string): Promise<UserPolicy | null>;
  log: FastifyBaseLogger;
}

export class LikeService {
  constructor(private readonly d: LikeDeps) {}

  /** The movie or the series of a title on ViewLok (a show filed as a season of another series: that series). */
  itemOf(mediaType: string, tmdbId: number): string | null {
    const id = this.d.index.findItemId(mediaType, tmdbId);
    if (!id) return null;
    const entry = this.d.index.get(id);
    return entry?.type === 'Season' ? entry.seriesId : id;
  }

  /** The item, when this member sees it (a member who does not reads the title as not on ViewLok). */
  private async visibleItem(viewer: Viewer, mediaType: string, tmdbId: number): Promise<string | null> {
    const id = this.itemOf(mediaType, tmdbId);
    return id && (await this.d.library.sees(viewer, id)) ? id : null;
  }

  /** Turns a row into the favorite of its title, once on ViewLok; whether it did. */
  private async settleOne(viewer: Viewer, mediaType: LikedType, tmdbId: number): Promise<boolean> {
    const item = await this.visibleItem(viewer, mediaType, tmdbId);
    if (!item) return false;
    await this.d.jellyfin.setFavorite(viewer.id, item, true);
    this.d.store.remove(viewer.id, mediaType, tmdbId);
    this.d.log.info({ userId: viewer.id, mediaType, tmdbId, itemId: item }, 'a liked title is on ViewLok: liked there');
    return true;
  }

  /** The member's rows whose title is on ViewLok now become favorites (Jellyfin failing: left for later). */
  private async settle(viewer: Viewer): Promise<void> {
    for (const row of this.d.store.mine(viewer.id)) {
      try {
        await this.settleOne(viewer, row.media_type, row.tmdb_id);
      } catch (err) {
        this.d.log.warn({ err: (err as Error).message }, 'likes: a title on ViewLok could not be liked there yet');
        return;
      }
    }
  }

  /** The library's movies and series the member liked, most recently played first. */
  private async favorites(userId: string): Promise<LikeEntry[]> {
    const items = await this.d.jellyfin.allItems(new URLSearchParams({
      userId, recursive: 'true', filters: 'IsFavorite', includeItemTypes: 'Movie,Series', fields: 'ProviderIds,PremiereDate',
      sortBy: 'DatePlayed,SortName', sortOrder: 'Descending,Ascending', enableImages: 'false',
    }));
    return items.map(favoriteEntry).filter((e): e is LikeEntry => e !== null);
  }

  /** GET Likes: the rows (after turning those now on ViewLok into favorites), then the favorites. Throws when Jellyfin fails. */
  async list(viewer: Viewer): Promise<LikeEntry[]> {
    await this.settle(viewer);
    return this.titlesOf(viewer.id);
  }

  /** Every title a member likes, rows then favorites, as they stand (the releases' watch, liked-releases.ts). Throws when Jellyfin fails. */
  async titlesOf(userId: string): Promise<LikeEntry[]> {
    const rows = this.d.store.mine(userId).map(rowEntry);
    const listed = new Set(rows.map(keyOf));
    return [...rows, ...(await this.favorites(userId)).filter((f) => !listed.has(keyOf(f)))];
  }

  /** Likes a title: its favorite when on ViewLok, else a row. */
  async like(viewer: Viewer, t: { mediaType: LikedType; tmdbId: number; title: string; posterPath: string | null; releaseDate: string | null }): Promise<LikeEntry> {
    const item = await this.visibleItem(viewer, t.mediaType, t.tmdbId);
    if (item) {
      await this.d.jellyfin.setFavorite(viewer.id, item, true);
      this.d.store.remove(viewer.id, t.mediaType, t.tmdbId);
      return { TmdbId: t.tmdbId, MediaType: t.mediaType, Title: t.title, PosterPath: t.posterPath, ReleaseDate: t.releaseDate, AddedAt: null, ItemId: item };
    }
    return rowEntry(this.d.store.add(viewer.id, t));
  }

  /** Takes the like back, wherever it is (clearing a favorite that is not there is harmless). */
  async unlike(viewer: Viewer, mediaType: LikedType, tmdbId: number): Promise<void> {
    this.d.store.remove(viewer.id, mediaType, tmdbId);
    const item = this.itemOf(mediaType, tmdbId);
    if (item) await this.d.jellyfin.setFavorite(viewer.id, item, false);
  }

  /** What seeds "Pour toi": the member's likes as GET Likes lists them; the rows alone when Jellyfin fails. */
  async seeds(viewer: Viewer): Promise<TitleKey[]> {
    let entries: { MediaType: LikedType; TmdbId: number }[];
    try {
      entries = await this.list(viewer);
    } catch (err) {
      this.d.log.warn({ err: (err as Error).message }, 'likes: the library\'s could not be read for "Pour toi"');
      entries = this.d.store.mine(viewer.id).map(rowEntry);
    }
    return entries.map((e) => ({ mediaType: e.MediaType, tmdbId: e.TmdbId }));
  }

  /** The watch saw a title arrive: the members who liked it now like it there. */
  async onTitleAdded(title: TitleRef): Promise<void> {
    if (title.tmdbId === null) return;
    for (const userId of this.d.store.members(title.mediaType, title.tmdbId)) {
      try {
        const policy = await this.d.policyOf(userId);
        // An account Jellyfin no longer has, or an unknown policy: settled at their next GET Likes, if ever.
        if (policy) await this.settleOne({ id: userId, policy }, title.mediaType, title.tmdbId);
      } catch (err) {
        this.d.log.warn({ err: (err as Error).message, userId }, 'likes: a title that arrived could not be liked there yet');
      }
    }
  }
}

const MEDIA_TYPE = "The 'mediaType' must be 'movie' or 'tv'.";
const UNAVAILABLE = 'The library cannot be reached right now.';
const isType = (t: string | undefined): t is LikedType => t === 'movie' || t === 'tv';

export function likeRoutes(r: Router, likes: LikeService, log: FastifyBaseLogger) {
  const member = { access: 'member' as const, filters: true };
  const failed = (reply: Parameters<typeof problem>[0], err: unknown, what: string) => {
    log.warn({ err: (err as Error).message }, `likes: ${what} failed`);
    return problem(reply, 503, UNAVAILABLE);
  };

  r.get('/Likes', member, async (_req, reply, caller) => {
    try {
      return ok(reply, await likes.list(caller));
    } catch (err) {
      return failed(reply, err, 'the list');
    }
  });

  /** POST Likes {TmdbId, MediaType, Title, PosterPath?, ReleaseDate?}: the entry; 400 without a title, a type or an id. */
  r.post('/Likes', member, async (req, reply, caller) => {
    const b = body(req);
    const title = stringField(b, 'Title') ?? '';
    if (b === null || !title.trim()) return message(reply, 400, 'A title is required.');
    const mediaType = stringField(b, 'MediaType');
    if (!isType(mediaType)) return message(reply, 400, MEDIA_TYPE);
    const tmdbId = intField(b, 'TmdbId') ?? 0;
    if (tmdbId <= 0) return message(reply, 400, "The 'tmdbId' must be positive.");
    try {
      return ok(reply, await likes.like(caller, {
        mediaType, tmdbId, title: title.slice(0, 300), posterPath: stringField(b, 'PosterPath')?.slice(0, 300) ?? null,
        releaseDate: stringField(b, 'ReleaseDate')?.slice(0, 10) ?? null,
      }));
    } catch (err) {
      return failed(reply, err, 'a like');
    }
  });

  /** POST Likes/Remove {TmdbId, MediaType}: 204, liked or not. */
  r.post('/Likes/Remove', member, async (req, reply, caller) => {
    const b = body(req);
    const mediaType = stringField(b, 'MediaType');
    if (b === null || !isType(mediaType)) return message(reply, 400, MEDIA_TYPE);
    try {
      await likes.unlike(caller, mediaType, intField(b, 'TmdbId') ?? 0);
      return noContent(reply);
    } catch (err) {
      return failed(reply, err, 'taking a like back');
    }
  });
}
