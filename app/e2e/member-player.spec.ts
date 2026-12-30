// The player's credits and the server's intros, against the mocked Jellyfin and the app's server, under the site's
// CSP, with a real <video> (e2e/media/clip.mp4, 12 s): the end credits from Jellyfin's media segments (the next
// episode after a countdown, or "Passer au bonus" when a scene follows them), the intros the administrator sent
// before a film or a first episode (full window, in their order, « Passer l’intro » unless locked; not when
// resuming, nor before a later episode), and the intros off.

import { expect, type Page } from '@playwright/test';
import { shot, test } from './harness';
import { jellycrowdMock } from './jellycrowd-mocks';
import { seedSession, type PlaybackCall, type Recorded } from './mocks';
import type { LocalIntrosDto } from '../src/lib/intros';
import type { MediaSegment } from '../src/lib/jellyfin/types';

const TICKS = 10_000_000;

const player = (page: Page) => page.getByRole('region', { name: 'Lecteur vidéo' });
const calls = (rec: Recorded, kind: PlaybackCall['kind']) => rec.playback.filter((c) => c.kind === kind);
const jcCalls = (rec: Recorded, re: RegExp) => rec.jellyfin.filter((c) => re.test(c.url.pathname));
/** The same moment on a phone (the player lays out for a narrow screen). */
async function phoneShot(page: Page, name: string) {
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.move(195, 400);
  await page.waitForTimeout(150);
  await shot(page, name);
  await page.setViewportSize(desktop);
}

const currentTime = (page: Page) => page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);

/** Waits until the video plays past `seconds` (pressing "Lecture" if the browser wants it). */
async function playingPast(page: Page, seconds: number) {
  await expect.poll(async () => {
    const blocked = player(page).getByRole('button', { name: 'Lecture', exact: true });
    if (await page.evaluate(() => { const v = document.querySelector('video'); return !!v && v.paused && v.readyState >= 2; }) && await blocked.count() > 1) {
      await blocked.first().click();
    }
    return page.evaluate(() => { const v = document.querySelector('video'); return v && !v.paused ? v.currentTime : -1; });
  }, { timeout: 15_000 }).toBeGreaterThan(seconds);
}

/** One credits segment, `from` to `to` seconds (Jellyfin's media segments, merged by the player). */
const credits = (itemId: string, from: number, to: number): MediaSegment[] => [
  { Id: `${itemId}-outro`, ItemId: itemId, Type: 'Outro', StartTicks: from * TICKS, EndTicks: to * TICKS },
];
/** An episode's runtime (e2e/fixtures.ts: 55 min), where credits that run to the end stop. */
const EPISODE_END = 55 * 60;

test('credits run to the end: the next episode\'s card during them, a 5 s countdown, then the next episode; Jellyfin\'s button stays out', async ({ page, mock }) => {
  await mock({ segments: { 'ep-s1e3': credits('ep-s1e3', 3, EPISODE_END) } });
  await seedSession(page);
  await page.goto('/player/ep-s1e3?startTicks=10000000');
  await playingPast(page, 1.2);
  const card = player(page).getByRole('region', { name: 'Épisode suivant' });
  await expect(card).toBeVisible({ timeout: 5000 });
  await expect(card.getByRole('timer')).toHaveText(/^Lecture dans [1-5] secondes?$/);
  await expect(player(page).getByRole('button', { name: 'Passer le générique' })).toHaveCount(0);
  await shot(page, 'member-player-credits');
  await phoneShot(page, 'member-player-credits-phone');
  await expect(page).toHaveURL(/\/player\/ep-s1e4$/, { timeout: 10_000 });
});

test('credits, the member not playing on by themselves: the card without a countdown, over Jellyfin\'s own button', async ({ page, mock }) => {
  await mock({ nextEpisodeAutoPlay: false, segments: { 'ep-s1e3': credits('ep-s1e3', 9, EPISODE_END) } });
  await seedSession(page);
  await page.goto('/player/ep-s1e3?startTicks=80000000');
  await playingPast(page, 9.3);
  const card = player(page).getByRole('region', { name: 'Épisode suivant' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('timer')).toHaveCount(0);
  await expect(player(page).getByRole('button', { name: 'Passer le générique' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Épisode suivant' }).click();
  await expect(page).toHaveURL(/\/player\/ep-s1e4$/);
});

test('credits with a scene after them: "Passer au bonus" jumps to their end, never by itself', async ({ page, mock }) => {
  // The film runs 2 h (e2e/fixtures.ts): far more than 15 s remain after its credits, a bonus.
  await mock({ segments: { 'movie-madmax': credits('movie-madmax', 2, 6) } });
  await seedSession(page);
  await page.goto('/player/movie-madmax?startTicks=10000000');
  await playingPast(page, 1.2);
  const bonus = player(page).getByRole('button', { name: 'Passer au bonus' });
  await expect(bonus).toBeVisible({ timeout: 5000 });
  await shot(page, 'member-player-bonus');
  await phoneShot(page, 'member-player-bonus-phone');
  await bonus.click();
  await expect.poll(() => currentTime(page)).toBeGreaterThan(5.9);
  await expect(bonus).toHaveCount(0);
  await expect(page).toHaveURL(/\/player\/movie-madmax/);
});

/** The server's intros on (gateway: intros/routes.ts, GET Settings/LocalIntros), one video unless given. */
const introsOn = (o: Partial<LocalIntrosDto> = {}): LocalIntrosDto => ({
  Enabled: true, OnMovies: true, OnFirstEpisode: true, NonSkippable: true, RandomizeSingle: false, Intros: [{ Id: 'intro-1', Type: 'video/mp4', DurationSeconds: 12 }], ...o,
});
const stage = (page: Page) => page.getByRole('region', { name: 'Intro avant la vidéo' });
const asked = (rec: Recorded, path: string) => rec.crowd.filter((c) => c.url.pathname === `/JellyCrowd${path}`);
/** « Lecture » pressed on the item's page, as a member does: the browser lets the sound start. */
async function pressPlay(page: Page, id: string) {
  await page.goto(`/item/${id}`);
  await page.getByRole('button', { name: 'Lecture', exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/player/${id}`));
}
/** Waits until the intro's video plays. */
async function introPlaying(page: Page) {
  await expect(stage(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => { const v = document.querySelector('video'); return v && !v.paused ? v.currentTime : -1; }), { timeout: 15_000 }).toBeGreaterThan(0.3);
}
const introEnds = (page: Page) => page.evaluate(() => { const v = document.querySelector('video')!; v.currentTime = v.duration - 0.3; });

test('the server\'s intros: before a film, full window, not to be skipped, then the film; not when resuming', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ member: { localIntros: introsOn() } }) });
  await seedSession(page);
  await pressPlay(page, 'movie-madmax');
  await introPlaying(page);
  // Nothing of the film yet: Jellyfin is asked for it once the intro is over.
  expect(calls(rec, 'info')).toEqual([]);
  await expect(player(page)).toHaveCount(0);
  // Nothing over it, as a cinema's opening: no button, no pointer; no key passes it nor stops it.
  await expect(stage(page).getByRole('button')).toHaveCount(0);
  await expect(stage(page)).toHaveCSS('cursor', 'none');
  for (const key of ['Enter', ' ', 'ArrowRight', 'k']) await page.keyboard.press(key);
  await page.evaluate(() => document.querySelector('video')!.pause());
  const at = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(at + 0.2);
  await expect(stage(page)).toBeVisible();
  expect(asked(rec, '/Intros/File/intro-1').length).toBeGreaterThan(0);
  await shot(page, 'member-player-intro');

  // Its end: the film itself.
  await introEnds(page);
  await expect(player(page).getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible({ timeout: 10_000 });
  await expect(stage(page)).toHaveCount(0);
  await expect.poll(() => calls(rec, 'info').map((c) => c.itemId)).toEqual(['movie-madmax']);
  expect(asked(rec, '/Settings/LocalIntros')).toHaveLength(1);

  // Resuming: straight to the film, the server not even asked.
  const again = await mock({ jellycrowd: jellycrowdMock({ member: { localIntros: introsOn() } }) });
  await page.goto('/player/movie-madmax?startTicks=30000000');
  await playingPast(page, 3.2);
  expect(asked(again, '/Settings/LocalIntros')).toEqual([]);
  expect(asked(again, '/Intros/File/intro-1')).toEqual([]);
});

test('the server\'s intros, to be skipped: two before a first episode, in their order; « Passer l’intro » goes to the episode', async ({ page, mock }) => {
  const rec = await mock({
    jellycrowd: jellycrowdMock({ member: { localIntros: introsOn({ NonSkippable: false, Intros: [{ Id: 'intro-1', Type: 'video/mp4' }, { Id: 'intro-2', Type: 'video/webm' }] }) } }),
  });
  await seedSession(page);
  await pressPlay(page, 'ep-s1e1');
  await introPlaying(page);
  expect(asked(rec, '/Intros/File/intro-2')).toEqual([]);
  await introEnds(page);
  await expect.poll(() => asked(rec, '/Intros/File/intro-2').length, { timeout: 10_000 }).toBeGreaterThan(0);
  const skip = stage(page).getByRole('button', { name: 'Passer l’intro' });
  await expect(skip).toBeFocused();
  await phoneShot(page, 'member-player-intro-phone');
  expect(calls(rec, 'info')).toEqual([]);
  await skip.click();
  await expect(stage(page)).toHaveCount(0);
  await expect.poll(() => calls(rec, 'info').map((c) => c.itemId)).toEqual(['ep-s1e1']);
  await expect(player(page).getByRole('heading', { name: 'Severance' })).toBeVisible();
});

test('the server\'s intros: none before a later episode; off, the film at once (the server asked once, Jellyfin not asked for its own)', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ member: { localIntros: introsOn() } }) });
  await seedSession(page);
  await page.goto('/player/ep-s1e4');
  await playingPast(page, 0.5);
  await expect(stage(page)).toHaveCount(0);
  expect(asked(rec, '/Settings/LocalIntros')).toHaveLength(1);
  expect(rec.crowd.filter((c) => c.url.pathname.startsWith('/JellyCrowd/Intros/'))).toEqual([]);

  const off = await mock({ jellycrowd: jellycrowdMock() });
  await page.goto('/player/movie-madmax');
  await playingPast(page, 0.5);
  await expect(player(page).getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();
  expect(calls(off, 'info').map((c) => c.itemId)).toEqual(['movie-madmax']);
  expect(jcCalls(off, /\/Intros$/)).toEqual([]);
  expect(asked(off, '/Settings/LocalIntros')).toHaveLength(1);
  expect(off.crowd.filter((c) => c.url.pathname.startsWith('/JellyCrowd/Intros/'))).toEqual([]);
});
