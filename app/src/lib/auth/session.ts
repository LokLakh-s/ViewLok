// The Jellyfin session kept on this device: the access token and who it belongs to.
// Web: localStorage (as jellyfin-web does), so a reload or a new tab stays signed in;
// the token is checked against the server at start-up anyway.

import type { AuthenticationResult, User } from '../jellyfin/types';
import { persistentStore, type KeyValueStore } from '../storage';

const SESSION_KEY = 'lokview.session';

export interface SessionUser {
  id: string;
  name: string;
  isAdmin: boolean;
}

export interface StoredSession {
  accessToken: string;
  serverId: string;
  user: SessionUser;
  /** The identity provider's ID token, when one signed in: the hint a sign-out everywhere needs. */
  idToken?: string;
}

/** The session the gateway's answer (Jellyfin's AuthenticationResult) opens; null when incomplete. */
export function sessionFromAuthResult(result: AuthenticationResult, idToken?: string): StoredSession | null {
  const token = result.AccessToken;
  const user = result.User;
  if (!token || !user?.Id) return null;
  const session: StoredSession = { accessToken: token, serverId: result.ServerId ?? user.ServerId ?? '', user: userOf(user) };
  if (idToken) session.idToken = idToken;
  return session;
}

export function userOf(user: User): SessionUser {
  return { id: user.Id, name: user.Name ?? '', isAdmin: user.Policy?.IsAdministrator === true };
}

function isSession(v: unknown): v is StoredSession {
  if (!v || typeof v !== 'object') return false;
  const s = v as Partial<StoredSession>;
  return typeof s.accessToken === 'string' && s.accessToken.length > 0
    && typeof s.serverId === 'string'
    && !!s.user && typeof s.user.id === 'string' && s.user.id.length > 0
    && typeof s.user.name === 'string' && typeof s.user.isAdmin === 'boolean'
    && (s.idToken === undefined || typeof s.idToken === 'string');
}

/** The stored session, or null (none, or unreadable: treated as signed out). */
export function readSession(store: KeyValueStore = persistentStore): StoredSession | null {
  const raw = store.get(SESSION_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    return isSession(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeSession(session: StoredSession, store: KeyValueStore = persistentStore): void {
  store.set(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(store: KeyValueStore = persistentStore): void {
  store.remove(SESSION_KEY);
}
