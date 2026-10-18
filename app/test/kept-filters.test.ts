// "Garder ces filtres" (lib/search/keptFilters.ts): the stored form, what a page shows (a library's last sort too), and
// the store (this device's copy at once, the account's after, changes sent in order, another member's copy never used).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KEPT_LOCAL_KEY, createKeptStore, keptView, lastPage, mergeKept, parseKept, pickKept, rememberedView, serializeKept, type KeptBackend, type KeptPages,
} from '@/lib/search/keptFilters';
import { memoryStore } from '@/lib/storage';

const KEYS = ['type', 'genres', 'sort'];

// ---- the stored form

test('stored form: versioned JSON; odd pages, keys and values are left out', () => {
  const pages: KeptPages = { 'search:library': { genres: 'Drame', sort: 'added' }, 'library:f137': {} };
  assert.deepEqual(parseKept(serializeKept(pages)), pages);
  assert.equal(parseKept('nope'), null);
  assert.equal(parseKept(JSON.stringify({ v: 2, pages })), null);
  assert.equal(parseKept(null), null);
  assert.deepEqual(parseKept({ v: 1, pages: { 'bad page!': { a: 'b' }, ok: { 'x-y': '1', n: 3, empty: '', good: 'yes', long: 'x'.repeat(1001) } } }), { ok: { good: 'yes' } });
});

// ---- a page

test('pickKept / mergeKept: the page\'s keys only; a change sets or takes off (undefined, as router.setParams)', () => {
  assert.deepEqual(pickKept({ type: 'movie', q: 'dune', genres: ['Drame', 'Action'], sort: '' }, KEYS), { type: 'movie', genres: 'Drame' });
  assert.deepEqual(mergeKept({ type: 'movie', genres: 'Drame' }, { genres: undefined, sort: 'added', q: 'x' }, KEYS), { type: 'movie', sort: 'added' });
});

test('keptView: the address wins when it carries the page\'s filters; else what is kept, put in the address too', () => {
  const kept = { genres: 'Drame', sort: 'added' };
  // Opened from the menu: what is kept.
  assert.deepEqual(keptView({ q: 'dune' }, kept, KEYS), { params: { q: 'dune', genres: 'Drame', sort: 'added' }, restore: kept });
  // A link or the back button with filters of its own: those.
  assert.deepEqual(keptView({ type: 'series' }, kept, KEYS), { params: { type: 'series' }, restore: null });
  // Not locked, or locked with nothing: the address as it is.
  assert.deepEqual(keptView({}, undefined, KEYS), { params: {}, restore: null });
  assert.deepEqual(keptView({}, {}, KEYS), { params: {}, restore: null });
});

test('rememberedView: a library\'s last sort when the address sets none; its own sort, or none remembered, as it is', () => {
  const SORT = ['sort', 'order'];
  assert.equal(lastPage('library:f137'), 'last:library:f137');
  // Opened from the menu: the last sort, put in the address too; anything else of the entry left out.
  assert.deepEqual(rememberedView({ id: 'f137' }, { sort: 'added', genres: 'Drame' }, SORT), { params: { id: 'f137', sort: 'added' }, restore: { sort: 'added' } });
  // Other filters in the address, no sort: the last sort with them.
  assert.deepEqual(rememberedView({ status: 'unplayed' }, { order: 'desc' }, SORT), { params: { status: 'unplayed', order: 'desc' }, restore: { order: 'desc' } });
  // A sort in the address (a link, the back button, a choice): that one.
  assert.deepEqual(rememberedView({ sort: 'rating' }, { sort: 'added' }, SORT), { params: { sort: 'rating' }, restore: null });
  assert.deepEqual(rememberedView({ order: 'desc' }, { sort: 'added' }, SORT), { params: { order: 'desc' }, restore: null });
  assert.deepEqual(rememberedView({}, undefined, SORT), { params: {}, restore: null });
  assert.deepEqual(rememberedView({}, {}, SORT), { params: {}, restore: null });
  assert.deepEqual(rememberedView({}, { sort: 'added' }, []), { params: {}, restore: null });
});

// ---- the store

function manualBackend() {
  const loads: { userId: string; resolve(v: KeptPages | null): void; reject(e: unknown): void }[] = [];
  const saves: { userId: string; pages: KeptPages; resolve(): void; reject(e: unknown): void }[] = [];
  const backend: KeptBackend = {
    load: (userId) => new Promise((resolve, reject) => { loads.push({ userId, resolve, reject }); }),
    save: (userId, pages) => new Promise<void>((resolve, reject) => { saves.push({ userId, pages, resolve, reject }); }),
  };
  return { backend, loads, saves };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const local = (userId: string, pages: KeptPages, pending = false) => JSON.stringify({ userId, kept: { v: 1, pages }, pending });
const stored = (storage: ReturnType<typeof memoryStore>) => JSON.parse(storage.get(KEPT_LOCAL_KEY)!) as { userId: string; kept: { pages: KeptPages }; pending: boolean };

test('store: this device\'s copy at once, then the account\'s (asked once per page load)', async () => {
  const { backend, loads } = manualBackend();
  const storage = memoryStore({ [KEPT_LOCAL_KEY]: local('alice', { 'search:library': { sort: 'added' } }) });
  const store = createKeptStore(backend, storage);
  store.activate('alice');
  assert.deepEqual(store.get(), { userId: 'alice', pages: { 'search:library': { sort: 'added' } } });
  loads[0]!.resolve({ 'search:library': { sort: 'rating' }, liked: {} });
  await tick();
  assert.deepEqual(store.get().pages, { 'search:library': { sort: 'rating' }, liked: {} });
  assert.deepEqual(stored(storage).kept.pages, { 'search:library': { sort: 'rating' }, liked: {} });
  store.activate('alice');
  assert.equal(loads.length, 1);
});

test('store: keep (lock or change) and forget (unlock), kept here at once and sent in order, the latest last', async () => {
  const { backend, loads, saves } = manualBackend();
  const storage = memoryStore();
  const store = createKeptStore(backend, storage);
  store.activate('alice');
  loads[0]!.resolve(null);
  await tick();
  store.keep('search:catalog', { genre: '18' });
  assert.deepEqual(store.get().pages, { 'search:catalog': { genre: '18' } });
  assert.equal(stored(storage).pending, true);
  // While the first save is on its way, two more changes: only the latest is sent after it.
  store.keep('search:catalog', { genre: '18,35' });
  store.keep('liked', {});
  assert.equal(saves.length, 1);
  saves[0]!.resolve();
  await tick();
  assert.equal(saves.length, 2);
  assert.deepEqual(saves[1]!.pages, { 'search:catalog': { genre: '18,35' }, liked: {} });
  saves[1]!.resolve();
  await store.idle();
  assert.equal(stored(storage).pending, false);
  // The same values again: nothing to send.
  store.keep('liked', {});
  assert.equal(saves.length, 2);
  store.forget('search:catalog');
  assert.deepEqual(store.get().pages, { liked: {} });
  assert.deepEqual(saves[2]!.pages, { liked: {} });
  store.forget('nothing');
  assert.equal(saves.length, 3);
});

test('store: a copy not sent yet (the page closed, or the account failed) is sent again and wins over the account\'s', async () => {
  const { backend, loads, saves } = manualBackend();
  const storage = memoryStore({ [KEPT_LOCAL_KEY]: local('alice', { liked: { sort: 'random' } }, true) });
  const store = createKeptStore(backend, storage);
  store.activate('alice');
  assert.equal(loads.length, 0, 'the account is not asked');
  assert.deepEqual(saves[0]!.pages, { liked: { sort: 'random' } });
  saves[0]!.reject(new Error('503'));
  await store.idle();
  assert.equal(stored(storage).pending, true, 'still waiting');
});

test('store: a change made while the account answers wins over its answer', async () => {
  const { backend, loads } = manualBackend();
  const store = createKeptStore(backend, memoryStore());
  store.activate('alice');
  store.keep('liked', { type: 'movie' });
  loads[0]!.resolve({ liked: { type: 'series' } });
  await tick();
  assert.deepEqual(store.get().pages, { liked: { type: 'movie' } });
});

test('store: another member\'s copy on this device is never used, and goes; signing out forgets it all', async () => {
  const { backend, loads } = manualBackend();
  const storage = memoryStore({ [KEPT_LOCAL_KEY]: local('bob', { liked: { type: 'movie' } }) });
  const store = createKeptStore(backend, storage);
  store.activate('alice');
  assert.deepEqual(store.get(), { userId: 'alice', pages: {} });
  assert.equal(storage.get(KEPT_LOCAL_KEY), null);
  loads[0]!.resolve({ liked: { sort: 'added' } });
  await tick();
  store.reset();
  assert.deepEqual(store.get(), { userId: null, pages: {} });
  assert.equal(storage.get(KEPT_LOCAL_KEY), null);
  // Nothing kept without a member.
  store.keep('liked', { sort: 'added' });
  assert.deepEqual(store.get().pages, {});
});

test('store: at most 60 pages, the least recently changed going first', async () => {
  const { backend, loads } = manualBackend();
  const store = createKeptStore(backend, memoryStore());
  store.activate('alice');
  loads[0]!.resolve(null);
  await tick();
  for (let i = 0; i < 61; i++) store.keep(`library:l${i}`, { sort: 'added' });
  const pages = Object.keys(store.get().pages);
  assert.equal(pages.length, 60);
  assert.equal(pages.includes('library:l0'), false);
  assert.equal(pages.at(-1), 'library:l60');
});
