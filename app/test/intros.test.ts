// The server's intros (lib/intros.ts; the server: gateway/src/intros/): which play before which item and how a playback
// starts, the switches asked once a minute at most; for an administrator (lib/jellycrowd/admin/intros.ts), what a file
// must be before it is sent, a length, a refusal by its status.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { forgetLocalIntros, introsBefore, introsFit, introsMayPlay, introStalled, introUrl, INTRO_STALL_MS, loadLocalIntros, type LocalIntrosDto } from '../src/lib/intros';
import { introFileProblem, introLength, introRefusal } from '../src/lib/jellycrowd/admin/intros';
import type { JellyCrowdClient } from '../src/lib/jellycrowd/client';

const ON: LocalIntrosDto = {
  Enabled: true, OnMovies: true, OnFirstEpisode: true, NonSkippable: true, RandomizeSingle: false,
  Intros: [{ Id: 'a', Type: 'video/mp4', DurationSeconds: 6 }, { Id: 'b', Type: 'video/webm' }, { Id: 'c', Type: 'video/mp4' }],
};
const FROM_START = { startSeconds: 0, live: false, together: false, queueAt: null };
const film = { Type: 'Movie' };
const ids = (x: { Id: string }[]) => x.map((i) => i.Id);

test('which intros play before which item', () => {
  assert.deepEqual(ids(introsBefore(ON, film, FROM_START)), ['a', 'b', 'c'], 'all, in their order');
  assert.deepEqual(ids(introsBefore({ ...ON, RandomizeSingle: true }, film, FROM_START, () => 0.5)), ['b'], 'one, at random');
  assert.deepEqual(ids(introsBefore({ ...ON, RandomizeSingle: true }, film, FROM_START, () => 0.9999)), ['c']);
  assert.deepEqual(introsBefore({ ...ON, Enabled: false }, film, FROM_START), []);
  assert.deepEqual(introsBefore({ ...ON, Intros: [] }, film, FROM_START), []);
  assert.deepEqual(introsBefore(null, film, FROM_START), [], 'the server out of reach');
  assert.deepEqual(introsBefore(ON, null, FROM_START), [], 'the item unknown');

  assert.equal(introsFit(ON, film), true);
  assert.equal(introsFit({ ...ON, OnMovies: false }, film), false);
  assert.equal(introsFit(ON, { Type: 'Episode', ParentIndexNumber: 1, IndexNumber: 1 }), true, 'S01E01');
  assert.equal(introsFit(ON, { Type: 'Episode', ParentIndexNumber: 1, IndexNumber: 2 }), false);
  assert.equal(introsFit(ON, { Type: 'Episode', ParentIndexNumber: 2, IndexNumber: 1 }), false);
  assert.equal(introsFit({ ...ON, OnFirstEpisode: false }, { Type: 'Episode', ParentIndexNumber: 1, IndexNumber: 1 }), false);
  assert.equal(introsFit(ON, { Type: 'Video' }), false, 'a home video, a trailer: never');

  // Never when resuming, on a live channel, together, past the first place of a play queue.
  assert.equal(introsMayPlay(FROM_START), true);
  assert.equal(introsMayPlay({ ...FROM_START, startSeconds: 62 }), false);
  assert.equal(introsMayPlay({ ...FROM_START, live: true }), false);
  assert.equal(introsMayPlay({ ...FROM_START, together: true }), false);
  assert.equal(introsMayPlay({ ...FROM_START, queueAt: 0 }), true);
  assert.equal(introsMayPlay({ ...FROM_START, queueAt: 3 }), false);
  assert.deepEqual(introsBefore(ON, film, { ...FROM_START, startSeconds: 62 }), []);

  assert.equal(introUrl('/lokview-api', 'a b'), '/lokview-api/Intros/File/a%20b');
});

test('an intro that stops moving is passed, as none can be skipped by hand when locked', () => {
  const stalled = introStalled();
  assert.equal(stalled(0, 1000), false);
  assert.equal(stalled(0, 1000 + INTRO_STALL_MS - 1), false, 'still loading');
  assert.equal(stalled(0, 1000 + INTRO_STALL_MS), true, 'never started');
  assert.equal(stalled(0.4, 9500), false, 'it moves');
  assert.equal(stalled(0.9, 10_000), false);
  assert.equal(stalled(0.9, null), false, 'the page hidden: not counted');
  assert.equal(stalled(0.9, 60_000), false, 'seen again: the count starts over');
  assert.equal(stalled(0.9, 60_000 + INTRO_STALL_MS), true, 'stuck');
});

test('the switches: asked once a minute at most; a failure is no intro', async () => {
  forgetLocalIntros();
  let asked = 0;
  let answer: () => Promise<unknown> = async () => ON;
  const client = { get: async (path: string) => { asked++; assert.equal(path, '/Settings/LocalIntros'); return answer(); } } as unknown as JellyCrowdClient;
  assert.deepEqual(await loadLocalIntros(client, 1_000), ON);
  assert.deepEqual(await loadLocalIntros(client, 50_000), ON);
  assert.equal(asked, 1);
  answer = async () => { throw new Error('offline'); };
  assert.equal(await loadLocalIntros(client, 70_000), null);
  assert.equal(asked, 2);
  forgetLocalIntros();
  answer = async () => ON;
  assert.deepEqual(await loadLocalIntros(client, 71_000), ON);
  assert.equal(asked, 3);
  forgetLocalIntros();
});

test('an administrator\'s file: checked before it is sent; lengths; refusals', () => {
  const view = { Editable: true, MaxBytes: 200 * 1024 * 1024, MaxCount: 10, Intros: [] };
  assert.equal(introFileProblem({ name: 'Noël.MP4', size: 8_000_000 }, view), null);
  assert.equal(introFileProblem({ name: 'logo.webm', size: 1 }, view), null);
  assert.equal(introFileProblem({ name: 'clip.mov', size: 1 }, view), null);
  assert.equal(introFileProblem({ name: 'film.mkv', size: 1 }, view), 'type');
  assert.equal(introFileProblem({ name: 'sans-extension', size: 1 }, view), 'type');
  assert.equal(introFileProblem({ name: 'big.mp4', size: view.MaxBytes + 1 }, view), 'size');
  assert.equal(introFileProblem({ name: 'empty.mp4', size: 0 }, view), 'size');
  assert.equal(introFileProblem({ name: 'a.mp4', size: 1 }, { ...view, Intros: Array(10).fill({}) }), 'full');
  assert.equal(introFileProblem({ name: 'a.mp4', size: 1 }, { ...view, Editable: false }), 'notEditable');

  assert.equal(introLength(12.4), '0:12');
  assert.equal(introLength(65), '1:05');
  assert.equal(introLength(3725), '1:02:05');
  assert.equal(introLength(null), null);
  assert.equal(introLength(0), null);

  assert.equal(introRefusal(413), 'size');
  assert.equal(introRefusal(415), 'type');
  assert.equal(introRefusal(409), 'full');
  assert.equal(introRefusal(403), 'notEditable');
  assert.equal(introRefusal(502), null);
});
