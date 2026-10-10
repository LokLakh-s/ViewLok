// The native app's stores (storage.ts says why there are two): the persistent one in Android's encrypted store
// (expo-secure-store: the Jellyfin session and its token among them), synchronous like localStorage; the
// "tab" one in memory, the app's process playing the part of the browser's tab (a sign-in in progress).
//
// expo-secure-store deletes only asynchronously: a key removed is first emptied at once, so that a read just
// after it finds nothing, then deleted.

import * as SecureStore from 'expo-secure-store';
import { memoryStore, type KeyValueStore } from './storageCore';

// Not './storage': on the native app, that is this very file.
export { memoryStore, type KeyValueStore } from './storageCore';

const valid = (key: string) => /^[\w.-]+$/.test(key);

export const persistentStore: KeyValueStore = {
  get(key) {
    try {
      return valid(key) ? SecureStore.getItem(key) || null : null;
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (valid(key)) SecureStore.setItem(key, value);
    } catch {
      // Not kept this time.
    }
  },
  remove(key) {
    try {
      if (!valid(key)) return;
      SecureStore.setItem(key, '');
      void SecureStore.deleteItemAsync(key).catch(() => {});
    } catch {
      // Nothing to remove.
    }
  },
};

export const tabStore: KeyValueStore = memoryStore();
