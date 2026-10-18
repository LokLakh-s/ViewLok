// Playlists and collections (20/10/2026): whose playlist is whose (lib/playlists.ts), a name as typed, where an entry
// moves, what a collection holds (lib/collections.ts), and the calls as Jellyfin 12.1 takes them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectable, collectionsApi } from '@/lib/collections';
import type { JellyfinClient, RequestOptions } from '@/lib/jellyfin/client';
import type { BaseItem } from '@/lib/jellyfin/types';
import { movedIndex, ownsPlaylist, playlistsApi, readPlaylistName, shelve } from '@/lib/playlists';

const playlist = (Id: string, Name = Id): BaseItem => ({ Id, Name, Type: 'Playlist' });

test('the shelf: the member\'s own playlists, their friends\' with their owner, nothing else (public, shared elsewhere)', () => {
  const visible = [playlist('a1b2', 'Mine'), playlist('c3d4', 'From Bob'), playlist('e5f6', 'Public one')];
  const shelf = shelve(visible, new Set(['a1b2']), [{ PlaylistId: 'C3D4', OwnerId: 'bob', OwnerName: 'Bob' }, { PlaylistId: 'gone', OwnerId: 'x', OwnerName: 'X' }]);
  assert.deepEqual(shelf.mine.map((p) => p.Name), ['Mine']);
  assert.deepEqual(shelf.shared.map((s) => [s.playlist.Name, s.ownerName]), [['From Bob', 'Bob']], 'ids compared without case or dashes');
});

test('whose: Jellyfin answers the owner CanEdit with their own id; a share given to them is not theirs', () => {
  assert.equal(ownsPlaylist({ UserId: 'ABC-DEF', CanEdit: true }, 'abcdef'), true);
  assert.equal(ownsPlaylist({ UserId: 'abcdef', CanEdit: false }, 'abcdef'), false);
  assert.equal(ownsPlaylist({ UserId: 'other', CanEdit: true }, 'abcdef'), false);
  assert.equal(ownsPlaylist(null, 'abcdef'), false);
});

test('a name as typed, and where an entry moves', () => {
  assert.equal(readPlaylistName('  Films   du  dimanche '), 'Films du dimanche');
  assert.equal(readPlaylistName('   '), null);
  assert.equal(readPlaylistName('x'.repeat(150))?.length, 100);
  assert.equal(movedIndex(2, 5, 'up'), 1);
  assert.equal(movedIndex(2, 5, 'down'), 3);
  assert.equal(movedIndex(2, 5, 'top'), 0);
  assert.equal(movedIndex(2, 5, 'bottom'), 4);
  assert.equal(movedIndex(0, 5, 'up'), null);
  assert.equal(movedIndex(0, 5, 'top'), null, 'already there');
  assert.equal(movedIndex(4, 5, 'down'), null);
  assert.equal(movedIndex(4, 5, 'bottom'), null);
});

test('a collection holds films, series and videos, never an episode nor a season', () => {
  assert.deepEqual(['Movie', 'Series', 'Video', 'MusicVideo', 'Episode', 'Season', 'BoxSet'].map((Type) => collectable({ Type })),
    [true, true, true, true, false, false, false]);
});

test('the calls, as Jellyfin 12.1 takes them (PlaylistsController, CollectionController)', async () => {
  const calls: string[] = [];
  const client: JellyfinClient = {
    baseUrl: 'https://tv.example',
    async request<T>(method: string, path: string, o: RequestOptions = {}): Promise<T> {
      calls.push(`${method} ${path} ${JSON.stringify(o.query ?? null)} ${JSON.stringify(o.body ?? null)}`);
      return { Id: 'new', Items: [] } as T;
    },
  };
  await playlistsApi.create(client, 'Films', ['m1', 'm2']);
  await playlistsApi.add(client, 'p1', ['e1']);
  await playlistsApi.remove(client, 'p1', ['entry1']);
  await playlistsApi.move(client, 'p1', 'entry2', 0);
  await playlistsApi.rename(client, 'p1', 'Séries');
  await playlistsApi.delete(client, 'p1');
  await playlistsApi.permission(client, 'p1', 'me');
  await collectionsApi.create(client, 'Saga', ['m1']);
  await collectionsApi.remove(client, 'c1', ['m1']);
  assert.deepEqual(calls, [
    'POST /Playlists null {"Name":"Films","Ids":["m1","m2"],"MediaType":"Video","IsPublic":false}',
    'POST /Playlists/p1/Items {"ids":["e1"]} null',
    'DELETE /Playlists/p1/Items {"entryIds":["entry1"]} null',
    'POST /Playlists/p1/Items/entry2/Move/0 null null',
    'POST /Playlists/p1 null {"Name":"Séries"}',
    'DELETE /Items/p1 null null',
    'GET /Playlists/p1/Users/me null null',
    'POST /Collections {"name":"Saga","ids":["m1"]} null',
    'DELETE /Collections/c1/Items {"ids":["m1"]} null',
  ]);
});
