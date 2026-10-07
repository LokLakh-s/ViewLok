// A card's buttons on a computer (asked 02/10/2026), as jellyfin-web shows them under the mouse: "Lire" (resumes),
// "Vu" (how a member resets a title's position: seen, then not seen), « J'aime », and "…" (Informations du média,
// Rechercher des sous-titres, Signaler un problème, the card's own entries). Against the mocked Jellyfin.

import { expect, type Locator, type Page } from '@playwright/test';
import { seedSession } from './mocks';
import { shot, test } from './harness';

const film = 'Mad Max: Fury Road';
const card = (page: Page | Locator, name: string): Locator => page.getByRole('link', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first();

test('a film\'s card: its buttons under the mouse, "Vu" then "Non vu", « J\'aime », "…", then "Lire"', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/library/lib-films');
  const link = card(page, film);
  await expect(link).toBeVisible();
  // Nothing over the picture until the mouse comes.
  await expect(page.getByRole('button', { name: `Lire « ${film} »` })).toHaveCount(0);
  await link.hover();
  const play = page.getByRole('button', { name: `Lire « ${film} »` });
  await expect(play).toBeVisible();
  await expect(page.getByRole('button', { name: `Marquer « ${film} » comme vu` })).toBeVisible();
  await expect(page.getByRole('button', { name: `J’aime « ${film} »` })).toHaveAttribute('aria-pressed', 'false');
  await shot(page, 'card-buttons');

  // Seen, then not seen: Jellyfin puts the position back to the start both ways.
  await page.getByRole('button', { name: `Marquer « ${film} » comme vu` }).click();
  await expect(page.getByRole('button', { name: `Marquer « ${film} » comme non vu` })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: `Marquer « ${film} » comme non vu` }).click();
  await expect(page.getByRole('button', { name: `Marquer « ${film} » comme vu` })).toBeVisible();
  expect(rec.played.filter((m) => m.itemId === 'movie-madmax').map((m) => m.method)).toEqual(['POST', 'DELETE']);

  // « J'aime »: Jellyfin's favorite.
  await page.getByRole('button', { name: `J’aime « ${film} »` }).click();
  await expect(page.getByRole('button', { name: `Je n’aime plus « ${film} »` })).toHaveAttribute('aria-pressed', 'true');
  expect(rec.favorites).toEqual([{ method: 'POST', itemId: 'movie-madmax' }]);

  // "…": the media's facts (as jellyfin-web lists them), the subtitles, a report.
  await page.getByRole('button', { name: `Plus d’actions pour « ${film} »` }).click();
  const menu = page.getByRole('menu', { name: film });
  // The library's grid adds its own entries (ui/selection/GridScope.tsx).
  await expect(menu.getByRole('menuitem')).toHaveText([/Informations du média/, /Rechercher des sous-titres/, /Signaler un problème/,
    /Sélectionner/, /Tout lire à partir d’ici/]);
  await shot(page, 'card-buttons-menu');
  await menu.getByRole('menuitem', { name: 'Informations du média' }).click();
  const dialog = page.getByRole('dialog', { name: `Informations du média · ${film}` });
  await expect(dialog.getByText('Conteneur : mp4')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Vidéo' })).toBeVisible();
  await expect(dialog.getByText('Codec : H264')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Sous-titre' })).toHaveCount(2);
  // A member is not shown the file's path.
  await expect(dialog.getByText(/^Chemin :/)).toHaveCount(0);
  await shot(page, 'card-media-info');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // "Lire": the player, from the start (no position kept). (The mouse on a corner: "Lire" covers the middle.)
  await link.hover({ position: { x: 6, y: 6 } });
  await page.getByRole('button', { name: `Lire « ${film} »` }).click();
  await expect(page).toHaveURL(/\/player\/movie-madmax$/);
});

test('the keyboard reaches a card\'s buttons (Tab after its link); a series plays its next episode; a phone has none', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/');
  const link = page.getByRole('link', { name: /^Severance/ }).first();
  await expect(link).toBeVisible();
  await link.focus();
  await expect(page.getByRole('button', { name: /^(Lire|Reprendre) « Severance »$/ })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /^(Lire|Reprendre) « Severance »$/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/player\/ep-s\d+e\d+/);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('no buttons over the cards (jellyfin-web shows them on a computer only)', async ({ page, mock }) => {
    await mock();
    await seedSession(page);
    await page.goto('/library/lib-films');
    await expect(card(page, film)).toBeVisible();
    await card(page, film).hover().catch(() => {});
    await expect(page.getByRole('button', { name: `Lire « ${film} »` })).toHaveCount(0);
  });
});

test('"Remettre à zéro" (asked 02/10): from a card\'s "…" and from a title\'s page, the position only (POST /UserItems/{id}/UserData)', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/library/lib-films');
  const dune = 'Dune : Deuxième partie';
  const link = card(page, dune);
  await expect(link).toHaveAccessibleName(/Vu à \d+ %/);
  await link.hover({ position: { x: 6, y: 6 } });
  await page.getByRole('button', { name: `Plus d’actions pour « ${dune} »` }).click();
  const menu = page.getByRole('menu', { name: dune });
  await expect(menu.getByRole('menuitem')).toHaveText([/Lire depuis le début/, /Remettre à zéro/, /Informations du média/, /Rechercher des sous-titres/, /Signaler un problème/,
    /Sélectionner/, /Tout lire à partir d’ici/]);
  await menu.getByRole('menuitem', { name: 'Remettre à zéro' }).click();
  await expect.poll(() => rec.userData).toEqual([{ itemId: 'movie-dune', body: { PlaybackPositionTicks: 0 } }]);
  // The bar goes; nothing is marked seen.
  await expect(link).not.toHaveAccessibleName(/Vu à/);
  expect(rec.played).toEqual([]);

  // A title's page: the same entry in its "…" while it has a position (a fresh page: the server still says one).
  await mock();
  await page.goto('/item/movie-dune');
  const actions = page.getByRole('group', { name: 'Actions' });
  await expect(actions.getByRole('button', { name: /^Reprendre à/ })).toBeVisible();
  await actions.getByRole('button', { name: `Plus d’actions pour « ${dune} »` }).click();
  await page.getByRole('menu', { name: dune }).getByRole('menuitem', { name: 'Remettre à zéro' }).click();
  await expect(page.getByText(`« ${dune} » repartira du début.`)).toBeVisible();
});

test('Reprendre: a card marked seen stays a second, fades away over three, then leaves the row; "Non vu" meanwhile keeps it (asked 19/10/2026)', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/');
  const row = page.getByRole('region', { name: 'Reprendre' });
  const dune = 'Dune : Deuxième partie';
  const link = card(row, dune);
  await expect(link).toBeVisible();
  await link.hover({ position: { x: 6, y: 6 } });
  await page.getByRole('button', { name: `Marquer « ${dune} » comme vu` }).click();
  // Undone within the second: it stays.
  await page.getByRole('button', { name: `Marquer « ${dune} » comme non vu` }).click();
  await page.waitForTimeout(4500);
  await expect(link).toBeVisible();
  // Seen: still there a moment, fading, then gone; the other card stays.
  await link.hover({ position: { x: 6, y: 6 } });
  await page.getByRole('button', { name: `Marquer « ${dune} » comme vu` }).click();
  await page.waitForTimeout(500);
  await expect(link).toBeVisible();
  await page.waitForTimeout(1800);
  const opacity = await link.evaluate((el) => { let o = 1; for (let n: Element | null = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; });
  expect(opacity).toBeGreaterThan(0.05);
  expect(opacity).toBeLessThan(0.95);
  await expect(link).toHaveCount(0, { timeout: 4000 });
  await expect(card(row, 'Severance')).toBeVisible();
});
