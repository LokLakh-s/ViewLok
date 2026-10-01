// Friends (social/friends.ts, decided 20/10/2026): by code, both ways, told; what each shows (nothing
// by default) on a title and in « Tes amis regardent »; a title recommended once a day; the friends' names on the
// reviews; never a child.
//
// Run with: npm test

import { normCode } from '../src/social/friends.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const m = await startMembers();
const alice = m.member('alice');
const bob = m.member('bob');
const chloe = m.member('chloe');
const kid = m.member('kid');
m.db.prepare('INSERT INTO child_accounts (user_id, max_age) VALUES (?, 10)').run(kid.id);

const now = () => m.world.clock.now.getTime();
const ago = (days: number) => new Date(now() - days * 86_400_000).toISOString();
const id = (n: number) => n.toString(16).padStart(32, '0');
const bell = async (who: typeof alice) => {
  await m.settle();
  return (await m.get('/Notifications/Mine', who)).json.Items as { Event: string; Title: string; Message: string; RefId?: string }[];
};

// The library: a movie (TMDB 10) and a series (TMDB 20) with an episode.
const item = (itemId: string, type: string, f: { tmdbId?: number; seriesId?: string; name: string }) =>
  m.db.prepare('INSERT INTO library_items (item_id, type, name, tmdb_id, series_id, synced_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(itemId, type, f.name, f.tmdbId ?? null, f.seriesId ?? null, ago(1));
item(id(1), 'Movie', { tmdbId: 10, name: 'Dune' });
item(id(2), 'Series', { tmdbId: 20, name: 'Severance' });
item(id(3), 'Episode', { seriesId: id(2), name: 'Good News About Hell' });
const play = (who: typeof alice, itemId: string, daysAgo: number) =>
  m.db.prepare('INSERT INTO playback_history (id, user_id, item_id, played_at) VALUES (?, ?, ?, ?)').run(`p${Math.random()}`, who.id, itemId, ago(daysAgo));
const like = (who: typeof alice, mediaType: string, tmdbId: number) =>
  m.db.prepare('INSERT INTO likes (user_id, media_type, tmdb_id, title, added_at) VALUES (?, ?, ?, ?, ?)').run(who.id, mediaType, tmdbId, 'x', ago(1));

test('a code, given: friends both ways, the owner told; one\'s own code, an unknown one, a child refused; a new code ends the old one', async () => {
  const mine = (await m.get('/Friends/Mine', alice)).json;
  assert.match(mine.Code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  assert.deepEqual(mine.Friends, []);
  assert.deepEqual(mine.Sharing, { Likes: false, Watched: false }, 'nothing shown by default');
  assert.equal((await m.get('/Friends/Mine', alice)).json.Code, mine.Code, 'the same code each time');
  assert.equal((await m.post('/Friends', alice, { Code: mine.Code })).status, 400, 'her own code');
  assert.equal((await m.post('/Friends', bob, { Code: 'AAAAA-AAAAA' })).status, 404);
  assert.equal((await m.post('/Friends', kid, { Code: mine.Code })).status, 403, 'a child has no friends');
  assert.equal((await m.get('/Friends/Mine', kid)).status, 403);

  // Typed in lower case, without the dash: the same code.
  const added = await m.post('/Friends', bob, { Code: mine.Code.toLowerCase().replace('-', '') });
  assert.equal(added.status, 200);
  assert.deepEqual(added.json, { UserId: alice.id, Name: 'alice' });
  assert.deepEqual((await m.get('/Friends/Mine', alice)).json.Friends.map((f: any) => f.Name), ['bob']);
  assert.deepEqual((await m.get('/Friends/Mine', bob)).json.Friends.map((f: any) => f.Name), ['alice']);
  const told = (await bell(alice)).find((n) => n.Event === 'Friend');
  assert.ok(told?.Message.includes('bob'), 'Alice learns it from her bell');
  assert.equal(told?.RefId, bob.id);

  // A new code: the old one leads nowhere.
  const next = (await m.post('/Friends/Code', alice, {})).json.Code;
  assert.notEqual(next, mine.Code);
  assert.equal((await m.post('/Friends', chloe, { Code: mine.Code })).status, 404);
  assert.equal((await m.post('/Friends', chloe, { Code: next })).status, 200);
  assert.equal(normCode(next).length, 10);
});

test('what a friend shows, only once they choose to: their likes and what they watched, on a title and in « Tes amis regardent »', async () => {
  like(bob, 'movie', 10);
  play(bob, id(1), 2);
  play(bob, id(3), 1);
  play(chloe, id(3), 3);
  play(chloe, id(1), 45);
  like(chloe, 'tv', 20);
  assert.deepEqual((await m.get('/Friends/Title/movie/10', alice)).json, { Liked: [], Watched: [] }, 'nothing shown yet');
  assert.deepEqual((await m.get('/Friends/Watching', alice)).json, []);

  assert.deepEqual((await m.post('/Friends/Sharing', bob, { Likes: true, Watched: true })).json, { Likes: true, Watched: true });
  await m.post('/Friends/Sharing', chloe, { Watched: true });
  const dune = (await m.get('/Friends/Title/movie/10', alice)).json;
  assert.deepEqual(dune.Liked.map((x: any) => x.Name), ['bob']);
  assert.deepEqual(dune.Watched.map((x: any) => x.Name).sort(), ['bob', 'chloe'], 'any time, not only these last days');
  const severance = (await m.get('/Friends/Title/tv/20', alice)).json;
  assert.deepEqual(severance.Liked, [], 'Chloé does not show her likes');
  assert.deepEqual(severance.Watched.map((x: any) => x.Name).sort(), ['bob', 'chloe'], 'an episode watched is the series watched');
  assert.equal((await m.get('/Friends/Title/book/10', alice)).status, 404);

  const watching = (await m.get('/Friends/Watching', alice)).json;
  assert.deepEqual(watching.map((w: any) => [w.MediaType, w.TmdbId, w.ItemId, w.Title, [...w.Friends].sort()]), [
    ['tv', 20, id(2), 'Severance', ['bob', 'chloe']],
    ['movie', 10, id(1), 'Dune', ['bob']],
  ], 'the latest first; Chloé\'s Dune 45 days ago is too old');
  // Bob is not Chloé's friend: nothing of each other.
  assert.deepEqual((await m.get('/Friends/Title/movie/10', chloe)).json.Watched, []);
  assert.deepEqual((await m.get('/Friends/Watching', kid)).json, []);
});

test('a title recommended to a friend: their bell leads to it; once a day per title; never to someone who is not a friend', async () => {
  const body = { MediaType: 'movie', TmdbId: 10, Title: 'Dune', ItemId: id(1) };
  assert.equal((await m.post(`/Friends/${chloe.id}/Recommend`, bob, body)).status, 404, 'not friends');
  assert.equal((await m.post(`/Friends/${bob.id}/Recommend`, alice, { MediaType: 'movie', TmdbId: 10 })).status, 400);
  assert.equal((await m.post(`/Friends/${bob.id}/Recommend`, alice, body)).status, 204);
  const rec = (await bell(bob)).find((n) => n.Event === 'Recommendation');
  assert.equal(rec?.Title, 'Dune');
  assert.ok(rec?.Message.includes('alice'));
  assert.equal(rec?.RefId, id(1), 'the title in the library');
  assert.equal((await m.post(`/Friends/${bob.id}/Recommend`, alice, body)).status, 409, 'once a day');
  // A title of the catalogue only: its TMDB id instead.
  assert.equal((await m.post(`/Friends/${bob.id}/Recommend`, alice, { MediaType: 'tv', TmdbId: 99, Title: 'Dark' })).status, 204);
  assert.equal((await bell(bob)).find((n) => n.Title === 'Dark')?.RefId, 'tv:99');
});

test('« Regarder ensemble »: a friend invited into a group, their bell opens the player in it; never someone who is not a friend', async () => {
  const body = { GroupId: id(0xabc), ItemId: id(1), Title: 'Dune' };
  assert.equal((await m.post(`/Friends/${chloe.id}/Invite`, bob, body)).status, 404, 'not friends');
  assert.equal((await m.post(`/Friends/${bob.id}/Invite`, alice, { GroupId: 'x', ItemId: id(1), Title: 'Dune' })).status, 400);
  assert.equal((await m.post(`/Friends/${bob.id}/Invite`, alice, body)).status, 204);
  const invite = (await bell(bob)).find((n) => n.Event === 'WatchTogether');
  assert.equal(invite?.RefId, `${id(0xabc)}:${id(1)}`);
  assert.ok(invite?.Message.includes('alice') && invite?.Message.includes('Dune'));
});

test('the reviews: a friend\'s name, the others anonymous; a friend removed is anonymous again', async () => {
  m.set({ CommentsEnabled: true });
  await m.post('/Comments', bob, { MediaType: 'movie', TmdbId: 10, Title: 'Dune', Text: 'Superbe', Rating: 9 });
  await m.post('/Comments', chloe, { MediaType: 'movie', TmdbId: 10, Title: 'Dune', Text: 'Long', Rating: 6 });
  const authors = async () => ((await m.get('/Comments/movie/10', alice)).json.Reviews as any[]).map((x) => [x.Text, x.UserName ?? null, x.Friend ?? false]).sort();
  // Alice is friends with Bob and Chloé.
  assert.deepEqual(await authors(), [['Long', 'chloe', true], ['Superbe', 'bob', true]]);
  assert.equal((await m.post(`/Friends/${chloe.id}/Remove`, alice, {})).status, 204);
  assert.equal((await m.post(`/Friends/${chloe.id}/Remove`, alice, {})).status, 404);
  assert.deepEqual(await authors(), [['Long', null, false], ['Superbe', 'bob', true]]);
  assert.deepEqual((await m.get('/Friends/Title/tv/20', alice)).json.Watched.map((x: any) => x.Name), ['bob'], 'no longer Chloé\'s');
});

await run(() => m.close());
