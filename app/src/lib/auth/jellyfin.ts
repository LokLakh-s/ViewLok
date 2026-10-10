// Signing in with a Jellyfin account, straight to the server: name and password, or Quick Connect (a code approved on a
// device already signed in); the accounts it shows before anyone signs in; a forgotten password. No token yet: the
// Authorization header names this device, for which Jellyfin opens the session. Failures: SignInFailure (errors.ts).

import type { AuthenticationResult } from '../jellyfin/types';
import { SignInFailure } from './errors';

export interface JellyfinSignInOptions {
  server(): string;
  /** buildAuthorizationHeader(device), without a token. */
  authorization(): string;
  fetchFn?: typeof fetch;
}

/** An account the server shows on its sign-in screen (Jellyfin: « Hide this user from login screens » off). */
export interface PublicUser {
  id: string;
  name: string;
  hasPassword: boolean;
  pictureTag: string | null;
}

/** A code waiting for approval; `secret` proves this device asked for it. */
export interface QuickConnectRequest {
  code: string;
  secret: string;
}

/**
 * What Jellyfin does for a forgotten password: a code written in a file on the server (`pin`), nothing from outside
 * the home network (`home`), or nothing at all (`administrator`).
 */
export type ForgottenPassword = 'pin' | 'home' | 'administrator';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function createJellyfinSignIn(o: JellyfinSignInOptions) {
  const fetchFn = o.fetchFn ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));

  /** `refusals`: what a status means here; any other failure is the server's. */
  async function call<T>(method: 'GET' | 'POST', path: string, body: unknown, refusals: Record<number, string> = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetchFn(`${o.server()}${path}`, {
        method,
        headers: { authorization: o.authorization(), accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new SignInFailure('network');
    }
    if (!res.ok) throw new SignInFailure(refusals[res.status] ?? 'jellyfin_unavailable');
    try {
      return (await res.json()) as T;
    } catch {
      throw new SignInFailure('jellyfin_unavailable');
    }
  }

  const session = (auth: AuthenticationResult): AuthenticationResult => {
    if (!auth?.AccessToken || !auth.User?.Id) throw new SignInFailure('jellyfin_unavailable');
    return auth;
  };

  return {
    /** 401: the name or the password; 403: the account (disabled, outside its hours, not from here, too many devices). */
    async withPassword(name: string, password: string): Promise<AuthenticationResult> {
      return session(await call('POST', '/Users/AuthenticateByName', { Username: name, Pw: password }, { 401: 'wrong_password', 403: 'account_refused' }));
    },

    /** The accounts shown; none when the server does not say. */
    async publicUsers(): Promise<PublicUser[]> {
      const list = await call<unknown>('GET', '/Users/Public', undefined).catch(() => null);
      if (!Array.isArray(list)) return [];
      return list.flatMap((raw): PublicUser[] => {
        const u = (raw ?? {}) as Record<string, unknown>;
        return str(u.Id) && str(u.Name) ? [{ id: str(u.Id), name: str(u.Name), hasPassword: u.HasPassword !== false, pictureTag: str(u.PrimaryImageTag) || null }] : [];
      });
    },

    quickConnectEnabled: (): Promise<boolean> => call<unknown>('GET', '/QuickConnect/Enabled', undefined).then((v) => v === true, () => false),

    async startQuickConnect(): Promise<QuickConnectRequest> {
      const r = await call<Record<string, unknown>>('POST', '/QuickConnect/Initiate', undefined, { 401: 'quick_connect_off', 403: 'quick_connect_off' });
      if (!str(r?.Code) || !str(r?.Secret)) throw new SignInFailure('jellyfin_unavailable');
      return { code: str(r.Code), secret: str(r.Secret) };
    },

    /** Whether the code was approved; a code the server forgot: quick_connect_expired. */
    async quickConnectApproved(secret: string): Promise<boolean> {
      const r = await call<Record<string, unknown>>('GET', `/QuickConnect/Connect?secret=${encodeURIComponent(secret)}`, undefined, { 404: 'quick_connect_expired', 401: 'quick_connect_off' });
      return r?.Authenticated === true;
    },

    async withQuickConnect(secret: string): Promise<AuthenticationResult> {
      return session(await call('POST', '/Users/AuthenticateWithQuickConnect', { Secret: secret }, { 400: 'quick_connect_expired', 401: 'quick_connect_expired', 403: 'account_refused', 404: 'quick_connect_expired' }));
    },

    async forgotPassword(name: string): Promise<ForgottenPassword> {
      const r = await call<Record<string, unknown>>('POST', '/Users/ForgotPassword', { EnteredUsername: name });
      return r?.Action === 'PinCode' ? 'pin' : r?.Action === 'InNetworkRequired' ? 'home' : 'administrator';
    },

    /** The code read in the server's file: it becomes the account's password. False: not a code it gave. */
    async usePin(pin: string): Promise<boolean> {
      const r = await call<Record<string, unknown>>('POST', '/Users/ForgotPassword/Pin', { Pin: pin });
      return r?.Success === true;
    },
  };
}

export type JellyfinSignIn = ReturnType<typeof createJellyfinSignIn>;
