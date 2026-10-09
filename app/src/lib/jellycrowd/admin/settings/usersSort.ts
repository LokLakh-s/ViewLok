// "Utilisateurs" sorted by a column (asked 19/10/2026): the name, the last activity, the storage used, the quota, the
// requests per period, "Demande", "Accord d'office", the access. A click on a column sorts by it, a second click the
// other way round; the choice is kept on this device. The saved values sort, not what is being typed (a row would
// move under the keyboard); a value not set goes last either way; equal ones by name.

import type { Account } from '../../../jellyfin/accounts';
import type { UserRow } from './users';

export const USERS_SORT_KEYS = ['user', 'activity', 'usage', 'quota', 'cap', 'canRequest', 'autoApprove', 'access'] as const;
export type UsersSortKey = (typeof USERS_SORT_KEYS)[number];
export type SortDir = 'asc' | 'desc';
export interface UsersSort { key: UsersSortKey; dir: SortDir }

export const DEFAULT_USERS_SORT: UsersSort = { key: 'user', dir: 'asc' };
/** This device's choice (lib/storage.ts). */
export const USERS_SORT_STORE = 'lokview.usersSort';

/** A column's first direction: names A to Z, the rest the most first (the latest activity, the most used…). */
const FIRST: Record<UsersSortKey, SortDir> = {
  user: 'asc', activity: 'desc', usage: 'desc', quota: 'desc', cap: 'desc', canRequest: 'desc', autoApprove: 'desc', access: 'asc',
};

export function readUsersSort(raw: string | null | undefined): UsersSort {
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<UsersSort> | null;
    if (v && (USERS_SORT_KEYS as readonly string[]).includes(v.key as string) && (v.dir === 'asc' || v.dir === 'desc')) return { key: v.key!, dir: v.dir };
  } catch {
    // The default.
  }
  return DEFAULT_USERS_SORT;
}

/** A click on a column: by it in its first direction, or the other way round when it already sorts. */
export const nextUsersSort = (current: UsersSort, key: UsersSortKey): UsersSort =>
  (current.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: FIRST[key] });

const number = (text: string | undefined): number | null => {
  const n = Number((text ?? '').trim().replace(',', '.'));
  return (text ?? '').trim() !== '' && Number.isFinite(n) ? n : null;
};
const ACCESS_ORDER: Record<string, number> = { '': 0, on: 1, off: 2 };

/** The accounts in the order asked. `saved`: each member's saved settings; `used`: their storage in bytes, if known. */
export function sortAccounts(accounts: readonly Account[], sort: UsersSort, ctx: { saved: Record<string, UserRow>; used(id: string): number | null }): Account[] {
  const value = (a: Account): number | string | null => {
    const row = ctx.saved[a.Id];
    switch (sort.key) {
      case 'user': return (a.Name ?? '').trim() || null;
      case 'activity': {
        const at = a.LastActivityDate ? Date.parse(a.LastActivityDate) : NaN;
        return Number.isNaN(at) ? null : at;
      }
      case 'usage': return ctx.used(a.Id);
      case 'quota': return number(row?.quota);
      case 'cap': return number(row?.cap);
      case 'canRequest': return row ? Number(row.canRequest) : null;
      case 'autoApprove': return row ? Number(row.autoApprove) : null;
      case 'access': return row ? ACCESS_ORDER[row.access] ?? 0 : null;
    }
  };
  const byName = (a: Account, b: Account) => (a.Name ?? '').localeCompare(b.Name ?? '', 'fr', { sensitivity: 'base', numeric: true });
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...accounts].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null || vb === null) return va === vb ? byName(a, b) : va === null ? 1 : -1;
    const c = typeof va === 'string' && typeof vb === 'string'
      ? va.localeCompare(vb, 'fr', { sensitivity: 'base', numeric: true })
      : (va as number) - (vb as number);
    return c !== 0 ? c * sign : byName(a, b);
  });
}
