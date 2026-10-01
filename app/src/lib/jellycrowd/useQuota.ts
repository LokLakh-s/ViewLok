// The member's quota for a screen, from the app's one store (quotaStore.ts): the sidebar's
// block, the avatar's ring, the menus and "Mes médias" share a single Quota/Me answer. Only asked while
// `enabled` (the catalogue open to the member: a hidden one is never asked anything). Kept fresh while shown: asked
// again once a minute old, the page in sight (a deletion runs on the server at the end of its delay).

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useSession } from '../session';
import { createQuotaStore } from './quotaStore';
import type { QuotaInfo } from './types';
import { jellycrowd, jellycrowdApi } from '.';

const store = createQuotaStore((signal) => jellycrowdApi.quota(jellycrowd, signal));

/**
 * How old a shown quota may get: asked again past it while a screen shows it and the page is in sight (26/10/2026: a
 * media whose deletion was asked left at the end of its delay, and the quota on screen did not follow).
 */
export const QUOTA_REFRESH_MS = 60_000;

const inSight = () => Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden';

/** The session whose quota screens show (null: none, or the catalogue is not open to it). */
let currentToken: string | null = null;

/** Asks the quota again now (after keeping, renewing or adding a title); nothing when no screen shows it. */
export function refreshQuota(): Promise<void> {
  return currentToken ? store.refresh(currentToken) : Promise.resolve();
}

/**
 * The quota (undefined until it is known, null when it could not be had), asked if it is
 * not yet, or again if older than `maxAgeMs` when the screen mounts.
 */
export function useQuota(enabled: boolean, maxAgeMs?: number): { quota: QuotaInfo | null | undefined; refresh(): Promise<void> } {
  const { session } = useSession();
  const token = session?.accessToken ?? null;
  const snapshot = useSyncExternalStore(store.subscribe, store.read, store.read);
  useEffect(() => {
    currentToken = enabled ? token : null;
    if (!enabled || !token) return undefined;
    store.ensure(token, maxAgeMs);
    // Every screen showing it checks; the store asks once for all of them.
    const timer = setInterval(() => { if (inSight()) store.ensure(token, QUOTA_REFRESH_MS); }, QUOTA_REFRESH_MS / 4);
    return () => clearInterval(timer);
  }, [enabled, token, maxAgeMs]);
  const refresh = useCallback(() => (token ? store.refresh(token) : Promise.resolve()), [token]);
  return { quota: enabled && token && snapshot.token === token ? snapshot.quota : undefined, refresh };
}
