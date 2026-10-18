import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notificationRequest, notificationTarget, notificationTone, type UserNotification } from '@/lib/jellycrowd/notifications';
import { requestFocusHref } from '@/lib/jellycrowd/routes';
import type { RequestRecord } from '@/lib/jellycrowd/types';

const note = (o: Partial<UserNotification>): UserNotification => ({
  Id: 'n1', UserId: 'u', Event: 'Available', Title: 'Dune', Message: '…', CreatedAt: '2026-10-09T12:00:00Z', Read: false, ...o,
});
const req = (o: Partial<RequestRecord>): RequestRecord => ({
  Id: 'r1', UserId: 'u', TmdbId: 693134, MediaType: 'movie', Title: 'Dune : Deuxième partie', PosterPath: '/dune.jpg', PresentEpisodes: 0,
  Status: 'Approved', HeldForQuota: false, RequestedAt: '2026-10-01T10:00:00Z', ...o,
} as RequestRecord);

test('a title arrived: the library item once there, else its catalogue page; no request known: "Mes demandes"', () => {
  const there = req({ Status: 'Available', JellyfinItemId: 'abc', AvailableAt: '2026-10-09T11:59:00Z' });
  assert.deepEqual(notificationTarget(note({ PosterPath: '/dune.jpg' }), [there]), { kind: 'page', href: '/item/abc', place: 'item' });
  assert.deepEqual(notificationTarget(note({ Event: 'AvailableReleased', PosterPath: '/dune.jpg' }), [req({})]),
    { kind: 'page', href: '/discover/movie/693134', place: 'title' });
  assert.deepEqual(notificationTarget(note({ PosterPath: '/other.jpg', Title: 'Autre' }), [there]), { kind: 'page', href: '/my-media', place: 'requests' });
});

test('a decision: that request in "Mes médias" (?focus=; « Mes demandes » joined it on 22/10/2026), found by its poster, else by its title', () => {
  const r = req({ Id: 'r 7', Status: 'Denied', PosterPath: undefined });
  assert.deepEqual(notificationTarget(note({ Event: 'Denied', Title: 'dune : deuxième PARTIE ' }), [r]),
    { kind: 'page', href: '/my-media?focus=r%207', place: 'requests' });
  assert.deepEqual(notificationTarget(note({ Event: 'Failed', Title: 'Inconnu' }), [r]), { kind: 'page', href: '/my-media', place: 'requests' });
  assert.equal(requestFocusHref(null), '/my-media');
});

test('several requests of a title (seasons): the one whose status fits, then the nearest in time', () => {
  const s1 = req({ Id: 's1', MediaType: 'tv', Season: 1, Status: 'Available', JellyfinItemId: 'i1', AvailableAt: '2026-09-01T10:00:00Z' });
  const s2 = req({ Id: 's2', MediaType: 'tv', Season: 2, Status: 'Available', JellyfinItemId: 'i2', AvailableAt: '2026-10-09T11:58:00Z' });
  const s3 = req({ Id: 's3', MediaType: 'tv', Season: 3, Status: 'Approved', DecidedAt: '2026-10-09T11:59:30Z' });
  assert.equal(notificationRequest(note({ PosterPath: '/dune.jpg' }), [s1, s2, s3])?.Id, 's2', 'arrived: an available one, the nearest');
  assert.equal(notificationRequest(note({ Event: 'Approved', PosterPath: '/dune.jpg' }), [s1, s2, s3])?.Id, 's3');
  assert.equal(notificationRequest(note({ Event: 'Decision', PosterPath: '/dune.jpg', CreatedAt: '2026-09-01T10:01:00Z' }), [s1, s2, s3])?.Id, 's1',
    'no status to prefer: the nearest in time');
});

test('a release of a liked title (10/11/2026): the title on ViewLok, else its page in the catalogue; the heart', () => {
  assert.deepEqual(notificationTarget(note({ Event: 'LikedRelease', RefId: 'tv:95396' }), []), { kind: 'page', href: '/discover/tv/95396', place: 'title' });
  assert.deepEqual(notificationTarget(note({ Event: 'LikedRelease', RefId: '0123456789abcdef0123456789abcdef' }), []),
    { kind: 'page', href: '/item/0123456789abcdef0123456789abcdef', place: 'item' });
  assert.equal(notificationTarget(note({ Event: 'LikedRelease', RefId: undefined }), []), null);
  assert.equal(notificationTone('LikedRelease'), 'liked');
});

test('polls, reports, storage; a general notice opens nothing', () => {
  assert.deepEqual(notificationTarget(note({ Event: 'Poll', RefId: 'p1' }), []), { kind: 'poll', pollId: 'p1' });
  assert.deepEqual(notificationTarget(note({ Event: 'Report' }), []), { kind: 'page', href: '/admin/moderation', place: 'reports' });
  // A brick's place out of the app (an https:// address): in the browser.
  const elsewhere = { Written: { href: 'https://example.org/read/', place: 'written', tone: 'report' as const } };
  assert.deepEqual(notificationTarget(note({ Event: 'Written' }), [], elsewhere), { kind: 'outside', url: 'https://example.org/read/' });
  assert.equal(notificationTone('Written', elsewhere), 'report');
  assert.deepEqual(notificationTarget(note({ Event: 'QuotaExpiry' }), []), { kind: 'page', href: '/my-media', place: 'myMedia' });
  // A download left held back at import (15/11/2026): Demandes › Torrents, a warning.
  assert.deepEqual(notificationTarget(note({ Event: 'ImportBlocked', RefId: 'sonarr:W1' }), [req({})]), { kind: 'page', href: '/admin/requests/torrents', place: 'torrents' });
  assert.equal(notificationTone('ImportBlocked'), 'warn');
  // A title Jellyfin took for another one (10/12/2026): its page, where « … › Identifier » is; a warning.
  const misidentified = notificationTarget(note({ Event: 'Misidentified', RefId: 'b1b2296f97793765fb4127f004fe5041' }), [req({})]);
  assert.equal(misidentified?.kind === 'page' && misidentified.place, 'item');
  assert.match(misidentified?.kind === 'page' ? String(misidentified.href) : '', /b1b2296f97793765fb4127f004fe5041/);
  assert.equal(notificationTarget(note({ Event: 'Misidentified', RefId: 'nope' }), [req({})]), null);
  assert.equal(notificationTone('Misidentified'), 'warn');
  // The account has no e-mail (every 14 days, 20/11/2026): the field that gives it one.
  assert.deepEqual(notificationTarget(note({ Event: 'AccountEmail', RefId: 'account-email' }), [req({})]), { kind: 'page', href: '/settings/notifications', place: 'emailSettings' });
  assert.equal(notificationTone('AccountEmail'), 'warn');
  assert.equal(notificationTarget(note({ Event: 'None', Title: 'Stockage', PosterPath: undefined }), [req({})]), null);
  // A title given by an administrator (None): that title in the library.
  assert.deepEqual(notificationTarget(note({ Event: 'None' , PosterPath: '/dune.jpg' }), [req({ Status: 'Available', JellyfinItemId: 'x' })]),
    { kind: 'page', href: '/item/x', place: 'item' });
});
