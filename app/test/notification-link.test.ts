// A notification tapped on the phone (lib/notificationLink.ts, app/(app)/notification/[id].tsx): the administrator's
// idea #28, 24/11/2026.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJellyCrowdClient } from '@/lib/jellycrowd/client';
import { notificationsApi, type UserNotification } from '@/lib/jellycrowd/notifications';
import type { RequestRecord } from '@/lib/jellycrowd/types';
import { onBellRequest, requestBell, tappedWay, type BellRequest } from '@/lib/notificationLink';

const note = (o: Partial<UserNotification>): UserNotification => ({
  Id: 'n1', UserId: 'u', Event: 'Available', Title: 'Dune', Message: '…', CreatedAt: '2026-10-09T12:00:00Z', Read: false, ...o,
});
const there = { Id: 'r1', UserId: 'u', TmdbId: 693134, MediaType: 'movie', Title: 'Dune', PosterPath: '/dune.jpg', PresentEpisodes: 0,
  Status: 'Available', HeldForQuota: false, RequestedAt: '2026-10-01T10:00:00Z', JellyfinItemId: 'abc', AvailableAt: '2026-10-09T11:59:00Z' } as RequestRecord;

test('a tapped notification: the bell\'s way (the media arrived: its page); a poll, or no way, or gone: the bell opens it', () => {
  assert.deepEqual(tappedWay(note({ PosterPath: '/dune.jpg' }), [there]), { page: { kind: 'page', href: '/item/abc', place: 'item' } });
  assert.deepEqual(tappedWay(note({ Event: 'Poll', RefId: 'p7' }), []), { bell: { pollId: 'p7' } });
  assert.deepEqual(tappedWay(note({ Event: 'Unknown event' }), []), { bell: { bell: true } });
  assert.deepEqual(tappedWay(undefined, [there]), { bell: { bell: true } }, 'gone from the bell');
});

test('the bell\'s state asked to open: at once when it listens, else kept for it, once', () => {
  const got: BellRequest[] = [];
  requestBell({ pollId: 'p1' });
  const stop = onBellRequest((r) => got.push(r));
  assert.deepEqual(got, [{ pollId: 'p1' }], 'kept until it listened');
  requestBell({ bell: true });
  assert.deepEqual(got, [{ pollId: 'p1' }, { bell: true }]);
  stop();
  const later: BellRequest[] = [];
  onBellRequest((r) => later.push(r))();
  assert.deepEqual(later, [], 'given once');
});

test('one entry read: POST JellyCrowd/Notifications/Mine/Read/{id}', async () => {
  const seen: string[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    seen.push(`${init.method} ${new URL(String(url)).pathname}`);
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  const c = createJellyCrowdClient({ baseUrl: 'https://tv.example', authorization: () => 'MediaBrowser Token="t"', fetchFn });
  await notificationsApi.markRead(c, 'a b');
  assert.deepEqual(seen, ['POST /JellyCrowd/Notifications/Mine/Read/a%20b']);
});
