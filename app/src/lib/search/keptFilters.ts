// "Garder ces filtres" (asked 15/10/2026): a lock beside "Filtres" keeps a page's filters and sort until it is clicked
// again; the page then opens with them, whatever led there (the menu, a reload, another day), here and on the member's
// other devices. Kept on the account, in Jellyfin's display preferences (a record of ViewLok's own, "lokview-filters":
// jellyfin/displayPreferences.ts says why), with a copy on this device that paints the page at once.
//
// One entry per page - Recherche's two modes ("search:library", "search:catalog"), each library ("library:<id>"),
// "J'aime" ("liked") -, its value the page's own keys of the address as last chosen while locked. The words of a
// search are never kept. While locked, every change of the page's filters is kept; an address that carries filters of
// its own (a link, the back button) shows them, and is not kept until the member changes something.
//
// A library also remembers its sort without the padlock (asked 17/10/2026: it came back to "Titre, de A à Z" each
// time), in an entry of its own ("last:library:<id>"): the last sort chosen there, shown whenever the address sets
// none; the default sort chosen again takes the entry off.
//
// The pure part (the stored form, what a page shows) is tested in test/kept-filters.test.ts, with the store.

import { brand } from '@/brand';
import { persistentStore, type KeyValueStore } from '../storage';
import { jellyfin } from '../jellyfin';
import type { JellyfinClient } from '../jellyfin/client';
import { displayPreferencesApi, displayPreferencesBody } from '../jellyfin/displayPreferences';

/** Each locked page's kept keys and values. */
export type KeptPages = Record<string, Record<string, string>>;

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const FORMAT = 1;
/** Pages kept at most, keys per page, length of a value: what the address carries, with room. */
const MAX_PAGES = 60;
const MAX_KEYS = 40;
const MAX_VALUE = 1000;
const PAGE = /^[\w:-]{1,80}$/;
const KEY = /^\w{1,40}$/;

// ---- the stored form

/** Kept pages from what was stored (JSON text or its value); null when absent or unreadable. Anything odd is left out. */
export function parseKept(raw: unknown): KeptPages | null {
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw) as unknown; } catch { return null; }
  }
  if (!value || typeof value !== 'object') return null;
  const o = value as { v?: unknown; pages?: unknown };
  if (o.v !== FORMAT || !o.pages || typeof o.pages !== 'object') return null;
  const out: KeptPages = {};
  for (const [page, entry] of Object.entries(o.pages as Record<string, unknown>).slice(0, MAX_PAGES)) {
    if (!PAGE.test(page) || !entry || typeof entry !== 'object') continue;
    const kept: Record<string, string> = {};
    for (const [k, v] of Object.entries(entry as Record<string, unknown>).slice(0, MAX_KEYS)) {
      if (KEY.test(k) && typeof v === 'string' && v && v.length <= MAX_VALUE) kept[k] = v;
    }
    out[page] = kept;
  }
  return out;
}

export const serializeKept = (pages: KeptPages): string => JSON.stringify({ v: FORMAT, pages });

// ---- a page

/** The page's keys the address sets. */
export function pickKept(params: Params, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = first(params[k]);
    if (v !== undefined && v !== '') out[k] = v;
  }
  return out;
}

/** The page's keys after a change (`undefined` takes a key off, as router.setParams does). */
export function mergeKept(params: Params, next: Record<string, string | undefined>, keys: readonly string[]): Record<string, string> {
  const out = pickKept(params, keys);
  for (const [k, v] of Object.entries(next)) {
    if (!keys.includes(k)) continue;
    if (v === undefined || v === '') delete out[k]; else out[k] = v;
  }
  return out;
}

/**
 * What a page shows: its address when it carries any of its keys (a link, the back button), else what is kept for
 * it. `restore`: the kept keys to put in the address (so that a change, a reload or a shared link keeps them), or null.
 */
export function keptView(params: Params, kept: Record<string, string> | undefined, keys: readonly string[]): { params: Params; restore: Record<string, string> | null } {
  const own = Object.keys(pickKept(params, keys)).length > 0;
  if (own || !kept || !Object.keys(kept).length) return { params, restore: null };
  return { params: { ...params, ...kept }, restore: kept };
}

/** The entry of what a page remembers without its padlock: a library's sort (asked 17/10/2026). */
export const lastPage = (page: string) => `last:${page}`;

/**
 * What a page shows of what it remembers without its padlock: when its address sets none of these keys (the menu, a
 * reload), the last ones chosen there; `restore` as keptView's.
 */
export function rememberedView(params: Params, last: Record<string, string> | undefined, keys: readonly string[]): { params: Params; restore: Record<string, string> | null } {
  const values = last ? pickKept(last, keys) : {};
  if (!Object.keys(values).length || Object.keys(pickKept(params, keys)).length) return { params, restore: null };
  return { params: { ...params, ...values }, restore: values };
}

// ---- on the account

export const KEPT_PREFS_ID = 'lokview-filters';
export const KEPT_PREFS_CLIENT = brand.name;
/** The one key of ours (displayPreferences.ts: never a built-in nor a "homesection…" / "landing-…" one). */
export const KEPT_PREF_KEY = 'keptFilters';

export interface KeptBackend {
  /** The account's kept pages; null when none were saved there. */
  load(userId: string, signal?: AbortSignal): Promise<KeptPages | null>;
  save(userId: string, pages: KeptPages): Promise<void>;
}

export function keptDisplayPreferences(client: JellyfinClient): KeptBackend {
  return {
    load: (userId, signal) => displayPreferencesApi.get(client, KEPT_PREFS_ID, userId, KEPT_PREFS_CLIENT, signal)
      .then((dto) => parseKept(dto?.CustomPrefs?.[KEPT_PREF_KEY] ?? null)),
    save: (userId, pages) => displayPreferencesApi.update(client, KEPT_PREFS_ID, userId, KEPT_PREFS_CLIENT,
      displayPreferencesBody(KEPT_PREFS_CLIENT, { [KEPT_PREF_KEY]: serializeKept(pages) })),
  };
}

// ---- one store for every page

/** The copy on this device: whose it is, the pages, and whether the account still waits for it. */
export const KEPT_LOCAL_KEY = 'lokview.keptFilters';

export interface KeptState {
  userId: string | null;
  pages: KeptPages;
}

export interface KeptStore {
  get(): KeptState;
  subscribe(fn: () => void): () => void;
  /** The session's member: their copy on this device at once, then their account's (once per page load, again after a failure). */
  activate(userId: string): void;
  /** Locks a page with these values, or keeps its new ones while locked. */
  keep(page: string, values: Record<string, string>): void;
  /** Unlocks a page. */
  forget(page: string): void;
  /** Signing out: forgotten here and on this device. */
  reset(): void;
  /** Resolves once no save is on its way (the tests). */
  idle(): Promise<void>;
}

const EMPTY: KeptState = { userId: null, pages: {} };

interface LocalCopy {
  userId: string;
  pages: KeptPages;
  /** Not on the account yet (its save failed, or the page closed first): sent again, and it wins over the account's. */
  pending: boolean;
}

function readLocal(local: KeyValueStore): LocalCopy | null {
  const raw = local.get(KEPT_LOCAL_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { userId?: unknown; kept?: unknown; pending?: unknown };
    const pages = parseKept(v.kept);
    return typeof v.userId === 'string' && pages ? { userId: v.userId, pages, pending: v.pending === true } : null;
  } catch {
    return null;
  }
}

function writeLocal(local: KeyValueStore, copy: LocalCopy): void {
  local.set(KEPT_LOCAL_KEY, JSON.stringify({ userId: copy.userId, kept: JSON.parse(serializeKept(copy.pages)) as unknown, pending: copy.pending }));
}

const same = (a: Record<string, string> | undefined, b: Record<string, string>) =>
  !!a && Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([k, v]) => a[k] === v);

export function createKeptStore(backend: KeptBackend, local: KeyValueStore): KeptStore {
  let state = EMPTY;
  const listeners = new Set<() => void>();
  /** Bumped by every local change: an account answer older than it is stale. */
  let revision = 0;
  let loading: { userId: string; controller: AbortController } | null = null;
  let loaded: string | null = null;
  let sending: Promise<void> | null = null;
  let queued: { userId: string; pages: KeptPages } | null = null;

  const publish = (next: Partial<KeptState>) => {
    state = { ...state, ...next };
    listeners.forEach((fn) => fn());
  };

  const load = (userId: string) => {
    if (loaded === userId || loading?.userId === userId) return;
    loading?.controller.abort();
    const controller = new AbortController();
    loading = { userId, controller };
    const at = revision;
    backend.load(userId, controller.signal).then(
      (pages) => {
        if (loading?.controller !== controller) return;
        loading = null;
        loaded = userId;
        // Changed here meanwhile: the member's latest choice wins (and is on its way).
        if (state.userId !== userId || revision !== at || !pages) return;
        writeLocal(local, { userId, pages, pending: false });
        publish({ pages });
      },
      () => {
        // Not now: the copy here stands; asked again on the next page load.
        if (loading?.controller === controller) loading = null;
      },
    );
  };

  /** One save at a time, in order; while one is on its way, only the latest waiting one is kept. */
  const send = (userId: string, pages: KeptPages) => {
    queued = { userId, pages };
    if (sending) return;
    const next = async (): Promise<void> => {
      while (queued) {
        const job = queued;
        queued = null;
        try {
          await backend.save(job.userId, job.pages);
          if (queued) continue;
          const copy = readLocal(local);
          if (copy?.userId === job.userId && serializeKept(copy.pages) === serializeKept(job.pages)) writeLocal(local, { ...copy, pending: false });
        } catch {
          // Kept on this device, marked pending: sent again on the next change or page load.
        }
      }
    };
    sending = next().finally(() => { sending = null; });
  };

  const change = (pages: KeptPages) => {
    const userId = state.userId;
    if (!userId) return;
    revision++;
    writeLocal(local, { userId, pages, pending: true });
    publish({ pages });
    send(userId, pages);
  };

  return {
    get: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    activate(userId) {
      if (state.userId !== userId) {
        // Another member (or the first one): their copy on this device, never someone else's.
        revision++;
        loaded = null;
        const copy = readLocal(local);
        if (copy && copy.userId !== userId) local.remove(KEPT_LOCAL_KEY);
        const mine = copy?.userId === userId ? copy : null;
        publish({ userId, pages: mine?.pages ?? {} });
        if (mine?.pending) {
          // Newer than the account's: sent again, the account's not asked for.
          loaded = userId;
          send(userId, mine.pages);
        }
      }
      load(userId);
    },
    keep(page, values) {
      if (!PAGE.test(page) || same(state.pages[page], values)) return;
      // The most recently changed last; the oldest go beyond the limit.
      const others = Object.entries(state.pages).filter(([p]) => p !== page);
      change({ ...Object.fromEntries(others.slice(Math.max(0, others.length - (MAX_PAGES - 1)))), [page]: { ...values } });
    },
    forget(page) {
      if (!(page in state.pages)) return;
      const pages = { ...state.pages };
      delete pages[page];
      change(pages);
    },
    reset() {
      revision++;
      loading?.controller.abort();
      loading = null;
      loaded = null;
      queued = null;
      local.remove(KEPT_LOCAL_KEY);
      state = EMPTY;
      listeners.forEach((fn) => fn());
    },
    idle: async () => {
      while (sending) await sending;
    },
  };
}

/** The app's store: the account through Jellyfin, the copy in localStorage. */
export const keptStore = createKeptStore(keptDisplayPreferences(jellyfin), persistentStore);

/** What is kept for a page now (another mode of the same screen), if it is locked. */
export const keptFor = (page: string): Record<string, string> | undefined => keptStore.get().pages[page];

/** Signing out (lib/session.tsx): the next member starts from their own. */
export const resetKeptFilters = () => keptStore.reset();
