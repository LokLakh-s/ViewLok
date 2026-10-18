// "Utilisateurs" sorted by a column (lib/jellycrowd/admin/settings/usersSort.ts, asked 19/10/2026): by the saved values,
// a value not set last either way, equal ones by name; a click sorts, a second the other way; kept as asked.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_USERS_SORT, nextUsersSort, readUsersSort, sortAccounts } from '@/lib/jellycrowd/admin/settings/usersSort';
import type { UserRow } from '@/lib/jellycrowd/admin/settings/users';

const row = (o: Partial<UserRow> = {}): UserRow => ({ quota: '', cap: '', canRequest: false, autoApprove: false, access: '', ...o });
const accounts = [
  { Id: 'a', Name: 'Zoé', LastActivityDate: '2026-10-20T08:00:00Z' },
  { Id: 'b', Name: 'alice', LastActivityDate: null },
  { Id: 'c', Name: 'Bob', LastActivityDate: '2026-10-01T08:00:00Z' },
  { Id: 'd', Name: 'Élodie', LastActivityDate: '2026-10-15T08:00:00Z' },
];
const saved: Record<string, UserRow> = { a: row({ quota: '200', canRequest: true }), b: row({ quota: '50' }), c: row(), d: row({ quota: '200', access: 'off' }) };
const used = (id: string) => ({ a: 10, b: 300, c: null, d: 300 } as Record<string, number | null>)[id] ?? null;
const order = (key: Parameters<typeof nextUsersSort>[1], dir: 'asc' | 'desc') => sortAccounts(accounts, { key, dir }, { saved, used }).map((a) => a.Name);

test('by name, as a French reader sorts them (case and accents aside)', () => {
  assert.deepEqual(order('user', 'asc'), ['alice', 'Bob', 'Élodie', 'Zoé']);
  assert.deepEqual(order('user', 'desc'), ['Zoé', 'Élodie', 'Bob', 'alice']);
});

test('the last activity, the storage used, the quota: the most first; not set last either way; equal by name', () => {
  assert.deepEqual(order('activity', 'desc'), ['Zoé', 'Élodie', 'Bob', 'alice']);
  assert.deepEqual(order('activity', 'asc'), ['Bob', 'Élodie', 'Zoé', 'alice'], 'never seen: last');
  assert.deepEqual(order('usage', 'desc'), ['alice', 'Élodie', 'Zoé', 'Bob']);
  assert.deepEqual(order('quota', 'desc'), ['Élodie', 'Zoé', 'alice', 'Bob'], 'the default quota (blank) last');
  assert.deepEqual(order('canRequest', 'desc'), ['Zoé', 'alice', 'Bob', 'Élodie']);
  assert.deepEqual(order('access', 'asc'), ['alice', 'Bob', 'Zoé', 'Élodie']);
});

test('a click: by the column in its first direction; again: the other way; the choice read back, nonsense ignored', () => {
  assert.deepEqual(nextUsersSort(DEFAULT_USERS_SORT, 'activity'), { key: 'activity', dir: 'desc' });
  assert.deepEqual(nextUsersSort({ key: 'activity', dir: 'desc' }, 'activity'), { key: 'activity', dir: 'asc' });
  assert.deepEqual(nextUsersSort({ key: 'activity', dir: 'desc' }, 'user'), { key: 'user', dir: 'asc' });
  assert.deepEqual(readUsersSort(JSON.stringify({ key: 'usage', dir: 'desc' })), { key: 'usage', dir: 'desc' });
  assert.deepEqual(readUsersSort('{"key":"nope","dir":"up"}'), DEFAULT_USERS_SORT);
  assert.deepEqual(readUsersSort(null), DEFAULT_USERS_SORT);
});
