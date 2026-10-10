// Why a sign-in failed, as a stable code, and the sentence a member reads for it. The
// codes are the gateway's (gateway/README.md, "Contrat d'API") plus the app's own:
// what the identity provider or Jellyfin answered, an interrupted flow, a network that failed.

import { t, type Key } from '@/i18n';

/** Codes the gateway returns in `{ "Error": code }`. */
export const GATEWAY_ERROR_CODES = [
  'not_allowed',
  'no_account',
  'account_disabled',
  'account_conflict',
  'remote_access_denied',
  'outside_access_schedule',
  'invalid_token',
  'provider_unavailable',
  'jellyfin_unavailable',
  'rate_limited',
  'sign_in_refused',
  'too_many_sessions',
  // Closing one of the member's sessions to make room (POST /auth/oidc/close-session, 21/10/2026).
  'unknown_session',
  'session_shared',
] as const;

/** Codes the app adds: the identity provider's refusal, a broken flow, no network, a dead session. */
export const APP_ERROR_CODES = ['access_denied', 'interrupted', 'network', 'session_expired',
  // Signing in with a Jellyfin account (auth/jellyfin.ts).
  'wrong_password', 'account_refused', 'quick_connect_off', 'quick_connect_expired'] as const;

export type SignInErrorCode = (typeof GATEWAY_ERROR_CODES)[number] | (typeof APP_ERROR_CODES)[number];

/** One of the member's devices, as a refusal for too many sessions lists them (gateway: too_many_sessions). */
export interface OpenDevice {
  DeviceId: string;
  DeviceName: string | null;
  Client: string | null;
  LastActivityDate: string | null;
}

/** A sign-in that ended with a code (any string: an unknown code still gets a message); `devices`: too_many_sessions'. */
export class SignInFailure extends Error {
  constructor(readonly code: string, readonly devices: OpenDevice[] = []) {
    super(`sign-in failed: ${code}`);
    this.name = 'SignInFailure';
  }
}

const KEYS: Record<SignInErrorCode, Key> = {
  not_allowed: 'auth.errors.notAllowed',
  no_account: 'auth.errors.noAccount',
  account_disabled: 'auth.errors.accountDisabled',
  account_conflict: 'auth.errors.accountConflict',
  remote_access_denied: 'auth.errors.remoteAccessDenied',
  outside_access_schedule: 'auth.errors.outsideAccessSchedule',
  invalid_token: 'auth.errors.invalidToken',
  provider_unavailable: 'auth.errors.providerUnavailable',
  jellyfin_unavailable: 'auth.errors.jellyfinUnavailable',
  rate_limited: 'auth.errors.rateLimited',
  sign_in_refused: 'auth.errors.signInRefused',
  too_many_sessions: 'auth.errors.tooManySessions',
  unknown_session: 'auth.errors.unknownSession',
  session_shared: 'auth.errors.sessionShared',
  access_denied: 'auth.errors.accessDenied',
  interrupted: 'auth.errors.interrupted',
  network: 'auth.errors.network',
  session_expired: 'auth.errors.sessionExpired',
  wrong_password: 'auth.errors.wrongPassword',
  account_refused: 'auth.errors.accountRefused',
  quick_connect_off: 'auth.errors.quickConnectOff',
  quick_connect_expired: 'auth.errors.quickConnectExpired',
};

/** The text key for a code; unknown codes (invalid_request, a new one…) get the generic one. */
export function signInErrorKey(code: string): Key {
  return Object.hasOwn(KEYS, code) ? KEYS[code as SignInErrorCode] : 'auth.errors.unknown';
}

/** The sentence a member reads for a code, in the current language. */
export function signInErrorMessage(code: string): string {
  return t(signInErrorKey(code), { code });
}
