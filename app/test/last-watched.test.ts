// Where a series picks up, and with which tracks: after the episode last watched (lib/lastWatched.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { episodesFromQuery, lastPlayedQuery } from '@/lib/jellyfin/api';
import type { JellyfinClient, RequestOptions } from '@/lib/jellyfin/client';
import type { BaseItem, QueryResult } from '@/lib/jellyfin/types';
import { comesRightAfter, homeNextUp, lastWatched, lastWatchedBySeries, lastWatchedTracks, seriesNext, SAME_MOMENT_MS } from '@/lib/lastWatched';

const DAY = 86_400_000;
const NOW = Date.parse('2026-11-21T20:00:00Z');
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();

/** An episode of `series`, season `s`, number `e`; seen (`played`), begun (`position`), dated `ago` ms back. */
function ep(series: string, s: number, e: number, o: { played?: boolean; position?: number; ago?: number } = {}): BaseItem {
  return {
    Id: `${series}-${s}-${e}`, Type: 'Episode', SeriesId: series, ParentIndexNumber: s, IndexNumber: e,
    UserData: { Played: o.played ?? false, PlaybackPositionTicks: o.position ?? 0, LastPlayedDate: o.ago === undefined ? null : at(o.ago) },
  };
}

/** A fake Jellyfin: `GET /Items` (the episodes last played, latest first), `/Shows/NextUp`, `/Shows/{id}/Episodes`, `/Items/{id}`. */
function fakeJellyfin(o: {
  played?: BaseItem[];
  nextUp?: BaseItem[] | 'fail';
  /** Each series' episodes in order. */
  episodes?: Record<string, BaseItem[]>;
  items?: Record<string, BaseItem>;
  failPlayed?: boolean;
}) {
  const calls: string[] = [];
  const client: JellyfinClient = {
    baseUrl: 'https://tv.example',
    async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
      const q = options.query ?? {};
      calls.push(`${method} ${path}${q.startItemId ? `?startItemId=${String(q.startItemId)}` : ''}${q.seriesId ? `?seriesId=${String(q.seriesId)}` : ''}`);
      const result = (items: BaseItem[]) => ({ Items: items, TotalRecordCount: items.length }) satisfies QueryResult<BaseItem> as T;
      if (path === '/Items') {
        if (o.failPlayed) throw new TypeError('fetch failed');
        const of = (o.played ?? []).filter((e) => !q.parentId || e.SeriesId === q.parentId);
        return result(of.slice(0, Number(q.limit)));
      }
      if (path === '/Shows/NextUp') {
        if (o.nextUp === 'fail') throw new TypeError('fetch failed');
        return result((o.nextUp ?? []).filter((e) => !q.seriesId || e.SeriesId === q.seriesId));
      }
      const shows = /^\/Shows\/([^/]+)\/Episodes$/.exec(path);
      if (shows) {
        const list = o.episodes?.[shows[1]!] ?? [];
        const from = list.findIndex((e) => e.Id === q.startItemId);
        return result(from < 0 ? [] : list.slice(from, from + Number(q.limit)));
      }
      const item = /^\/Items\/([^/]+)$/.exec(path);
      if (item && o.items?.[item[1]!]) return o.items[item[1]!] as T;
      throw new Error(`unexpected ${method} ${path}`);
    },
  };
  return { client, calls };
}

test('the queries: the episodes last played, latest first, without images; a series\' episodes from one on, as cards', () => {
  assert.deepEqual(lastPlayedQuery(12, 'show'), {
    parentId: 'show', recursive: true, includeItemTypes: ['Episode'], isMissing: false, sortBy: ['DatePlayed'], sortOrder: ['Descending'],
    enableUserData: true, enableImages: false, limit: 12, enableTotalRecordCount: false,
  });
  assert.equal(lastPlayedQuery(80).parentId, undefined);
  const from = episodesFromQuery('ep-4', 2);
  assert.deepEqual([from.startItemId, from.limit, from.isMissing, from.enableUserData], ['ep-4', 2, false, true]);
});

test('the episode last watched: seen or begun and dated; a quick look, a special, an undated one do not count', () => {
  const e4 = ep('a', 1, 4, { played: true, ago: 2 * DAY });
  const e5 = ep('a', 1, 5, { position: 9_000_000_000, ago: DAY });
  assert.equal(lastWatched([e4, e5]), e5, 'begun counts');
  // A look at E9 that kept no position (under Jellyfin's 5 %): dated, yet not watched.
  assert.equal(lastWatched([e4, ep('a', 1, 9, { ago: 1000 })]), e4);
  assert.equal(lastWatched([e4, { ...ep('a', 0, 1, { played: true, ago: 1000 }) }]), e4, 'specials left out');
  assert.equal(lastWatched([ep('a', 1, 1, { played: true })]), null, 'seen without a date');
  assert.equal(lastWatched([]), null);
});

test('dates within a minute are one moment: the furthest episode of a season marked seen at once is the last watched', () => {
  // E2 dated last, by half a second.
  const season = [1, 2, 3, 4].map((n) => ep('a', 2, n, { played: true, ago: DAY + (4 - n) * 10 - (n === 2 ? 500 : 0) }));
  assert.equal(lastWatched([...season].reverse())?.Id, 'a-2-4');
  // Two viewings an hour apart: the later one, even if it comes earlier in the series (watched again).
  const again = [ep('a', 1, 10, { played: true, ago: DAY }), ep('a', 1, 3, { played: true, ago: DAY - 3_600_000 })];
  assert.equal(lastWatched(again)?.Id, 'a-1-3');
  assert.ok(SAME_MOMENT_MS < 3_600_000);
});

test('each series\' episode last watched, the series watched latest first', () => {
  const list = [ep('a', 1, 2, { played: true, ago: 3 * DAY }), ep('b', 1, 7, { played: true, ago: DAY }), ep('a', 1, 3, { played: true, ago: 2 * DAY }), { ...ep('x', 1, 1, { played: true, ago: 10 }), SeriesId: undefined }];
  assert.deepEqual(lastWatchedBySeries(list).map((e) => e.Id), ['b-1-7', 'a-1-3']);
});

test('right after: the next number of the same season of the same series, a double episode\'s end counted', () => {
  assert.ok(comesRightAfter(ep('a', 1, 4), ep('a', 1, 5)));
  assert.ok(!comesRightAfter(ep('a', 1, 4), ep('a', 1, 6)));
  assert.ok(!comesRightAfter(ep('a', 1, 10), ep('a', 2, 1)), 'another season: asked');
  assert.ok(!comesRightAfter(ep('a', 1, 4), ep('b', 1, 5)));
  assert.ok(comesRightAfter({ ...ep('a', 1, 3), IndexNumberEnd: 4 }, ep('a', 1, 5)));
});

test('a series picks up after the episode last watched, not after the furthest one seen (the spoiler of 21/11/2026)', async () => {
  // Seen up to E10 last month; watched again from the start with someone, E3 last night: E4, not Jellyfin's E11.
  const episodes = { a: Array.from({ length: 12 }, (_, i) => ep('a', 1, i + 1)) };
  const again = fakeJellyfin({
    played: [ep('a', 1, 3, { played: true, ago: DAY }), ep('a', 1, 2, { played: true, ago: DAY + 3_600_000 }), ep('a', 1, 10, { played: true, ago: 30 * DAY })],
    nextUp: [ep('a', 1, 11)],
    episodes,
  });
  assert.equal((await seriesNext(again.client, 'a'))?.Id, 'a-1-4');
  assert.ok(again.calls.includes('GET /Shows/a/Episodes?startItemId=a-1-3'));

  // E6 seen ahead some day, E4 watched last: E5 (Jellyfin says E7).
  const ahead = fakeJellyfin({
    played: [ep('a', 1, 4, { played: true, ago: DAY }), ep('a', 1, 6, { played: true, ago: 5 * DAY })],
    nextUp: [ep('a', 1, 7)],
    episodes,
  });
  assert.equal((await seriesNext(ahead.client, 'a'))?.Id, 'a-1-5');
});

test('a series: Jellyfin\'s next episode when it is the one right after (no other call), when nothing was watched, when the series ends', async () => {
  const forward = fakeJellyfin({ played: [ep('a', 1, 4, { played: true, ago: DAY })], nextUp: [ep('a', 1, 5)] });
  assert.equal((await seriesNext(forward.client, 'a'))?.Id, 'a-1-5');
  assert.deepEqual(forward.calls, ['GET /Items', 'GET /Shows/NextUp?seriesId=a']);

  const fresh = fakeJellyfin({ played: [], nextUp: [ep('a', 1, 1)] });
  assert.equal((await seriesNext(fresh.client, 'a'))?.Id, 'a-1-1');

  // The last episode watched again: nothing after it, Jellyfin's answer (here none).
  const end = fakeJellyfin({ played: [ep('a', 1, 2, { played: true, ago: DAY })], nextUp: [], episodes: { a: [ep('a', 1, 1), ep('a', 1, 2)] } });
  assert.equal(await seriesNext(end.client, 'a'), null);

  // Jellyfin failing: the episode after the last watched all the same.
  const down = fakeJellyfin({ played: [ep('a', 1, 4, { played: true, ago: DAY })], nextUp: 'fail', episodes: { a: [ep('a', 1, 4), ep('a', 1, 5)] } });
  assert.equal((await seriesNext(down.client, 'a'))?.Id, 'a-1-5');
  // The episodes last played failing: Jellyfin's.
  const blind = fakeJellyfin({ failPlayed: true, nextUp: [ep('a', 1, 9)] });
  assert.equal((await seriesNext(blind.client, 'a'))?.Id, 'a-1-9');
});

test('a series whose last episode watched is begun resumes it, half seen', async () => {
  const begun = ep('a', 2, 3, { position: 6_000_000_000, ago: DAY });
  const f = fakeJellyfin({ played: [begun, ep('a', 2, 2, { played: true, ago: 2 * DAY })], nextUp: [ep('a', 2, 3)] });
  assert.equal(await seriesNext(f.client, 'a'), begun);
});

test('the home\'s "À suivre": each series after its episode last watched, latest first; half seen left to "Reprendre"; older series as Jellyfin has them', async () => {
  const f = fakeJellyfin({
    played: [
      ep('b', 1, 2, { played: true, ago: DAY }),
      ep('c', 1, 6, { position: 4_000_000_000, ago: 2 * DAY }),
      ep('a', 1, 3, { played: true, ago: 3 * DAY }),
      ep('a', 1, 10, { played: true, ago: 40 * DAY }),
      ep('d', 1, 1, { played: true, ago: 400 * DAY }),
    ],
    // Jellyfin's row: after the furthest seen, the half seen left out; e watched long ago.
    nextUp: [ep('b', 1, 3), ep('a', 1, 11), ep('e', 3, 1)],
    episodes: { a: Array.from({ length: 12 }, (_, i) => ep('a', 1, i + 1)), d: [ep('d', 1, 1), ep('d', 1, 2)] },
  });
  const row = await homeNextUp(f.client, 16, NOW, 365, undefined);
  // d: watched beyond the year, out; c: half seen, in "Reprendre".
  assert.deepEqual(row.map((e) => e.Id), ['b-1-3', 'a-1-4', 'e-3-1']);
  assert.ok(!f.calls.includes('GET /Shows/b/Episodes?startItemId=b-1-2'), 'b: Jellyfin\'s is right after');
  assert.deepEqual((await homeNextUp(f.client, 2, NOW, 365, undefined)).map((e) => e.Id), ['b-1-3', 'a-1-4']);

  const blind = fakeJellyfin({ failPlayed: true, nextUp: [ep('a', 1, 11)] });
  assert.deepEqual((await homeNextUp(blind.client, 16, NOW, 365, undefined)).map((e) => e.Id), ['a-1-11']);
  await assert.rejects(homeNextUp(fakeJellyfin({ failPlayed: true, nextUp: 'fail' }).client, 16, NOW, 365, undefined));
});

test('the tracks of the episode last watched: its remembered choice, unless this episode\'s own was made later', async () => {
  const streams = [
    { Index: 1, Type: 'Audio', Codec: 'aac', Language: 'eng' },
    { Index: 2, Type: 'Audio', Codec: 'ac3', Language: 'fre' },
    { Index: 3, Type: 'Subtitle', Codec: 'subrip', Language: 'fre' },
  ];
  const e4 = ep('a', 1, 4, { played: true, ago: DAY });
  const items = { 'a-1-4': { ...e4, MediaSources: [{ Id: 'a-1-4', MediaStreams: streams, DefaultAudioStreamIndex: 2, DefaultSubtitleStreamIndex: 3 }] } };
  const f = fakeJellyfin({ played: [e4], items });
  assert.deepEqual(await lastWatchedTracks(f.client, ep('a', 1, 5)), { streams, audio: 2, subtitle: 3 });
  // E5 begun after E4: its own choice (Jellyfin's for it).
  assert.equal(await lastWatchedTracks(f.client, ep('a', 1, 5, { position: 100, ago: 1000 })), null);
  // A quick look at E5 earlier today does not count.
  assert.deepEqual((await lastWatchedTracks(f.client, ep('a', 1, 5, { ago: 1000 })))?.audio, 2);
  // Subtitles off in E4: off.
  const off = fakeJellyfin({ played: [e4], items: { 'a-1-4': { ...items['a-1-4'], MediaSources: [{ Id: 'a-1-4', MediaStreams: streams, DefaultAudioStreamIndex: 1, DefaultSubtitleStreamIndex: null }] } } });
  assert.deepEqual(await lastWatchedTracks(off.client, ep('a', 1, 5)), { streams, audio: 1, subtitle: -1 });
  // A film, or a first episode: none.
  assert.equal(await lastWatchedTracks(f.client, { Id: 'film', Type: 'Movie' }), null);
  assert.equal(await lastWatchedTracks(fakeJellyfin({ played: [] }).client, ep('a', 1, 1)), null);
});
