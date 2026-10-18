// « Mauvais média » (lib/badMedia.ts, 12/11/2026): the menu's flag (not for a child), a report's title and episodes,
// what a refusal means, where the bell's notices open (an administrator's: Modération; a member's: Réglages › Médias
// signalés) and how they read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badMediaRefusal, badMediaTitle, episodeCode } from '@/lib/badMedia';
import { resolveAccess } from '@/lib/jellycrowd/access';
import { JellyCrowdError } from '@/lib/jellycrowd/client';
import { notificationTarget, notificationTone } from '@/lib/jellycrowd/notifications';

const ok = (value: unknown) => ({ ok: true as const, value }) as never;

test('the flag: ViewLok\'s server says so, never for a child', () => {
  const access = (v: Record<string, unknown>) => resolveAccess(ok({}), ok({ Visible: true, ...v }));
  const member = access({ BadMedia: true });
  assert.equal(member.kind === 'visible' && member.badMedia, true);
  const child = access({ BadMedia: true, IsChild: true });
  assert.equal(child.kind === 'visible' && child.badMedia, undefined);
  assert.equal((access({}) as { badMedia?: boolean }).badMedia, undefined);
});

test('a report\'s title: the movie, or the show with its episode; a pack\'s episodes', () => {
  assert.equal(badMediaTitle({ Title: 'Dune' }), 'Dune');
  assert.equal(badMediaTitle({ Title: 'Dark', Season: 1, Episode: 2 }), 'Dark · S1E2');
  assert.equal(badMediaTitle({ Title: 'Dark', Season: 1 }), 'Dark');
  assert.deepEqual([{ Season: 1, Episode: 3 }, { Season: 2, Episode: 10 }, {}].map(episodeCode), ['S1E3', 'S2E10', '']);
});

test('what a refused report means: another just did it, not downloaded here, its torrent unknown, Radarr/Sonarr away', () => {
  assert.equal(badMediaRefusal(new JellyCrowdError(409, '/BadMedia', 'already')), 'already');
  assert.equal(badMediaRefusal(new JellyCrowdError(422, '/BadMedia', 'not_downloaded')), 'not_downloaded');
  assert.equal(badMediaRefusal(new JellyCrowdError(422, '/BadMedia', 'no_torrent')), 'no_torrent');
  assert.equal(badMediaRefusal(new JellyCrowdError(503, '/BadMedia', 'Radarr or Sonarr cannot be reached')), 'unavailable');
  assert.equal(badMediaRefusal(new Error('network')), 'other');
});

test('the bell: an administrator\'s notice opens Modération, a member\'s Réglages › Médias signalés; both a warning', () => {
  const n = (Event: string) => ({ Id: '1', Event, Title: 'Dune', Message: '', CreatedAt: '2026-11-12T10:00:00Z', IsRead: false, RefId: '7' }) as never;
  assert.deepEqual(notificationTarget(n('BadMedia'), []), { kind: 'page', href: '/admin/moderation', place: 'reports' });
  assert.deepEqual(notificationTarget(n('BadMediaMine'), []), { kind: 'page', href: '/settings/bad-media', place: 'badMedia' });
  assert.deepEqual([notificationTone('BadMedia'), notificationTone('BadMediaMine')], ['warn', 'warn']);
});
