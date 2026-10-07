// The pictures of the README and the docs of the public repository: whole screens in English, in the dark theme, with
// the tests' made-up library (its French titles given their English names on the screen, see `english`).
// Runs with the guide's pictures only (GUIDE_SHOTS=1): e2e/screenshots/readme/<id>.png.

import { mkdirSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { DESKTOP, main, member, open, PHONE } from './guide-captures';
import { test } from './harness';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import { seedSession } from './mocks';

const OUT = 'e2e/screenshots/readme';

test.use({ deviceScaleFactor: 2, locale: 'en-US' });
test.skip(!process.env.GUIDE_SHOTS, 'GUIDE_SHOTS not given');

/** The made-up library's French words, as an English-speaking server would show them. */
const ENGLISH: [RegExp | string, string][] = [
  ['Bob lit Lost sur Salon', 'Bob is playing Lost on Living room'],
  ['Chloé s’est connectée depuis Firefox', 'Chloé signed in from Firefox'],
  ['Adresse IP : ', 'IP address: '],
  ['La tâche Extraire les images des chapitres a échoué', 'Extract Chapter Images failed'],
  ['Le plugin TMDb a été mis à jour', 'TMDb was updated'],
  ['Analyser la médiathèque', 'Scan Media Library'],
  ['Extraire les images des chapitres', 'Extract Chapter Images'],
  ['Nettoyer les journaux', 'Clean Log Directory'],
  ['Dune : Deuxième partie', 'Dune: Part Two'],
  ['Le Comte de Monte-Cristo', 'The Count of Monte Cristo'],
  ['Le Fabuleux Destin d’Amélie Poulain', 'Amélie'],
  ['Le Fabuleux Destin d\'Amélie Poulain', 'Amélie'],
  ['Intouchables', 'The Intouchables'],
  ['Là-haut', 'Up'],
  ['Le retour du fils prodige', 'The Prodigal Son Returns'],
  ['Bienvenue à Piltover', 'Welcome to the Playground'],
  ['En perspective', 'Half Loop'],
  ['Vous êtes vous', 'You Are'],
  ['Bœuf', 'Beef'],
  ['Paul Atréides s’unit à Chani et aux Fremen pour mener la révolte contre ceux qui ont anéanti sa famille.',
    'Paul Atreides unites with Chani and the Fremen while on a warpath of revenge against the conspirators who destroyed his family.'],
  ['En 1600, au Japon, le seigneur Yoshii Toranaga lutte pour sa vie face à ses ennemis du Conseil des régents.',
    'In Japan in the year 1600, Lord Yoshii Toranaga is fighting for his life as his enemies on the Council of Regents unite against him.'],
  ['Anatomie d’une chute', 'Anatomy of a Fall'],
  ['Paul Atréides', 'Paul Atreides'],
  ['Dame Jessica', 'Lady Jessica'],
  ['Aventure', 'Adventure'],
  ['Science-fiction', 'Science Fiction'],
  ['Séries', 'Series'],
  ['Pilote', 'Pilot'],
  ['Épisodes spéciaux', 'Specials'],
  ['Documentaires', 'Documentaries'],
  ['Science-Fiction', 'Science Fiction'],
  ['Fantastique', 'Fantasy'],
  ['Comédie', 'Comedy'],
  ['Drame', 'Drama'],
  ['Le salon', 'Living room'],
  ['Salon', 'Living room'],
  [/\bSaison (\d+)/g, 'Season $1'],
  [/\bÉpisode (\d+)/g, 'Episode $1'],
  [/Résumé de l’épisode (\d+) de la saison (\d+)\./g, 'Episode $1 of season $2.'],
];

/** The page's texts in English, just before its picture (the made-up library is French). */
async function english(page: Page) {
  await page.evaluate((pairs) => {
    const swaps = pairs.map(([from, to, regex]) => [regex ? new RegExp(from, 'g') : from, to] as const);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      let text = node.nodeValue ?? '';
      for (const [from, to] of swaps) text = typeof from === 'string' ? text.split(from).join(to) : text.replace(from, to);
      if (text !== node.nodeValue) node.nodeValue = text;
    }
  }, ENGLISH.map(([from, to]) => (typeof from === 'string' ? [from, to, false] : [from.source, to, true]) as [string, string, boolean]));
}

/** Every picture of the page loaded, nothing moving any more. */
async function settled(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect.poll(() => page.evaluate(() => [...document.images].every((i) => i.complete))).toBe(true);
  await page.waitForTimeout(500);
}

/** The whole window. */
async function shoot(page: Page, id: string) {
  await settled(page);
  await english(page);
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/${id}.png`, animations: 'disabled', caret: 'hide' });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lokview.guide.seen', '1'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(DESKTOP);
});

test('a member\'s screens', async ({ page, mock }) => {
  const { mine, statuses } = fx.everyStatus();
  await mock(member('dark', {
    likes: [
      { TmdbId: fx.arcane.TmdbId, MediaType: 'tv', Title: fx.arcane.Title, PosterPath: '/arcane.jpg', AddedAt: '2026-10-15T19:00:00.000Z' },
      { TmdbId: fx.dune.TmdbId, MediaType: 'movie', Title: fx.dune.Title, ItemId: 'movie-dune' },
    ],
  }, { mine, statuses, member: { notifications: mx.notifications(), watchlist: [mx.watchEntry(fx.arcane, 3), mx.watchEntry(fx.monteCristo, 5)] } }));
  await seedSession(page);

  await open(page, '/');
  await expect(page.getByRole('heading', { name: 'Continue watching' })).toBeVisible();
  await shoot(page, 'home');

  await open(page, '/item/movie-dune');
  await expect(page.getByRole('button', { name: /^(Resume|Play)/ }).first()).toBeVisible();
  await shoot(page, 'title');

  await open(page, '/discover');
  await expect(main(page).getByRole('link').first()).toBeVisible();
  await shoot(page, 'discover');

  await open(page, '/discover/tv/126308');
  await page.getByRole('button', { name: /Request$/ }).first().click();
  await expect(page.getByRole('dialog').first()).toBeVisible();
  await shoot(page, 'request');
  await page.keyboard.press('Escape');

  await open(page, '/my-media');
  await expect(main(page).getByRole('heading').first()).toBeVisible();
  await shoot(page, 'my-media');

  await open(page, '/calendar');
  await expect(main(page).getByRole('heading').first()).toBeVisible();
  await shoot(page, 'calendar');

  await page.setViewportSize(PHONE);
  await open(page, '/');
  await expect(page.getByRole('heading', { name: 'Continue watching' })).toBeVisible();
  await shoot(page, 'phone');
});

test('an administrator\'s screens', async ({ page, mock }) => {
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  for (const [id, href] of [
    ['admin-dashboard', '/admin/server'],
    ['admin-requests', '/admin/requests?status=all'],
    ['admin-torrents', '/admin/requests/torrents'],
    ['admin-users', '/admin/users'],
    ['admin-storage', '/admin/users/storage'],
    ['admin-stats', '/admin/stats'],
  ] as const) {
    await open(page, href);
    await expect(main(page).getByRole('heading').first()).toBeVisible();
    await shoot(page, id);
  }
});
