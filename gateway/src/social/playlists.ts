// Playlists shared with friends (asked 20/10/2026, decided that day: private, shared with friends only). Jellyfin keeps
// the playlists and their shares (PlaylistsController); only a playlist's owner may share it or take a share back, so
// ViewLok asks Jellyfin with the member's own header, and keeps who shared which with whom (playlist_shares):
//   - a friend's playlists the member may see are those shared through ViewLok by someone still their friend (one made
//     public or shared in jellyfin-web is not shown in the app);
//   - when two members stop being friends, the one who ends it takes their shares back at once; the other's shares are
//     marked, and taken back at their next call (only they may: `sweep`, after every member call).
//
// Routes (member, never a child): GET Playlists/Shared, GET Playlists/{id}/Shares, POST Playlists/{id}/Shares/{userId},
// POST Playlists/{id}/Shares/{userId}/Remove. Playlists are the administrator's choice (PlaylistsEnabled, off by default,
// 21/10/2026): off, no friend's playlist is listed and none is shared; a share may still be taken back.

import type { FastifyBaseLogger } from 'fastify';
import { message, noContent, notFound, ok } from '../api/http.js';
import type { Caller } from '../api/caller.js';
import type { Router } from '../api/router.js';
import type { Db } from '../db.js';
import { normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { UserDirectory } from '../members/directory.js';
import type { NotificationService } from '../notify/service.js';
import type { FriendStore } from './friends.js';

interface ShareRow {
  playlist_id: string;
  owner_id: string;
  friend_id: string;
  shared_at: string;
  revoke: number;
}

/** How often a member's marked shares are looked at, at most. */
const SWEEP_EVERY_MS = 60_000;

export class PlaylistShareStore {
  constructor(private readonly db: Db, private readonly now: () => Date) {}

  add(playlistId: string, ownerId: string, friendId: string): void {
    this.db.prepare(`INSERT INTO playlist_shares (playlist_id, owner_id, friend_id, shared_at, revoke) VALUES (?, ?, ?, ?, 0)
      ON CONFLICT (playlist_id, friend_id) DO UPDATE SET owner_id = excluded.owner_id, revoke = 0`).run(playlistId, ownerId, friendId, this.now().toISOString());
  }

  remove(playlistId: string, friendId: string): void {
    this.db.prepare('DELETE FROM playlist_shares WHERE playlist_id = ? AND friend_id = ?').run(playlistId, friendId);
  }

  /** Shares made to the member, the most recent first. */
  toFriend(friendId: string): ShareRow[] {
    return this.db.prepare('SELECT * FROM playlist_shares WHERE friend_id = ? AND revoke = 0 ORDER BY shared_at DESC').all(friendId) as ShareRow[];
  }

  ofPlaylist(playlistId: string): ShareRow[] {
    return this.db.prepare('SELECT * FROM playlist_shares WHERE playlist_id = ?').all(playlistId) as ShareRow[];
  }

  /** Between two members (either way), when they stop being friends. */
  between(x: string, y: string): ShareRow[] {
    return this.db.prepare('SELECT * FROM playlist_shares WHERE (owner_id = ? AND friend_id = ?) OR (owner_id = ? AND friend_id = ?)').all(x, y, y, x) as ShareRow[];
  }

  markRevoke(playlistId: string, friendId: string): void {
    this.db.prepare('UPDATE playlist_shares SET revoke = 1 WHERE playlist_id = ? AND friend_id = ?').run(playlistId, friendId);
  }

  /** The member's own shares to take back. */
  toRevoke(ownerId: string): ShareRow[] {
    return this.db.prepare('SELECT * FROM playlist_shares WHERE owner_id = ? AND revoke = 1').all(ownerId) as ShareRow[];
  }

  forgetPlaylist(playlistId: string): void {
    this.db.prepare('DELETE FROM playlist_shares WHERE playlist_id = ?').run(playlistId);
  }
}

export interface PlaylistShareDeps {
  store: PlaylistShareStore;
  friends: FriendStore;
  jellyfin: JellyfinClient;
  directory: UserDirectory;
  notifications: NotificationService;
  isChild(userId: string): boolean;
  /** Whether the administrator turned playlists on (PlaylistsEnabled). */
  enabled(): boolean;
  log: FastifyBaseLogger;
  now?: () => number;
}

export class PlaylistShares {
  private readonly swept = new Map<string, number>();
  private readonly now: () => number;

  constructor(private readonly d: PlaylistShareDeps) {
    this.now = d.now ?? Date.now;
  }

  /** Two members stop being friends: the caller's shares to the other go now, the other's at their next call. */
  async unfriended(caller: Caller, header: string, other: string): Promise<void> {
    for (const row of this.d.store.between(caller.id, other)) {
      if (row.owner_id === caller.id) {
        if (await this.d.jellyfin.unsharePlaylist(row.playlist_id, row.friend_id, header).catch(() => false)) this.d.store.remove(row.playlist_id, row.friend_id);
        else this.d.store.markRevoke(row.playlist_id, row.friend_id);
      } else {
        this.d.store.markRevoke(row.playlist_id, row.friend_id);
      }
    }
  }

  /** After a member's call (api/guard.ts): their marked shares taken back, at most once a minute, never in the way. */
  sweep(caller: Caller, header: string): void {
    const rows = this.d.store.toRevoke(caller.id);
    if (!rows.length) return;
    // Tried again a minute later at the soonest, should Jellyfin refuse.
    const last = this.swept.get(caller.id) ?? 0;
    if (this.now() - last < SWEEP_EVERY_MS) return;
    this.swept.set(caller.id, this.now());
    void (async () => {
      for (const row of rows) {
        if (await this.d.jellyfin.unsharePlaylist(row.playlist_id, row.friend_id, header)) this.d.store.remove(row.playlist_id, row.friend_id);
      }
    })().catch((err: Error) => this.d.log.warn({ err: err.message }, 'playlists: a share could not be taken back yet'));
  }

  routes(r: Router): void {
    const member = { access: 'member' as const };
    const d = this.d;
    const NO_CHILD = 'Sharing playlists is not open to child accounts.';
    const OFF = 'Playlists are turned off.';
    const header = (req: { headers: { authorization?: string } }) => req.headers.authorization ?? '';

    /** The friends' playlists the member may see: shared through ViewLok, by someone still their friend, still there. */
    r.get('/Playlists/Shared', member, async (_req, reply, caller) => {
      if (d.isChild(caller.id) || !d.enabled()) return ok(reply, []);
      const rows = d.store.toFriend(caller.id).filter((row) => d.friends.areFriends(caller.id, row.owner_id));
      const existing = await d.jellyfin.itemNames(rows.map((row) => row.playlist_id));
      for (const row of rows) if (!existing.has(row.playlist_id)) d.store.forgetPlaylist(row.playlist_id);
      const out = [];
      for (const row of rows.filter((x) => existing.has(x.playlist_id))) {
        out.push({ PlaylistId: row.playlist_id, OwnerId: row.owner_id, OwnerName: await d.directory.name(row.owner_id) });
      }
      return ok(reply, out);
    });

    /** Who the member's playlist is shared with (their friends): Jellyfin's shares, as its owner sees them. */
    r.get('/Playlists/:id/Shares', member, async (req, reply, caller) => {
      if (!d.enabled()) return message(reply, 403, OFF);
      const id = normalizeId((req.params as { id: string }).id);
      if (!id) return notFound(reply);
      const shares = await d.jellyfin.playlistShares(id, header(req));
      if (!shares) return notFound(reply);
      const out = [];
      for (const s of shares) {
        if (!d.friends.areFriends(caller.id, s.userId)) continue;
        out.push({ UserId: s.userId, Name: await d.directory.name(s.userId) });
      }
      return ok(reply, out.sort((a, b) => a.Name.localeCompare(b.Name, 'fr', { sensitivity: 'base' })));
    });

    /** Shares the member's playlist with a friend, read only; their bell says so. */
    r.post('/Playlists/:id/Shares/:userId', member, async (req, reply, caller) => {
      if (d.isChild(caller.id)) return message(reply, 403, NO_CHILD);
      if (!d.enabled()) return message(reply, 403, OFF);
      const p = req.params as { id: string; userId: string };
      const id = normalizeId(p.id);
      const to = normalizeId(p.userId);
      if (!id || !to || !d.friends.areFriends(caller.id, to)) return notFound(reply);
      if (!(await d.jellyfin.sharePlaylist(id, to, header(req)))) return notFound(reply);
      d.store.add(id, caller.id, to);
      const name = (await d.jellyfin.itemNames([id]).catch(() => new Map<string, string>())).get(id) ?? '';
      d.notifications.bell(to, 'PlaylistShared', (t) => ({
        title: name, message: t('notif_playlist_shared').replaceAll('{name}', caller.name).replaceAll('{title}', name),
      }), id);
      return noContent(reply);
    });

    /** Takes a share back. */
    r.post('/Playlists/:id/Shares/:userId/Remove', member, async (req, reply) => {
      const p = req.params as { id: string; userId: string };
      const id = normalizeId(p.id);
      const to = normalizeId(p.userId);
      if (!id || !to) return notFound(reply);
      if (!(await d.jellyfin.unsharePlaylist(id, to, header(req)))) return notFound(reply);
      d.store.remove(id, to);
      return noContent(reply);
    });
  }
}
