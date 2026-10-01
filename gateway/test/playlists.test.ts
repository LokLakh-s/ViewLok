// Playlists shared with friends (social/playlists.ts, decided 20/10/2026): only the owner shares, only with a friend,
// read only, the friend told; a friend's playlists the member may see; a share taken back by hand, and when two members
// stop being friends (the one who ends it at once, the other at their next call); never a child.
//
// Run with: npm test

import { newId } from './helpers/fake-jellyfin.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const m = await startMembers();
const alice = m.member('alice');
const bob = m.member('bob');
const chloe = m.member('chloe');
const kid = m.member('kid');
m.db.prepare('INSERT INTO child_accounts (user_id, max_age) VALUES (?, 10)').run(kid.id);

const befriend = async (a: typeof alice, b: typeof alice) => {
  const code = (await m.get('/Friends/Mine', a)).json.Code;
  assert.equal((await m.post('/Friends', b, { Code: code })).status, 200);
};
await befriend(alice, bob);
await befriend(alice, chloe);
// The administrator's choice (off by default): on for these tests, off for the last.
m.set({ PlaylistsEnabled: true });

/** A playlist in Jellyfin: its item and its owner. */
const playlist = (owner: typeof alice, name: string) => {
  const id = newId();
  m.jellyfin.items.push({ Id: id, Type: 'Playlist', Name: name, DateLastSaved: new Date().toISOString() });
  m.jellyfin.playlists.push({ Id: id, OwnerUserId: owner.id, Shares: [] });
  return id;
};
const sharesInJellyfin = (id: string) => m.jellyfin.playlists.find((p) => p.Id === id)!.Shares.map((s) => [s.UserId, s.CanEdit]);
const bell = async (who: typeof alice) => {
  await m.settle();
  return (await m.get('/Notifications/Mine', who)).json.Items as { Event: string; Title: string; Message: string; RefId?: string }[];
};

const films = playlist(alice, 'Films du dimanche');
const bobs = playlist(bob, 'Les séries de Bob');

test('the owner shares with a friend, read only, the friend told; not with someone who is not a friend; not someone else\'s playlist', async () => {
  assert.equal((await m.post(`/Playlists/${films}/Shares/${bob.id}`, alice, {})).status, 204);
  assert.deepEqual(sharesInJellyfin(films), [[bob.id, false]]);
  const told = (await bell(bob)).find((n) => n.Event === 'PlaylistShared');
  assert.equal(told?.RefId, films);
  assert.ok(told?.Message.includes('alice') && told?.Message.includes('Films du dimanche'));

  assert.equal((await m.post(`/Playlists/${bobs}/Shares/${chloe.id}`, bob, {})).status, 404, 'Bob and Chloé are not friends');
  assert.equal((await m.post(`/Playlists/${bobs}/Shares/${bob.id}`, alice, {})).status, 404, 'not Alice\'s playlist');
  assert.equal((await m.post(`/Playlists/${films}/Shares/${alice.id}`, kid, {})).status, 403, 'never a child');
  assert.equal((await m.post(`/Playlists/nope/Shares/${bob.id}`, alice, {})).status, 404);
});

test('a friend\'s playlists: those shared through ViewLok by someone still a friend, and still there', async () => {
  assert.deepEqual((await m.get('/Playlists/Shared', bob)).json, [{ PlaylistId: films, OwnerId: alice.id, OwnerName: 'alice' }]);
  assert.deepEqual((await m.get('/Playlists/Shared', chloe)).json, []);
  assert.deepEqual((await m.get('/Playlists/Shared', kid)).json, []);
  // Shared in jellyfin-web (no trace in ViewLok): not shown.
  m.jellyfin.playlists.find((p) => p.Id === bobs)!.Shares.push({ UserId: chloe.id, CanEdit: false });
  assert.deepEqual((await m.get('/Playlists/Shared', chloe)).json, []);
  // Who it is shared with: the owner sees their friends among the shares.
  assert.deepEqual((await m.get(`/Playlists/${films}/Shares`, alice)).json, [{ UserId: bob.id, Name: 'bob' }]);
  assert.equal((await m.get(`/Playlists/${films}/Shares`, bob)).status, 404, 'only the owner');
  // A playlist deleted in Jellyfin: forgotten.
  const gone = playlist(alice, 'Éphémère');
  await m.post(`/Playlists/${gone}/Shares/${chloe.id}`, alice, {});
  m.jellyfin.items = m.jellyfin.items.filter((i) => i.Id !== gone);
  assert.deepEqual((await m.get('/Playlists/Shared', chloe)).json, []);
  assert.equal((m.db.prepare('SELECT COUNT(*) AS n FROM playlist_shares WHERE playlist_id = ?').get(gone) as { n: number }).n, 0);
});

test('a share taken back by hand', async () => {
  const later = playlist(alice, 'À voir plus tard');
  await m.post(`/Playlists/${later}/Shares/${chloe.id}`, alice, {});
  assert.deepEqual((await m.get('/Playlists/Shared', chloe)).json.map((p: any) => p.PlaylistId), [later]);
  assert.equal((await m.post(`/Playlists/${later}/Shares/${chloe.id}/Remove`, alice, {})).status, 204);
  assert.deepEqual(sharesInJellyfin(later), []);
  assert.deepEqual((await m.get('/Playlists/Shared', chloe)).json, []);
  assert.equal((await m.post(`/Playlists/${later}/Shares/${chloe.id}/Remove`, chloe, {})).status, 404, 'not hers to take back');
});

test('no longer friends: the one who ends it takes their shares back at once, the other\'s go at their next call', async () => {
  // Bob shares his with Alice too.
  assert.equal((await m.post(`/Playlists/${bobs}/Shares/${alice.id}`, bob, {})).status, 204);
  assert.equal((await m.post(`/Friends/${bob.id}/Remove`, alice, {})).status, 204);
  assert.deepEqual(sharesInJellyfin(films), [], 'Alice\'s share to Bob, taken back at once');
  assert.deepEqual((await m.get('/Playlists/Shared', bob)).json, []);
  // Bob's share to Alice: only Bob may take it back in Jellyfin; ViewLok no longer shows it to her.
  assert.deepEqual((await m.get('/Playlists/Shared', alice)).json, []);
  assert.ok(sharesInJellyfin(bobs).some(([u]) => u === alice.id), 'still in Jellyfin until Bob comes back');
  await m.get('/Friends/Mine', bob);
  await m.settle();
  assert.ok(!sharesInJellyfin(bobs).some(([u]) => u === alice.id), 'taken back after Bob\'s call');
  assert.equal((m.db.prepare('SELECT COUNT(*) AS n FROM playlist_shares WHERE owner_id = ?').get(bob.id) as { n: number }).n, 0);
});

test('playlists turned off by the administrator: no friend\'s playlist listed, none shared; a share still taken back', async () => {
  const kept = playlist(alice, 'Gardée');
  await m.post(`/Playlists/${kept}/Shares/${chloe.id}`, alice, {});
  m.set({ PlaylistsEnabled: false });
  assert.deepEqual((await m.get('/Playlists/Shared', chloe)).json, []);
  assert.equal((await m.post(`/Playlists/${kept}/Shares/${chloe.id}`, alice, {})).status, 403);
  assert.equal((await m.get(`/Playlists/${kept}/Shares`, alice)).status, 403);
  assert.equal((await m.post(`/Playlists/${kept}/Shares/${chloe.id}/Remove`, alice, {})).status, 204);
});

await run(() => m.close());
