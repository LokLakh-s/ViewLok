// Playlists, collections and the player's extras of 20/10/2026, as Jellyfin 12.1 answers them (PlaylistsController,
// CollectionController, LibraryController.GetItemCollections, TrickplayController, SessionController) and as ViewLok's
// server shares playlists (gateway: social/playlists.ts). Their state lives here; the tests read what the pages did.

import type { Request, Route } from '@playwright/test';
import type { BaseItem } from '../src/lib/jellyfin/types';
import { allItems, mediaSource, user } from './fixtures';

export interface ListsMock {
  playlists: { Id: string; Name: string; owner: string; entries: { id: string; entryId: string }[]; shares: string[] }[];
  collections: { Id: string; Name: string; items: string[] }[];
  /** Items whose GET /Items/{id} says Jellyfin made pictures for the position bar (Trickplay). */
  trickplay: string[];
  /** What the pages asked, in order ("POST /Playlists …"). */
  calls: string[];
}

export function listsMock(o: Partial<Pick<ListsMock, 'playlists' | 'collections' | 'trickplay'>> = {}): ListsMock {
  return {
    playlists: o.playlists ?? [
      { Id: 'pl-sunday', Name: 'Films du dimanche', owner: user.Id, entries: [{ id: 'movie-madmax', entryId: 'e1' }, { id: 'movie-amelie', entryId: 'e2' }], shares: [] },
      { Id: 'pl-chloe', Name: 'Les séries de Chloé', owner: 'u-chloe', entries: [{ id: 'movie-dune', entryId: 'e3' }], shares: [user.Id] },
      // Made public in jellyfin-web by someone else: never shown in ViewLok.
      { Id: 'pl-public', Name: 'Liste publique', owner: 'u-bob', entries: [], shares: [] },
    ],
    collections: o.collections ?? [{ Id: 'set-saga', Name: 'La saga', items: ['movie-madmax', 'movie-dune'] }],
    trickplay: o.trickplay ?? [],
    calls: [],
  };
}

const page = (items: BaseItem[]) => ({ Items: items, TotalRecordCount: items.length, StartIndex: 0 });
const card = (id: string) => allItems.find((i) => i.Id === id);
const playlistItem = (p: ListsMock['playlists'][number]): BaseItem => ({ Id: p.Id, Name: p.Name, Type: 'Playlist', IsFolder: true, MediaType: 'Video', ChildCount: p.entries.length, ImageTags: { Primary: `${p.Id}-p` } });
const collectionItem = (c: ListsMock['collections'][number]): BaseItem => ({
  Id: c.Id, Name: c.Name, Type: 'BoxSet', IsFolder: true, ChildCount: c.items.length, ImageTags: { Primary: `${c.Id}-p` }, Overview: 'Les films de la saga, dans l’ordre.',
});

/** A tile of pictures: 10 × 10 frames of 320 × 180, each with its number (the bar's picture says which it is). */
function tile(index: number): string {
  const frames = Array.from({ length: 100 }, (_, i) => {
    const x = (i % 10) * 320;
    const y = Math.floor(i / 10) * 180;
    const hue = ((index * 100 + i) * 37) % 360;
    return `<rect x="${x}" y="${y}" width="320" height="180" fill="hsl(${hue} 45% 32%)"/><text x="${x + 160}" y="${y + 104}" font-size="56" font-family="sans-serif" fill="#fff" text-anchor="middle">${index * 100 + i}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="3200" height="1800" viewBox="0 0 3200 1800">${frames}</svg>`;
}

/**
 * Jellyfin's part: handles the call (and resolves true) when it is one of these. `me`: the token's user. `cors`: the
 * headers every answer carries.
 */
export async function listsJellyfinRoute(req: Request, url: URL, route: Route, s: ListsMock, cors: Record<string, string>): Promise<boolean> {
  const p = url.pathname;
  const q = url.searchParams;
  const method = req.method();
  const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }).then(() => true);
  const ok = () => route.fulfill({ status: 204, headers: cors }).then(() => true);
  const list = (name: string) => (q.get(name) ?? '').split(',').filter(Boolean);
  const me = user.Id;
  const visible = s.playlists.filter((pl) => pl.owner === me || pl.shares.includes(me) || pl.Id === 'pl-public');

  // The player's extras.
  const tileMatch = /^\/Videos\/([^/]+)\/Trickplay\/(\d+)\/(\d+)\.jpg$/.exec(p);
  if (tileMatch) {
    s.calls.push(`GET trickplay ${tileMatch[1]} ${tileMatch[3]}`);
    await route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: cors, body: tile(Number(tileMatch[3])) });
    return true;
  }
  if (p === '/Sessions' && q.get('deviceId')) {
    return json([{ Id: 'session-1', DeviceId: q.get('deviceId'), NowPlayingItem: null, PlayState: { PlayMethod: 'DirectPlay' }, TranscodingInfo: null }]);
  }
  const itemMatch = /^\/Items\/([^/]+)$/.exec(p);
  if (itemMatch && method === 'GET') {
    const id = decodeURIComponent(itemMatch[1]!);
    const pl = s.playlists.find((x) => x.Id === id);
    if (pl) return visible.includes(pl) ? json(playlistItem(pl)) : json(null, 404);
    const c = s.collections.find((x) => x.Id === id);
    if (c) return json(collectionItem(c));
    if (s.trickplay.includes(id)) {
      const found = card(id);
      if (!found) return false;
      const info = { Width: 320, Height: 180, TileWidth: 10, TileHeight: 10, ThumbnailCount: 12, Interval: 1000, Bandwidth: 1000 };
      return json({ ...found, MediaSources: [mediaSource(id)], Trickplay: { [id]: { 320: info } } });
    }
    return false;
  }
  if (itemMatch && method === 'DELETE') {
    const id = decodeURIComponent(itemMatch[1]!);
    if (s.playlists.some((x) => x.Id === id)) {
      s.calls.push(`DELETE playlist ${id}`);
      s.playlists = s.playlists.filter((x) => x.Id !== id);
      return ok();
    }
    if (s.collections.some((x) => x.Id === id)) {
      s.calls.push(`DELETE collection ${id}`);
      s.collections = s.collections.filter((x) => x.Id !== id);
      return ok();
    }
    return false;
  }
  if (p === '/Items' && list('includeItemTypes').join(',') === 'Playlist') return json(page(visible.map(playlistItem)));
  if (p === '/Items' && list('includeItemTypes').join(',') === 'BoxSet') return json(page(s.collections.map(collectionItem)));
  const inCollection = s.collections.find((c) => c.Id === q.get('parentId'));
  if (p === '/Items' && inCollection) return json(page(inCollection.items.flatMap((id) => card(id) ?? [])));
  const collectionsOf = /^\/Items\/([^/]+)\/Collections$/.exec(p);
  if (collectionsOf) return json(page(s.collections.filter((c) => c.items.includes(decodeURIComponent(collectionsOf[1]!))).map(collectionItem)));

  // Playlists.
  if (p === '/Playlists' && method === 'POST') {
    const b = req.postDataJSON() as { Name: string; Ids: string[] };
    const id = `pl-new-${s.playlists.length}`;
    s.calls.push(`POST /Playlists ${b.Name} ${b.Ids.join(',')}`);
    s.playlists.push({ Id: id, Name: b.Name, owner: me, entries: b.Ids.map((x, i) => ({ id: x, entryId: `${id}-${i}` })), shares: [] });
    return json({ Id: id });
  }
  const users = /^\/Playlists\/([^/]+)\/Users\/([^/]+)$/.exec(p);
  if (users && method === 'GET') {
    const pl = s.playlists.find((x) => x.Id === decodeURIComponent(users[1]!));
    if (!pl) return json(null, 404);
    if (pl.owner === me) return json({ UserId: me, CanEdit: true });
    return pl.shares.includes(me) ? json({ UserId: me, CanEdit: false }) : json(null, 403);
  }
  const items = /^\/Playlists\/([^/]+)\/Items$/.exec(p);
  if (items) {
    const pl = s.playlists.find((x) => x.Id === decodeURIComponent(items[1]!));
    if (!pl) return json(null, 404);
    if (method === 'GET') return json(page(pl.entries.flatMap((e) => (card(e.id) ? [{ ...card(e.id)!, PlaylistItemId: e.entryId }] : []))));
    if (method === 'POST') {
      s.calls.push(`ADD ${pl.Id} ${list('ids').join(',')}`);
      pl.entries.push(...list('ids').map((x, i) => ({ id: x, entryId: `${pl.Id}-a${pl.entries.length + i}` })));
      return ok();
    }
    if (method === 'DELETE') {
      s.calls.push(`REMOVE ${pl.Id} ${list('entryIds').join(',')}`);
      pl.entries = pl.entries.filter((e) => !list('entryIds').includes(e.entryId));
      return ok();
    }
  }
  const move = /^\/Playlists\/([^/]+)\/Items\/([^/]+)\/Move\/(\d+)$/.exec(p);
  if (move && method === 'POST') {
    const pl = s.playlists.find((x) => x.Id === decodeURIComponent(move[1]!))!;
    const entry = pl.entries.find((e) => e.entryId === decodeURIComponent(move[2]!))!;
    s.calls.push(`MOVE ${pl.Id} ${entry.entryId} ${move[3]}`);
    pl.entries = pl.entries.filter((e) => e !== entry);
    pl.entries.splice(Number(move[3]), 0, entry);
    return ok();
  }
  const rename = /^\/Playlists\/([^/]+)$/.exec(p);
  if (rename && method === 'POST') {
    const pl = s.playlists.find((x) => x.Id === decodeURIComponent(rename[1]!))!;
    pl.Name = (req.postDataJSON() as { Name: string }).Name;
    s.calls.push(`RENAME ${pl.Id} ${pl.Name}`);
    return ok();
  }

  // Collections (an administrator).
  if (p === '/Collections' && method === 'POST') {
    const id = `set-new-${s.collections.length}`;
    s.calls.push(`POST /Collections ${q.get('name')} ${q.get('ids')}`);
    s.collections.push({ Id: id, Name: q.get('name') ?? '', items: list('ids') });
    return json({ Id: id });
  }
  const setItems = /^\/Collections\/([^/]+)\/Items$/.exec(p);
  if (setItems) {
    const c = s.collections.find((x) => x.Id === decodeURIComponent(setItems[1]!))!;
    s.calls.push(`${method === 'POST' ? 'COLLECT' : 'UNCOLLECT'} ${c.Id} ${list('ids').join(',')}`);
    c.items = method === 'POST' ? [...c.items, ...list('ids')] : c.items.filter((x) => !list('ids').includes(x));
    return ok();
  }
  return false;
}

/** ViewLok's server's part (gateway: social/playlists.ts): `sub` is the path under /lokview-api. */
export async function listsGatewayRoute(req: Request, sub: string, route: Route, s: ListsMock): Promise<boolean> {
  const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).then(() => true);
  const me = user.Id;
  if (sub === '/Playlists/Shared') {
    return json(s.playlists.filter((p) => p.owner !== me && p.shares.includes(me)).map((p) => ({ PlaylistId: p.Id, OwnerId: p.owner, OwnerName: p.owner === 'u-chloe' ? 'Chloé' : p.owner })));
  }
  const shares = /^\/Playlists\/([^/]+)\/Shares$/.exec(sub);
  if (shares && req.method() === 'GET') {
    const pl = s.playlists.find((p) => p.Id === shares[1]);
    return pl && pl.owner === me ? json(pl.shares.map((u) => ({ UserId: u, Name: u === 'u-chloe' ? 'Chloé' : u }))) : json(null, 404);
  }
  const share = /^\/Playlists\/([^/]+)\/Shares\/([^/]+)(\/Remove)?$/.exec(sub);
  if (share && req.method() === 'POST') {
    const pl = s.playlists.find((p) => p.Id === share[1])!;
    s.calls.push(`${share[3] ? 'UNSHARE' : 'SHARE'} ${pl.Id} ${share[2]}`);
    pl.shares = share[3] ? pl.shares.filter((u) => u !== share[2]) : [...pl.shares, share[2]!];
    await route.fulfill({ status: 204 });
    return true;
  }
  return false;
}
