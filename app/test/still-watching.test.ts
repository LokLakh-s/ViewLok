// « Tu regardes toujours ? » (lib/playback/stillWatching.ts, decided 20/10/2026): the member's number of episodes
// (3 by default, « Jamais »), the count across the players of the episodes that follow by themselves, a gesture or a
// player the member opens starting it again; the setting shown with its default in Réglages › Lecture.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { JellyfinClient, RequestOptions } from '@/lib/jellyfin/client';
import { playbackSource } from '@/lib/jellyfin/userSettings';
import { DEFAULT_STILL_WATCHING, StillWatching, stillWatchingFrom, STILL_WATCHING_PREF } from '@/lib/playback/stillWatching';

test("the member's number: 3 when never chosen, « never » for never, nonsense as the default", () => {
  assert.equal(DEFAULT_STILL_WATCHING, 3);
  assert.equal(stillWatchingFrom(null), 3);
  assert.equal(stillWatchingFrom({}), 3);
  assert.equal(stillWatchingFrom({ [STILL_WATCHING_PREF]: '5' }), 5);
  assert.equal(stillWatchingFrom({ [STILL_WATCHING_PREF]: 'never' }), null);
  assert.equal(stillWatchingFrom({ [STILL_WATCHING_PREF]: 'x' }), 3);
  assert.equal(stillWatchingFrom({ [STILL_WATCHING_PREF]: '0' }), 3);
});

/** Episodes played to their end, one after the other by themselves, until the player asks: how many. */
function playedBeforeAsking(s: StillWatching, limit: number | null, max = 20): number {
  let played = 0;
  while (played < max) {
    s.opened();
    played += 1;
    if (s.mustAsk(limit)) return played;
    s.chained();
  }
  return played;
}

test('asked after the number of episodes in a row without a gesture, never with « Jamais »', () => {
  assert.equal(playedBeforeAsking(new StillWatching(), 3), 3);
  assert.equal(playedBeforeAsking(new StillWatching(), 2), 2);
  assert.equal(playedBeforeAsking(new StillWatching(), 5), 5);
  assert.equal(playedBeforeAsking(new StillWatching(), null), 20, 'never asked');
});

test('a gesture, or a player the member opens, starts the count again; the next episode by itself keeps it', () => {
  const s = new StillWatching();
  s.opened();
  s.chained();
  s.opened();
  s.chained();
  s.opened();
  assert.ok(s.mustAsk(3), 'third episode in a row: asked at its end');
  s.gesture();
  assert.ok(!s.mustAsk(3), 'a key, a click, a touch: not asked');
  s.chained();
  s.opened();
  s.chained();
  s.opened();
  assert.ok(s.mustAsk(3));
  s.opened();
  assert.ok(!s.mustAsk(3), 'the member opened this player (from a title page): a new count');
});

test('Réglages › Lecture shows 3 episodes until the member chooses, and writes it only with a change', async () => {
  const posted: unknown[] = [];
  let prefs: Record<string, unknown> = { Id: 'usersettings', Client: 'emby', CustomPrefs: { skipForwardLength: '30000' } };
  const c: JellyfinClient = {
    baseUrl: 'https://tv.example',
    async request<T>(method: string, path: string, o: RequestOptions = {}): Promise<T> {
      if (path.startsWith('/DisplayPreferences/')) {
        if (method === 'POST') {
          posted.push(o.body);
          prefs = o.body as Record<string, unknown>;
          return undefined as T;
        }
        return structuredClone(prefs) as T;
      }
      if (path.startsWith('/Users/')) return { Configuration: { EnableNextEpisodeAutoPlay: true } } as T;
      throw new Error(`unexpected ${method} ${path}`);
    },
  };
  const source = playbackSource(c, 'u1');
  const loaded = (await source.load()) as unknown as { web: { CustomPrefs: Record<string, string> } };
  assert.equal(loaded.web.CustomPrefs[STILL_WATCHING_PREF], '3');
  assert.equal(loaded.web.CustomPrefs.skipForwardLength, '30000');
  await source.save(loaded as never);
  assert.equal(posted.length, 0, 'nothing changed: nothing written');
  // As the form saves (lib/jellyfin/server/form.ts setPath): a copy with the change.
  await source.save({ ...loaded, web: { ...loaded.web, CustomPrefs: { ...loaded.web.CustomPrefs, [STILL_WATCHING_PREF]: 'never' } } } as never);
  assert.equal((posted[0] as { CustomPrefs: Record<string, string> }).CustomPrefs[STILL_WATCHING_PREF], 'never');
  assert.equal((posted[0] as { CustomPrefs: Record<string, string> }).CustomPrefs.skipForwardLength, '30000', "jellyfin-web's own kept");
});
