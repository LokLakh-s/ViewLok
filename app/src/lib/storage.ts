// Small string stores. Web: localStorage (kept across visits) and sessionStorage (this
// tab only, gone when it closes). Every access is guarded: a browser that refuses
// storage (private mode, blocked site data) just behaves as a first visit.
//
// The native app has its own stores (storage.native.ts) behind the same interface (storageCore.ts).

import type { KeyValueStore } from './storageCore';

export { memoryStore, type KeyValueStore } from './storageCore';

function webStore(pick: () => Storage | undefined): KeyValueStore {
  return {
    get(key) {
      try { return pick()?.getItem(key) ?? null; } catch { return null; }
    },
    set(key, value) {
      try { pick()?.setItem(key, value); } catch { /* not kept this time */ }
    },
    remove(key) {
      try { pick()?.removeItem(key); } catch { /* nothing to remove */ }
    },
  };
}

/** Kept across visits (the Jellyfin session, the device id). */
export const persistentStore: KeyValueStore = webStore(() => (typeof localStorage === 'undefined' ? undefined : localStorage));

/** This tab only (a sign-in in progress, "signed out on purpose"). */
export const tabStore: KeyValueStore = webStore(() => (typeof sessionStorage === 'undefined' ? undefined : sessionStorage));
