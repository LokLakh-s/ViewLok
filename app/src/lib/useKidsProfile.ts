// Who the open session is for the child accounts (GET /kids/me, lib/kids.ts): asked once per session
// token; null until known (or when it cannot be read). Shared by
// every screen (the account menu, "Mes enfants", a title's page).

import { useEffect, useSyncExternalStore } from 'react';
import { sessionStore } from './auth/store';
import { kids, type KidsProfile } from './kids';

let current: { token: string | null; profile: KidsProfile | null } = { token: null, profile: null };
let asked: string | null = null;
const listeners = new Set<() => void>();

function publish(next: typeof current): void {
  current = next;
  listeners.forEach((fn) => fn());
}

async function load(token: string): Promise<void> {
  asked = token;
  try {
    const profile = await kids.me();
    if (sessionStore.token() === token) publish({ token, profile });
  } catch {
    // Nothing offered: the menu shows no profile.
    if (asked === token) asked = null;
  }
}

/** Asks again (after choosing a code, a change in the administration). */
export function refreshKidsProfile(): void {
  const token = sessionStore.token();
  if (token) void load(token);
}

export function useKidsProfile(): KidsProfile | null {
  const token = sessionStore.token();
  useEffect(() => {
    if (token && asked !== token) void load(token);
  }, [token]);
  const snap = useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => current, () => current);
  return snap.token === token ? snap.profile : null;
}
