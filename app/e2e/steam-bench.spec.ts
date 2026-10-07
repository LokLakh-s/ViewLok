// Banc Steam, the interface (scripts/bench/steam/bench.sh interface, workflow « Banc Steam », 01/12/2026): ViewLok as
// the desktop app shows it in Steam's Game Mode - its TV mode (lib/tvMode.ts) on a Steam Deck's screen (1280×800) and
// a TV's (1920×1080), both themes - against the mocked servers, then walked with a controller (a Gamepad API pad in the
// page, the standard layout Steam Input gives): the arrows (lib/tvNav.ts), A, B, X, Y, Menu, the player's buttons.
// Its pictures: e2e/screenshots/steam-*.png, copied by the bench to the server.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { chosen, inGameMode, lean, press, pressIndex, SIZES, withController } from './controller';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession } from './mocks';
import { shot, test } from './harness';

const pathname = (page: Page) => page.evaluate(() => location.pathname);

for (const [size, viewport] of Object.entries(SIZES)) {
  for (const theme of ['dark', 'light'] as const) {
    test(`Steam, ${size} (${viewport.width}×${viewport.height}), ${theme}: the TV mode - home, a film, the apps`, async ({ page, mock }) => {
      await page.setViewportSize(viewport);
      await mock(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {});
      await seedSession(page);
      await inGameMode(page);

      await page.goto('/');
      await expect(page.getByRole('link', { name: 'Réglages', exact: true })).toBeVisible();
      // A new page starts on its content (a card of the first row), ringed around, in the theme's text colour.
      await expect.poll(() => chosen(page)).toMatchObject({ inSidebar: false, ringed: true, inside: false, ringLight: theme === 'dark' });
      await page.waitForTimeout(500);
      await shot(page, `steam-${size}-${theme}-home`);

      await page.goto('/item/movie-dune');
      await expect(page.getByRole('heading', { name: 'Dune : Deuxième partie', level: 1 })).toBeVisible();
      await expect.poll(() => chosen(page)).not.toBeNull();
      await page.waitForTimeout(500);
      await shot(page, `steam-${size}-${theme}-film`);

      await page.goto('/settings/display');
      await expect(page.getByRole('group', { name: 'Mode télé' })).toBeVisible();
      await page.waitForTimeout(300);
      await shot(page, `steam-${size}-${theme}-display`);

      // Réglages › Manette (08/12/2026): the controller seen, its style, its controls.
      await withController(page);
      await page.goto('/settings/controller');
      await expect(page.getByRole('group', { name: 'Commandes' })).toBeVisible();
      await page.waitForTimeout(300);
      await shot(page, `steam-${size}-${theme}-controller`);
    });
  }
}

test('Steam, a home page slow to come (a Steam Deck on Wi-Fi): its first card chosen once it comes, not the sidebar chosen meanwhile', async ({ page, mock }) => {
  await page.setViewportSize(SIZES.deck);
  await mock();
  await seedSession(page);
  await inGameMode(page);
  // The rows of the home page come after the 2 s the content is waited for.
  await page.route(/\/(UserViews|UserItems\/Resume|Shows\/NextUp|Items\/Latest)(\?|$)/, async (route) => {
    await new Promise((done) => setTimeout(done, 3500));
    await route.fallback();
  });
  await page.goto('/');
  await expect.poll(() => chosen(page)).not.toBeNull();
  await expect.poll(() => chosen(page), { timeout: 15_000 }).toMatchObject({ inSidebar: false, name: expect.stringMatching(/Dune/) });
});

test('Steam, the controller: the arrows, the sidebar, A opens, B goes back, X the « … », Y the search, Menu home', async ({ page, mock }) => {
  await page.setViewportSize(SIZES.tv);
  await mock();
  await seedSession(page);
  await inGameMode(page);
  await withController(page);
  await page.goto('/');
  await expect.poll(() => chosen(page)).toMatchObject({ inSidebar: false });
  const first = await chosen(page);

  await press(page, 'right');
  const second = await chosen(page);
  expect(second?.name).not.toBe(first?.name);
  await press(page, 'down');
  expect((await chosen(page))?.name).not.toBe(second?.name);
  await shot(page, 'steam-walk-moved');

  // Left until the sidebar, then back on the content.
  for (let i = 0; i < 8 && !(await chosen(page))?.inSidebar; i++) await press(page, 'left');
  expect((await chosen(page))?.inSidebar).toBe(true);
  await shot(page, 'steam-walk-sidebar');
  await press(page, 'right');
  expect((await chosen(page))?.inSidebar).toBe(false);

  // A on what is chosen (a poster of the content): its page; B: back home.
  const poster = await chosen(page);
  await press(page, 'a');
  await expect.poll(() => pathname(page)).not.toBe('/');
  await shot(page, 'steam-walk-opened');
  await press(page, 'b');
  await expect.poll(() => pathname(page)).toBe('/');

  // X: the « … » of what is chosen; B closes it, the page stays.
  await expect.poll(() => chosen(page)).not.toBeNull();
  await press(page, 'x');
  await expect(page.getByRole('menu')).toBeVisible();
  await shot(page, 'steam-walk-actions');
  await press(page, 'b');
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await pathname(page)).toBe('/');

  // Y: the search, its field chosen, Steam's keyboard asked; Menu: home.
  await press(page, 'y');
  await expect.poll(() => pathname(page)).toBe('/search');
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('INPUT');
  await expect.poll(() => page.evaluate(() => (window as unknown as { keyboardAsked?: number }).keyboardAsked ?? 0)).toBeGreaterThan(0);
  await shot(page, 'steam-walk-search');
  await press(page, 'menu');
  await expect.poll(() => pathname(page)).toBe('/');
  expect(poster).not.toBeNull();
});

test('Steam, the controller in the player: A plays or pauses, ⬇ the controls, ⬅ ➡ among them, L2 R2 seek, the right stick the volume, B twice leaves', async ({ page, mock }) => {
  await page.setViewportSize(SIZES.tv);
  await mock();
  await seedSession(page);
  await inGameMode(page);
  await withController(page);
  await page.goto('/item/movie-madmax');
  await page.getByRole('button', { name: 'Lecture' }).first().click();
  await expect.poll(() => pathname(page)).toBe('/player/movie-madmax');
  const video = <T,>(fn: (v: HTMLVideoElement) => T) => page.locator('video').last().evaluate(fn);
  await expect.poll(() => video((v) => v.readyState)).toBeGreaterThanOrEqual(2);

  // A: plays or pauses, nothing chosen.
  const before = await video((v) => v.paused);
  await press(page, 'a');
  await expect.poll(() => video((v) => v.paused)).toBe(!before);
  if (await video((v) => !v.paused)) await press(page, 'a');
  await expect.poll(() => video((v) => v.paused)).toBe(true);

  // L2, R2: back and forward, paused.
  await video((v) => { v.currentTime = 6; });
  await press(page, 'r2');
  await expect.poll(() => video((v) => v.currentTime)).toBeGreaterThan(6);
  await press(page, 'l2');
  await expect.poll(() => video((v) => v.currentTime)).toBeLessThan(12);

  // ⬇: the controls, play or pause chosen; ➡ another control.
  await press(page, 'down');
  await expect.poll(async () => (await chosen(page))?.name).toMatch(/^(Lecture|Pause)$/);
  await press(page, 'right');
  await expect.poll(async () => (await chosen(page))?.name).not.toMatch(/^(Lecture|Pause)$/);
  await shot(page, 'steam-player-controls');

  // The legend: each button and what it does.
  await expect(page.getByTestId('lv-pad-legend')).toContainText('Lecture / pause');

  // The right stick: the volume (down a step), its click the sound cut.
  const volume = await video((v) => v.volume);
  await lean(page, 3, 0.9);
  await expect.poll(() => video((v) => v.volume)).toBeLessThan(volume);
  await pressIndex(page, 11);
  await expect.poll(() => video((v) => v.muted)).toBe(true);
  await pressIndex(page, 11);
  await expect.poll(() => video((v) => v.muted)).toBe(false);

  // B, paused: « press again to leave », nothing chosen; again: it leaves the player.
  await press(page, 'b');
  await expect.poll(() => chosen(page)).toBeNull();
  await expect(page.getByTestId('lv-quit-again')).toBeVisible();
  await expect.poll(() => pathname(page)).toMatch(/^\/player/);
  await shot(page, 'steam-player-quit-again');
  await press(page, 'b');
  await expect.poll(() => pathname(page)).not.toMatch(/^\/player/);
});

test('Steam, Réglages › Manette: the buttons light up and say what they do; a control changed with the controller', async ({ page, mock }) => {
  await page.setViewportSize(SIZES.deck);
  await mock();
  await seedSession(page);
  await inGameMode(page);
  await withController(page);
  await page.goto('/settings/controller');
  await expect(page.getByText('Steam Deck (Banc Steam)')).toBeVisible();
  await pressIndex(page, 8);
  await expect(page.getByRole('status').filter({ hasText: 'Dernier bouton' })).toContainText('ne fait rien');

  // « Couper le son », then View: View cuts the sound now.
  await page.getByRole('button', { name: /^Couper le son/ }).click();
  await expect(page.getByRole('button', { name: /^Couper le son/ })).toContainText('Appuie sur le bouton voulu');
  await pressIndex(page, 8);
  await expect(page.getByText('Bouton Vue fait maintenant « Couper le son ».')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Couper le son : Bouton Vue/ })).toBeVisible();

  // B taken by « Valider » while it waits: not a way back; A and B swap.
  await page.getByRole('button', { name: /^Valider/ }).click();
  await press(page, 'b');
  await expect.poll(() => pathname(page)).toBe('/settings/controller');
  await expect(page.getByRole('button', { name: /^Retour : A/ })).toBeVisible();
  await shot(page, 'steam-controller-changed');

  await page.getByRole('button', { name: 'Rétablir les commandes de départ' }).click();
  await expect(page.getByRole('button', { name: /^Valider : A/ })).toBeVisible();
});

/**
 * Two controllers as Steam Input gives them, the Deck's own and a Wii U Pro (desktop/pads.js): Steam says which is which,
 * Linux gives the second's battery (`level`, changed by the test).
 */
const withTwoControllers = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { benchPads: unknown[]; benchLevel: number; lokviewDesktop: object };
  w.benchLevel = 60;
  w.benchPads = [0, 1].map((slot) => ({
    id: `Microsoft X-Box 360 pad ${slot} (STANDARD GAMEPAD Vendor: 28de Product: 11ff)`, index: slot, connected: true, mapping: 'standard', timestamp: 0,
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0],
  }));
  Object.defineProperty(navigator, 'getGamepads', { value: () => [...w.benchPads, null, null], configurable: true });
  w.lokviewDesktop = Object.freeze({
    ...w.lokviewDesktop,
    controllers: async () => ({
      batteries: [{ vendor: '057e', product: '0330', level: w.benchLevel, exact: true, charging: false }],
      steam: [{ slot: 0, vendor: '28de', product: '1205', name: 'Steam Deck Controller' }, { slot: 1, vendor: '057e', product: '0330', name: 'Wii U Pro Controller' }],
    }),
  });
});

/** View (a button that does nothing) pressed on one of them: it is the one in hand. */
async function takeInHand(page: Page, slot: number) {
  const set = (down: boolean) => page.evaluate(([i, on]) => {
    (window as unknown as { benchPads: { buttons: { pressed: boolean }[] }[] }).benchPads[i as number]!.buttons[8]!.pressed = on as boolean;
  }, [slot, down] as const);
  await set(true);
  await page.waitForTimeout(70);
  await set(false);
}

for (const theme of ['dark', 'light'] as const) {
  test(`Steam, the controller in hand (${theme}): its number and battery in the sidebar, the player and Réglages › Manette`, async ({ page, mock }) => {
    await page.setViewportSize(SIZES.deck);
    await mock(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {});
    await seedSession(page);
    await inGameMode(page);
    await withTwoControllers(page);
    await page.goto('/');
    const inSidebar = page.getByTestId('sidebar').getByTestId('pad-badge');
    await expect(inSidebar).toHaveAttribute('aria-label', 'Manette 1');
    await takeInHand(page, 1);
    await expect(inSidebar).toHaveAttribute('aria-label', 'Manette 2, batterie à 60 %');
    await expect(inSidebar).toContainText('60 %');
    await page.waitForTimeout(500);
    await shot(page, `steam-pad-home-${theme}`);

    // Both, the one in hand first, by their own names rather than Steam's.
    await page.goto('/settings/controller');
    const yours = page.getByRole('group', { name: 'Ta manette' });
    await takeInHand(page, 1);
    await expect(yours.getByText('Wii U Pro Controller', { exact: true })).toBeVisible();
    await expect(yours.getByText('Aussi utilisée, en même temps : Steam Deck Controller.')).toBeVisible();
    await expect(yours.getByTestId('pad-badge')).toHaveCount(2);
    await yours.getByText('Wii U Pro Controller', { exact: true }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot(page, `steam-pad-settings-${theme}`);

    // Nearly flat, in the player.
    await page.goto('/item/movie-madmax');
    await page.evaluate(() => { (window as unknown as { benchLevel: number }).benchLevel = 9; });
    await page.getByRole('button', { name: 'Lecture' }).first().click();
    await expect.poll(() => pathname(page)).toBe('/player/movie-madmax');
    await takeInHand(page, 1);
    await page.mouse.move(400, 300);
    const inPlayer = page.getByTestId('lv-pad-legend').getByTestId('pad-badge');
    await expect(inPlayer).toHaveAttribute('aria-label', 'Manette 2, batterie à 9 %', { timeout: 10_000 });
    await page.mouse.move(420, 320);
    await page.waitForTimeout(200);
    await shot(page, `steam-pad-player-${theme}`);

    // The second gone: the first alone, nothing to say of it.
    await page.evaluate(() => { (window as unknown as { benchPads: unknown[] }).benchPads.pop(); });
    await expect(page.getByTestId('pad-badge')).toHaveCount(0);
  });
}
