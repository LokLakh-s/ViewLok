// Playback events from Jellyfin's session snapshots, with JellyCrowd's way of counting the time
// watched (PlaybackHistoryEntryPoint.cs: the gap since the previous update is added unless the
// playback is now paused, each gap capped at 5 min).
//
// Run with: npm test

import { MAX_GAP_MS, PlaybackTracker } from '../src/watch/playback.js';
import { assert, run, test } from './helpers/harness.js';

const USER = 'A1B2C3D4-0000-0000-0000-000000000001';
const userId = 'a1b2c3d4000000000000000000000001';

function session(id: string, playing: { item: string; pos?: number; paused?: boolean; series?: boolean } | null, user = USER) {
  return {
    Id: id, UserId: user, UserName: 'viewer', Client: 'Jellyfin Android', DeviceId: `dev-${id}`, DeviceName: 'Phone',
    NowPlayingItem: playing ? {
      Id: playing.item, Name: 'Ep', Type: playing.series ? 'Episode' : 'Movie',
      ...(playing.series ? { SeriesId: 'f'.repeat(32), SeriesName: 'Show', ParentIndexNumber: 2, IndexNumber: 7 } : {}),
    } : undefined,
    PlayState: playing ? { PositionTicks: playing.pos ?? 0, IsPaused: playing.paused ?? false } : { IsPaused: false },
  };
}

const ITEM = 'b'.repeat(32);
const OTHER = 'c'.repeat(32);

test('start, progress, stop: one playback of another app', () => {
  let now = 0;
  const t = new PlaybackTracker({ now: () => now, progressEveryMs: 60_000 });
  let events = t.update([session('s1', { item: ITEM, series: true })]);
  assert.equal(events.length, 1);
  const start = events[0]!;
  assert.equal(start.kind, 'playback-started');
  assert.equal(start.userId, userId);
  assert.equal(start.client, 'Jellyfin Android');
  assert.deepEqual([start.item.type, start.item.seriesId, start.item.season, start.item.episode], ['Episode', 'f'.repeat(32), 2, 7]);

  now = 2000;
  assert.deepEqual(t.update([session('s1', { item: ITEM, pos: 2e7, series: true })]), [], 'progress throttled');
  now = 61_000;
  events = t.update([session('s1', { item: ITEM, pos: 6e8, series: true })]);
  assert.equal(events[0]!.kind, 'playback-progress');
  assert.equal(events[0]!.watchedMs, 61_000);
  assert.equal(events[0]!.positionTicks, 6e8);

  now = 70_000;
  events = t.update([session('s1', null)]);
  assert.equal(events[0]!.kind, 'playback-stopped');
  assert.equal(events[0]!.watchedMs, 9000);
  assert.equal(events[0]!.totalWatchedMs, 70_000);
  assert.equal(t.active, 0);
});

test('pauses: the gap is added only when the new state is playing (as JellyCrowd)', () => {
  let now = 0;
  const t = new PlaybackTracker({ now: () => now });
  t.update([session('s1', { item: ITEM })]);
  now = 10_000;
  let events = t.update([session('s1', { item: ITEM, paused: true })]);
  assert.equal(events[0]!.kind, 'playback-progress', 'a pause is reported at once');
  assert.equal(events[0]!.paused, true);
  assert.equal(events[0]!.watchedMs, 0, 'the gap before a paused update is not counted');
  now = 40_000;
  events = t.update([session('s1', { item: ITEM, paused: false })]);
  assert.equal(events[0]!.watchedMs, 30_000, 'the gap before a playing update is');
  now = 50_000;
  events = t.update([]);
  assert.equal(events[0]!.kind, 'playback-stopped', 'a session gone stops its playback');
  assert.equal(events[0]!.totalWatchedMs, 40_000);
});

test('a gap is capped at 5 minutes (socket down a long while)', () => {
  let now = 0;
  const t = new PlaybackTracker({ now: () => now });
  t.update([session('s1', { item: ITEM })]);
  now = 3_600_000;
  const events = t.update([session('s1', { item: ITEM })]);
  assert.equal(events[0]!.watchedMs, MAX_GAP_MS);
});

test('another title on the same session: the first stops, the second starts', () => {
  let now = 0;
  const t = new PlaybackTracker({ now: () => now });
  t.update([session('s1', { item: ITEM })]);
  now = 5000;
  const events = t.update([session('s1', { item: OTHER })]);
  assert.deepEqual(events.map((e) => [e.kind, e.item.id]), [['playback-stopped', ITEM], ['playback-started', OTHER]]);
  assert.equal(events[0]!.totalWatchedMs, 5000);
});

test('sessions without a user (API keys) or playing nothing are ignored; several sessions apart', () => {
  let now = 0;
  const t = new PlaybackTracker({ now: () => now });
  const events = t.update([
    session('key', { item: ITEM }, '00000000-0000-0000-0000-000000000000'),
    { Id: 'nouser', NowPlayingItem: { Id: ITEM } },
    session('s1', null),
    session('s2', { item: ITEM }),
    session('s3', { item: OTHER }),
    'garbage',
  ]);
  assert.deepEqual(events.map((e) => e.sessionId).sort(), ['s2', 's3']);
  now = 1000;
  assert.deepEqual(t.update('not a list').map((e) => e.kind), ['playback-stopped', 'playback-stopped']);
});

await run();
