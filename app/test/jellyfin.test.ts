import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUrl, backdropImage, imageUrl, landscapeImage, libraryImage, posterImage, posterShape, shapeBox, shapeHeight, sizeStep } from '@/lib/jellyfin/urls';
import { createJellyfinClient, JellyfinError, NetworkError } from '@/lib/jellyfin/client';
import { episodesQuery, isVideoLibrary, itemTypesFor, latestQuery, libraryQuery, likedQuery, nextUpQuery, personsQuery, resumeQuery, searchQuery } from '@/lib/jellyfin/api';
import { itemHref, playerHref } from '@/lib/routes';
import type { BaseItem } from '@/lib/jellyfin/types';

test('buildUrl: lists joined with commas, empty values left out, one slash between', () => {
  assert.equal(
    buildUrl('https://jellyfin.example/', '/Items', { parentId: 'p', recursive: true, includeItemTypes: ['Movie', 'Series'], limit: 0, searchTerm: '', x: undefined, y: null, z: [] }),
    'https://jellyfin.example/Items?parentId=p&recursive=true&includeItemTypes=Movie%2CSeries&limit=0',
  );
  assert.equal(buildUrl('https://jellyfin.example', '/Users/Me'), 'https://jellyfin.example/Users/Me');
  assert.equal(buildUrl('', '/a', { q: 'été & co' }), '/a?q=%C3%A9t%C3%A9+%26+co');
});

test('imageUrl: tag for caching, size rounded up to a step', () => {
  assert.equal(sizeStep(100), 120);
  assert.equal(sizeStep(321), 400);
  assert.equal(sizeStep(9999), 2560);
  assert.equal(
    imageUrl('https://jellyfin.example', { itemId: 'i1', type: 'Primary', tag: 't1' }, { maxWidth: 300 }),
    'https://jellyfin.example/Items/i1/Images/Primary?tag=t1&maxWidth=320&quality=90',
  );
  assert.equal(
    imageUrl('https://jellyfin.example', { itemId: 'i1', type: 'Backdrop' }, { maxWidth: 1900, quality: 80 }),
    'https://jellyfin.example/Items/i1/Images/Backdrop?maxWidth=1920&quality=80',
  );
});

const movie: BaseItem = { Id: 'm', Type: 'Movie', ImageTags: { Primary: 'mp', Thumb: 'mt' }, BackdropImageTags: ['mb'] };
const episode: BaseItem = {
  Id: 'e', Type: 'Episode', SeriesId: 's', SeriesPrimaryImageTag: 'sp', ImageTags: { Primary: 'ep' },
  ParentThumbItemId: 's', ParentThumbImageTag: 'st', ParentBackdropItemId: 's', ParentBackdropImageTags: ['sb'],
};

test('posterImage: own Primary, else the series poster; an episode its series poster first', () => {
  assert.deepEqual(posterImage(movie), { itemId: 'm', type: 'Primary', tag: 'mp' });
  assert.deepEqual(posterImage({ Id: 'season', Type: 'Season', SeriesId: 's', SeriesPrimaryImageTag: 'sp' }), { itemId: 's', type: 'Primary', tag: 'sp' });
  assert.deepEqual(posterImage(episode), { itemId: 's', type: 'Primary', tag: 'sp' }, 'not the 16:9 still');
  assert.deepEqual(posterImage({ ...episode, SeriesPrimaryImageTag: undefined }), { itemId: 'e', type: 'Primary', tag: 'ep' });
  assert.equal(posterImage({ Id: 'x' }), null);
});

test('posterShape (29/10/2026): a card in its own picture\'s shape - a YouTube documentary wide, an audiobook square', () => {
  const shape = (ratio: number | undefined) => posterShape({ ...movie, PrimaryImageAspectRatio: ratio }, posterImage(movie));
  assert.equal(shape(1280 / 720), 'wide');
  assert.equal(shape(4 / 3), 'wide');
  assert.equal(shape(1), 'square');
  assert.equal(shape(0.9), 'square');
  assert.equal(shape(2 / 3), 'poster');
  assert.equal(shape(0.7), 'poster', 'a poster a little off 2:3 stays one');
  assert.equal(shape(undefined), 'poster', 'not measured');
  assert.equal(posterShape({ ...episode, PrimaryImageAspectRatio: 16 / 9 }, posterImage(episode)), 'poster', 'its series\' poster, not its own still');
  assert.equal(posterShape({ ...movie, PrimaryImageAspectRatio: 1 }, null), 'poster');
  assert.deepEqual([shapeHeight('poster', 200), shapeHeight('square', 200), shapeHeight('wide', 416)], [300, 200, 234]);
  assert.deepEqual(shapeBox('wide', 220), { width: 396, height: 223 });
  assert.deepEqual(shapeBox('square', 220), { width: 253, height: 253 });
  assert.deepEqual(shapeBox('poster', 220), { width: 220, height: 330 });
});

test('landscapeImage: a thumb or backdrop; an episode its still first', () => {
  assert.deepEqual(landscapeImage(movie), { itemId: 'm', type: 'Thumb', tag: 'mt' });
  assert.deepEqual(landscapeImage({ ...movie, ImageTags: {} }), { itemId: 'm', type: 'Backdrop', tag: 'mb' });
  assert.deepEqual(landscapeImage(episode), { itemId: 'e', type: 'Primary', tag: 'ep' });
  assert.deepEqual(landscapeImage({ ...episode, ImageTags: {} }), { itemId: 's', type: 'Thumb', tag: 'st' });
  assert.deepEqual(landscapeImage({ ...episode, ImageTags: {}, ParentThumbImageTag: undefined }), { itemId: 's', type: 'Backdrop', tag: 'sb' });
  assert.equal(landscapeImage({ Id: 'x', Type: 'Movie', ImageTags: { Primary: 'p' } }), null, 'a poster is not stretched into a wide card');
  assert.equal(landscapeImage({ Id: 'x', Type: 'Movie', ImageTags: { Primary: 'p' }, PrimaryImageAspectRatio: 2 / 3 }), null, 'nor a measured one');
  // A web documentary a brick put there: its thumbnail alone, wide itself.
  assert.deepEqual(landscapeImage({ Id: 'y', Type: 'Movie', ImageTags: { Primary: 'yt' }, PrimaryImageAspectRatio: 16 / 9 }), { itemId: 'y', type: 'Primary', tag: 'yt' });
});

test('backdropImage and libraryImage', () => {
  assert.deepEqual(backdropImage(movie), { itemId: 'm', type: 'Backdrop', tag: 'mb' });
  assert.deepEqual(backdropImage(episode), { itemId: 's', type: 'Backdrop', tag: 'sb' });
  assert.deepEqual(libraryImage({ Id: 'l', ImageTags: { Primary: 'lp' } }), { itemId: 'l', type: 'Primary', tag: 'lp' });
  assert.equal(libraryImage({ Id: 'l' }), null);
});

test('libraries: video ones only, and what their pages list', () => {
  assert.ok(isVideoLibrary({ Id: 'a', CollectionType: 'movies' }));
  assert.ok(isVideoLibrary({ Id: 'b', CollectionType: 'tvshows' }));
  assert.ok(isVideoLibrary({ Id: 'c' }), 'mixed library');
  assert.ok(!isVideoLibrary({ Id: 'd', CollectionType: 'music' }));
  assert.ok(!isVideoLibrary({ Id: 'e', CollectionType: 'playlists' }));
  assert.deepEqual(itemTypesFor('movies'), ['Movie']);
  assert.deepEqual(itemTypesFor('tvshows'), ['Series']);
  assert.deepEqual(itemTypesFor(undefined), ['Movie', 'Series', 'Video']);
});

test('libraryQuery: sorts in their natural direction, paging', () => {
  const q = libraryQuery({ libraryId: 'lib', collectionType: 'movies', sort: 'dateAdded', startIndex: 60, limit: 60 });
  assert.deepEqual(
    { parentId: q.parentId, recursive: q.recursive, types: q.includeItemTypes, sortBy: q.sortBy, sortOrder: q.sortOrder, startIndex: q.startIndex, limit: q.limit, total: q.enableTotalRecordCount },
    { parentId: 'lib', recursive: true, types: ['Movie'], sortBy: ['DateCreated', 'SortName'], sortOrder: ['Descending', 'Ascending'], startIndex: 60, limit: 60, total: true },
  );
  assert.deepEqual(libraryQuery({ libraryId: 'l', sort: 'title', startIndex: 0, limit: 1 }).sortOrder, ['Ascending']);
  assert.deepEqual(libraryQuery({ libraryId: 'l', sort: 'rating', startIndex: 0, limit: 1 }).sortBy, ['CommunityRating', 'SortName']);
  const year = libraryQuery({ libraryId: 'l', sort: 'year', startIndex: 0, limit: 1 });
  assert.equal((year.sortBy as string[]).length, (year.sortOrder as string[]).length, 'one direction per key');
});

test('home queries', () => {
  const now = Date.UTC(2026, 9, 1);
  const next = nextUpQuery(16, now);
  assert.equal(next.nextUpDateCutoff, '2025-10-01T00:00:00.000Z');
  assert.equal(next.enableResumable, false, 'half-seen episodes are in "Reprendre"');
  const one = nextUpQuery(1, now, 'series1');
  assert.equal(one.seriesId, 'series1');
  assert.equal(one.enableResumable, true);
  assert.equal(one.nextUpDateCutoff, undefined);
  assert.deepEqual(resumeQuery(12).mediaTypes, ['Video']);
  assert.equal(latestQuery('lib', 16).parentId, 'lib');
  assert.deepEqual(searchQuery('dune', 'Series', 24).includeItemTypes, ['Series']);
  assert.equal(searchQuery('dune', 'Series', 24).searchTerm, 'dune');
  assert.equal(episodesQuery('season1').seasonId, 'season1');
});

test('routes: item and player addresses', () => {
  assert.equal(itemHref('a b'), '/item/a%20b');
  assert.equal(playerHref('abc'), '/player/abc');
  assert.equal(playerHref('abc', 0), '/player/abc');
  assert.equal(playerHref('abc', 37_330_000_000), '/player/abc?startTicks=37330000000');
});

function fakeFetch(respond: (url: string) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return respond(String(input));
  }) as typeof fetch;
  return { fn, calls };
}

test('client: every call carries the Authorization header; JSON in, JSON out', async () => {
  const f = fakeFetch(() => Response.json({ Id: 'u1' }));
  const c = createJellyfinClient({ baseUrl: 'https://jellyfin.example', authorization: () => 'MediaBrowser Token="t"', fetchFn: f.fn });
  assert.deepEqual(await c.request('GET', '/Users/Me'), { Id: 'u1' });
  const { url, init } = f.calls[0]!;
  assert.equal(url, 'https://jellyfin.example/Users/Me');
  const headers = init.headers as Record<string, string>;
  assert.equal(headers.authorization, 'MediaBrowser Token="t"');
  assert.ok(!('x-emby-authorization' in headers), 'Jellyfin 12 refuses X-Emby-Authorization');
  assert.ok(!('content-type' in headers), 'no body, no content type');
});

test('client: 401 reports the dead session, other errors throw with their status, 204 is empty', async () => {
  let reported = 0;
  const make = (res: () => Response) => createJellyfinClient({ baseUrl: 'https://x', authorization: () => '', onUnauthorized: () => { reported++; }, fetchFn: fakeFetch(res).fn });
  await assert.rejects(make(() => new Response(null, { status: 401 })).request('GET', '/Items'), (e) => e instanceof JellyfinError && e.status === 401);
  assert.equal(reported, 1);
  await assert.rejects(make(() => new Response('', { status: 500 })).request('GET', '/Items'), (e) => e instanceof JellyfinError && e.status === 500);
  assert.equal(reported, 1, 'only a 401 ends the session');
  assert.equal(await make(() => new Response(null, { status: 204 })).request('POST', '/Sessions/Logout'), undefined);
  const offline = createJellyfinClient({ baseUrl: 'https://x', authorization: () => '', fetchFn: (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch });
  await assert.rejects(offline.request('GET', '/Items'), (e) => e instanceof NetworkError);
});

test('likedQuery: the heart (IsFavorite) of these kinds, every library, films apart from their collections; episodes in series order, the home at random', () => {
  const episodes = likedQuery(['Episode'], 60, 'series');
  assert.deepEqual(episodes.filters, ['IsFavorite']);
  assert.deepEqual(episodes.includeItemTypes, ['Episode']);
  assert.equal(episodes.recursive, true);
  assert.equal(episodes.collapseBoxSetItems, false);
  assert.deepEqual(episodes.sortBy, ['SeriesSortName', 'ParentIndexNumber', 'IndexNumber']);
  assert.equal(episodes.enableUserData, true);
  assert.deepEqual(likedQuery(['Movie', 'Series'], 16, 'random').sortBy, ['Random']);
  assert.equal(likedQuery(['Movie', 'Series'], 16, 'random').limit, 16);
});

test('personsQuery: the words, a few, with a photo each', () => {
  assert.deepEqual(personsQuery('varda', 8), { searchTerm: 'varda', limit: 8, enableImageTypes: ['Primary'], imageTypeLimit: 1, enableUserData: false });
});
