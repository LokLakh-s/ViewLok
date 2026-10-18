import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brand } from '@/brand';
import {
  DISPLAY_PREFS_CLIENT, DISPLAY_PREFS_ID, LAYOUT_PREF_KEY, LOCAL_KEY, createHomeLayoutStore, defaultLayout, displayPreferencesBackend, homeSections,
  layoutDisplayPreferences, layoutFromDisplayPreferences, moveSection, normalize, parseLayout, placeSection, sameLayout, sectionAvailable, sectionListed,
  serializeLayout, setSectionShown, shownSections, type HomeLayout, type HomeLayoutBackend, type LibraryRef,
} from '@/lib/homeLayout';
import { createJellyfinClient } from '@/lib/jellyfin/client';
import type { DisplayPreferencesDto } from '@/lib/jellyfin/displayPreferences';
import { inProgress, releasesByDate, requestsInProgress, thisWeek } from '@/lib/jellycrowd/homeRows';
import type { CatalogItem, RequestRecord } from '@/lib/jellycrowd/types';
import { memoryStore } from '@/lib/storage';

const FILMS: LibraryRef = { id: 'lib-films', name: 'Films', excluded: false };
const SERIES: LibraryRef = { id: 'lib-series', name: 'Séries', excluded: false };
const DOCS: LibraryRef = { id: 'lib-docs', name: 'Documentaires', excluded: false };
const JC = ['watchlist', 'trending', 'popular', 'forYou', 'myRequests', 'releases'];
/** Hidden until turned on: "J'aime", then the JellyCrowd rows. */
const OFF = ['liked', ...JC];

// ---- the registry

test('homeSections: today’s home in its order, one "latest" per library, « Tes amis regardent », then "J\'aime" and the JellyCrowd rows, hidden', () => {
  const sections = homeSections([FILMS, SERIES]);
  assert.deepEqual(sections.map((s) => s.id), ['resume', 'nextUp', 'latest:lib-films', 'latest:lib-series', 'libraries', 'friends', ...OFF]);
  assert.deepEqual(sections.filter((s) => !s.defaultShown).map((s) => s.id), OFF);
  const films = sections[2]!;
  assert.equal(films.kind, 'latest');
  assert.deepEqual(films.kind === 'latest' && films.library, { id: 'lib-films', name: 'Films' });
  assert.deepEqual(defaultLayout(sections), { order: sections.map((s) => s.id), hidden: OFF });
});

test('homeSections: a library left out of "latest" in Jellyfin starts hidden', () => {
  const sections = homeSections([FILMS, { ...DOCS, excluded: true }]);
  assert.deepEqual(defaultLayout(sections).hidden, ['latest:lib-docs', ...OFF]);
});

test('shownSections: the default home is today’s', () => {
  const sections = homeSections([FILMS, SERIES]);
  assert.deepEqual(shownSections(normalize(null, sections), sections).map((s) => s.id), ['resume', 'nextUp', 'latest:lib-films', 'latest:lib-series', 'libraries', 'friends']);
});

test('shownSections: the member’s order, without the hidden ones', () => {
  const sections = homeSections([FILMS, SERIES]);
  const layout: HomeLayout = { order: ['trending', 'latest:lib-series', 'resume', 'nextUp', 'latest:lib-films', 'libraries', 'watchlist', 'popular', 'forYou', 'myRequests', 'releases'],
    hidden: ['nextUp', 'libraries', 'watchlist', 'popular', 'forYou', 'myRequests', 'releases'] };
  // « Tes amis regardent » (20/10/2026), unknown to this layout: after « Bibliothèques », shown.
  assert.deepEqual(shownSections(normalize(layout, sections), sections).map((s) => s.id), ['trending', 'latest:lib-series', 'resume', 'latest:lib-films', 'friends']);
});

// ---- normalize

test('normalize: nothing saved is the default', () => {
  const sections = homeSections([FILMS]);
  assert.deepEqual(normalize(null, sections), defaultLayout(sections));
  assert.deepEqual(normalize(undefined, sections), defaultLayout(sections));
  assert.deepEqual(normalize({}, sections), defaultLayout(sections));
});

test('normalize: a new library’s row comes right after the section before it in the default order, shown', () => {
  // Saved with Films and Séries, reordered; Documentaires is new, after Séries in the views.
  const saved: HomeLayout = { order: ['latest:lib-series', 'resume', 'nextUp', 'latest:lib-films', 'libraries', ...JC], hidden: ['resume', ...JC] };
  const n = normalize(saved, homeSections([FILMS, SERIES, DOCS]));
  // "J'aime", unknown to this older layout, comes after "Bibliothèques", hidden.
  assert.deepEqual(n.order, ['latest:lib-series', 'latest:lib-docs', 'resume', 'nextUp', 'latest:lib-films', 'libraries', 'friends', ...OFF]);
  assert.deepEqual(n.hidden, ['resume', ...OFF]);
  // A new first library: before the section that followed it (after "À suivre").
  const first = normalize(saved, homeSections([DOCS, FILMS, SERIES]));
  assert.deepEqual(first.order.slice(0, 5), ['latest:lib-series', 'resume', 'nextUp', 'latest:lib-docs', 'latest:lib-films']);
});

test('normalize: a new library left out of "latest" in Jellyfin comes hidden; a known one keeps its state', () => {
  const saved = normalize(null, homeSections([FILMS]));
  const n = normalize(saved, homeSections([{ ...FILMS, excluded: true }, { ...DOCS, excluded: true }]));
  assert.ok(n.hidden.includes('latest:lib-docs'));
  assert.ok(!n.hidden.includes('latest:lib-films'), 'saved shown: stays shown');
});

test('normalize: a library gone is dropped; unknown, repeated ids too', () => {
  const saved: HomeLayout = { order: ['resume', 'resume', 'latest:lib-old', 'nextUp', 'latest:lib-films', 'libraries', 'bogus', ...JC], hidden: ['latest:lib-old', 'bogus', 'nextUp', ...JC] };
  const n = normalize(saved, homeSections([FILMS]));
  assert.deepEqual(n.order, ['resume', 'nextUp', 'latest:lib-films', 'libraries', 'friends', ...OFF]);
  assert.deepEqual(n.hidden, ['nextUp', ...OFF]);
});

test('normalize: a JellyCrowd row unknown to an older saved layout comes hidden, at its place', () => {
  const saved: HomeLayout = { order: ['libraries', 'resume', 'nextUp', 'latest:lib-films', 'watchlist', 'trending'], hidden: [] };
  const n = normalize(saved, homeSections([FILMS]));
  assert.deepEqual(n.order, ['libraries', 'friends', 'liked', 'resume', 'nextUp', 'latest:lib-films', 'watchlist', 'trending', 'popular', 'forYou', 'myRequests', 'releases']);
  assert.deepEqual(n.hidden, ['liked', 'popular', 'forYou', 'myRequests', 'releases'], 'the two saved shown stay shown');
});

test('normalize is stable: a normalized layout comes back the same', () => {
  const sections = homeSections([FILMS, SERIES, DOCS]);
  const once = normalize({ order: ['releases', 'resume'], hidden: ['resume'] }, sections);
  assert.deepEqual(normalize(once, sections), once);
});

// ---- editing

test('placeSection: dragged to any place among those shown; the others keep their slots (26/10/2026)', () => {
  const layout = normalize(null, homeSections([FILMS]));
  const among = ['resume', 'nextUp', 'latest:lib-films', 'libraries'];
  assert.deepEqual(placeSection(layout, 'libraries', 0, among).order.slice(0, 5), ['libraries', 'resume', 'nextUp', 'latest:lib-films', 'friends']);
  assert.deepEqual(placeSection(layout, 'resume', 3, among).order.slice(0, 5), ['nextUp', 'latest:lib-films', 'libraries', 'resume', 'friends']);
  assert.deepEqual(placeSection(layout, 'resume', 99, among).order.slice(0, 4), ['nextUp', 'latest:lib-films', 'libraries', 'resume']);
  assert.deepEqual(placeSection(layout, 'nope', 1, among), layout);
});

test('moveSection: one place up or down, among the entries listed; unchanged at the ends', () => {
  const layout = normalize(null, homeSections([FILMS]));
  assert.deepEqual(moveSection(layout, 'nextUp', -1).order.slice(0, 2), ['nextUp', 'resume']);
  assert.deepEqual(moveSection(layout, 'resume', -1), layout);
  assert.deepEqual(moveSection(layout, 'releases', 1), layout);
  assert.deepEqual(moveSection(layout, 'nope', 1), layout);
  // The JellyCrowd rows not listed (catalogue hidden): "libraries" is last, and keeps them after it.
  const among = ['resume', 'nextUp', 'latest:lib-films', 'libraries'];
  assert.deepEqual(moveSection(layout, 'libraries', 1, among), layout);
  const up = moveSection(layout, 'libraries', -1, among);
  assert.deepEqual(up.order, ['resume', 'nextUp', 'libraries', 'latest:lib-films', 'friends', ...OFF]);
  // Unlisted rows in between are stepped over, and keep their places.
  const mixed: HomeLayout = { order: ['resume', 'trending', 'nextUp'], hidden: [] };
  assert.deepEqual(moveSection(mixed, 'nextUp', -1, ['resume', 'nextUp']).order, ['nextUp', 'trending', 'resume']);
});

test('setSectionShown: shows or hides one section; hidden kept in the order', () => {
  const layout = normalize(null, homeSections([FILMS]));
  const on = setSectionShown(layout, 'trending', true);
  assert.ok(!on.hidden.includes('trending'));
  const off = setSectionShown(on, 'resume', false);
  assert.deepEqual(off.hidden, ['resume', 'liked', 'watchlist', 'popular', 'forYou', 'myRequests', 'releases']);
  assert.ok(sameLayout(setSectionShown(off, 'resume', true), on));
  assert.ok(!sameLayout(off, on));
});

test('sectionAvailable / sectionListed: the JellyCrowd rows follow the catalogue’s access', () => {
  const [resume] = homeSections([]);
  const trending = homeSections([]).find((s) => s.id === 'trending')!;
  for (const kind of ['loading', 'visible', 'hidden', 'unavailable']) assert.equal(sectionAvailable(resume!, { kind }), true);
  assert.equal(sectionAvailable(trending, { kind: 'visible' }), true);
  assert.equal(sectionAvailable(trending, { kind: 'hidden' }), false);
  assert.equal(sectionAvailable(trending, { kind: 'unavailable' }), false);
  assert.equal(sectionAvailable(trending, { kind: 'loading' }), false);
  assert.equal(sectionListed(trending, { kind: 'visible' }), true);
  assert.equal(sectionListed(trending, { kind: 'unavailable' }), true, 'listed, with a note');
  assert.equal(sectionListed(trending, { kind: 'hidden' }), false, 'no entry anywhere when hidden from the member');
  assert.equal(sectionListed(trending, { kind: 'loading' }), false);
});

// ---- stored form, and Jellyfin's display preferences

test('serializeLayout / parseLayout: a versioned JSON; anything else is no layout', () => {
  const layout: HomeLayout = { order: ['nextUp', 'resume'], hidden: ['resume'] };
  const text = serializeLayout(layout);
  assert.equal(text, '{"v":1,"order":["nextUp","resume"],"hidden":["resume"]}');
  assert.deepEqual(parseLayout(text), layout);
  assert.deepEqual(parseLayout(JSON.parse(text)), layout);
  for (const bad of [null, undefined, '', '{', 'null', '[]', '{"order":[],"hidden":[]}', '{"v":2,"order":[],"hidden":[]}',
    '{"v":1,"order":[1],"hidden":[]}', '{"v":1,"order":["a"]}', 42]) {
    assert.equal(parseLayout(bad), null, String(bad));
  }
});

/** A GET answer as DisplayPreferencesController.GetDisplayPreferences builds it (built-in keys first, ours after). */
function getAnswer(custom: Record<string, string | null>): DisplayPreferencesDto {
  return {
    Id: '5e2b0d1c-4d4b-4cd2-a5e0-2bf6a1c1f9a4', SortBy: 'SortName', RememberIndexing: false, PrimaryImageHeight: 250, PrimaryImageWidth: 250,
    CustomPrefs: { chromecastVersion: 'stable', skipForwardLength: '30000', skipBackLength: '10000', enableNextVideoInfoOverlay: 'False', tvhome: '', dashboardTheme: '', ...custom },
    ScrollDirection: 'Horizontal', ShowBackdrop: true, RememberSorting: false, SortOrder: 'Ascending', ShowSidebar: false, Client: brand.name,
  };
}

test('layoutFromDisplayPreferences: our key, among the built-in ones; none, or unreadable, is no layout', () => {
  const layout: HomeLayout = { order: ['libraries', 'resume'], hidden: [] };
  assert.deepEqual(layoutFromDisplayPreferences(getAnswer({ homeLayout: serializeLayout(layout) })), layout);
  assert.equal(layoutFromDisplayPreferences(getAnswer({})), null);
  assert.equal(layoutFromDisplayPreferences(getAnswer({ homeLayout: null })), null);
  assert.equal(layoutFromDisplayPreferences(getAnswer({ homeLayout: 'garbage' })), null);
  assert.equal(layoutFromDisplayPreferences(null), null);
});

test('layoutDisplayPreferences: the DTO’s defaults, one custom key holding the JSON (a string)', () => {
  const layout: HomeLayout = { order: ['resume'], hidden: [] };
  const body = layoutDisplayPreferences(layout);
  assert.deepEqual(body, {
    Client: brand.name, SortBy: 'SortName', RememberIndexing: false, PrimaryImageHeight: 250, PrimaryImageWidth: 250,
    CustomPrefs: { homeLayout: '{"v":1,"order":["resume"],"hidden":[]}' },
    ScrollDirection: 'Horizontal', ShowBackdrop: true, RememberSorting: false, SortOrder: 'Ascending', ShowSidebar: false,
  });
  // Keys the server would take as its own (DisplayPreferencesController.UpdateDisplayPreferences).
  assert.ok(!/^homesection/i.test(LAYOUT_PREF_KEY) && !/^landing-/i.test(LAYOUT_PREF_KEY));
  assert.ok(!['chromecastVersion', 'skipForwardLength', 'skipBackLength', 'enableNextVideoInfoOverlay', 'dashboardTheme', 'tvhome'].includes(LAYOUT_PREF_KEY));
  assert.ok(DISPLAY_PREFS_CLIENT.length <= 32, 'Client: MaxLength(32)');
  assert.notEqual(DISPLAY_PREFS_ID, 'usersettings', 'never jellyfin-web’s');
});

function fakeJellyfin(respond: (method: string, url: URL) => Response) {
  const calls: { method: string; url: URL; headers: Headers; body: string | null }[] = [];
  const client = createJellyfinClient({
    baseUrl: 'https://jellyfin.example',
    authorization: () => 'MediaBrowser Client="ViewLok", Token="tok"',
    fetchFn: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      calls.push({ method, url, headers: new Headers(init?.headers), body: (init?.body as string | undefined) ?? null });
      return respond(method, url);
    }) as typeof fetch,
  });
  return { client, calls };
}

test('displayPreferencesBackend: GET and POST /DisplayPreferences/lokview-home?userId=&client=<the app\'s name>', async () => {
  const saved: HomeLayout = { order: ['nextUp', 'resume'], hidden: ['resume'] };
  const { client, calls } = fakeJellyfin((method) => (method === 'GET'
    ? Response.json(getAnswer({ homeLayout: serializeLayout(saved) }))
    : new Response(null, { status: 204 })));
  const backend = displayPreferencesBackend(client);

  assert.deepEqual(await backend.load('user-alice'), saved);
  const get = calls[0]!;
  assert.equal(get.method, 'GET');
  assert.equal(`${get.url.origin}${get.url.pathname}`, 'https://jellyfin.example/DisplayPreferences/lokview-home');
  assert.deepEqual([...get.url.searchParams], [['userId', 'user-alice'], ['client', brand.name]]);
  assert.match(get.headers.get('authorization') ?? '', /Token="tok"/);
  assert.equal(get.body, null);

  await backend.save('user-alice', saved);
  const post = calls[1]!;
  assert.equal(post.method, 'POST');
  assert.equal(post.url.pathname, '/DisplayPreferences/lokview-home');
  assert.deepEqual([...post.url.searchParams], [['userId', 'user-alice'], ['client', brand.name]]);
  assert.equal(post.headers.get('content-type'), 'application/json');
  const body = JSON.parse(post.body!) as DisplayPreferencesDto;
  assert.deepEqual(body, layoutDisplayPreferences(saved));
  assert.equal(typeof body.CustomPrefs.homeLayout, 'string');
  assert.deepEqual(parseLayout(body.CustomPrefs.homeLayout), saved);
});

test('displayPreferencesBackend: no layout yet on the account is null; a refusal throws', async () => {
  const { client } = fakeJellyfin(() => Response.json(getAnswer({})));
  assert.equal(await displayPreferencesBackend(client).load('u'), null);
  const failing = fakeJellyfin(() => new Response('', { status: 500 }));
  await assert.rejects(displayPreferencesBackend(failing.client).save('u', { order: [], hidden: [] }), /500/);
});

// ---- the store

/** A backend whose answers the test releases one by one. */
function manualBackend() {
  const loads: { userId: string; resolve(v: HomeLayout | null): void; reject(e: unknown): void }[] = [];
  const saves: { userId: string; layout: HomeLayout; resolve(): void; reject(e: unknown): void }[] = [];
  const backend: HomeLayoutBackend = {
    load: (userId) => new Promise((resolve, reject) => { loads.push({ userId, resolve, reject }); }),
    save: (userId, layout) => new Promise<void>((resolve, reject) => { saves.push({ userId, layout, resolve, reject }); }),
  };
  return { backend, loads, saves };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const A: HomeLayout = { order: ['nextUp', 'resume'], hidden: [] };
const B: HomeLayout = { order: ['resume', 'nextUp'], hidden: ['nextUp'] };
const C: HomeLayout = { order: ['libraries', 'resume'], hidden: [] };
const local = (userId: string, layout: HomeLayout) => JSON.stringify({ userId, layout: JSON.parse(serializeLayout(layout)) });

test('store: this device’s copy paints at once, then the account’s replaces it (and the copy)', async () => {
  const { backend, loads } = manualBackend();
  const storage = memoryStore({ [LOCAL_KEY]: local('alice', A) });
  const store = createHomeLayoutStore(backend, storage);
  let changes = 0;
  store.subscribe(() => { changes++; });
  store.activate('alice');
  assert.deepEqual(store.get(), { userId: 'alice', saved: A, ready: true, saveFailed: false });
  assert.equal(loads.length, 1);
  loads[0]!.resolve(B);
  await tick();
  assert.deepEqual(store.get().saved, B);
  assert.equal(JSON.parse(storage.get(LOCAL_KEY)!).layout.order.join(), 'resume,nextUp');
  assert.ok(changes >= 2);
  // Asked once per page.
  store.activate('alice');
  assert.equal(loads.length, 1);
});

test('store: a fresh browser waits for the account; nothing there is the default', async () => {
  const { backend, loads } = manualBackend();
  const store = createHomeLayoutStore(backend, memoryStore());
  store.activate('alice');
  assert.deepEqual(store.get(), { userId: 'alice', saved: null, ready: false, saveFailed: false });
  loads[0]!.resolve(null);
  await tick();
  assert.deepEqual(store.get(), { userId: 'alice', saved: null, ready: true, saveFailed: false });
});

test('store: the account failing keeps the copy (or the default), and is asked again next time', async () => {
  const { backend, loads } = manualBackend();
  const store = createHomeLayoutStore(backend, memoryStore());
  store.activate('alice');
  loads[0]!.reject(new Error('down'));
  await tick();
  assert.deepEqual(store.get(), { userId: 'alice', saved: null, ready: true, saveFailed: false });
  store.activate('alice');
  assert.equal(loads.length, 2);
  loads[1]!.resolve(C);
  await tick();
  assert.deepEqual(store.get().saved, C);
});

test('store: another member’s copy on this device is never used, and goes', async () => {
  const { backend, loads } = manualBackend();
  const storage = memoryStore({ [LOCAL_KEY]: local('bob', A) });
  const store = createHomeLayoutStore(backend, storage);
  store.activate('alice');
  assert.deepEqual(store.get(), { userId: 'alice', saved: null, ready: false, saveFailed: false });
  assert.equal(storage.get(LOCAL_KEY), null);
  loads[0]!.resolve(B);
  await tick();
  // Then Bob signs in on this tab: Alice's layout is not his.
  store.activate('bob');
  assert.deepEqual(store.get(), { userId: 'bob', saved: null, ready: false, saveFailed: false });
  assert.equal(storage.get(LOCAL_KEY), null);
  // Alice's late answer for an old load cannot land on Bob.
  loads[1]!.resolve(C);
  await tick();
  assert.deepEqual(store.get().saved, C);
  assert.equal(loads[1]!.userId, 'bob');
});

test('store: a save shows at once, is kept here, then sent; a failure says so and keeps it; "Réessayer" sends it again', async () => {
  const { backend, loads, saves } = manualBackend();
  const storage = memoryStore();
  const store = createHomeLayoutStore(backend, storage);
  store.activate('alice');
  loads[0]!.resolve(null);
  await tick();
  store.save(A);
  assert.deepEqual(store.get().saved, A);
  assert.deepEqual(JSON.parse(storage.get(LOCAL_KEY)!), { userId: 'alice', layout: { v: 1, order: A.order, hidden: A.hidden }, pending: true });
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0]!.layout, A);
  saves[0]!.reject(new Error('503'));
  await store.idle();
  assert.equal(store.get().saveFailed, true);
  assert.deepEqual(store.get().saved, A, 'the layout stays');
  assert.equal(JSON.parse(storage.get(LOCAL_KEY)!).pending, true, 'still to be sent');
  store.retry();
  assert.equal(saves.length, 2);
  assert.deepEqual(saves[1]!.layout, A);
  saves[1]!.resolve();
  await store.idle();
  assert.equal(store.get().saveFailed, false);
  assert.equal(JSON.parse(storage.get(LOCAL_KEY)!).pending, false, 'on the account now');
});

test('store: a copy not yet on the account (a failed save, then a reload) wins over the account’s, and is sent again', async () => {
  const { backend, loads, saves } = manualBackend();
  const storage = memoryStore({ [LOCAL_KEY]: JSON.stringify({ userId: 'alice', layout: JSON.parse(serializeLayout(A)), pending: true }) });
  const store = createHomeLayoutStore(backend, storage);
  store.activate('alice');
  assert.deepEqual(store.get(), { userId: 'alice', saved: A, ready: true, saveFailed: false });
  assert.equal(loads.length, 0, 'the account’s older layout is not asked for');
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0]!.layout, A);
  saves[0]!.reject(new Error('down'));
  await store.idle();
  assert.equal(store.get().saveFailed, true);
  assert.deepEqual(store.get().saved, A);
  store.activate('alice');
  assert.equal(loads.length, 0);
});

test('store: quick changes are sent in order, only the latest one waiting (the last one wins on the server)', async () => {
  const { backend, loads, saves } = manualBackend();
  const store = createHomeLayoutStore(backend, memoryStore());
  store.activate('alice');
  loads[0]!.resolve(null);
  await tick();
  store.save(A);
  store.save(B);
  store.save(C);
  assert.equal(saves.length, 1, 'one at a time');
  assert.deepEqual(store.get().saved, C, 'the screen shows the latest at once');
  saves[0]!.resolve();
  await tick();
  assert.equal(saves.length, 2);
  assert.deepEqual(saves[1]!.layout, C, 'B was overtaken');
  saves[1]!.resolve();
  await store.idle();
  assert.equal(saves.length, 2);
});

test('store: an account answer older than a change made here is ignored', async () => {
  const { backend, loads, saves } = manualBackend();
  const store = createHomeLayoutStore(backend, memoryStore());
  store.activate('alice');
  store.save(A);
  loads[0]!.resolve(B);
  await tick();
  assert.deepEqual(store.get().saved, A);
  assert.equal(store.get().ready, true);
  saves[0]!.resolve();
  await store.idle();
});

test('store: signing out forgets the layout, here and on this device', async () => {
  const { backend, loads } = manualBackend();
  const storage = memoryStore({ [LOCAL_KEY]: local('alice', A) });
  const store = createHomeLayoutStore(backend, storage);
  store.activate('alice');
  store.reset();
  assert.deepEqual(store.get(), { userId: null, saved: null, ready: false, saveFailed: false });
  assert.equal(storage.get(LOCAL_KEY), null);
  // A load still on its way does not bring it back; the next sign-in asks again.
  loads[0]!.resolve(B);
  await tick();
  assert.deepEqual(store.get().saved, null);
  store.activate('alice');
  assert.equal(loads.length, 2);
  // No save without a member.
  store.reset();
  store.save(A);
  assert.equal(store.get().saved, null);
});

test('store: an unreadable copy on this device is no layout', () => {
  const { backend } = manualBackend();
  for (const raw of ['{', '{"userId":"alice"}', '{"userId":"alice","layout":{"v":9}}', '"x"']) {
    const store = createHomeLayoutStore(backend, memoryStore({ [LOCAL_KEY]: raw }));
    store.activate('alice');
    assert.deepEqual(store.get().saved, null, raw);
  }
});

// ---- the JellyCrowd rows' data

const req = (o: Partial<RequestRecord> & Pick<RequestRecord, 'TmdbId' | 'Status'>): RequestRecord => ({
  Id: `r${o.TmdbId}-${o.Season ?? ''}-${o.Episode ?? ''}`, UserId: 'u', MediaType: 'movie', Title: `T${o.TmdbId}`, PresentEpisodes: 0, HeldForQuota: false,
  RequestedAt: '2026-09-01T00:00:00.0000000Z', ...o,
});

test('requestsInProgress: "Mes demandes" rows still on their way (not there, refused, nor being deleted)', () => {
  const now = Date.parse('2026-10-01T12:00:00Z');
  const rows = requestsInProgress([
    req({ TmdbId: 1, Status: 'Pending' }),
    req({ TmdbId: 2, Status: 'Approved' }),
    req({ TmdbId: 3, Status: 'Available', JellyfinItemId: 'x' }),
    req({ TmdbId: 4, Status: 'Denied' }),
    req({ TmdbId: 5, Status: 'Available', DeletionRequestedAt: '2026-09-30T00:00:00.0000000Z' }),
    req({ TmdbId: 6, Status: 'Pending', HeldForQuota: true }),
    // A season half there: still on its way.
    req({ TmdbId: 7, MediaType: 'tv', Season: 1, Episode: 1, Status: 'Available' }),
    req({ TmdbId: 7, MediaType: 'tv', Season: 1, Episode: 2, Status: 'Approved' }),
    // A season all there: done.
    req({ TmdbId: 8, MediaType: 'tv', Season: 2, Episode: 1, Status: 'Available' }),
    req({ TmdbId: 8, MediaType: 'tv', Season: 2, Episode: 2, Status: 'Available' }),
  ], [], now);
  assert.deepEqual(rows.map((r) => r.tmdbId).sort(), [1, 2, 6, 7]);
  assert.ok(rows.every(inProgress));
  // The order of "Mes demandes": pending (and held) first, then approved (a season ranks as its most urgent request).
  assert.deepEqual(rows.map((r) => r.tmdbId), [1, 6, 2, 7]);
});

const release = (o: Partial<CatalogItem> & Pick<CatalogItem, 'TmdbId'>): CatalogItem => ({
  MediaType: 'movie', Title: `R${o.TmdbId}`, VoteAverage: 7, Available: false, Genres: [], Cast: [], Directors: [], Writers: [], Requested: false, ...o,
});

test('releasesByDate: day by day, the server’s order within a day; undated ones left out', () => {
  const items = [
    release({ TmdbId: 1, ReleaseDate: '2026-10-03' }),
    release({ TmdbId: 2, ReleaseDate: '2026-09-29' }),
    release({ TmdbId: 3 }),
    release({ TmdbId: 4, ReleaseDate: '2026-10-03' }),
    release({ TmdbId: 5, ReleaseDate: '2026-09-30' }),
  ];
  assert.deepEqual(releasesByDate(items).map((i) => i.TmdbId), [2, 5, 1, 4]);
});

test('thisWeek: Monday to Sunday of the day', () => {
  assert.deepEqual(thisWeek(new Date(2026, 9, 1)), { from: '2026-09-28', to: '2026-10-04' });
  assert.deepEqual(thisWeek(new Date(2026, 9, 4)), { from: '2026-09-28', to: '2026-10-04' });
  assert.deepEqual(thisWeek(new Date(2026, 9, 5)), { from: '2026-10-05', to: '2026-10-11' });
});

test('« Tes amis regardent » (20/10/2026): shown and offered with friends only (ViewLok\'s server, not a child)', () => {
  const friends = homeSections([FILMS]).find((s) => s.kind === 'friends')!;
  assert.equal(sectionAvailable(friends, { kind: 'visible' }), false);
  assert.equal(sectionListed(friends, { kind: 'visible' }), false);
  assert.equal(sectionAvailable(friends, { kind: 'visible', friends: true }), true);
  assert.equal(sectionListed(friends, { kind: 'visible', friends: true }), true);
});
