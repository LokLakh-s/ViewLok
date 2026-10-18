// Subtitles translated live by ViewLok's server (asked 17/11/2026, lib/subtitleTranslation.ts): the cues kept as they
// come and told to the engine, asked every few seconds with where the member watches, until the file is done; the
// gateway's calls.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feedTranslation, liveCueStore, TRANSLATION_POLL_MS } from '@/lib/subtitleTranslation';
import { createSubtitlesClient, SubtitleCallError, type TranslatedCues } from '@/lib/subtitles';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test('the cues as they come: all known, each new lot told; nothing told for an empty lot', () => {
  const store = liveCueStore();
  const told: number[] = [];
  const stop = store.subscribe((added) => told.push(added.length));
  store.add([{ start: 1, end: 2, text: 'Un' }]);
  store.add([]);
  store.add([{ start: 3, end: 4, text: 'Deux' }, { start: 5, end: 6, text: '<i>Trois</i>' }]);
  stop();
  store.add([{ start: 7, end: 8, text: 'Quatre' }]);
  assert.deepEqual(told, [1, 2]);
  assert.equal(store.size(), 4);
  assert.deepEqual(store.cues().map((c) => c.text), ['Un', 'Deux', '<i>Trois</i>', 'Quatre']);
});

test('the feed: since the last Seq, where the member watches; every few seconds until done; stop() ends it', async () => {
  const asked: [number, number][] = [];
  const answers: TranslatedCues[] = [
    { Status: 'running', Progress: 0.2, Seq: 8, Cues: [{ Start: 60, End: 64, Text: 'FR 12' }] },
    { Status: 'running', Progress: 0.5, Seq: 20, Cues: [] },
    { Status: 'done', Progress: 1, Seq: 40, Cues: [{ Start: 0, End: 4, Text: 'FR 0' }] },
  ];
  const timers: { fn: () => void; ms: number }[] = [];
  const store = liveCueStore();
  const progress: number[] = [];
  let done = 0;
  let position = 61;
  feedTranslation({
    cuesSince: async (since, at) => { asked.push([since, at]); return answers.shift()!; },
    store, position: () => position, onProgress: (p) => progress.push(p), onDone: () => done++, onError: () => assert.fail('no error'),
    setTimer: (fn, ms) => timers.push({ fn, ms }), clearTimer: () => {},
  });
  await flush();
  assert.deepEqual(asked, [[0, 61]]);
  assert.equal(timers[0]!.ms, TRANSLATION_POLL_MS);
  position = 300;
  timers.shift()!.fn();
  await flush();
  timers.shift()!.fn();
  await flush();
  assert.deepEqual(asked, [[0, 61], [8, 300], [20, 300]], 'since the last Seq, where the member is now');
  assert.deepEqual(progress, [0.2, 0.5, 1]);
  assert.equal(done, 1);
  assert.equal(timers.length, 0, 'nothing more asked once done');
  assert.deepEqual(store.cues().map((c) => c.text), ['FR 12', 'FR 0']);

  // Stopped (another track chosen): nothing more asked, nothing told.
  const later: (() => void)[] = [];
  let calls = 0;
  const feed = feedTranslation({
    cuesSince: async () => { calls++; return { Status: 'running', Progress: 0, Seq: 0, Cues: [] }; },
    store: liveCueStore(), position: () => 0, onProgress: () => {}, onDone: () => assert.fail('not done'), onError: () => assert.fail('no error'),
    setTimer: (fn) => later.push(fn), clearTimer: () => later.splice(0),
  });
  await flush();
  feed.stop();
  assert.equal(later.length, 0);
  assert.equal(calls, 1);
});

test('the feed: the server giving up, or ten failed calls in a row, end it with an error', async () => {
  let errors = 0;
  feedTranslation({
    cuesSince: async () => ({ Status: 'failed', Progress: 0.3, Seq: 3, Cues: [] }),
    store: liveCueStore(), position: () => 0, onProgress: () => {}, onDone: () => assert.fail('not done'), onError: () => errors++,
    setTimer: () => assert.fail('nothing more asked'),
  });
  await flush();
  assert.equal(errors, 1);
  const timers: (() => void)[] = [];
  let calls = 0;
  feedTranslation({
    cuesSince: async () => { calls++; throw new SubtitleCallError(0); },
    store: liveCueStore(), position: () => 0, onProgress: () => {}, onDone: () => assert.fail('not done'), onError: () => errors++,
    setTimer: (fn) => timers.push(fn),
  });
  for (let i = 0; i < 12; i++) {
    await flush();
    timers.shift()?.();
  }
  await flush();
  assert.deepEqual([calls, errors], [10, 2]);
});

test('the gateway\'s translation calls: whether a video can be, starting from a position, the cues since a Seq', async () => {
  const calls: string[] = [];
  const client = createSubtitlesClient({
    authorization: () => 'MediaBrowser Token="t"', base: '/lokview-api',
    fetchFn: async (url, init) => {
      calls.push(`${init?.method} ${url}${init?.body ? ` ${String(init.body)}` : ''}`);
      if (url.includes('/Cues')) return Response.json({ Status: 'running', Progress: 0.1, Seq: 8, Cues: [] });
      if (url.includes('/Translation/french')) return new Response('', { status: 409 });
      return Response.json({ Possible: true, SourceLanguage: 'eng' });
    },
  });
  assert.deepEqual(await client.translation('item', 'src'), { Possible: true, SourceLanguage: 'eng' });
  await client.translate('item', 'src', 61.25);
  assert.equal((await client.translatedCues('item', 8, 61.25)).Seq, 8);
  await assert.rejects(client.translate('french', 'src', 0), (e: unknown) => e instanceof SubtitleCallError && e.status === 409);
  assert.deepEqual(calls, [
    'GET /lokview-api/Subtitles/Translation/item?mediaSourceId=src',
    'POST /lokview-api/Subtitles/Translation/item {"MediaSourceId":"src","Position":61.25}',
    'GET /lokview-api/Subtitles/Translation/item/Cues?since=8&position=61.3',
    'POST /lokview-api/Subtitles/Translation/french {"MediaSourceId":"src","Position":0}',
  ]);
});
