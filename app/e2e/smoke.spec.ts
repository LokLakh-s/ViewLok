// Smoke test of the exported web app: home, library, search, a film's and a series' pages, a refused token, signing out.
// Signing in has its own tests: sign-in.spec.ts (a Jellyfin account), and those of the brick that signs in, if any.
// Every network call is mocked (e2e/mocks.ts). Screenshots go to e2e/screenshots/.

import { expect } from '@playwright/test';
import { brand } from '../src/brand';
import { APP_VERSION } from '../src/lib/config';
import { ACCESS_TOKEN } from './fixtures';
import { shot, test } from './harness';
import { parseAuthorization, seedSession } from './mocks';

test('home: its rows, on a computer and a phone; a card opens with the keyboard', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  for (const row of ['À suivre', 'Ajouts récents dans Films', 'Ajouts récents dans Séries', 'Bibliothèques']) {
    await expect(page.getByRole('heading', { name: row })).toBeVisible();
  }
  // Empty library (Documentaires) has no "latest" row; the music library is left out.
  await expect(page.getByRole('heading', { name: 'Ajouts récents dans Documentaires' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Musique/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Dune : Deuxième partie, 2024, Vu à 38 %/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /The Bear, S2 · É1 · Bœuf/ })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  // Every Jellyfin call: the MediaBrowser header with this device and the session's token.
  expect(rec.jellyfin.length).toBeGreaterThan(3);
  // Playwright's "Desktop Chrome" announces itself as Chrome on Windows.
  for (const call of rec.jellyfin) {
    expect(parseAuthorization(call.authorization)).toMatchObject({ Client: brand.name, Version: APP_VERSION, Device: 'Chrome (Windows)', Token: ACCESS_TOKEN });
    expect(call.headers['x-emby-authorization']).toBeUndefined();
  }
  await shot(page, 'home');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await shot(page, 'home-phone');

  // Keyboard: a card is a link, Enter opens it.
  await page.getByRole('link', { name: /^Mad Max: Fury Road/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/item\/movie-madmax$/);
  await expect(page.getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();
});

test('series page: seasons, episodes, watched state and progress', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/item/series-severance');

  await expect(page.getByRole('heading', { name: 'Severance' })).toBeVisible();
  await expect(page.getByText('depuis 2022')).toBeVisible();
  await expect(page.getByText('Drame · Thriller · Mystère')).toBeVisible();
  // Opens on the season of the next episode, which is half seen.
  await expect(page.getByRole('tab', { name: 'Saison 1' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('link', { name: 'Détails de 1. Bon retour, Helly R.' })).toBeVisible();
  await expect(page.getByText('Vu', { exact: true })).toHaveCount(2);
  await expect(page.getByText('Vu à 40 %')).toBeVisible();
  await shot(page, 'series');
  await page.getByRole('tab', { name: 'Saison 1' }).scrollIntoViewIfNeeded();
  await shot(page, 'series-episodes');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('heading', { name: 'Severance' }).scrollIntoViewIfNeeded();
  await shot(page, 'series-phone');
  await page.setViewportSize({ width: 1440, height: 900 });

  // Keyboard: Enter on a season tab.
  await page.getByRole('tab', { name: 'Saison 2' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Détails de 1. Bonjour, M. Milchick' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Détails de 1. Bon retour, Helly R.' })).toHaveCount(0);

  // The series' play button resumes its next episode where it was left (22 min).
  await page.getByRole('button', { name: 'Reprendre S1 · É3' }).click();
  await expect(page).toHaveURL(/\/player\/ep-s1e3\?startTicks=13200000000$/);
});

test('film page: resume where it was left, or from the start', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/item/movie-dune');

  await expect(page.getByRole('heading', { name: 'Dune : Deuxième partie' })).toBeVisible();
  // The runtime, in the header's line (and again in « Informations »).
  await expect(page.getByText('2 h 46 min').first()).toBeVisible();
  await expect(page.getByText('Science-fiction · Aventure')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reprendre à 1:02:13' })).toBeVisible();
  await shot(page, 'movie');
  await page.getByRole('button', { name: 'Depuis le début' }).click();
  await expect(page).toHaveURL(/\/player\/movie-dune$/);
});

test('library and search', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/library/lib-films');

  await expect(page.getByRole('heading', { name: 'Films' })).toBeVisible();
  await expect(page.getByText('9 titres')).toBeVisible();
  const names = () => page.getByRole('list', { name: 'Films' }).getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!.split(',')[0]));
  await expect.poll(async () => (await names()).length).toBe(9);
  await page.getByRole('button', { name: 'Trier par : Titre, de A à Z' }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Date de sortie' }).click();
  await expect(page).toHaveURL(/sort=released/);
  await expect.poll(async () => (await names()).slice(0, 2)).toEqual(['Dune : Deuxième partie', 'Portrait de la jeune fille en feu']);
  const yearCall = rec.jellyfin.findLast((c) => c.url.pathname === '/Items');
  expect(yearCall?.url.searchParams.get('sortBy')).toBe('PremiereDate,ProductionYear,SortName');
  expect(yearCall?.url.searchParams.get('parentId')).toBe('lib-films');
  await shot(page, 'library');

  // Recherche opens on the whole catalogue (19/10/2026): "Sur ViewLok" for the library's words.
  await page.getByRole('link', { name: 'Recherche' }).click();
  await page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: `Sur ${brand.name}` }).click();
  await page.getByLabel('Rechercher un film, une série, un épisode').fill('sev');
  await expect(page.getByRole('heading', { name: 'Séries' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Severance/ })).toBeVisible();
  await expect(page).toHaveURL(/\/search\?mode=library&q=sev$/);
  await shot(page, 'search');
});

test('a token Jellyfin refuses: the session ends, back to the sign-in screen', async ({ page, mock }) => {
  await mock({ me: 401 });
  await seedSession(page);
  await page.goto('/item/movie-dune');
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem('lokview.session'))).toBeNull();
});

test('sign out: the server session ends, and a reload does not bring it back', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();

  await page.getByRole('button', { name: 'Ton compte (Alice)' }).click();
  await page.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  const logout = rec.jellyfin.find((c) => c.url.pathname === '/Sessions/Logout');
  expect(logout?.method).toBe('POST');
  expect(parseAuthorization(logout?.authorization).Token).toBe(ACCESS_TOKEN);
  expect(await page.evaluate(() => localStorage.getItem('lokview.session'))).toBeNull();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
});
