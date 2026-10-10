// What every platform's stores share (storage.ts for the web, storage.native.ts for the app): the interface, and
// a store in memory. A file of its own: on the native app, "./storage" is storage.native.ts itself.

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** A store in memory (the tests; the native app's tab store). */
export function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { dump(): Record<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    get: (key) => data.get(key) ?? null,
    set: (key, value) => { data.set(key, value); },
    remove: (key) => { data.delete(key); },
    dump: () => Object.fromEntries(data),
  };
}
