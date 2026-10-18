// "TV en direct" (lib/liveTv.ts, asked 18/10/2026): the channels in the TNT's order, now and next, how far a
// programme is, the guide's window and rows, the channels around one (the player's channel up and down), and what
// the player asks Jellyfin for a channel (lib/playback/stream.ts, progress.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BaseItem } from '@/lib/jellyfin/types';
import {
  channelsQuery, guideRow, guideWidth, guideWindow, guideX, neighbours, nowAndNext, programsByChannel, programsQuery, progressOf, sortChannels, timeMarks,
} from '@/lib/liveTv';
import { playbackInfoBody } from '@/lib/playback/stream';
import { playingPayload, stoppedPayload } from '@/lib/playback/progress';

const at = (hhmm: string) => Date.parse(`2026-10-18T${hhmm}:00Z`);
const program = (id: string, channel: string, from: string, to: string): BaseItem =>
  ({ Id: id, Name: id, ChannelId: channel, StartDate: new Date(at(from)).toISOString(), EndDate: new Date(at(to)).toISOString() });
const channel = (id: string, number?: string): BaseItem => ({ Id: id, Name: id, ChannelNumber: number });

test('the channels in the TNT\'s order: by number (2 before 13), then by name; those without one last', () => {
  const sorted = sortChannels([channel('rmc', '23'), channel('tf1', '1'), channel('x'), channel('bfm', '13'), channel('f2', '2'), channel('arte', '7')]);
  assert.deepEqual(sorted.map((c) => c.Id), ['tf1', 'f2', 'arte', 'bfm', 'rmc', 'x']);
});

test('now and next: the programme on the air, the first after it; between two, none now and the coming one', () => {
  const list = programsByChannel([
    program('news', 'tf1', '18:00', '18:30'), program('film', 'tf1', '18:30', '20:00'), program('late', 'tf1', '20:15', '21:00'),
    program('broken', 'tf1', '19:00', '19:00'), program('orphan', '', '18:00', '19:00'),
  ]).get('tf1')!;
  assert.deepEqual(list.map((p) => p.Id), ['news', 'film', 'late'], 'by start; none without times or a channel');
  const at1840 = nowAndNext(list, at('18:40'));
  assert.equal(at1840.now?.Id, 'film');
  assert.equal(at1840.next?.Id, 'late');
  const at2005 = nowAndNext(list, at('20:05'));
  assert.equal(at2005.now, null);
  assert.equal(at2005.next?.Id, 'late');
  assert.deepEqual(nowAndNext(list, at('22:00')), { now: null, next: null });
  assert.equal(progressOf(list[1]!, at('19:15')), 0.5);
  assert.equal(progressOf(list[1]!, at('21:00')), 1);
});

test('the guide\'s window from the half hour begun; each programme placed, cut at its edges; marks every half hour', () => {
  const w = guideWindow(at('18:47'), 2);
  assert.deepEqual(w, { start: at('18:30'), end: at('20:30') });
  assert.equal(guideWidth(w, 4), 480);
  assert.equal(guideX(w, at('19:00'), 4), 120);
  const row = guideRow([program('a', 't', '17:00', '18:45'), program('b', 't', '18:45', '20:00'), program('c', 't', '20:10', '22:00'), program('d', 't', '23:00', '23:30')], w, 4);
  assert.deepEqual(row.map((c) => [c.program.Id, c.left, c.width, c.cutStart, c.cutEnd]), [
    ['a', 0, 60, true, false], ['b', 60, 300, false, false], ['c', 400, 80, false, true],
  ]);
  assert.deepEqual(timeMarks(w, 30).map((m) => new Date(m).toISOString().slice(11, 16)), ['18:30', '19:00', '19:30', '20:00']);
});

test('channel up and down: the channels around one, going round; nothing for a lone or unknown channel', () => {
  const list = [channel('tf1', '1'), channel('f2', '2'), channel('f3', '3')];
  assert.deepEqual(Object.values(neighbours(list, 'f2')).map((c) => c?.Id), ['tf1', 'f3']);
  assert.deepEqual(Object.values(neighbours(list, 'f3')).map((c) => c?.Id), ['f2', 'tf1']);
  assert.deepEqual(neighbours(list, 'nope'), { previous: null, next: null });
  assert.deepEqual(neighbours([channel('tf1', '1')], 'tf1'), { previous: null, next: null });
});

test('what is asked of Jellyfin: every channel with what it shows; the programmes of a window by start, light', () => {
  assert.deepEqual(channelsQuery('u1'), { userId: 'u1', addCurrentProgram: true, enableImages: true, imageTypeLimit: 1, enableImageTypes: ['Primary'], enableUserData: true });
  assert.deepEqual(programsQuery({ userId: 'u1', from: at('18:00'), to: at('20:00'), channelIds: ['tf1'] }), {
    userId: 'u1', minEndDate: '2026-10-18T18:00:00.000Z', maxStartDate: '2026-10-18T20:00:00.000Z', channelIds: ['tf1'],
    sortBy: ['StartDate'], sortOrder: ['Ascending'], enableImages: false, enableUserData: false, enableTotalRecordCount: false,
  });
});

test('the player and a channel: Jellyfin opens its stream (no source, no start); the reports name it, no seeking', () => {
  const base = { userId: 'u1', mediaSourceId: 'tf1', audioIndex: null, subtitleIndex: -1, startTicks: 0, maxBitrate: 1, profile: {} as never, enableDirectPlay: true };
  const live = playbackInfoBody({ ...base, live: true });
  assert.equal(live.AutoOpenLiveStream, true);
  assert.equal('MediaSourceId' in live, false);
  assert.equal('StartTimeTicks' in live, false);
  // Never the tuner's stream as it is: Jellyfin's HLS (TF1 offered for direct play, nothing played in Firefox).
  assert.equal(live.EnableDirectPlay, false);
  assert.equal(live.EnableDirectStream, false);
  const film = playbackInfoBody(base);
  assert.equal(film.AutoOpenLiveStream, false);
  assert.equal('EnableDirectPlay' in film, false);
  assert.equal(film.MediaSourceId, 'tf1');
  const snapshot = { itemId: 'tf1', mediaSourceId: 's', playSessionId: 'p', playMethod: 'Transcode' as const, positionSeconds: 12, paused: false, muted: false, volume: 1, audioIndex: null, subtitleIndex: -1 };
  const playing = playingPayload({ ...snapshot, liveStreamId: 'ls1' });
  assert.equal(playing.LiveStreamId, 'ls1');
  assert.equal(playing.CanSeek, false);
  assert.equal(stoppedPayload({ ...snapshot, liveStreamId: 'ls1' }).LiveStreamId, 'ls1', 'Stopped closes it on the server');
  assert.equal('LiveStreamId' in playingPayload(snapshot), false);
  assert.equal(playingPayload(snapshot).CanSeek, true);
});
