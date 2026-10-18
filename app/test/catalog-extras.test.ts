// What JellyCrowd 1.5.0.0's catalogue shows beyond the basics, and the owner's choices of
// 01/10/2026 (docs/inventaire-jellycrowd/A-catalogue-demandes.md, ROADMAP.md): no JellyCrowd
// row for a child account (home, Découvrir, navigation), JellyCrowd's stand-in platforms
// (A-23), Découvrir's last rows (A-25, A-26), ratings on cards and in a title's header
// (A-57, A-62), a title's facts (A-61), who asked for a title (A-71), what a growing grid
// says (A-135), and the "À voir" list shared by every card (A-58).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import { homeSections, sectionAvailable, sectionListed } from '@/lib/homeLayout';
import {
  formatRating, fullReleaseDate, gridAnnouncement, membersRating, requesterCount, requestScopeTag, runtimeParts, sciFiGenre, sciFiQuery, genreQuery, DOCUMENTARY_GENRE, STAND_UP_GENRE,
  topRatedQuery, mediaRequestsApi, discoverRowsApi, type MediaAdminRequestDto,
} from '@/lib/jellycrowd/catalogExtras';
import { createJellyCrowdClient } from '@/lib/jellycrowd/client';
import type { ContentLocale } from '@/lib/jellycrowd/locale';
import { FALLBACK_PLATFORMS, platformRows, platformsOrFallback } from '@/lib/jellycrowd/providers';
import type { WatchlistEntry, WatchlistItemDto } from '@/lib/jellycrowd/watchlist';
import { createWatchlistStore } from '@/lib/jellycrowd/watchlistStore';
import { mainEntries, type NavRights } from '@/lib/nav';
import { catalogSearchHref } from '@/lib/search/address';

setLang('fr');

const FR: ContentLocale = { language: 'fr-FR', region: 'FR' };

// ---- child accounts (decided on 01/10/2026)

test('a child account gets no JellyCrowd row on the home, not even one turned on before, nor in the editor', () => {
  const sections = homeSections([]);
  const rows = sections.filter((s) => s.kind === 'jellycrowd');
  assert.deepEqual(rows.map((s) => s.id), ['watchlist', 'trending', 'popular', 'forYou', 'myRequests', 'releases']);
  const child = { kind: 'visible', isChild: true };
  const member = { kind: 'visible', isChild: false };
  for (const row of rows) {
    assert.equal(sectionAvailable(row, child), false, `${row.id} is not drawn for a child`);
    assert.equal(sectionListed(row, child), false, `${row.id} is not offered to a child`);
    assert.equal(sectionAvailable(row, member), true);
    assert.equal(sectionListed(row, member), true);
  }
  // The rest of the home is the child's as anyone's, but « Tes amis regardent » (a child has no friends, 20/10/2026).
  for (const s of sections.filter((x) => x.kind !== 'jellycrowd' && x.kind !== 'friends')) {
    assert.equal(sectionAvailable(s, child), true);
    assert.equal(sectionListed(s, child), true);
  }
});

test('a child account has no Découvrir in the navigation; everything else stays', () => {
  const member: NavRights = { catalog: true, visible: true, admin: false, guide: false };
  assert.deepEqual(mainEntries(member).map((e) => e.id), ['home', 'search', 'discover']);
  assert.deepEqual(mainEntries({ ...member, child: true }).map((e) => e.id), ['home', 'search']);
  assert.deepEqual(mainEntries({ ...member, child: false }).map((e) => e.id), ['home', 'search', 'discover']);
});

// ---- platforms (A-23)

test('no platform from the server: JellyCrowd\'s five, names only, the first four with a row', () => {
  for (const none of [[], null, undefined]) {
    const list = platformsOrFallback(none);
    assert.deepEqual(list.map((p) => [p.Id, p.Name]), [[8, 'Netflix'], [119, 'Prime Video'], [337, 'Disney+'], [350, 'Apple TV+'], [1899, 'Max']]);
    assert.ok(list.every((p) => p.LogoPath === undefined), 'no logo');
  }
  assert.deepEqual(platformRows(platformsOrFallback([])).map((p) => p.Name), ['Netflix', 'Prime Video', 'Disney+', 'Apple TV+']);
  // The server's own list wins, as it comes.
  const served = [{ Id: 381, Name: 'Canal+', LogoPath: '/c.jpg', DisplayPriority: 0 }];
  assert.deepEqual(platformsOrFallback(served), served);
  // A copy: the stand-in list itself is never handed out.
  assert.notEqual(platformsOrFallback([]), FALLBACK_PLATFORMS);
});

// ---- Découvrir's last rows (A-25, A-26)

test('"Les mieux notés" and "Sci-Fi & Fantastique": the queries JellyCrowd sends, and where "Voir plus" leads', () => {
  assert.deepEqual(topRatedQuery('movie', FR), { mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'rating', page: 1 });
  assert.deepEqual(sciFiQuery('movie', FR), { mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: 1, genres: '878' });
  assert.deepEqual(sciFiQuery('tv', FR), { mediaType: 'tv', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: 1, genres: '878' });
  // « Documentaires » and « Spectacles » (27/10/2026): TMDB's genre, and ViewLok's own (its server asks TMDB's stand-up keywords).
  assert.deepEqual(genreQuery('movie', FR, DOCUMENTARY_GENRE), { mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: 1, genres: '99' });
  assert.deepEqual(genreQuery('movie', FR, STAND_UP_GENRE), { mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: 1, genres: '9716' });
  assert.equal(sciFiGenre('movie'), 878);
  assert.equal(sciFiGenre('tv'), 878, 'science fiction alone: the server tells it from fantasy');
  assert.equal(catalogSearchHref({ sort: 'rating' }), '/search?mode=catalog&sort=rating');
  assert.equal(catalogSearchHref({ genre: 878 }), '/search?mode=catalog&genre=878');
  assert.equal(catalogSearchHref({ genre: 10765, type: 'tv' }), '/search?mode=catalog&type=tv&genre=10765');
  // The default sort is no filter: left out of the address.
  assert.equal(catalogSearchHref({ sort: 'popularity' }), '/search?mode=catalog');
});

test('the rows and the admin block call JellyCrowd\'s paths', async () => {
  const urls: string[] = [];
  const c = createJellyCrowdClient({
    baseUrl: 'https://tv.example', authorization: () => 'MediaBrowser Token="t"', onUnauthorized: () => {},
    fetchFn: (async (url: string) => { urls.push(String(url)); return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }); }) as typeof fetch,
  });
  await discoverRowsApi.topRated(c, 'tv', FR);
  await discoverRowsApi.sciFi(c, 'movie', FR);
  await mediaRequestsApi.list(c, 'tv', 95396);
  assert.deepEqual(urls.map((u) => new URL(u).pathname + new URL(u).search), [
    '/JellyCrowd/Catalog/Discover?mediaType=tv&language=fr-FR&region=FR&sortBy=rating&page=1',
    '/JellyCrowd/Catalog/Discover?mediaType=movie&language=fr-FR&region=FR&sortBy=popularity&page=1&genres=878',
    '/JellyCrowd/Requests/Media/tv/95396',
  ]);
});

// ---- ratings and facts (A-57, A-61, A-62)

test('ratings: one decimal as the reader writes it, nothing without one; the members\' only once someone rated', () => {
  assert.equal(formatRating(7.86), '7,9');
  assert.equal(formatRating(8), '8,0');
  assert.equal(formatRating(0), null);
  assert.equal(formatRating(undefined), null);
  assert.equal(formatRating(Number.NaN), null);
  setLang('en');
  try {
    assert.equal(formatRating(7.86), '7.9');
  } finally {
    setLang('fr');
  }
  assert.deepEqual(membersRating({ Average: 7.5, Count: 3 }), { average: '7,5', count: 3 });
  assert.equal(membersRating({ Average: 0, Count: 0 }), null);
  assert.equal(membersRating(null), null);
});

test('facts: a full release date only when TMDB gives the day; runtimes in hours and minutes', () => {
  assert.equal(fullReleaseDate('2021-09-15'), '2021-09-15');
  assert.equal(fullReleaseDate('2021'), null);
  assert.equal(fullReleaseDate(''), null);
  assert.equal(fullReleaseDate(undefined), null);
  assert.deepEqual(runtimeParts(155), { h: 2, m: 35 });
  assert.deepEqual(runtimeParts(45), { h: 0, m: 45 });
  assert.deepEqual(runtimeParts(120), { h: 2, m: 0 });
  assert.equal(runtimeParts(0), null);
  assert.equal(runtimeParts(undefined), null);
});

// ---- who asked for a title (A-71)

test('requests of a title: distinct members counted, each request\'s season and episode', () => {
  const r = (UserName: string, Season?: number, Episode?: number): MediaAdminRequestDto => ({ UserName, Status: 'Pending', RequestedAt: '2026-09-30T18:12:00.0000000Z', Season, Episode });
  assert.equal(requesterCount([r('Bob', 1), r('Bob', 2), r('Chloé'), r('')]), 2);
  assert.equal(requesterCount([]), 0);
  assert.equal(requestScopeTag(r('Bob')), '');
  assert.equal(requestScopeTag(r('Bob', 2)), 'S2');
  assert.equal(requestScopeTag(r('Bob', 2, 5)), 'S2E5');
  assert.equal(requestScopeTag({ Season: 0, Episode: null }), 'S0');
});

// ---- grids (A-135)

test('a grid that grows says how many titles came; not its first page, nor when it starts over', () => {
  assert.equal(gridAnnouncement(0, 20), null);
  assert.deepEqual(gridAnnouncement(20, 40), { added: 20, total: 40 });
  assert.equal(gridAnnouncement(40, 40), null);
  assert.equal(gridAnnouncement(40, 20), null);
});

// ---- "À voir", shared by every card (A-58)

function fakeServer() {
  const lists: { resolve(v: WatchlistEntry[]): void; reject(e: unknown): void }[] = [];
  const posts: { op: 'add' | 'remove'; body: WatchlistItemDto }[] = [];
  let refuse = false;
  return {
    lists,
    posts,
    refuseNext() { refuse = true; },
    api: {
      list: () => new Promise<WatchlistEntry[]>((resolve, reject) => { lists.push({ resolve, reject }); }),
      add: async (body: WatchlistItemDto) => {
        posts.push({ op: 'add', body });
        if (refuse) { refuse = false; throw new Error('500'); }
        return { Id: 'e1', UserId: 'u', TmdbId: body.TmdbId, MediaType: body.MediaType, Title: body.Title, AddedAt: '2026-10-01T10:00:00Z' };
      },
      remove: async (body: WatchlistItemDto) => {
        posts.push({ op: 'remove', body });
        if (refuse) { refuse = false; throw new Error('500'); }
      },
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const entry = (TmdbId: number, MediaType = 'movie'): WatchlistEntry => ({ Id: `w${TmdbId}`, UserId: 'u', TmdbId, MediaType, Title: `T${TmdbId}`, AddedAt: '2026-09-01T10:00:00Z' });

test('the "À voir" list: one ask for every card, a change shown once the server took it, a refusal remembered', async () => {
  const server = fakeServer();
  const store = createWatchlistStore(server.api, () => 1000);
  // Many cards mount: one ask.
  assert.equal(store.ensure('tok'), true);
  assert.equal(store.ensure('tok'), false);
  assert.equal(server.lists.length, 1);
  assert.equal(await store.toggle('tok', { TmdbId: 1, MediaType: 'movie', Title: 'T1' }), false, 'nothing to change before the list is known');
  server.lists[0]!.resolve([entry(603)]);
  await tick();
  assert.deepEqual(store.read().entries?.map((e) => e.TmdbId), [603]);

  // Added: first in the list, as the server answers it.
  const adding = store.toggle('tok', { TmdbId: 27205, MediaType: 'movie', Title: 'Inception', PosterPath: '/p.jpg', ReleaseDate: '2010-07-15' });
  assert.ok(store.read().busy.has('movie:27205'), 'busy while it goes');
  assert.equal(await adding, true);
  assert.deepEqual(store.read().entries?.map((e) => e.TmdbId), [27205, 603]);
  assert.equal(store.read().busy.size, 0);
  assert.deepEqual(server.posts[0], { op: 'add', body: { TmdbId: 27205, MediaType: 'movie', Title: 'Inception', PosterPath: '/p.jpg', ReleaseDate: '2010-07-15' } });

  // Taken out.
  assert.equal(await store.toggle('tok', { TmdbId: 603, MediaType: 'movie', Title: 'T603' }), true);
  assert.deepEqual(store.read().entries?.map((e) => e.TmdbId), [27205]);
  assert.equal(server.posts[1]!.op, 'remove');

  // Refused: the list as it was, the title remembered until its next change.
  server.refuseNext();
  assert.equal(await store.toggle('tok', { TmdbId: 27205, MediaType: 'movie', Title: 'Inception' }), false);
  assert.deepEqual(store.read().entries?.map((e) => e.TmdbId), [27205]);
  assert.equal(store.read().failed, 'movie:27205');
  assert.equal(await store.toggle('tok', { TmdbId: 27205, MediaType: 'movie', Title: 'Inception' }), true);
  assert.equal(store.read().failed, null);
  assert.deepEqual(store.read().entries, []);
});

test('the same store for the likes (lib/likes.ts): their own entries; an answer that cannot be read makes one of them', async () => {
  type Like = { TmdbId: number; MediaType: string; Title: string; ItemId?: string | null };
  const lists: ((v: Like[]) => void)[] = [];
  const store = createWatchlistStore<Like>({
    list: () => new Promise<Like[]>((resolve) => { lists.push(resolve); }),
    add: async (body) => (body.TmdbId === 603 ? { TmdbId: 603, MediaType: 'movie', Title: 'The Matrix', ItemId: 'm603' } : undefined),
    remove: async () => undefined,
  }, () => 1000, (body) => ({ TmdbId: body.TmdbId, MediaType: body.MediaType, Title: body.Title }));
  store.ensure('tok');
  lists[0]!([{ TmdbId: 1396, MediaType: 'tv', Title: 'Breaking Bad', ItemId: 's1396' }]);
  await tick();
  assert.equal(await store.toggle('tok', { TmdbId: 603, MediaType: 'movie', Title: 'The Matrix' }), true);
  assert.equal(await store.toggle('tok', { TmdbId: 27205, MediaType: 'movie', Title: 'Inception' }), true);
  assert.deepEqual(store.read().entries, [
    { TmdbId: 27205, MediaType: 'movie', Title: 'Inception' },
    { TmdbId: 603, MediaType: 'movie', Title: 'The Matrix', ItemId: 'm603' },
    { TmdbId: 1396, MediaType: 'tv', Title: 'Breaking Bad', ItemId: 's1396' },
  ]);
});

test('the "À voir" list: asked again when older than a page wants, kept on a failed refresh, dropped for another session', async () => {
  const server = fakeServer();
  let now = 1000;
  const store = createWatchlistStore(server.api, () => now);
  store.ensure('tok');
  server.lists[0]!.resolve([entry(1)]);
  await tick();
  now += 5000;
  assert.equal(store.ensure('tok'), false, 'cards are content with the session\'s answer');
  assert.equal(store.ensure('tok', 0), true, 'a page that lists it asks again');
  server.lists[1]!.reject(new Error('down'));
  await tick();
  assert.deepEqual(store.read().entries?.map((e) => e.TmdbId), [1], 'a failed refresh keeps the list');
  // Another session: nothing of the previous one.
  assert.equal(store.ensure('other'), true);
  assert.equal(store.read().entries, undefined);
  server.lists[2]!.reject(new Error('down'));
  await tick();
  assert.equal(store.read().entries, null, 'a first ask that fails: no list');
});
