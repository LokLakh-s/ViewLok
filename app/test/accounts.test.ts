import { jellyfinUrl } from '@/lib/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accountState, avatarUrl, draftOf, filterAccounts, hasId, hourLabel, newAccountErrors, newAccountPolicy, planAccount, ratingChoices, tagsOf, toggled,
  type Account, type NewAccount,
} from '@/lib/jellyfin/accounts';

const account = (o: Partial<Account> = {}): Account => ({
  Id: 'b0b0', Name: 'Bob', HasConfiguredPassword: false,
  Policy: {
    IsAdministrator: false, EnableRemoteAccess: true, EnableAllFolders: false, EnabledFolders: ['F137A2DD-21BB-C1B9-9AA5-C0F6BF02A805'],
    RemoteClientBitrateLimit: 0, LoginAttemptsBeforeLockout: -1, MaxActiveSessions: 0, AuthenticationProviderId: 'Default',
    // A field ViewLok does not edit: it rides along.
    EnableUserPreferenceAccess: true,
  },
  ...o,
});

test('a draft saved untouched changes nothing', () => {
  const a = account();
  assert.deepEqual(planAccount(a, draftOf(a)), { name: null, policy: {}, errors: {}, changes: 0 });
});

test('only what changed is sent: a flag, the name; the numbers from what was typed', () => {
  const a = account();
  const d = draftOf(a);
  assert.equal(d.lockout, '-1', 'never locked shows as -1');
  d.policy.EnableRemoteAccess = false;
  d.name = ' Robert ';
  d.bitrate = '12,5';
  d.sessions = '2';
  const plan = planAccount(a, d);
  assert.equal(plan.name, 'Robert');
  assert.deepEqual(plan.policy, { EnableRemoteAccess: false, RemoteClientBitrateLimit: 12_500_000, MaxActiveSessions: 2 });
  assert.equal(plan.changes, 4);
  assert.equal(draftOf(account({ Policy: { RemoteClientBitrateLimit: 8_000_000 } })).bitrate, '8');
});

test('what is wrong in a draft: no name, numbers that are not ones', () => {
  const d = draftOf(account());
  Object.assign(d, { name: '  ', bitrate: 'abc', lockout: '-2', sessions: '1.5' });
  assert.deepEqual(planAccount(account(), d).errors, { name: true, bitrate: true, lockout: true, sessions: true });
  Object.assign(d, { name: 'Bob', bitrate: '', lockout: '', sessions: '' });
  assert.deepEqual(planAccount(account(), d).errors, {});
});

test('the draft is a copy: editing it leaves the account read as it was', () => {
  const a = account();
  const d = draftOf(a);
  d.policy.EnabledFolders!.push('x');
  assert.equal(a.Policy!.EnabledFolders!.length, 1);
});

test('libraries and devices by id, whatever the way Jellyfin writes it', () => {
  const list = ['F137A2DD-21BB-C1B9-9AA5-C0F6BF02A805'];
  assert.equal(hasId(list, 'f137a2dd21bbc1b99aa5c0f6bf02a805'), true);
  assert.deepEqual(toggled(list, 'f137a2dd21bbc1b99aa5c0f6bf02a805', false), []);
  assert.deepEqual(toggled(list, 'abc', true), [...list, 'abc']);
  assert.deepEqual(toggled(list, 'F137A2DD21BBC1B99AA5C0F6BF02A805', true), ['F137A2DD21BBC1B99AA5C0F6BF02A805'], 'no repeat');
});

test('a new account: its errors, then its libraries put onto the policy Jellyfin gave it', () => {
  const n: NewAccount = { name: '', password: 'a', confirm: 'b', allLibraries: false, libraries: [] };
  assert.deepEqual(newAccountErrors(n, false), ['name', 'confirm', 'libraries']);
  assert.deepEqual(newAccountErrors({ ...n, name: 'Zoé', confirm: 'a', libraries: ['l1'] }, true), []);
  assert.deepEqual(newAccountErrors({ ...n, name: 'Zoé', password: '', confirm: '', allLibraries: true }, false), [], 'no password is allowed');
  assert.deepEqual(newAccountErrors({ ...n, name: 'Zoé', password: '', confirm: '', allLibraries: true }, true), ['password'], 'the members sign in with it');
  const created = { EnableAllFolders: true, EnabledFolders: [], IsHidden: true, MaxActiveSessions: 0 };
  assert.deepEqual(newAccountPolicy(created, { ...n, name: 'Zoé', libraries: ['l1', 'l2'] }),
    { EnableAllFolders: false, EnabledFolders: ['l1', 'l2'], IsHidden: true, MaxActiveSessions: 0 });
});

test('the list: searched by name without regard to case or accents, by name; its states', () => {
  const list = [account({ Id: '1', Name: 'Émile' }), account({ Id: '2', Name: 'chloé' }), account({ Id: '3', Name: 'Bob' })];
  assert.deepEqual(filterAccounts(list, '').map((a) => a.Name), ['Bob', 'chloé', 'Émile']);
  assert.deepEqual(filterAccounts(list, 'EMI').map((a) => a.Name), ['Émile']);
  assert.deepEqual(filterAccounts(list, 'chloe').map((a) => a.Name), ['chloé']);
  assert.deepEqual(accountState(account({ Policy: { IsAdministrator: true, IsDisabled: true, IsHidden: true } })), ['admin', 'disabled'], 'hidden: nearly all are');
  assert.deepEqual(accountState(account()), []);
});

test('the picture, when there is one', () => {
  assert.equal(avatarUrl({ Id: 'b0b0', PrimaryImageTag: null }, 64), null);
  assert.equal(avatarUrl({ Id: 'b0b0', PrimaryImageTag: 't 1' }, 64), `${jellyfinUrl()}/UserImage?userId=b0b0&tag=t%201&fillWidth=64&fillHeight=64&quality=90`);
});

test('parental control: one ceiling per value, lowest first; hours; tags', () => {
  assert.deepEqual(ratingChoices([{ Name: 'FR-12', Value: 12 }, { Name: 'TP', Value: 0 }, { Name: '12', Value: 12 }, { Name: 'Unrated', Value: null }]),
    [{ value: 0, label: 'TP' }, { value: 12, label: 'FR-12, 12' }]);
  assert.deepEqual([hourLabel(0), hourLabel(7.5), hourLabel(24)], ['0:00', '7:30', '24:00']);
  assert.deepEqual(tagsOf(' horreur, Gore ,, gore, '), ['horreur', 'Gore']);
});
