// The interface's size (asked 02/10/2026, lib/uiScale.ts): as designed up to 1440p, ×1.5 in 4K and ×3 in 8K,
// with nothing overflowing sideways and the menus opening by their button; "Affichage" sets it for the device.

import { expect, type Page } from '@playwright/test';
import { shot, test } from './harness';
import { seedSession } from './mocks';

const zoom = (page: Page) => page.evaluate(() => document.documentElement.style.zoom || '1');
const overflows = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollWidth > document.scrollingElement!.clientWidth + 1);

test('Automatique: 1440p as designed, 4K ×1.5, 8K ×3; nothing overflows; the account menu opens by its button', async ({ page, mock }) => {
  // 12 pages drawn up to 8K: about 9 s alone, beyond the default 30 s with the whole suite running beside it.
  test.setTimeout(90_000);
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  for (const [width, height, expected] of [[2560, 1440, '1'], [3840, 2160, '1.5'], [7680, 4320, '3']] as const) {
    await page.setViewportSize({ width, height });
    for (const path of ['/', '/requests', '/item/movie-dune', '/admin/requests']) {
      await page.goto(path);
      await expect(page.locator('[role=main]')).toBeVisible();
      await expect.poll(() => zoom(page)).toBe(expected);
      expect(await overflows(page), `${path} at ${width}×${height}`).toBe(false);
    }
  }
  // 4K: the account menu next to its button, on screen (its anchor measured on screen, placed in page units).
  await page.setViewportSize({ width: 3840, height: 2160 });
  await page.goto('/');
  const button = page.getByRole('button', { name: /^Ton compte \(Alice\)/ });
  // Read before it opens: the page behind an open menu is hidden from the accessibility tree.
  const b = (await button.boundingBox())!;
  await button.click();
  const menu = page.getByRole('menu', { name: 'Menu du compte' });
  await expect(menu).toBeVisible();
  await page.waitForTimeout(400);
  const m = (await menu.boundingBox())!;
  // Beside the account row (the sidebar's), level with its bottom, on screen.
  expect(m.x).toBeGreaterThanOrEqual(b.x + b.width);
  expect(m.x - (b.x + b.width)).toBeLessThan(150);
  expect(Math.abs(m.y + m.height - (b.y + b.height))).toBeLessThan(30);
  expect(m.y + m.height).toBeLessThanOrEqual(2160);
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Réglages', exact: true }).click();
  await page.getByRole('link', { name: 'Taille de l’interface' }).click();
  await expect(page).toHaveURL(/\/settings\/display$/);
  await page.waitForTimeout(300);
  await shot(page, 'scale-display-4k');
});

test('"Affichage": a size chosen for the device replaces Automatique, kept across visits; Automatique again', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/settings/display');
  const sizes = page.getByRole('radiogroup', { name: 'Taille de l’interface' });
  await expect(sizes.getByRole('radio', { name: /^Automatique/ })).toHaveAttribute('aria-checked', 'true');
  await expect(sizes.getByRole('radio', { name: /^Automatique/ })).toHaveAccessibleName(/Ici : 100 %/);
  await sizes.getByRole('radio', { name: '130 %' }).click();
  await expect.poll(() => zoom(page)).toBe('1.3');
  expect(await page.evaluate(() => localStorage.getItem('lokview.uiScale'))).toBe('1.3');
  expect(await overflows(page)).toBe(false);
  await page.reload();
  await expect.poll(() => zoom(page)).toBe('1.3');
  await page.getByRole('radiogroup', { name: 'Taille de l’interface' }).getByRole('radio', { name: /^Automatique/ }).click();
  await expect.poll(() => zoom(page)).toBe('1');
  expect(await page.evaluate(() => localStorage.getItem('lokview.uiScale'))).toBeNull();
});
