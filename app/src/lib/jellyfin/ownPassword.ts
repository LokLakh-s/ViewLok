// A member's own password, changed from "Réglages": POST /Users/Password?userId= {CurrentPw, NewPw}. Jellyfin checks the
// current one for an administrator's own account too, then closes the account's sessions on every other device. Not where
// a brick signs the members in: their password is its provider's.

import { accountsApi, type Account } from './accounts';
import { JellyfinError, type JellyfinClient } from './client';

export interface OwnPassword {
  current: string;
  next: string;
  confirm: string;
}

export type OwnPasswordError = 'current' | 'next' | 'confirm';

/** An account without a password yet has no current one to type (Jellyfin 12.1: HasPassword is always true). */
export const hasOwnPassword = (account: Pick<Account, 'HasConfiguredPassword'> | undefined) => account?.HasConfiguredPassword !== false;

export function ownPasswordErrors(p: OwnPassword, hasPassword: boolean): OwnPasswordError[] {
  const errors: OwnPasswordError[] = [];
  if (hasPassword && !p.current) errors.push('current');
  // Jellyfin refuses a blank one to an administrator, and would open any other account to its name alone.
  if (!p.next.trim()) errors.push('next');
  else if (p.next !== p.confirm) errors.push('confirm');
  return errors;
}

/** `wrong`: not the current password; `locked`: the administrator does not let this account change its settings. */
export type OwnPasswordAnswer = 'changed' | 'wrong' | 'locked';

/** Jellyfin answers 403 to both refusals: the account's policy tells which. Any other failure is thrown. */
export async function changeOwnPassword(c: JellyfinClient, userId: string, p: OwnPassword): Promise<OwnPasswordAnswer> {
  try {
    await c.request<void>('POST', '/Users/Password', { query: { userId }, body: { CurrentPw: p.current, NewPw: p.next, ResetPassword: false } });
    return 'changed';
  } catch (e) {
    if (!(e instanceof JellyfinError) || e.status !== 403) throw e;
    const account = await accountsApi.get(c, userId).catch(() => undefined);
    const policy = account?.Policy;
    return policy?.EnableUserPreferenceAccess === false && !policy.IsAdministrator ? 'locked' : 'wrong';
  }
}
