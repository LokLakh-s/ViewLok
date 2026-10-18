// The administrator's tips (lib/jellycrowd/admin/tips.ts): which one shows, once each, none when they are off.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ConfigSnapshot } from '@/lib/jellycrowd/admin/settings/config';
import { nextTip, seenTips, seenTipsBody, TIPS } from '@/lib/jellycrowd/admin/tips';
import type { StorageSpaceDto } from '@/lib/jellycrowd/admin/types';

const secret = (set: boolean) => ({ redacted: true, set, fingerprint: '' });
const FRESH = {
  AdminTipsEnabled: true, DownloadBackend: 'none', DiscordWebhookUrl: secret(false), SmtpHost: '', StorageGuardEnabled: true,
  MediaExpiryDays: 0, SeriesExpiryDays: 0, UnownedCleanupLibraryIds: [],
};
const settings = (o: object = {}) => ({ ...FRESH, ...o }) as unknown as ConfigSnapshot;
const space = (Readable: boolean) => async () => ({ Readable }) as StorageSpaceDto;
const tip = async (o: object, seen: string[] = [], read: () => Promise<StorageSpaceDto | null> = space(false)) => (await nextTip(settings(o), seen, read))?.id ?? null;

test('a fresh install: each tip in its turn, once', async () => {
  assert.equal(await tip({}), 'downloads');
  assert.equal(await tip({}, ['downloads']), 'notifications');
  assert.equal(await tip({}, ['downloads', 'notifications']), 'storageGuard');
  assert.equal(await tip({}, ['downloads', 'notifications', 'storageGuard']), 'keepTimes');
  assert.equal(await tip({}, TIPS.map((x) => x.id)), null);
});

test('what is already set is not offered', async () => {
  const set = { DownloadBackend: 'servarr', DiscordWebhookUrl: secret(true), MediaExpiryDays: 30, UnownedCleanupLibraryIds: ['f1'] };
  assert.equal(await tip(set, [], space(true)), null);
  assert.equal(await tip({ ...set, DiscordWebhookUrl: secret(false), SmtpHost: 'smtp.example.com' }, [], space(true)), null);
  assert.equal(await tip({ ...set, StorageGuardEnabled: false }), null, 'the guard turned off: their choice');
  assert.equal(await tip(set, [], async () => null), null, 'the disk unknown: nothing said of it');
  // Media leave their owners: what becomes of the files is worth a word.
  assert.equal(await tip({ ...set, UnownedCleanupLibraryIds: [] }, [], space(true)), 'unowned');
});

test('turned off, or a server that does not know them: none, nothing read', async () => {
  const read = async () => { throw new Error('read'); };
  assert.equal(await tip({ AdminTipsEnabled: false }, [], read), null);
  assert.equal(await tip({ AdminTipsEnabled: undefined }, [], read), null);
});

test('those dealt with, kept on the account', () => {
  assert.deepEqual(seenTips(null), []);
  assert.deepEqual(seenTips({ CustomPrefs: { seen: 'not json' } }), []);
  const body = seenTipsBody(['downloads'], 'keepTimes');
  assert.deepEqual(seenTips(body), ['downloads', 'keepTimes']);
  assert.deepEqual(seenTips(seenTipsBody(['downloads'], 'downloads')), ['downloads']);
});
