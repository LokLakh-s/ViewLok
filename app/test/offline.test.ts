// Watching without the network (lib/offline/model.ts, 21/10/2026): files named after the item, the text tracks kept,
// the 30 days, Android's states, "the next 3 episodes", the positions sent back.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aheadPlan, daysLeft, expired, expiresAt, folderOf, KEEP_DAYS, recordPath, safeId, stateOf, subtitlePath, subtitleTracks, subtitleUrl, unsynced,
  userDataBody, videoPath, type EpisodeRef, type OfflineCopy,
} from '@/lib/offline/model';

const ID = '0123456789abcdef0123456789abcdef';
const DAY = 86_400_000;

test('names: a folder per item, never anything else; the video after its container', () => {
  assert.equal(safeId('01234567-89AB-CDEF-0123-456789ABCDEF'), ID);
  assert.equal(safeId('../../etc'), null);
  assert.equal(folderOf('../x'), 'items/invalid');
  assert.equal(recordPath(ID), `items/${ID}/copy.json`);
  assert.equal(videoPath(ID, 'mkv'), `items/${ID}/video.mkv`);
  assert.equal(videoPath(ID, 'mov,mp4,m4a,3gp,3g2,mj2'), `items/${ID}/video.mov`);
  assert.equal(videoPath(ID, null), `items/${ID}/video.bin`);
});

test('subtitles: the text tracks, ASS and SSA as they are, the rest as WebVTT; pictures left in the file', () => {
  const tracks = subtitleTracks([
    { Index: 0, Type: 'Video' },
    { Index: 1, Type: 'Audio' },
    { Index: 2, Type: 'Subtitle', Codec: 'subrip', IsTextSubtitleStream: true, SupportsExternalStream: true },
    { Index: 3, Type: 'Subtitle', Codec: 'ass', IsTextSubtitleStream: true, SupportsExternalStream: true },
    { Index: 4, Type: 'Subtitle', Codec: 'PGSSUB', IsTextSubtitleStream: false, SupportsExternalStream: false },
  ]);
  assert.deepEqual(tracks, [{ index: 2, format: 'vtt' }, { index: 3, format: 'ass' }]);
  assert.equal(subtitlePath(ID, tracks[1]!), `items/${ID}/sub-3.ass`);
  assert.equal(subtitleUrl(ID, 'src', tracks[0]!), `/Videos/${ID}/src/Subtitles/2/0/Stream.vtt`);
});

test('30 days from the moment the file arrived; nothing runs before', () => {
  assert.equal(KEEP_DAYS, 30);
  const doneAt = '2026-10-21T10:00:00.000Z';
  assert.equal(expiresAt({ doneAt })!.toISOString(), '2026-11-20T10:00:00.000Z');
  assert.equal(expiresAt({ doneAt: null }), null);
  const t0 = Date.parse(doneAt);
  assert.equal(expired({ doneAt }, t0 + 29 * DAY), false);
  assert.equal(expired({ doneAt }, t0 + 30 * DAY), true);
  assert.equal(expired({ doneAt: null }, t0 + 99 * DAY), false);
  assert.equal(daysLeft({ doneAt }, t0), 30);
  assert.equal(daysLeft({ doneAt }, t0 + 29.5 * DAY), 0);
});

test('Android\'s states: queued, downloading with its share, waiting (network, Wi-Fi), done, failed or gone', () => {
  assert.deepEqual(stateOf(null, { size: 100 }), { state: 'queued', progress: null });
  assert.deepEqual(stateOf({ state: 'running', bytes: 25, total: -1 }, { size: 100 }), { state: 'downloading', progress: 0.25 });
  assert.deepEqual(stateOf({ state: 'running', bytes: 25, total: 50 }, { size: 100 }), { state: 'downloading', progress: 0.5 });
  assert.deepEqual(stateOf({ state: 'running', bytes: 25, total: -1 }, { size: null }), { state: 'downloading', progress: null });
  assert.deepEqual(stateOf({ state: 'paused', bytes: 10, total: 100 }, { size: 100 }), { state: 'waiting', progress: 0.1 });
  assert.deepEqual(stateOf({ state: 'done', bytes: 100, total: 100 }, { size: 100 }), { state: 'done', progress: 1 });
  assert.deepEqual(stateOf({ state: 'gone', bytes: 0, total: -1 }, { size: 100 }), { state: 'failed', progress: null });
});

const ep = (n: number, played = false, season = 1): EpisodeRef => ({ Id: `${season}${String(n).padStart(31, '0')}`, IndexNumber: n, ParentIndexNumber: season, UserData: { Played: played } });
const copy = (e: EpisodeRef, origin: OfflineCopy['origin'], played = false): Pick<OfflineCopy, 'itemId' | 'origin' | 'position'> =>
  ({ itemId: e.Id, origin, position: played ? { ticks: 0, played: true, at: '2026-10-21T10:00:00.000Z', synced: false } : null });

test('the next 3 episodes: after the last one watched, unwatched only, across seasons; the finished ones kept ahead erased', () => {
  const s1 = [ep(1, true), ep(2, true), ep(3), ep(4), ep(5), ep(6)];
  assert.deepEqual(aheadPlan(s1, []), { fetch: [ep(3).Id, ep(4).Id, ep(5).Id], drop: [] });
  // Nothing watched: the first three. Specials left out.
  assert.deepEqual(aheadPlan([ep(1, false, 0), ep(1), ep(2), ep(3), ep(4)], []).fetch, [ep(1).Id, ep(2).Id, ep(3).Id]);
  // Over a season's end.
  assert.deepEqual(aheadPlan([ep(1, true), ep(2), ep(1, false, 2), ep(2, false, 2)], []).fetch, [ep(2).Id, ep(1, false, 2).Id, ep(2, false, 2).Id]);
  // Episode 3 watched on the phone (not yet told to the server): 4, 5, 6; its copy kept ahead goes, the member's own stays.
  const plan = aheadPlan(s1, [copy(ep(3), 'ahead', true), copy(ep(4), 'ahead'), copy(ep(2), 'manual', true)]);
  assert.deepEqual(plan, { fetch: [ep(5).Id, ep(6).Id], drop: [ep(3).Id] });
  // Everything watched: nothing to fetch.
  assert.deepEqual(aheadPlan([ep(1, true), ep(2, true)], []), { fetch: [], drop: [] });
});

test('positions watched on the phone go to the server, oldest first, as Jellyfin\'s user data', () => {
  const at = (iso: string, synced: boolean) => ({ itemId: iso, position: { ticks: 5, played: false, at: iso, synced } }) as OfflineCopy;
  assert.deepEqual(unsynced([at('2026-10-21T12:00:00Z', false), at('2026-10-21T11:00:00Z', true), at('2026-10-21T10:00:00Z', false)]).map((c) => c.itemId),
    ['2026-10-21T10:00:00Z', '2026-10-21T12:00:00Z']);
  assert.deepEqual(userDataBody({ ticks: 600_000_000, played: false, at: '2026-10-21T10:00:00Z', synced: false }),
    { PlaybackPositionTicks: 600_000_000, Played: false, LastPlayedDate: '2026-10-21T10:00:00Z' });
  assert.deepEqual(userDataBody({ ticks: 600_000_000, played: true, at: '2026-10-21T10:00:00Z', synced: false }),
    { PlaybackPositionTicks: 0, Played: true, LastPlayedDate: '2026-10-21T10:00:00Z' });
});
