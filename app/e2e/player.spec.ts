// The player, against the mocked Jellyfin (e2e/mocks.ts), under the site's CSP: a real
// <video> plays e2e/media/clip.mp4 (12 s). What it asks Jellyfin, what it reports (Playing,
// Progress, Stopped), the menus, skipping the intro, the next episode.

import { expect, type Locator, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { ACCESS_TOKEN } from './fixtures';
import { shot, test } from './harness';
import { displayPreferencesMock } from './display-preferences-mocks';
import { JELLYFIN, parseAuthorization, seedSession, type PlaybackCall, type Recorded } from './mocks';

const player = (page: Page): Locator => page.getByRole('region', { name: 'Lecteur vidéo' });

/** Runs `fn` on the player's <video> (in the page, through Playwright: the page's CSP does not apply). */
const video = <T,>(page: Page, fn: (v: HTMLVideoElement) => T) => page.locator('video').last().evaluate(fn);

/** Waits until the video plays past `seconds`. The browser may want a press first. */
async function playingPast(page: Page, seconds: number) {
  await expect.poll(async () => {
    const blocked = player(page).getByRole('button', { name: 'Lecture', exact: true });
    if (await page.evaluate(() => { const v = document.querySelector('video'); return !!v && v.paused && v.readyState >= 2; }) && await blocked.count() > 1) {
      await blocked.first().click();
    }
    return page.evaluate(() => { const v = document.querySelector('video'); return v && !v.paused ? v.currentTime : -1; });
  }, { timeout: 15_000 }).toBeGreaterThan(seconds);
}

const calls = (rec: Recorded, kind: PlaybackCall['kind']) => rec.playback.filter((c) => c.kind === kind);

/** Shows the controls (they hide after 3 s without movement). */
async function wake(page: Page) {
  const box = page.viewportSize()!;
  await page.mouse.move(box.width / 2 + Math.random() * 40, box.height / 2);
}

async function openFilm(page: Page) {
  await page.goto('/item/movie-madmax');
  await page.getByRole('button', { name: 'Lecture' }).click();
  await expect(page).toHaveURL(/\/player\/movie-madmax$/);
  await playingPast(page, 0.3);
}

test('player: a film opens from its page, plays the file itself, reports Playing', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await openFilm(page);
  await expect(player(page).getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();

  // PlaybackInfo: the member's tracks (the server's choice: English, no subtitles), said
  // explicitly with MediaSourceId; the profile of this browser.
  const info = calls(rec, 'info');
  expect(info).toHaveLength(1);
  expect(info[0]!.itemId).toBe('movie-madmax');
  expect(info[0]!.body).toMatchObject({
    UserId: 'user-alice', MediaSourceId: 'movie-madmax', AudioStreamIndex: 2, SubtitleStreamIndex: -1, StartTimeTicks: 0,
    MaxStreamingBitrate: 120_000_000, AutoOpenLiveStream: false,
  });
  expect(info[0]!.body.EnableDirectPlay).toBeUndefined();
  const profile = info[0]!.body.DeviceProfile as { DirectPlayProfiles: object[]; TranscodingProfiles: object[]; SubtitleProfiles: object[] };
  expect(profile.DirectPlayProfiles[0]).toMatchObject({ Container: 'mp4,m4v', Type: 'Video' });
  // HLS in fMP4 first, with whatever video this browser decodes through MSE (copied), then MPEG-TS (jellyfin-web 12.1).
  expect(profile.TranscodingProfiles).toEqual([
    expect.objectContaining({ Container: 'mp4', Protocol: 'hls', VideoCodec: expect.stringMatching(/(^|,)h264(,|$)/), AudioCodec: 'aac' }),
    expect.objectContaining({ Container: 'ts', Protocol: 'hls', VideoCodec: 'h264', AudioCodec: 'aac' }),
  ]);
  // Text subtitles as WebVTT; ASS and SSA as they are, drawn in the member's style ("Mon style partout", 21/10/2026).
  expect(profile.SubtitleProfiles).toEqual([
    { Format: 'vtt', Method: 'External' }, { Format: 'pgssub', Method: 'External' }, { Format: 'ass', Method: 'External' }, { Format: 'ssa', Method: 'External' },
  ]);

  // The file as it is, the token as ApiKey.
  const src = new URL(await video(page, (v) => v.currentSrc));
  expect(`${src.origin}${src.pathname}`).toBe(`${JELLYFIN}/Videos/movie-madmax/stream.mp4`);
  expect(Object.fromEntries(src.searchParams)).toMatchObject({ static: 'true', mediaSourceId: 'movie-madmax', Tag: 'etag-movie-madmax', ApiKey: ACCESS_TOKEN });
  expect(src.searchParams.get('deviceId')).toMatch(/^[\w-]{43}$/);
  expect(src.searchParams.has('api_key')).toBe(false);

  // Playing, once, with the play session of PlaybackInfo.
  await expect.poll(() => calls(rec, 'start').length).toBe(1);
  expect(calls(rec, 'start')[0]!.body).toMatchObject({
    ItemId: 'movie-madmax', MediaSourceId: 'movie-madmax', PlaySessionId: 'ps-1', PlayMethod: 'DirectPlay',
    AudioStreamIndex: 2, SubtitleStreamIndex: -1, CanSeek: true, IsPaused: false,
  });
  for (const call of rec.jellyfin.filter((c) => c.url.pathname.startsWith('/Sessions') || c.url.pathname.endsWith('/PlaybackInfo'))) {
    expect(parseAuthorization(call.authorization)).toMatchObject({ Client: brand.name, Token: ACCESS_TOKEN });
    expect(call.headers['x-emby-authorization']).toBeUndefined();
  }

  // The controls, on a computer and on a phone.
  await wake(page);
  await expect(player(page).getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(player(page).getByRole('slider', { name: 'Position dans la vidéo' })).toBeVisible();
  await shot(page, 'player');
  await page.setViewportSize({ width: 390, height: 844 });
  await wake(page);
  await expect(player(page).getByRole('button', { name: 'Plein écran' })).toBeVisible();
  await shot(page, 'player-phone');

  // Left alone while playing, the controls hide.
  await expect(player(page).getByRole('button', { name: 'Pause' })).toBeHidden({ timeout: 6000 });
});

test('player: pause, jellyfin-web\'s keys (the member\'s jump lengths, tenths, Home/End, a picture, chapters, speed, volume) and progress reports', async ({ page, mock }) => {
  // The member chose 5 s jumps both ways in jellyfin-web's settings.
  const rec = await mock({ displayPreferences: displayPreferencesMock({ jumps: { back: 5000, forward: 5000 } }) });
  await seedSession(page);
  await openFilm(page);
  await wake(page);

  // Pause: a progress report says so at once (not at the next 10 s report).
  await player(page).getByRole('button', { name: 'Pause' }).click();
  await expect.poll(() => calls(rec, 'progress').some((c) => c.body.IsPaused === true), { timeout: 2000 }).toBe(true);
  const paused = calls(rec, 'progress').find((c) => c.body.IsPaused === true)!.body;
  expect(paused).toMatchObject({ ItemId: 'movie-madmax', PlaySessionId: 'ps-1', PlayMethod: 'DirectPlay', AudioStreamIndex: 2, SubtitleStreamIndex: -1 });
  expect(paused.PositionTicks as number).toBeGreaterThan(0);

  // K plays again, a report says so.
  await page.keyboard.press('k');
  await expect.poll(() => calls(rec, 'progress').at(-1)?.body.IsPaused, { timeout: 2000 }).toBe(false);
  await page.keyboard.press('k');
  await expect.poll(() => video(page, (v) => v.paused)).toBe(true);

  // The jump buttons say the member's lengths, and their keys as jellyfin-web's tooltips do.
  await wake(page);
  await expect(player(page).getByRole('button', { name: 'Reculer de 5 secondes' })).toHaveAttribute('title', 'Reculer de 5 secondes (J)');
  await expect(player(page).getByRole('button', { name: 'Avancer de 5 secondes' })).toHaveAttribute('title', 'Avancer de 5 secondes (L)');
  await expect(player(page).getByRole('button', { name: 'Lecture', exact: true })).toHaveAttribute('aria-keyshortcuts', 'K');

  // Paused, every position is exact: 2 is a fifth of the 12 s; L and → on 5 s, J and ← back 5 s.
  const at = () => video(page, (v) => Math.round(v.currentTime * 100) / 100);
  const end = await video(page, (v) => v.duration);
  await page.keyboard.press('2');
  await expect.poll(at).toBeCloseTo(end / 5, 1);
  const fifth = await at();
  await page.keyboard.press('l');
  await expect.poll(at).toBeCloseTo(fifth + 5, 2);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(at).toBeCloseTo(fifth, 2);
  await page.keyboard.press('ArrowRight');
  await expect.poll(at).toBeCloseTo(fifth + 5, 2);
  await page.keyboard.press('j');
  await expect.poll(at).toBeCloseTo(fifth, 2);
  // "." one picture on, "," one back (the clip has 12 a second).
  await page.keyboard.press('.');
  await expect.poll(at).toBeCloseTo(fifth + 1 / 12, 2);
  await page.keyboard.press(',');
  await expect.poll(at).toBeCloseTo(fifth, 2);
  // Chapters at 0, 4 and 8 s: PageUp the next one; PageDown the one starting at least 10 s back (here the first).
  await page.keyboard.press('PageUp');
  await expect.poll(at).toBe(4);
  await page.keyboard.press('PageUp');
  await expect.poll(at).toBe(8);
  await page.keyboard.press('PageDown');
  await expect.poll(at).toBe(0);
  // End: the end (half a second before it), Home: the start.
  await page.keyboard.press('End');
  await expect.poll(at).toBeCloseTo(end - 0.5, 1);
  await page.keyboard.press('Home');
  await expect.poll(at).toBe(0);

  // Shift+"." and Shift+",": jellyfin-web's speeds, said in the corner.
  await page.keyboard.press('Shift+Period');
  await page.keyboard.press('Shift+Period');
  await expect.poll(() => video(page, (v) => v.playbackRate)).toBe(1.5);
  await expect(player(page).locator('[data-indicator="rate"]')).toContainText('1,5×');
  await page.keyboard.press('Shift+Comma');
  await expect.poll(() => video(page, (v) => v.playbackRate)).toBe(1.25);

  // ↑/↓ and the wheel: 2 points of the 0–100 level, the element's volume being its cube (jellyfin-web); the corner shows it.
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => video(page, (v) => Math.round(v.volume * 1000))).toBe(941);
  await expect(player(page).locator('[data-indicator="volume"]')).toBeVisible();
  await page.mouse.wheel(0, -100);
  await expect.poll(() => video(page, (v) => v.volume)).toBe(1);
  await page.mouse.wheel(0, 100);
  await page.mouse.wheel(0, 100);
  await expect.poll(() => video(page, (v) => Math.round(v.volume * 1000))).toBe(885);
  await wake(page);
  await expect(player(page).getByRole('slider', { name: 'Volume' })).toHaveAttribute('aria-valuetext', '96 %');
  await shot(page, 'player-indicator');
  // The progress reports say jellyfin-web's level.
  await page.keyboard.press('k');
  await expect.poll(() => calls(rec, 'progress').at(-1)?.body.VolumeLevel, { timeout: 2000 }).toBe(96);

  // M mutes and unmutes; Space plays and pauses.
  await page.keyboard.press('m');
  expect(await video(page, (v) => v.muted)).toBe(true);
  await page.keyboard.press('m');
  await page.locator('body').press(' ');
  await expect.poll(() => video(page, (v) => v.paused)).toBe(true);
  // Space on the last button clicked plays: it does not press that button again (jellyfin-web does the same).
  await wake(page);
  const settings = player(page).getByRole('button', { name: 'Réglages' });
  await settings.click();
  await expect(page.locator('#lv-menu')).toBeVisible();
  await settings.click();
  await expect(page.locator('#lv-menu')).toHaveCount(0);
  await expect(settings).toBeFocused();
  await page.keyboard.press(' ');
  await expect.poll(() => video(page, (v) => v.paused)).toBe(false);
  await page.waitForTimeout(200);
  await expect(page.locator('#lv-menu')).toHaveCount(0);
  expect(calls(rec, 'info')).toHaveLength(1);

  // F: full screen (the whole page); Escape leaves full screen first, the player stays.
  await page.keyboard.press('f');
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.tagName ?? null)).toBe('HTML');
  await expect(player(page).getByRole('button', { name: 'Quitter le plein écran' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(/\/player\/movie-madmax$/);
});

test('player: a double click goes full screen and plays on; the speed in « Réglages »; chapter buttons; the system\'s media keys', async ({ page, mock }) => {
  await mock();
  // The media keys' handlers, kept to press them (the system's own keys are out of a test's reach).
  await page.addInitScript(() => {
    const kept: Record<string, ((details: object) => void) | null> = {};
    (window as unknown as { mediaKeys: typeof kept }).mediaKeys = kept;
    const session = navigator.mediaSession;
    const original = session.setActionHandler.bind(session);
    session.setActionHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      kept[action] = handler as ((details: object) => void) | null;
      original(action, handler);
    };
  });
  await seedSession(page);
  await openFilm(page);
  const box = page.viewportSize()!;

  // A double click: full screen, the video plays on (a single click waits for a second one).
  await page.mouse.dblclick(box.width / 2, box.height / 3);
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.tagName ?? null)).toBe('HTML');
  await page.waitForTimeout(500);
  expect(await video(page, (v) => v.paused)).toBe(false);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();
  await page.waitForTimeout(600);
  // One click: it pauses.
  await page.mouse.click(box.width / 2, box.height / 3);
  await expect.poll(() => video(page, (v) => v.paused)).toBe(true);

  // The speed in « Réglages », as jellyfin-web's menu has it.
  await wake(page);
  await player(page).getByRole('button', { name: 'Réglages' }).click();
  const menu = page.locator('#lv-menu');
  await expect(menu.getByRole('group', { name: 'Vitesse de lecture' }).getByRole('menuitemradio')).toHaveCount(11);
  await expect(menu.getByRole('menuitemradio', { name: /1× Normale/ })).toHaveAttribute('aria-checked', 'true');
  await menu.getByRole('menuitemradio', { name: /^0,75×/ }).click();
  await expect.poll(() => video(page, (v) => v.playbackRate)).toBe(0.75);
  await shot(page, 'player-settings-speed');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  // The chapter buttons (the film has three), with their keys.
  await wake(page);
  const nextChapter = player(page).getByRole('button', { name: 'Chapitre suivant' });
  await expect(nextChapter).toHaveAttribute('title', 'Chapitre suivant (PageUp)');
  await expect(player(page).getByRole('button', { name: 'Chapitre précédent' })).toHaveAttribute('title', 'Chapitre précédent (PageDown)');
  const at = () => video(page, (v) => Math.round(v.currentTime * 100) / 100);
  await nextChapter.click();
  await expect.poll(at).toBe(4);
  await player(page).getByRole('button', { name: 'Chapitre précédent' }).click();
  await expect.poll(at).toBe(0);
  // A film: no episode buttons.
  await expect(player(page).getByRole('button', { name: /^Épisode/ })).toHaveCount(0);

  // The media keys, as jellyfin-web binds them: play, pause, a position, the jumps (10 and 30 s), stop leaves.
  const bound = () => page.evaluate(() => Object.entries((window as unknown as { mediaKeys: Record<string, unknown> }).mediaKeys).filter(([, h]) => h).map(([a]) => a).sort());
  await expect.poll(bound).toEqual(['pause', 'play', 'seekbackward', 'seekforward', 'seekto', 'stop']);
  const press = (action: string, details: object = {}) =>
    page.evaluate(([a, d]) => (window as unknown as { mediaKeys: Record<string, ((x: object) => void) | null> }).mediaKeys[a]?.({ action: a, ...d }), [action, details] as const);
  await press('play');
  await expect.poll(() => video(page, (v) => v.paused)).toBe(false);
  await press('pause');
  await expect.poll(() => video(page, (v) => v.paused)).toBe(true);
  await press('seekto', { seekTime: 6 });
  await expect.poll(at).toBe(6);
  await press('seekbackward');
  await expect.poll(at).toBe(0);
  await press('seekforward');
  await expect.poll(at).toBeGreaterThan(11);
  await press('stop');
  await expect(page).toHaveURL(/\/item\/movie-madmax$/);
});

test('player: back returns to the film\'s page and sends Stopped', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await openFilm(page);
  await page.waitForTimeout(800);
  await wake(page);
  const itemLoads = () => rec.jellyfin.filter((c) => c.url.pathname === '/Items/movie-madmax' && c.method === 'GET').length;
  const loadsBefore = itemLoads();
  await player(page).getByRole('button', { name: 'Retour' }).click();
  await expect(page).toHaveURL(/\/item\/movie-madmax$/);
  await expect(page.getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();
  // The page loads the item again: where it stopped has changed.
  await expect.poll(itemLoads).toBeGreaterThan(loadsBefore);

  await expect.poll(() => calls(rec, 'stopped').length).toBe(1);
  const stopped = calls(rec, 'stopped')[0]!.body;
  expect(stopped).toMatchObject({ ItemId: 'movie-madmax', MediaSourceId: 'movie-madmax', PlaySessionId: 'ps-1' });
  expect(stopped.PositionTicks as number).toBeGreaterThan(5_000_000);
  // The file itself: no encoding to stop on the server.
  expect(calls(rec, 'stopEncoding')).toHaveLength(0);
  // And nothing plays any more.
  expect(await page.locator('video').count()).toBe(0);
});

test('player: subtitles marked for the deaf, shifted earlier or later; the picture, repeat, the end time, « J\'aime »', async ({ page, mock }) => {
  const rec = await mock();
  // ViewLok's server read the French track: it is for the deaf (its flags did not say).
  rec.subtitles.insights['movie-madmax'] = [{ Index: 0, HearingImpaired: true }];
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFilm(page);
  await wake(page);
  await expect(player(page).getByText(/Fin à \d{2}:\d{2}/)).toBeVisible();

  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  const menu = player(page).getByRole('menu', { name: 'Sous-titres' });
  await expect(menu.getByRole('menuitemradio', { name: /Français/ })).toContainText('Malentendants');
  await menu.getByRole('menuitemradio', { name: /Français/ }).click();
  await expect.poll(() => video(page, (v) => v.textTracks[0]?.cues?.length ?? 0)).toBe(6);
  const firstCue = () => video(page, (v) => v.textTracks[0]!.cues![0]!.startTime);
  expect(await firstCue()).toBe(0);

  // The offset: its own section of the menu, the menu stays open between steps.
  await wake(page);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await expect(menu.getByRole('group', { name: 'Décalage : aucun' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Plus tard (+1 s)' }).click();
  await expect(menu.getByRole('group', { name: 'Décalage : +1 s' })).toBeVisible();
  await expect.poll(firstCue).toBe(1);
  await page.waitForTimeout(300);
  await shot(page, 'player-subtitle-offset');
  await page.keyboard.press('Escape');
  // G: a tenth earlier, as VLC.
  await page.keyboard.press('g');
  await expect.poll(firstCue).toBeCloseTo(0.9, 5);
  await wake(page);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await expect(menu.getByRole('group', { name: 'Décalage : +0,9 s' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Remettre à zéro' }).click();
  await expect.poll(firstCue).toBe(0);
  // A slider too, over ±60 s (11/10/2026): dragged, the lines move at once; the keys go to its ends.
  const shift = menu.getByRole('slider', { name: 'Décalage des sous-titres' });
  const box = (await shift.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 3 });
  await expect.poll(firstCue).toBeGreaterThan(25);
  await page.mouse.up();
  await expect(menu.getByRole('group', { name: /^Décalage : \+(29|30|31)(,\d)? s$/ })).toBeVisible();
  await shift.press('End');
  await expect.poll(firstCue).toBe(60);
  await expect(menu.getByRole('group', { name: 'Décalage : +60 s' })).toBeVisible();
  await shift.press('Home');
  await expect(shift).toHaveAttribute('aria-valuenow', '-60');
  await menu.getByRole('menuitem', { name: 'Remettre à zéro' }).click();
  await expect.poll(firstCue).toBe(0);
  await page.keyboard.press('Escape');

  // "Réglages": the picture fills the screen (kept on this device), the video repeats.
  await wake(page);
  await player(page).getByRole('button', { name: 'Réglages' }).click();
  const settings = player(page).getByRole('menu', { name: 'Réglages' });
  await settings.getByRole('menuitemradio', { name: /^Remplir l’écran/ }).click();
  await expect.poll(() => video(page, (v) => v.style.objectFit)).toBe('cover');
  expect(await page.evaluate(() => localStorage.getItem('lokview.pictureFit'))).toBe('cover');
  await settings.getByRole('menuitemcheckbox', { name: /Répéter la vidéo/ }).click();
  await expect(settings.getByRole('menuitemcheckbox', { name: /Répéter la vidéo/ })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => video(page, (v) => v.loop)).toBe(true);
  await page.waitForTimeout(300);
  await shot(page, 'player-settings');
  await page.keyboard.press('Escape');

  // « J'aime »: Jellyfin's favorite.
  await wake(page);
  await player(page).getByRole('button', { name: 'J’aime' }).click();
  await expect(player(page).getByRole('button', { name: 'Je n’aime plus' })).toHaveAttribute('aria-pressed', 'true');
  expect(rec.favorites).toEqual([{ method: 'POST', itemId: 'movie-madmax' }]);
});

test('player: ASS subtitles in the member\'s style ("Mon style partout", 21/10/2026): the file beside the video, read as WebVTT, no new stream', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await openFilm(page);
  await wake(page);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await player(page).getByRole('menu', { name: 'Sous-titres' }).getByRole('menuitemradio', { name: /Panneaux/ }).click();
  // A <track> of the WebVTT made of the file (a blob), the file still playing: no HLS stream asked.
  await expect.poll(async () => (await page.locator('video track').getAttribute('src')) ?? '').toMatch(/^blob:/);
  await expect.poll(() => video(page, (v) => v.textTracks[0]?.cues?.length ?? 0)).toBe(6);
  expect(calls(rec, 'info')).toHaveLength(1);
  expect(calls(rec, 'info')[0]!.body.DeviceProfile).toMatchObject({ SubtitleProfiles: [{ Format: 'vtt' }, { Format: 'pgssub' }, { Format: 'ass' }, { Format: 'ssa' }] });
  await expect.poll(() => video(page, (v) => v.currentSrc)).toMatch(/\/stream/);
  // The file's yellow, place and font left out: the member's style (white), its italics kept.
  const line = player(page).locator('.lv-cues .lv-cue').first();
  await expect(line).toContainText(/Panneau n°\d \(au loin\)/);
  await expect(line.locator('i')).toHaveText('(au loin)');
  await expect(player(page).locator('.lv-cues')).toHaveAttribute('style', /--cue-color: #ffffff/);
  await shot(page, 'player-subtitle-ass');
});

test('player: subtitles and audio menus', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await openFilm(page);
  await wake(page);

  // Subtitles: "Aucun" (the member's), then every track with its language, title and flags.
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  const subtitles = player(page).getByRole('menu', { name: 'Sous-titres' });
  await expect(subtitles.getByRole('menuitemradio')).toHaveText([/Aucun$/, /Français\s*SRT$/, /Anglais\s*Panneaux · ASS\s*Forcés$/]);
  await expect(subtitles.getByRole('menuitemradio', { name: /Aucun/ })).toHaveAttribute('aria-checked', 'true');
  await expect(subtitles.getByRole('menuitemradio', { name: /Aucun/ })).toBeFocused();
  await shot(page, 'player-subtitles');

  // The SRT, as WebVTT beside the video: no new stream, a progress report.
  await subtitles.getByRole('menuitemradio', { name: /Français/ }).click();
  await expect(subtitles).toBeHidden();
  const track = page.locator('video track');
  await expect(track).toHaveCount(1);
  const trackSrc = new URL((await track.getAttribute('src'))!);
  expect(trackSrc.pathname).toBe('/Videos/movie-madmax/movie-madmax/Subtitles/0/0/Stream.vtt');
  expect(trackSrc.searchParams.get('ApiKey')).toBe(ACCESS_TOKEN);
  await expect.poll(() => video(page, (v) => v.textTracks[0]?.mode)).toBe('hidden');
  await expect.poll(() => video(page, (v) => v.textTracks[0]?.cues?.length ?? 0)).toBe(6);
  await expect.poll(() => calls(rec, 'progress').some((c) => c.body.SubtitleStreamIndex === 0)).toBe(true);
  expect(calls(rec, 'info')).toHaveLength(1);
  // Drawn by the player: above the controls while they show, lower once they hide.
  const cues = player(page).locator('.lv-cues');
  await wake(page);
  await expect(cues).toContainText(/Sous-titre français n°\d/);
  const bottomOf = () => cues.evaluate((el) => window.innerHeight - el.getBoundingClientRect().bottom);
  await expect.poll(bottomOf).toBeGreaterThan(110);
  await shot(page, 'player-subtitle-shown');
  await expect.poll(bottomOf, { timeout: 8000 }).toBeLessThan(110);

  // Audio: both tracks, the playing one checked.
  await wake(page);
  await player(page).getByRole('button', { name: 'Audio' }).click();
  const audio = player(page).getByRole('menu', { name: 'Audio' });
  await expect(audio.getByRole('menuitemradio')).toHaveText([/Anglais\s*English · AAC · Stéréo\s*Par défaut$/, /Français\s*VF · Dolby Digital · 5\.1$/]);
  await expect(audio.getByRole('menuitemradio', { name: /Anglais/ })).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'player-audio');
  // Escape closes the menu, and only the menu.
  await page.keyboard.press('Escape');
  await expect(audio).toBeHidden();
  await expect(page).toHaveURL(/\/player\/movie-madmax$/);

  // "Réglages": the quality (Auto, then ceilings), how the picture fills the screen, repeat.
  await wake(page);
  await player(page).getByRole('button', { name: 'Réglages' }).click();
  const settings = player(page).getByRole('menu', { name: 'Réglages' });
  await expect(settings.getByRole('group', { name: 'Qualité' }).getByRole('menuitemradio'))
    .toHaveText([/Auto\s*Selon le fichier$/, /20 Mb\/s$/, /8 Mb\/s$/, /4 Mb\/s$/, /1,5 Mb\/s$/]);
  await expect(settings.getByRole('group', { name: 'Format de l’image' }).getByRole('menuitemradio')).toHaveText([/Automatique/, /Remplir l’écran/, /Étirer/]);
  await expect(settings.getByRole('menuitemcheckbox', { name: /Répéter la vidéo/ })).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');

  // Subtitles off again: the track goes, the server hears -1.
  await wake(page);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await player(page).getByRole('menuitemradio', { name: /Aucun/ }).click();
  await expect(page.locator('video track')).toHaveCount(0);
  await expect.poll(() => calls(rec, 'progress').at(-1)?.body.SubtitleStreamIndex).toBe(-1);

  // Escape, with nothing open: leaves the player.
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/item\/movie-madmax$/);
  await expect.poll(() => calls(rec, 'stopped').length).toBe(1);
});

test('player: subtitles searched and added without leaving the video, shown at once beside the file; the day\'s limit said', async ({ page, mock }) => {
  const rec = await mock();
  rec.subtitles.offered = [
    { Id: 'os-1', Name: 'Mad.Max.Fury.Road.2015.1080p.BluRay.x264.DTS-HD.MA.7.1-SWTYBLZ.English.srt', Language: 'eng', Format: 'srt', Provider: 'Open Subtitles', Downloads: 48210, HashMatch: true },
    { Id: 'os-2', Name: 'Mad Max Fury Road (2015) SDH', Language: 'eng', Format: 'srt', Provider: 'Open Subtitles', Downloads: 1204, HearingImpaired: true },
  ];
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFilm(page);
  await wake(page);

  // From the subtitles' menu: the search, in the app's language first.
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await player(page).getByRole('menu', { name: 'Sous-titres' }).getByRole('menuitem', { name: 'Rechercher des sous-titres' }).click();
  const search = player(page).getByRole('menu', { name: 'Rechercher des sous-titres' });
  await expect(search.getByRole('menuitem', { name: /Langue\s*Français$/ })).toBeVisible();
  await expect.poll(() => rec.subtitles.searches).toEqual(['movie-madmax fre']);
  // Another language, from its list.
  await search.getByRole('menuitem', { name: /Langue/ }).click();
  const languages = player(page).getByRole('menu', { name: 'Langue des sous-titres' });
  await expect(languages.getByRole('menuitemradio', { name: 'Français' })).toHaveAttribute('aria-checked', 'true');
  await languages.getByRole('menuitemradio', { name: 'Anglais' }).click();
  await expect(search.getByRole('menuitem', { name: /Langue\s*Anglais$/ })).toBeVisible();
  await expect.poll(() => rec.subtitles.searches).toEqual(['movie-madmax fre', 'movie-madmax eng']);
  const results = search.getByRole('group', { name: 'Sous-titres proposés' }).getByRole('menuitem');
  await expect(results).toHaveCount(2);
  await expect(results.first()).toContainText('Open Subtitles · SRT · 48 210 téléchargements');
  await expect(results.first()).toContainText('Fait pour ce fichier');
  await expect(results.nth(1)).toContainText('Malentendants');
  // A name without spaces wraps inside the menu.
  const menuBox = (await search.boundingBox())!;
  const nameBox = (await results.first().boundingBox())!;
  expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(menuBox.x + menuBox.width + 0.5);
  await shot(page, 'player-subtitle-search');

  // Added: Jellyfin lists it first and numbers every stream again; the file plays on, the new track beside it.
  const playedBefore = await video(page, (v) => v.currentTime);
  await results.first().click();
  const subtitles = player(page).getByRole('menu', { name: 'Sous-titres' });
  await expect(subtitles.getByRole('menuitemradio')).toHaveText([/Aucun$/, /Anglais\s*SRT$/, /Français\s*SRT$/, /Anglais\s*Panneaux · ASS\s*Forcés$/]);
  await expect(subtitles.getByRole('menuitemradio', { name: /Anglais\s*SRT/ })).toHaveAttribute('aria-checked', 'true');
  expect(rec.subtitles.added).toEqual([{ itemId: 'movie-madmax', subtitleId: 'os-1' }]);
  await expect.poll(async () => new URL((await page.locator('video track').getAttribute('src'))!).pathname).toBe('/Videos/movie-madmax/movie-madmax/Subtitles/0/0/Stream.vtt');
  // PlaybackInfo asked for the new track's address only: no new stream; the English audio, 2 before, is 3 now.
  expect(calls(rec, 'info')).toHaveLength(2);
  expect(calls(rec, 'info')[1]!.body).toMatchObject({ AudioStreamIndex: 3, SubtitleStreamIndex: 0 });
  await expect.poll(() => calls(rec, 'progress').some((c) => c.body.AudioStreamIndex === 3 && c.body.SubtitleStreamIndex === 0)).toBe(true);
  expect(await video(page, (v) => v.currentTime)).toBeGreaterThan(playedBefore);
  await page.keyboard.press('Escape');
  await wake(page);
  await expect(player(page).locator('.lv-cues')).toContainText(/English subtitle no\. \d/);
  await shot(page, 'player-subtitle-added');

  // A phone, the day's ten used: said in the search, nothing added.
  rec.subtitles.downloadStatus = 429;
  await page.setViewportSize({ width: 390, height: 844 });
  await wake(page);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await player(page).getByRole('menuitem', { name: 'Rechercher des sous-titres' }).click();
  await results.nth(1).click();
  await expect(search.getByText('Limite atteinte : 10 ajouts de sous-titres par jour.')).toBeVisible();
  expect(rec.subtitles.added).toHaveLength(1);
  const sheet = (await search.boundingBox())!;
  expect(sheet.x).toBeGreaterThanOrEqual(0);
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(390);
  await shot(page, 'player-subtitle-search-phone');
});

test('player: skip the intro, then the next episode at the end', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/item/series-severance');
  await page.getByRole('button', { name: 'Lire 4. Vous êtes vous' }).click();
  await expect(page).toHaveURL(/\/player\/ep-s1e4$/);
  await playingPast(page, 0.2);
  await expect(player(page).getByRole('heading', { name: 'Severance' })).toBeVisible();
  await expect(player(page).getByText('S1 · É4 · Vous êtes vous')).toBeVisible();

  // The intro (0–6 s): its button, which jumps to its end.
  const skipIntro = player(page).getByRole('button', { name: 'Passer l’intro' });
  await expect(skipIntro).toBeVisible();
  await wake(page);
  await shot(page, 'player-skip-intro');
  await skipIntro.click();
  await expect.poll(() => video(page, (v) => v.currentTime)).toBeGreaterThan(5.9);
  await expect(skipIntro).toBeHidden();

  // The next episode can be played at any time from the controls.
  await wake(page);
  await expect(player(page).getByRole('button', { name: 'Épisode suivant' })).toBeVisible();

  // The credits (9-12 s): the episode runs 55 min on the server, so something remains after them ("Passer au
  // bonus"); here they end the clip, and skipping them ends the episode.
  const skipCredits = player(page).getByRole('button', { name: 'Passer au bonus' });
  await expect(skipCredits).toBeVisible({ timeout: 8000 });
  await skipCredits.click();

  // The end: Stopped at the end, then the card with its countdown.
  const card = player(page).getByRole('region', { name: 'Épisode suivant' });
  await expect(card).toBeVisible({ timeout: 8000 });
  await expect(card).toContainText('S2 · É1 · Bonjour, M. Milchick');
  await expect(card.getByRole('timer')).toHaveText(/Lecture dans (10|9) secondes/);
  await shot(page, 'player-next-episode');
  await expect.poll(() => calls(rec, 'stopped').length).toBe(1);
  const stopped = calls(rec, 'stopped')[0]!.body;
  expect(stopped).toMatchObject({ ItemId: 'ep-s1e4', PlaySessionId: 'ps-1' });
  expect(stopped.PositionTicks as number).toBeGreaterThan(115_000_000);

  // Cancelled: the button only.
  await card.getByRole('button', { name: 'Annuler' }).click();
  await expect(card.getByRole('timer')).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(page).toHaveURL(/\/player\/ep-s1e4$/);
  await card.getByRole('button', { name: 'Épisode suivant' }).click();

  // The next episode, from its start, with the same tracks.
  await expect(page).toHaveURL(/\/player\/ep-s2e1$/);
  await playingPast(page, 0.2);
  await expect(player(page).getByText('S2 · É1 · Bonjour, M. Milchick')).toBeVisible();
  const next = calls(rec, 'info').at(-1)!;
  expect(next.itemId).toBe('ep-s2e1');
  expect(next.body).toMatchObject({ MediaSourceId: 'ep-s2e1', AudioStreamIndex: 2, SubtitleStreamIndex: -1, StartTimeTicks: 0 });
  await expect.poll(() => calls(rec, 'start').at(-1)?.body.ItemId).toBe('ep-s2e1');
});

test('player: the next episode plays by itself after the countdown', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/item/series-severance');
  await page.getByRole('button', { name: 'Lire 4. Vous êtes vous' }).click();
  await playingPast(page, 0.2);
  await video(page, (v) => { v.currentTime = 11; });
  const card = player(page).getByRole('region', { name: 'Épisode suivant' });
  await expect(card.getByRole('timer')).toBeVisible({ timeout: 8000 });
  await expect(page).toHaveURL(/\/player\/ep-s2e1$/, { timeout: 15_000 });
  await expect.poll(() => calls(rec, 'start').at(-1)?.body.ItemId).toBe('ep-s2e1');
});

test('player: Shift+P and Shift+N, the previous and next episodes, with their buttons', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/item/series-severance');
  await page.getByRole('button', { name: 'Lire 4. Vous êtes vous' }).click();
  await expect(page).toHaveURL(/\/player\/ep-s1e4$/);
  await playingPast(page, 0.2);
  await wake(page);
  await expect(player(page).getByRole('button', { name: 'Épisode précédent' })).toHaveAttribute('title', 'Épisode précédent (Shift+P)');
  await expect(player(page).getByRole('button', { name: 'Épisode suivant' })).toHaveAttribute('title', 'Épisode suivant (Shift+N)');
  await page.keyboard.press('Shift+KeyP');
  await expect(page).toHaveURL(/\/player\/ep-s1e3$/);
  await playingPast(page, 0.2);
  await expect.poll(() => calls(rec, 'start').at(-1)?.body.ItemId).toBe('ep-s1e3');
  await page.keyboard.press('Shift+KeyN');
  await expect(page).toHaveURL(/\/player\/ep-s1e4$/);
  await playingPast(page, 0.2);
  await page.keyboard.press('Shift+KeyN');
  await expect(page).toHaveURL(/\/player\/ep-s2e1$/);
});

test('player: no autoplay of the next episode when the member turned it off', async ({ page, mock }) => {
  await mock({ nextEpisodeAutoPlay: false });
  await seedSession(page);
  await page.goto('/item/series-severance');
  await page.getByRole('button', { name: 'Lire 4. Vous êtes vous' }).click();
  await playingPast(page, 0.2);
  await video(page, (v) => { v.currentTime = 11; });
  const card = player(page).getByRole('region', { name: 'Épisode suivant' });
  await expect(card.getByRole('button', { name: 'Épisode suivant' })).toBeVisible({ timeout: 8000 });
  await expect(card.getByRole('timer')).toHaveCount(0);
  await page.waitForTimeout(2000);
  await expect(page).toHaveURL(/\/player\/ep-s1e4$/);
});

test('player: « Tu regardes toujours ? » after the member\'s number of episodes without a gesture; « Continuer » plays on', async ({ page, mock }) => {
  // Two episodes to their end, then a wait: more than a test's usual time.
  test.setTimeout(90_000);
  // The member chose 2 episodes (Réglages › Lecture).
  await mock({ displayPreferences: displayPreferencesMock({ web: { lokviewStillWatching: '2' } }) });
  await seedSession(page);
  await page.goto('/item/series-severance');
  await page.getByRole('button', { name: 'Lire 4. Vous êtes vous' }).click();
  await expect(page).toHaveURL(/\/player\/ep-s1e4$/);
  // From here no key, click nor touch: the episodes end by themselves (the position set from outside the page).
  const playing = () => expect.poll(() => video(page, (v) => (v.paused ? -1 : v.currentTime)), { timeout: 15_000 }).toBeGreaterThan(0.2);
  await playing();
  await video(page, (v) => { v.currentTime = 11; });
  await expect(page).toHaveURL(/\/player\/ep-s2e1$/, { timeout: 20_000 });
  await playing();
  await video(page, (v) => { v.currentTime = 11; });
  const ask = player(page).getByRole('alertdialog', { name: 'Tu regardes toujours ?' });
  await expect(ask).toBeVisible({ timeout: 8000 });
  await expect(ask).toContainText('2 épisodes sont passés à la suite sans que tu touches à rien : la lecture attend ta réponse.');
  await expect(ask).toContainText('Au revoir, Mme Selvig');
  await expect(ask).toContainText('Tu peux changer ça dans Réglages › Lecture.');
  await expect(ask.getByRole('button', { name: 'Continuer' })).toBeFocused();
  await expect(player(page).getByRole('region', { name: 'Épisode suivant' })).toHaveCount(0);
  await shot(page, 'player-still-watching');
  await page.setViewportSize({ width: 844, height: 390 });
  await shot(page, 'player-still-watching-phone');
  // Nothing plays without an answer.
  await page.waitForTimeout(12_000);
  await expect(page).toHaveURL(/\/player\/ep-s2e1$/);
  expect(await video(page, (v) => v.paused || v.ended)).toBe(true);
  await ask.getByRole('button', { name: 'Continuer' }).click();
  await expect(page).toHaveURL(/\/player\/ep-s2e2$/);
});

test('player: « Tu regardes toujours ? » - « Arrêter » leaves the player', async ({ page, mock }) => {
  test.setTimeout(60_000);
  await mock({ displayPreferences: displayPreferencesMock({ web: { lokviewStillWatching: '2' } }) });
  await seedSession(page);
  await page.goto('/item/series-severance');
  await page.getByRole('button', { name: 'Lire 4. Vous êtes vous' }).click();
  await expect.poll(() => video(page, (v) => (v.paused ? -1 : v.currentTime)), { timeout: 15_000 }).toBeGreaterThan(0.2);
  await video(page, (v) => { v.currentTime = 11; });
  await expect(page).toHaveURL(/\/player\/ep-s2e1$/, { timeout: 20_000 });
  await expect.poll(() => video(page, (v) => (v.paused ? -1 : v.currentTime)), { timeout: 15_000 }).toBeGreaterThan(0.2);
  await video(page, (v) => { v.currentTime = 11; });
  const ask = player(page).getByRole('alertdialog', { name: 'Tu regardes toujours ?' });
  await ask.getByRole('button', { name: 'Arrêter' }).click();
  await expect(page).toHaveURL(/\/item\/series-severance$/);
});

test(`player: PGS subtitles drawn by ${brand.name} (23/10/2026): the file beside the video, no new stream, the pictures where the disc put them`, async ({ page, mock }) => {
  const rec = await mock({ pictureSubtitles: true });
  await seedSession(page);
  await openFilm(page);
  expect((calls(rec, 'info')[0]!.body.DeviceProfile as { SubtitleProfiles: { Format: string }[] }).SubtitleProfiles.map((p) => p.Format)).toContain('pgssub');
  await wake(page);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  const fetched = page.waitForRequest((r) => /\/Subtitles\/5\/0\/Stream\.pgssub/.test(r.url()));
  await player(page).getByRole('menu', { name: 'Sous-titres' }).getByRole('menuitemradio', { name: /Images/ }).click();
  // The track fetched as it is, the file playing on: no HLS stream asked.
  await fetched;
  expect(calls(rec, 'info')).toHaveLength(1);
  await expect.poll(() => video(page, (v) => v.currentSrc)).toMatch(/\/stream/);
  // In the first line (1 s to 5 s), paused (the controls showing): its picture, centred under the picture's middle.
  await expect(player(page).getByRole('menu', { name: 'Sous-titres' })).toBeHidden();
  await video(page, (v) => { v.pause(); v.currentTime = 2; });
  const picture = player(page).getByTestId('lv-picture-subtitle');
  await expect(picture).toHaveCount(1);
  const box = (await picture.boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(2);
  // 1440×900 (16:10): the 16:9 picture 810 tall from y 45; the line 889/1080 down it, 769/1920 of its width; clear of
  // the controls (their top at 900 - 120).
  expect(box.y).toBeCloseTo(45 + (889 / 1080) * 810, 0);
  expect(box.width).toBeCloseTo((769 / 1920) * 1440, 0);
  await shot(page, 'player-subtitle-pgs');
  // Between the lines: nothing; the second line after.
  await video(page, (v) => { v.currentTime = 5.5; });
  await expect(picture).toHaveCount(0);
  await video(page, (v) => { v.currentTime = 7; });
  await expect(picture).toHaveCount(1);
  // A 16:9 window: the picture fills it, its line would go under the controls; it moves up above them.
  await page.setViewportSize({ width: 1440, height: 810 });
  await expect.poll(async () => Math.round((await picture.boundingBox())!.y + (await picture.boundingBox())!.height)).toBe(810 - 120);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await picture.boundingBox())!.width).toBeLessThan(200);
  await shot(page, 'player-subtitle-pgs-phone');
});

test.describe('Firefox on Windows', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:158.0) Gecko/20100101 Firefox/158.0' });

  for (const theme of ['dark', 'light'] as const) {
    test(`player: the picture converted for Firefox, a tip once (23/10/2026), ${theme}`, async ({ page, mock }) => {
      await mock({
        transcodeReasons: 'ContainerNotSupported,AudioCodecNotSupported,VideoCodecNotSupported',
        ...(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {}),
      });
      await seedSession(page);
      await page.goto('/item/movie-madmax');
      await page.getByRole('button', { name: 'Lecture' }).click();
      const tip = player(page).getByRole('status').filter({ hasText: 'Cette vidéo est convertie pour Firefox' });
      await expect(tip).toBeVisible();
      await expect(tip.getByRole('link', { name: 'Installer l’appli' })).toHaveAttribute('href', '/settings/apps');
      await expect(tip.getByRole('link', { name: 'Installer l’appli' })).toHaveAttribute('target', '_blank');
      await shot(page, `player-browser-tip-${theme}`);
      await page.setViewportSize({ width: 390, height: 844 });
      await shot(page, `player-browser-tip-${theme}-phone`);
      await tip.getByRole('button', { name: 'Compris' }).click();
      await expect(tip).toBeHidden();
      // Once per device: another video, no tip.
      await page.goto('/item/movie-madmax');
      await page.getByRole('button', { name: 'Lecture' }).click();
      await expect(page).toHaveURL(/\/player\/movie-madmax$/);
      await page.waitForTimeout(1500);
      await expect(player(page).getByText('Cette vidéo est convertie pour Firefox')).toHaveCount(0);
    });
  }

  test('player: Firefox whose picture plays as it is (only the sound converted): no tip', async ({ page, mock }) => {
    await mock({ transcodeReasons: 'ContainerNotSupported,AudioCodecNotSupported' });
    await seedSession(page);
    await page.goto('/item/movie-madmax');
    await page.getByRole('button', { name: 'Lecture' }).click();
    await expect(page).toHaveURL(/\/player\/movie-madmax$/);
    await page.waitForTimeout(1500);
    await expect(player(page).getByText('Cette vidéo est convertie pour Firefox')).toHaveCount(0);
  });
});
