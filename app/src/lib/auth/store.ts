// The open session, in memory, for code outside React (the Jellyfin client reads its
// token here and reports a refused one). session.tsx keeps it in step with the stored
// copy and listens for refusals.

import type { StoredSession } from './session';

let current: StoredSession | null = null;
const unauthorizedListeners = new Set<() => void>();

export const sessionStore = {
  get: (): StoredSession | null => current,
  token: (): string | null => current?.accessToken ?? null,
  set(session: StoredSession | null): void {
    current = session;
  },
  /** Jellyfin refused the token (401): the session is over. */
  reportUnauthorized(): void {
    unauthorizedListeners.forEach((fn) => fn());
  },
  onUnauthorized(fn: () => void): () => void {
    unauthorizedListeners.add(fn);
    return () => { unauthorizedListeners.delete(fn); };
  },
};
