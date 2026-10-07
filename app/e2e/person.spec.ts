// A person's page (/person/[id], decided 20/10/2026: rows as a music app's artist page, a name leads there, the biography
// from Wikipédia first): from a library title's cast (Jellyfin's person, their TMDB id from Jellyfin), from a
// catalogue title's cast (TMDB's id), "Voir plus…", a person without a TMDB id, an unknown one; light and dark,
// computer and phone.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

async function chalametPage(page: Page) {
  await expect(page).toHaveURL(/\/person\/1190668$/);
  await expect(page.getByRole('heading', { name: 'Timothée Chalamet', level: 1 })).toBeVisible();
}

test('from a library title\'s cast: the person\'s page - who, the biography and its source, their rows, their films in Recherche', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({});
  await seedSession(page);
  await page.goto('/item/movie-dune');
  await page.getByRole('link', { name: 'La page de Timothée Chalamet' }).click();
  await chalametPage(page);
  await expect(page.getByText('Acteur', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Né le 27 décembre 1995 à New York City, New York, USA \(\d+ ans\)$/)).toBeVisible();
  await expect(page.getByText(/^Timothée Chalamet est un acteur franco-américain/)).toBeVisible();
  const source = page.getByRole('link', { name: 'Lire l’article sur Wikipédia (nouvel onglet)' });
  await expect(source).toHaveAttribute('href', 'https://fr.wikipedia.org/wiki/Timoth%C3%A9e_Chalamet');
  const fold = page.getByRole('button', { name: 'Lire toute la biographie' });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await fold.click();
  await expect(page.getByRole('button', { name: 'Replier la biographie' })).toHaveAttribute('aria-expanded', 'true');
  for (const row of [`Sur ${brand.name}`, 'Les plus connus', 'Films', 'Séries', 'Courts métrages', 'Apparitions']) {
    await expect(page.getByRole('heading', { name: row, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('heading', { name: 'Réalisations', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Les films de Timothée Chalamet dans Recherche, avec tous les filtres' }))
    .toHaveAttribute('href', /\/search\?mode=catalog&person=1190668&name=Timoth/);
  await shot(page, 'person-dark-desktop');

  // "Voir plus…": the whole row, newest first.
  await page.getByRole('button', { name: 'Films : voir les 24' }).click();
  await expect(page).toHaveURL(/\/person\/1190668\?row=films$/);
  await expect(page.getByRole('heading', { name: /^Films · Timothée Chalamet/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Films' }).getByRole('listitem')).toHaveCount(24);
  await shot(page, 'person-row');
});

test('from a catalogue title\'s cast: the page by TMDB\'s id; TMDB\'s biography said so', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({});
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  await page.getByRole('link', { name: 'La page de Pierre Niney' }).click();
  await expect(page).toHaveURL(/\/person\/1086736$/);
  await expect(page.getByRole('heading', { name: 'Pierre Niney', level: 1 })).toBeVisible();
  await expect(page.getByText('Source : TMDB')).toBeVisible();
  await expect(page.getByRole('heading', { name: `Sur ${brand.name}`, exact: true })).toHaveCount(0);
});

test('a library person without a TMDB id: their titles in Recherche, as before; an unknown person said so', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({});
  await seedSession(page);
  await page.goto('/person/person-stiller?name=Ben%20Stiller');
  await expect(page).toHaveURL(/\/search\?mode=library&pid=person-stiller&pname=Ben(\+|%20)Stiller$/);
  await page.goto('/person/999');
  await expect(page.getByText('Cette personne n’est pas dans le catalogue.')).toBeVisible();
});

for (const [theme, device, viewport] of [['light', 'desktop', DESKTOP], ['light', 'phone', PHONE], ['dark', 'phone', PHONE]] as const) {
  test(`the person's page, ${theme}, ${device}`, async ({ page, mock }) => {
    await page.setViewportSize(viewport);
    await mock({ displayPreferences: displayPreferencesMock(theme === 'light' ? { theme: { preset: 'light' } } : {}) });
    await seedSession(page);
    await page.goto('/person/1190668');
    await chalametPage(page);
    await page.waitForTimeout(400);
    await shot(page, `person-${theme}-${device}`);
  });
}
