// The player's additions of 02/10/2026: how the picture fills the screen (kept on the device), when the video
// ends, the subtitle offset and repeat (the controller), and ViewLok's subtitle calls (lib/subtitles.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endsAt, pictureBox, readPictureFit, writePictureFit } from '@/lib/playback/display';
import { createSubtitlesClient, SubtitleCallError } from '@/lib/subtitles';
import { memoryStore } from '@/lib/storage';

test('the picture: Auto by default, the choice kept on the device; where the picture sits for the subtitles', () => {
  const store = memoryStore();
  assert.equal(readPictureFit(store), 'contain');
  writePictureFit('cover', store);
  assert.equal(readPictureFit(store), 'cover');
  writePictureFit('contain', store);
  assert.deepEqual(store.dump(), {}, 'Auto: nothing kept');
  store.set('lokview.pictureFit', 'zoom');
  assert.equal(readPictureFit(store), 'contain', 'an unknown value: Auto');
  // A 2.39:1 film on a 16:9 screen: black bands under and above in Auto, none when filling.
  assert.deepEqual(pictureBox('contain', { width: 1920, height: 804 }, { width: 1600, height: 900 }), { width: 1600, height: 670, below: 115, aside: 0 });
  assert.deepEqual(pictureBox('cover', { width: 1920, height: 804 }, { width: 1600, height: 900 }), { width: 1600, height: 900, below: 0, aside: 0 });
  // A 4:3 one: bands on the sides.
  assert.deepEqual(pictureBox('contain', { width: 1440, height: 1080 }, { width: 1600, height: 900 }), { width: 1200, height: 900, below: 0, aside: 200 });
});

test('when it ends: now plus what is left (nothing left: now)', () => {
  const now = new Date('2026-10-02T20:00:00Z');
  assert.equal(endsAt(now, 5400).toISOString(), '2026-10-02T21:30:00.000Z');
  assert.equal(endsAt(now, -3).toISOString(), now.toISOString());
});

test('ViewLok\'s subtitle calls: the insights by index, the search, an addition; a refusal carries its status', async () => {
  const calls: string[] = [];
  const client = createSubtitlesClient({
    authorization: () => 'MediaBrowser Token="t"', base: '/lokview-api',
    fetchFn: async (url, init) => {
      calls.push(`${init?.method} ${url}${init?.body ? ` ${String(init.body)}` : ''}`);
      if (url.includes('/Insights/')) return Response.json({ Tracks: [{ Index: 3, Language: 'fre', HearingImpaired: false }, { Index: 4, HearingImpaired: true, MachineTranslated: true }] });
      if (url.includes('/Search/')) return Response.json([{ Id: 'os-1', Name: 'x.srt' }]);
      return url.includes('/Download/blocked') ? new Response('', { status: 429 }) : new Response(null, { status: 204 });
    },
  });
  assert.deepEqual(await client.insights('item 1', 'src'), { 3: { language: 'fre', hearingImpaired: false }, 4: { language: null, hearingImpaired: true, machineTranslated: true } });
  assert.deepEqual(await client.search('item', 'fre'), [{ Id: 'os-1', Name: 'x.srt' }]);
  await client.download('item', 'os-1');
  await assert.rejects(client.download('blocked', 'os-2'), (e: unknown) => e instanceof SubtitleCallError && e.status === 429);
  assert.deepEqual(calls, [
    'GET /lokview-api/Subtitles/Insights/item%201?mediaSourceId=src',
    'GET /lokview-api/Subtitles/Search/item?language=fre',
    'POST /lokview-api/Subtitles/Download/item {"SubtitleId":"os-1"}',
    'POST /lokview-api/Subtitles/Download/blocked {"SubtitleId":"os-2"}',
  ]);
});
