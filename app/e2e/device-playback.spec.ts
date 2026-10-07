// "Lecture sur cet appareil" (the player's settings the administrator chose among jellyfin-web's on 10/10/2026, kept
// on this device: src/lib/playback/devicePrefs.ts) and what the player does with them: the ceiling of the network the
// device is on, the largest picture, segments skipped by themselves, how subtitles look, the cinema mode.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import { displayPreferencesMock } from './display-preferences-mocks';
import { mediaSource } from './fixtures';
import { seedSession, type PlaybackCall, type Recorded } from './mocks';
import type { BaseItem } from '../src/lib/jellyfin/types';

const DESKTOP = { width: 1440, height: 900 };
const player = (page: Page) => page.getByRole('region', { name: 'Lecteur vidéo' });
const calls = (rec: Recorded, kind: PlaybackCall['kind']) => rec.playback.filter((c) => c.kind === kind);
const video = <T,>(page: Page, fn: (v: HTMLVideoElement) => T) => page.locator('video').last().evaluate(fn);

async function playingPast(page: Page, seconds: number) {
  await expect.poll(async () => {
    const blocked = player(page).getByRole('button', { name: 'Lecture', exact: true });
    if (await page.evaluate(() => { const v = document.querySelector('video'); return !!v && v.paused && v.readyState >= 2; }) && await blocked.count() > 1) {
      await blocked.first().click();
    }
    return page.evaluate(() => { const v = document.querySelector('video'); return v && !v.paused ? v.currentTime : -1; });
  }, { timeout: 15_000 }).toBeGreaterThan(seconds);
}

/** This device's player settings, set before the app starts. */
async function devicePrefs(page: Page, prefs: object) {
  await page.addInitScript((value) => localStorage.setItem('lokview.player', value), JSON.stringify(prefs));
}

test('the page: each choice kept on this device at once; the subtitles\' style a link to Sous-titres', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({});
  await seedSession(page);
  await page.goto('/settings');
  await page.getByRole('group', { name: 'Lecture' }).getByRole('link', { name: 'Lecture sur cet appareil' }).click();
  await expect(page.getByRole('heading', { name: 'Lecture sur cet appareil' })).toBeVisible();
  await page.getByRole('button', { name: 'Hors de la maison : Auto' }).click();
  await page.getByRole('radio', { name: '4 Mb/s' }).click();
  await page.getByRole('button', { name: 'Résolution maximale : Auto (sans limite)' }).click();
  await page.getByRole('radio', { name: '720p (1280 px)' }).click();
  await page.getByRole('button', { name: 'Intro : Proposer un bouton' }).click();
  await page.getByRole('radio', { name: 'Passer automatiquement' }).click();
  await page.getByRole('checkbox', { name: 'Jouer les intros avant une vidéo' }).click();
  await expect(page.getByRole('status')).toHaveText('Enregistré sur cet appareil.');
  await shot(page, 'device-playback');
  const kept = JSON.parse(await page.evaluate(() => localStorage.getItem('lokview.player') ?? 'null'));
  expect(kept).toMatchObject({ maxBitrate: { home: null, away: 4_000_000 }, maxWidth: 1280, segments: { Intro: 'Skip' }, cinemaMode: true });
  await page.getByRole('link', { name: /Réglages › Sous-titres/ }).click();
  await expect(page).toHaveURL(/\/settings\/subtitles$/);
});

test(`Sous-titres › Style (21/10/2026): each choice a sample, kept on this device at once, previewed, the place by two sliders, back to ${brand.name}'s`, async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({});
  await seedSession(page);
  await page.goto('/settings/subtitles');
  const card = page.getByRole('group', { name: 'Style des sous-titres' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('checkbox', { name: 'Mon style partout' })).toBeChecked();
  await expect(card.getByRole('button', { name: `Revenir au style de ${brand.name}` })).toHaveCount(0);
  await card.getByRole('radiogroup', { name: 'Couleur du texte' }).getByRole('radio', { name: 'Jaune' }).click();
  await card.getByRole('radiogroup', { name: 'Taille du texte' }).getByRole('radio', { name: 'Grande', exact: true }).click();
  await card.getByRole('radiogroup', { name: 'Épaisseur du texte' }).getByRole('radio', { name: 'Gras' }).click();
  await expect(card.getByRole('radiogroup', { name: 'Couleur du texte' }).getByRole('radio', { name: 'Jaune' })).toHaveAttribute('aria-checked', 'true');
  await expect(card.getByRole('status')).toHaveText('Enregistré sur cet appareil.');
  const sample = card.getByText('Voici à quoi ressembleront les sous-titres.');
  await expect(sample).toHaveCSS('color', 'rgb(255, 255, 0)');
  await expect(sample).toHaveCSS('font-weight', '700');
  // The place: two sliders (11/10/2026), the preview's line following them.
  const height = card.getByRole('slider', { name: 'Hauteur' });
  await expect(height).toHaveAttribute('aria-valuetext', 'Habituelle');
  const preview = card.getByRole('img', { name: 'Aperçu des sous-titres' });
  const bottomGap = async () => { const p = (await preview.boundingBox())!; const l = (await sample.boundingBox())!; return p.y + p.height - (l.y + l.height); };
  const usual = await bottomGap();
  await height.focus();
  await page.keyboard.press('End');
  await expect(height).toHaveAttribute('aria-valuetext', 'Tout en haut');
  expect(await bottomGap()).toBeGreaterThan(usual + 100);
  const across = card.getByRole('slider', { name: 'Gauche – droite' });
  await across.focus();
  await page.keyboard.press('Home');
  await expect(across).toHaveAttribute('aria-valuetext', 'Tout à gauche');
  expect((await sample.boundingBox())!.x - (await preview.boundingBox())!.x).toBeLessThan(30);
  await page.keyboard.press('PageUp');
  await expect(across).toHaveAttribute('aria-valuetext', '10 %');
  await shot(page, 'prefs-subtitles-style');
  // "Mon style partout" off: the files' own styles (burned in by the server).
  await card.getByRole('checkbox', { name: 'Mon style partout' }).click();
  let kept = JSON.parse(await page.evaluate(() => localStorage.getItem('lokview.player') ?? 'null'));
  expect(kept).toMatchObject({ subtitles: { color: '#ffff00', size: 'large', weight: 'bold', vertical: 100, horizontal: 10 }, ownStyleEverywhere: false });
  await card.getByRole('button', { name: `Revenir au style de ${brand.name}` }).click();
  await expect(sample).toHaveCSS('color', 'rgb(255, 255, 255)');
  kept = JSON.parse(await page.evaluate(() => localStorage.getItem('lokview.player') ?? 'null'));
  expect(kept).toMatchObject({ subtitles: { color: '#ffffff', size: 'normal', weight: 'normal', vertical: 5, horizontal: 50 }, ownStyleEverywhere: false });
});

test('quality: the ceiling of the network the server says the device is on, and the largest picture', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({});
  rec.userSettings.inNetwork = true;
  await devicePrefs(page, { maxBitrate: { home: 8_000_000, away: 1_500_000 }, maxWidth: 1280 });
  await seedSession(page);
  await page.goto('/player/movie-madmax');
  await playingPast(page, 0.3);
  const info = calls(rec, 'info');
  expect(info[0]!.body.MaxStreamingBitrate).toBe(8_000_000);
  const codecs = (info[0]!.body.DeviceProfile as { CodecProfiles: { Codec: string; Conditions: { Property: string; Value: string }[] }[] }).CodecProfiles;
  for (const c of codecs) expect(c.Conditions).toContainEqual(expect.objectContaining({ Property: 'Width', Value: '1280' }));
  // The player's menu changes the ceiling of this network, and says which.
  await page.mouse.move(700, 450);
  await player(page).getByRole('button', { name: 'Réglages' }).click();
  await expect(page.getByText('Qualité à la maison')).toBeVisible();
});

test('segments: an intro set to "Passer automatiquement" is skipped without a button', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({});
  await devicePrefs(page, { segments: { Intro: 'Skip' } });
  await seedSession(page);
  await page.goto('/player/ep-s1e4');
  await playingPast(page, 0.2);
  await expect.poll(() => video(page, (v) => v.currentTime)).toBeGreaterThan(5.9);
  await expect(player(page).getByRole('button', { name: 'Passer l’intro' })).toHaveCount(0);
});

test('subtitles: the look and place of this device on the lines the player draws', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({});
  // Kept by an earlier version: "two lines above the usual place", read as the slider's height.
  await devicePrefs(page, { subtitles: { size: 'larger', color: '#ffff00', background: 'transparent', shadow: 'none', weight: 'bold', position: 2 } });
  await seedSession(page);
  await page.goto('/player/movie-madmax');
  await playingPast(page, 0.3);
  const cues = page.locator('.lv-cues');
  await expect(cues).toHaveAttribute('style', /--cue-color: #ffff00/);
  await expect(cues).toHaveAttribute('style', /--cue-bg: transparent/);
  await expect(cues).toHaveAttribute('style', /--cue-weight: 700/);
  await page.mouse.move(700, 450);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await player(page).getByRole('menuitemradio', { name: /Français/ }).click();
  await page.mouse.move(710, 450);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await player(page).getByRole('menuitem', { name: /Apparence/ }).click();
  await expect(player(page).getByRole('slider', { name: 'Hauteur' })).toHaveAttribute('aria-valuetext', '19 %');
});

// Asked 11/10/2026: the lines anywhere in the picture, from edge to edge, with the least margin.
for (const [where, place] of [['the very top left', { vertical: 100, horizontal: 0 }], ['the very bottom right', { vertical: 0, horizontal: 100 }]] as const) {
  test(`subtitles: at ${where} of the picture`, async ({ page, mock }) => {
    await page.setViewportSize(DESKTOP);
    await mock({});
    await devicePrefs(page, { subtitles: place });
    await seedSession(page);
    await page.goto('/player/movie-madmax');
    await playingPast(page, 0.3);
    await page.mouse.move(700, 450);
    await player(page).getByRole('button', { name: 'Sous-titres' }).click();
    await player(page).getByRole('menuitemradio', { name: /Français/ }).click();
    await expect(page.locator('.lv-cues .lv-cue').first()).toBeVisible({ timeout: 10_000 });
    // The controls gone: the picture's own edges, less the margin (1.5 % of its height), the bands above and under left out.
    const band = await video(page, (v) => (900 - (1440 * v.videoHeight) / v.videoWidth) / 2);
    const margin = Math.round((900 - 2 * band) * 0.015);
    const edges = async () => { const b = await page.locator('.lv-cues').boundingBox(); return b && [Math.round(b.x), Math.round(b.y), Math.round(b.x + b.width), Math.round(b.y + b.height)]; };
    await expect.poll(async () => player(page).getByRole('button', { name: 'Sous-titres' }).isVisible(), { timeout: 10_000 }).toBe(false);
    if (place.vertical === 100) await expect.poll(async () => (await edges())?.slice(0, 2)).toEqual([margin, Math.round(band) + margin]);
    else await expect.poll(async () => (await edges())?.slice(2)).toEqual([1440 - margin, Math.round(900 - band) - margin]);
  });
}

const trailer: BaseItem = {
  Id: 'trailer-dune', Name: 'Bande-annonce : Dune', Type: 'Trailer', MediaType: 'Video', IsFolder: false, ServerId: 'srv-e2e',
  RunTimeTicks: 12 * 10_000_000, MediaSources: [mediaSource('trailer-dune')],
};

test('cinema mode: the server\'s intros first, then the film; not when resuming', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ intros: [trailer] });
  await devicePrefs(page, { cinemaMode: true });
  await seedSession(page);
  await page.goto('/player/movie-madmax');
  await playingPast(page, 0.3);
  expect(calls(rec, 'info').map((c) => c.itemId)).toEqual(['trailer-dune']);
  await page.evaluate(() => { const v = document.querySelector('video')!; v.currentTime = v.duration - 0.3; });
  await expect.poll(() => calls(rec, 'info').map((c) => c.itemId), { timeout: 10_000 }).toEqual(['trailer-dune', 'movie-madmax']);
  await expect(player(page).getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();

  const again = await mock({ intros: [trailer] });
  await page.goto('/player/movie-madmax?startTicks=30000000');
  await playingPast(page, 3.2);
  expect(calls(again, 'info').map((c) => c.itemId)).toEqual(['movie-madmax']);
  expect(again.jellyfin.filter((c) => /\/Intros$/.test(c.url.pathname))).toEqual([]);
});

// Asked 10/10/2026: the subtitles' look in the player's own menu, to see each change at once.
test('the player\'s menu: the subtitles\' look changed while they play, seen at once and kept on this device', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({});
  await seedSession(page);
  await page.goto('/item/movie-madmax');
  await page.getByRole('button', { name: 'Lecture' }).click();
  await playingPast(page, 0.3);
  const wake = () => page.mouse.move(DESKTOP.width / 2 + Math.random() * 40, DESKTOP.height / 2);
  await wake();
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  // Subtitles off: nothing to style yet.
  await expect(player(page).getByRole('menuitem', { name: /Apparence/ })).toHaveCount(0);
  await player(page).getByRole('menuitemradio', { name: /Français/ }).click();
  await wake();
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  const entry = player(page).getByRole('menuitem', { name: /Apparence/ });
  await expect(entry).toContainText('Normale · Blanc · Cadre sombre (par défaut)');
  await entry.click();

  const menu = player(page).getByRole('menu', { name: 'Apparence des sous-titres' });
  // Compact (11/10/2026): samples rather than words, their names said, the current one by the group's title.
  const sizes = menu.getByRole('group', { name: 'Taille du texte' });
  await expect(sizes.getByRole('menuitemradio')).toHaveText(['A', 'A', 'A', 'A', 'A', 'A']);
  expect(await sizes.getByRole('menuitemradio').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))))
    .toEqual(['Très petite', 'Petite', 'Normale', 'Grande', 'Très grande', 'Énorme']);
  await expect(sizes).toContainText('Taille du texteNormale');
  // The lines on screen, or a sample while none shows: in the look chosen, at once, the menu still open.
  const line = page.locator('.lv-cues:visible .lv-cue, [data-testid=lv-cue-sample] .lv-cue').first();
  const looks = () => line.evaluate((el) => { const s = getComputedStyle(el); return { color: s.color, background: s.backgroundColor, size: s.fontSize, weight: s.fontWeight }; });
  // Polled: a line replaced on screen while read gives empty styles.
  let before = await looks();
  await expect.poll(async () => (before = await looks()).color).toBe('rgb(255, 255, 255)');
  await menu.getByRole('menuitemradio', { name: 'Grande', exact: true }).click();
  await menu.getByRole('group', { name: 'Couleur du texte' }).getByRole('menuitemradio', { name: 'Jaune' }).click();
  await menu.getByRole('group', { name: 'Fond du texte' }).getByRole('menuitemradio', { name: 'Bleu' }).click();
  await menu.getByRole('menuitemcheckbox', { name: 'Texte en gras' }).click();
  await expect(menu).toBeVisible();
  await expect.poll(looks).toEqual({ color: 'rgb(255, 255, 0)', background: 'rgb(0, 0, 255)', size: expect.any(String), weight: '700' });
  await expect.poll(async () => parseFloat((await looks()).size)).toBeGreaterThan(parseFloat(before.size));
  await expect(menu.getByRole('group', { name: 'Couleur du texte' }).getByRole('menuitemradio', { name: 'Jaune' })).toHaveAttribute('aria-checked', 'true');
  // The place: dragged, the line follows at once; kept when let go. Up and Down stay the menu's.
  const height = menu.getByRole('slider', { name: 'Hauteur' });
  const box = (await height.boundingBox())!;
  // The line's top; none at that moment (a line replaced on screen): read again.
  const lineTop = async () => (await line.boundingBox())?.y ?? Number.POSITIVE_INFINITY;
  let usualTop = Number.POSITIVE_INFINITY;
  await expect.poll(async () => (usualTop = await lineTop())).toBeLessThan(Number.POSITIVE_INFINITY);
  await page.mouse.move(box.x + box.width * 0.05, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 4 });
  await expect.poll(lineTop).toBeLessThan(usualTop - 150);
  await page.mouse.up();
  await expect(height).toHaveAttribute('aria-valuetext', /^\d+ %$/);
  // Dragged back close to the usual place: held on it.
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.065, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(height).toHaveAttribute('aria-valuetext', 'Habituelle');
  await height.focus();
  await page.keyboard.press('ArrowRight');
  await expect(height).toHaveAttribute('aria-valuetext', '6 %');
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('slider', { name: 'Gauche – droite' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(menu.getByRole('slider', { name: 'Gauche – droite' })).toHaveAttribute('aria-valuetext', '49 %');
  await shot(page, 'player-subtitle-look');
  // Kept on this device: "Lecture sur cet appareil" says the same.
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('lokview.player') ?? '{}').subtitles);
  expect(kept).toMatchObject({ size: 'large', color: '#ffff00', background: '#0000ff', weight: 'bold', vertical: 6, horizontal: 49 });

  // Back to the subtitles' menu, which sums it up; then the default look again.
  await menu.getByRole('menuitem', { name: 'Retour aux sous-titres' }).click();
  await expect(player(page).getByRole('menuitem', { name: /Apparence/ })).toContainText('Grande · Jaune · Bleu');
  await player(page).getByRole('menuitem', { name: /Apparence/ }).click();
  await menu.getByRole('menuitem', { name: 'Rétablir l’apparence par défaut' }).click();
  await expect.poll(looks).toMatchObject({ color: 'rgb(255, 255, 255)', weight: '500' });
  await expect(menu.getByRole('menuitem', { name: 'Rétablir l’apparence par défaut' })).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.locator('[data-testid=lv-cue-sample]')).toHaveCount(0);
});

test('on a phone: the menu covers the lines, so it shows them too', async ({ page, mock }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await devicePrefs(page, { subtitles: { size: 'large', color: '#00ffff', background: 'transparent', shadow: 'uniform' } });
  await mock({});
  await seedSession(page);
  await page.goto('/item/movie-madmax');
  await page.getByRole('button', { name: 'Lecture' }).click();
  await playingPast(page, 0.3);
  await page.mouse.move(200, 400);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await player(page).getByRole('menuitemradio', { name: /Français/ }).click();
  await page.mouse.move(210, 400);
  await player(page).getByRole('button', { name: 'Sous-titres' }).click();
  await player(page).getByRole('menuitem', { name: /Apparence/ }).click();
  const menu = player(page).getByRole('menu', { name: 'Apparence des sous-titres' });
  const preview = menu.locator('.lv-cue').first();
  await expect(preview).toHaveText('Voici à quoi ressemblent les sous-titres.');
  await expect.poll(() => preview.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(0, 255, 255)');
  await menu.getByRole('group', { name: 'Couleur du texte' }).getByRole('menuitemradio', { name: 'Blanc' }).click();
  await expect.poll(() => preview.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(255, 255, 255)');
  // Its place too, on the small picture.
  const top = async () => (await preview.boundingBox())!.y;
  const usual = await top();
  await menu.getByRole('slider', { name: 'Hauteur' }).focus();
  await page.keyboard.press('End');
  await expect.poll(top).toBeLessThan(usual - 40);
  await page.keyboard.press('Home');
  await shot(page, 'player-subtitle-look-phone');
});

// To look at: Sous-titres, its sliders and its preview in the light theme, on a computer and a phone.
for (const size of [DESKTOP, { width: 390, height: 844 }]) {
  test(`Sous-titres' style, light theme, ${size.width} px`, async ({ page, mock }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    await mock({ displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
    await devicePrefs(page, { subtitles: { vertical: 70, horizontal: 30, color: '#ffff00' } });
    await seedSession(page);
    await page.goto('/settings/subtitles');
    await expect(page.getByRole('heading', { name: 'Sous-titres', exact: true })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Gauche – droite' })).toHaveAttribute('aria-valuetext', '30 %');
    // The theme comes with the member's settings: the page is drawn again in it.
    await page.waitForTimeout(800);
    await shot(page, `prefs-subtitles-light-${size.width}`);
    await page.getByRole('img', { name: 'Aperçu des sous-titres' }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot(page, `prefs-subtitles-style-light-${size.width}`);
  });
}
