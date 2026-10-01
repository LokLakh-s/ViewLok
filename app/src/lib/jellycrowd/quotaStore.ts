// The member's storage quota (GET Quota/Me), kept once for the whole app: the ring around
// the avatar, the account menu and "Mes médias" read the same answer instead of each
// asking for it. Asked once per session token; again on demand (after an action that
// changes it) or when a screen wants it fresher than a given age. A failed refresh keeps
// the last answer: a quota a minute old reads better than none.

import type { QuotaInfo } from './types';

export interface QuotaSnapshot {
  /** The session token the answer belongs to (null: nothing asked yet). */
  token: string | null;
  /** undefined: not answered yet; null: the first ask failed. */
  quota: QuotaInfo | null | undefined;
  /** When the last answer came (ms); 0 before. */
  at: number;
}

export interface QuotaStore {
  read(): QuotaSnapshot;
  subscribe(fn: () => void): () => void;
  /** Asks now (what was in flight is dropped), for this token. */
  refresh(token: string): Promise<void>;
  /**
   * Asks only when needed: another token, or nothing in flight and the answer older than
   * `maxAgeMs` (a first ask counts as in flight). Returns whether it asked.
   */
  ensure(token: string, maxAgeMs?: number): boolean;
}

export function createQuotaStore(fetchQuota: (signal: AbortSignal) => Promise<QuotaInfo>, now: () => number = Date.now): QuotaStore {
  let snapshot: QuotaSnapshot = { token: null, quota: undefined, at: 0 };
  let inFlight: { token: string; controller: AbortController } | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: QuotaSnapshot) => {
    snapshot = next;
    listeners.forEach((fn) => fn());
  };

  async function refresh(token: string): Promise<void> {
    inFlight?.controller.abort();
    const controller = new AbortController();
    inFlight = { token, controller };
    // Another session: nothing of the previous one shows meanwhile.
    if (snapshot.token !== token) publish({ token, quota: undefined, at: 0 });
    try {
      const quota = await fetchQuota(controller.signal);
      if (controller.signal.aborted) return;
      publish({ token, quota, at: now() });
    } catch {
      if (controller.signal.aborted) return;
      publish({ token, quota: snapshot.token === token && snapshot.quota ? snapshot.quota : null, at: now() });
    } finally {
      if (inFlight?.controller === controller) inFlight = null;
    }
  }

  function ensure(token: string, maxAgeMs = Number.POSITIVE_INFINITY): boolean {
    if (snapshot.token !== token) {
      void refresh(token);
      return true;
    }
    if (inFlight?.token === token) return false;
    if (snapshot.quota !== undefined && now() - snapshot.at <= maxAgeMs) return false;
    void refresh(token);
    return true;
  }

  return {
    read: () => snapshot,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    refresh,
    ensure,
  };
}
