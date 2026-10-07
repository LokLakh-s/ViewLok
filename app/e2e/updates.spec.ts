// The app's own updates (asked 10/10/2026): the site's, taken without asking at a quiet moment, then said; the
// desktop app's, which needs a restart, offered in a banner (its bridge mocked here; desktop/test/e2e.mjs checks the
// real one). Against the mocked servers.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession } from './mocks';
import { shot, test } from './harness';

/** The desktop app's bridge, telling of a version ready (on a Mac: published) soon after the page listens. */
const desktop = (page: Page, mac = false) => page.addInitScript((isMac) => {
  const w = window as unknown as { e2eInstalled: number };
  w.e2eInstalled = 0;
  Object.defineProperty(window, 'lokviewDesktop', {
    value: Object.freeze({
      platform: isMac ? 'darwin' : 'linux',
      version: '0.17.0',
      onUpdateReady: (cb: (info: { version: string; manual: boolean }) => void) => { setTimeout(() => cb({ version: '9.9.9', manual: isMac }), 300); },
      installUpdate: () => { w.e2eInstalled++; },
    }),
  });
}, mac);

const banner = (page: Page) => page.getByRole('region', { name: 'Mise à jour de l’appli' });

test('the desktop app\'s update: a banner; « Plus tard » hides it; « Installer » asks the app to install', async ({ page, mock }) => {
  await mock();
  await desktop(page);
  await seedSession(page);
  await page.goto('/');
  await expect(banner(page)).toContainText(`${brand.name} 9.9.9 est disponible.`);
  await shot(page, 'update-banner');
  await banner(page).getByRole('button', { name: 'Plus tard' }).click();
  await expect(banner(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { e2eInstalled: number }).e2eInstalled)).toBe(0);

  // Told again by the next launch (a new page): offered again.
  await page.reload();
  await banner(page).getByRole('button', { name: 'Installer' }).click();
  await expect(banner(page)).toContainText('Installation de la mise à jour…');
  await expect(banner(page).getByRole('button')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { e2eInstalled: number }).e2eInstalled)).toBe(1);
});

// To look at: on a phone-sized window, in the light theme.
test('the banner on a narrow window, light theme', async ({ page, mock }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mock({ displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await desktop(page);
  await seedSession(page);
  await page.goto('/');
  await expect(banner(page)).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'update-banner-light-narrow');
});

test('the Mac app\'s: said, its download offered', async ({ page, mock }) => {
  await mock();
  await desktop(page, true);
  await seedSession(page);
  await page.goto('/');
  await expect(banner(page)).toContainText(`${brand.name} 9.9.9 est disponible pour Mac`);
  await banner(page).getByRole('button', { name: 'Télécharger' }).click();
  expect(await page.evaluate(() => (window as unknown as { e2eInstalled: number }).e2eInstalled)).toBe(1);
  // The download opens in the browser: the banner stays, for « Plus tard ».
  await expect(banner(page).getByRole('button', { name: 'Plus tard' })).toBeVisible();
});

test('in a browser: no banner', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Ton compte/ })).toBeVisible();
  await page.waitForTimeout(600);
  await expect(banner(page)).toHaveCount(0);
});

/** The site serves a newer version than the page's; resolves once the page has asked. */
async function newerOnSite(page: Page): Promise<() => number> {
  let asked = 0;
  await page.route('**/version.txt', (route) => { asked++; return route.fulfill({ status: 200, contentType: 'text/plain', body: '99.0.0\n' }); });
  return () => asked;
}

/** Counts the page's loads (a reload is one more). */
function loads(page: Page): () => number {
  let n = 0;
  page.on('load', () => { n++; });
  return () => n;
}

test('the site\'s update: taken without asking once no one uses the page, then said', async ({ page, mock }) => {
  await mock();
  await page.clock.install();
  const asked = await newerOnSite(page);
  const loaded = loads(page);
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Ton compte/ })).toBeVisible();
  await expect.poll(asked).toBeGreaterThan(0);
  // Someone uses the page: it waits.
  await page.clock.runFor(30_000);
  // The wheel reaches the page with its next frame: waited for, or it would count from after the clock's next run.
  await page.evaluate(() => window.addEventListener('wheel', () => { document.documentElement.dataset.wheeled = 'yes'; }, { once: true }));
  await page.mouse.wheel(0, 100);
  await expect(page.locator('html')).toHaveAttribute('data-wheeled', 'yes');
  await page.clock.runFor(40_000);
  expect(loaded()).toBe(1);
  // A minute without anyone: reloaded into the new version, which says so.
  await page.clock.runFor(40_000);
  await expect.poll(loaded).toBe(2);
  await expect(page.getByText(`${brand.name} est à jour`)).toBeVisible();
  await shot(page, 'update-done');
  // Still behind (a cache in the way): no reload again before half an hour.
  await page.clock.runFor(10 * 60_000);
  expect(loaded()).toBe(2);
});

test('the site\'s update waits while a form has unsaved changes', async ({ page, mock }) => {
  await mock();
  await page.clock.install();
  const asked = await newerOnSite(page);
  const loaded = loads(page);
  await seedSession(page);
  await page.goto('/settings/playback');
  await expect(page.getByRole('heading', { name: 'Lecture', exact: true })).toBeVisible();
  await expect.poll(asked).toBeGreaterThan(0);
  await page.getByRole('checkbox', { name: 'Lancer l’épisode suivant automatiquement' }).click();
  // The field left (nothing typed any more), no one there for long: the change is kept, no reload.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.clock.runFor(3 * 60_000);
  expect(loaded()).toBe(1);
  // Saved: nothing holds it any more.
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  await page.clock.runFor(2 * 60_000);
  await expect.poll(loaded).toBe(2);
});

// 10/10/2026: a film would not start in a tab opened two releases before (its hls.js no longer on the site). The site
// now keeps the earlier versions' files (scripts/deploy-web.sh); should one be missing all the same, the page reloads
// into the new version instead of failing, once.
test('the player\'s code gone from the site: the page reloads into the new version, once', async ({ page, mock }) => {
  await mock();
  let chunk = 0;
  await page.route(/\/_expo\/static\/js\/web\/hls-[^/]*\.js$/, (route) => (++chunk === 1 ? route.fulfill({ status: 404, body: '' }) : route.fallback()));
  // The stream itself is not this test's: left unanswered.
  await page.route('**/master.m3u8*', () => {});
  // The ASS track burned in ("Mon style partout" off): the stream that needs hls.js.
  await page.addInitScript(() => localStorage.setItem('lokview.player', JSON.stringify({ ownStyleEverywhere: false })));
  const loaded = loads(page);
  await seedSession(page);
  await page.goto('/item/movie-madmax');
  await page.getByRole('button', { name: 'Lecture' }).click();
  await expect(page).toHaveURL(/\/player\/movie-madmax$/);
  const box = page.viewportSize()!;
  await page.mouse.move(box.width / 2, box.height / 2);
  const player = page.getByRole('region', { name: 'Lecteur vidéo' });
  // Subtitles to burn in: a stream converted by the server, played through hls.js.
  await player.getByRole('button', { name: 'Sous-titres' }).click();
  await player.getByRole('menuitemradio', { name: /Panneaux/ }).click();
  await expect.poll(loaded).toBe(2);
  await expect(page).toHaveURL(/\/player\/movie-madmax$/);
  await expect(page.getByRole('region', { name: 'Lecteur vidéo' })).toBeVisible();
  expect(chunk).toBe(1);
  // No second reload, whatever comes next.
  await page.waitForTimeout(1500);
  expect(loaded()).toBe(2);
});
