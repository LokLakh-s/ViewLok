// The title pages (library and catalogue) in their shared layout (src/ui/title/): the hero
// (backdrop, logo or name, one line of facts, genres, summary), the action row and its "…",
// the season choice and compact episodes, the review dialog, the details grid, a phone.
// Screenshots fiche-*.png: desktop 1440 × 900 and phones 390 and 360, in French and English.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import type { MediaAdminRequestDto } from '../src/lib/jellycrowd/catalogExtras';
import type { MediaReviewsDto } from '../src/lib/jellycrowd/comments';
import { shot, test } from './harness';
import * as ex from './jellycrowd-explore-fixtures';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { seedSession } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONES = [{ width: 390, height: 844 }, { width: 360, height: 800 }];

const titleRequests: Record<string, MediaAdminRequestDto[]> = {
  'movie/1084736': [
    { UserName: 'Bob', Status: 'Pending', RequestedAt: '2026-09-30T18:12:00.0000000Z' },
    { UserName: 'Chloé', Status: 'Approved', RequestedAt: '2026-09-21T09:40:00.0000000Z' },
  ],
};

const named = (): MediaReviewsDto => {
  const dto = mx.reviews();
  return { ...dto, Reviews: dto.Reviews.map((r) => ({ ...r, UserName: r.UserName ?? 'Chloé' })) };
};

/** The JellyCrowd of these pages: reviews on, the explore fixtures' cast, an admin's view when asked. */
const crowd = (o: { admin?: boolean } = {}) => jellycrowdMock({
  language: fx.languageSettings({ CommentsEnabled: true }),
  visibility: fx.visibilitySettings({ IsAdmin: o.admin === true }),
  details: ex.details,
  member: { reviews: { 'movie:1084736': o.admin ? named() : mx.reviews(), 'movie:693134': mx.reviews({ mine: true }) } },
  mediaRequests: titleRequests,
});

const jcPosts = (jc: ReturnType<typeof crowd>, path: string) => jc.member.posts.filter((p) => p.path === path);

/** Whether an element lies within the window's width (nothing cut on the right). */
async function inside(page: Page, locator: ReturnType<Page['locator']>) {
  const box = (await locator.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x, 'starts in the window').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'ends in the window').toBeLessThanOrEqual(width + 0.5);
}

// ---- the hero

test('the hero: a logo stands for the name (still the heading), the name without one; the facts, the genres, the summary', async ({ page, mock }) => {
  await mock({ jellycrowd: crowd() });
  await seedSession(page);
  await page.goto('/item/series-severance');
  const severance = page.getByRole('heading', { name: 'Severance', level: 1 });
  await expect(severance.locator('img[src*="/Items/series-severance/Images/Logo"]')).toHaveCount(1);
  await expect(page.getByText('Série', { exact: true })).toBeVisible();
  for (const fact of ['depuis 2022', '2 saisons']) await expect(page.getByText(fact, { exact: true })).toBeVisible();
  // (The age rating is said again in « Informations ».)
  await expect(page.getByLabel('Classification : TV-MA').first()).toBeVisible();
  await expect(page.getByLabel('Note du public : 8,7 sur 10')).toBeVisible();
  await expect(page.getByText('Drame · Thriller · Mystère')).toBeVisible();
  // The backdrop across the page, no large poster.
  await expect(page.locator('img[src*="/Items/series-severance/Images/Backdrop"]')).toHaveCount(1);
  await expect(page.locator('img[src*="/Items/series-severance/Images/Primary"]')).toHaveCount(0);

  // No logo: the name, in large letters; the members' average in the line.
  await page.goto('/item/movie-dune');
  const dune = page.getByRole('heading', { name: 'Dune : Deuxième partie', level: 1 });
  await expect(dune).toHaveText('Dune : Deuxième partie');
  await expect(dune.locator('img')).toHaveCount(0);
  await expect(page.getByText('Film', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Note des membres : 7,3 sur 10, 3 avis')).toBeVisible();

  // A logo that does not load: the name instead.
  await page.goto('/item/movie-madmax');
  await expect(page.getByRole('heading', { name: 'Mad Max: Fury Road', level: 1 }).locator('img[src*="/Images/Logo"]')).toHaveCount(1);
  await page.route('**/Items/movie-madmax/Images/Logo**', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/item/movie-madmax');
  await expect(page.getByRole('heading', { name: 'Mad Max: Fury Road', level: 1 })).toHaveText('Mad Max: Fury Road');

  // Neither backdrop nor poster: a wash of the accent behind the name, no picture asked.
  await page.goto('/item/movie-intouchables');
  await expect(page.getByRole('heading', { name: 'Intouchables', level: 1 })).toHaveText('Intouchables');
  await expect(page.locator('img[src*="movie-intouchables"]')).toHaveCount(0);
});

test('the hero without a backdrop: the poster beside the title; a long summary folds, "Plus" unfolds it; the page\'s shape while it loads', async ({ page, mock }) => {
  const long = 'Victime d’un complot, le jeune Edmond Dantès est arrêté le jour de son mariage pour un crime qu’il n’a pas commis. '.repeat(5).trim();
  await mock({ jellycrowd: jellycrowdMock({ details: (type, id) => { const d = ex.details(type, id); return d && id === 1084736 ? { ...d, BackdropPath: undefined, Overview: long } : d; } }) });
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo', level: 1 })).toBeVisible();
  await expect(page.locator('img[src*="poster-1084736"]').first()).toBeVisible();
  await expect(page.locator('img[src*="backdrop-1084736"]')).toHaveCount(0);
  const more = page.getByRole('button', { name: 'Afficher tout le résumé' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(page.getByRole('button', { name: 'Réduire le résumé' })).toHaveAttribute('aria-expanded', 'true');
  await shot(page, 'fiche-poster-fr-desktop');

  // A slow answer: the page's shape, breathing, then the title.
  await page.route('**/Items/movie-dune', async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.fallback(); });
  await page.goto('/item/movie-dune');
  await expect(page.getByRole('progressbar', { name: 'Chargement de la fiche' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dune : Deuxième partie', level: 1 })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Chargement de la fiche' })).toHaveCount(0);
});

// ---- the action row and its "…"

test('the action row: the pill, "Depuis le début", "Marquer vu" (Jellyfin\'s played state), "Ajouter à mes médias" asked first, and "…"', async ({ page, mock }) => {
  const jc = crowd();
  const rec = await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/item/movie-dune');
  const actions = page.getByRole('group', { name: 'Actions' });
  await expect(actions.getByRole('button', { name: 'Reprendre à 1:02:13' })).toBeVisible();
  await expect(actions.getByRole('button', { name: 'Depuis le début' })).toBeVisible();
  // Their labels under them on a computer; a bubble under the mouse.
  await expect(actions.getByText('Marquer vu', { exact: true })).toBeVisible();
  await actions.getByRole('button', { name: 'Marquer comme vu' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Marquer comme vu');
  await actions.getByRole('button', { name: 'Ajouter à mes médias' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText(/comptera dans ton quota pour sa taille réelle/);
  await shot(page, 'fiche-tooltip-fr-desktop');

  // "Ajouter à mes médias": a question first; cancelled, nothing is sent.
  await actions.getByRole('button', { name: 'Ajouter à mes médias' }).click();
  const confirm = page.getByRole('dialog', { name: 'Ajouter à tes médias ?' });
  await expect(confirm.getByText('comptera dans ton quota pour sa taille réelle', { exact: false })).toBeVisible();
  await confirm.getByRole('button', { name: 'Annuler' }).click();
  await expect(confirm).toHaveCount(0);
  expect(jcPosts(jc, '/Requests/Claim')).toEqual([]);

  // Seen, then not seen: POST then DELETE /UserPlayedItems/{id}; the page follows.
  await actions.getByRole('button', { name: 'Marquer comme vu' }).click();
  await expect(page.getByText('« Dune : Deuxième partie » est marqué comme vu.')).toBeVisible();
  await expect(actions.getByRole('button', { name: 'Marquer comme non vu' })).toHaveAttribute('aria-pressed', 'true');
  await expect(actions.getByRole('button', { name: 'Lecture', exact: true })).toBeVisible();
  await expect(actions.getByRole('button', { name: 'Depuis le début' })).toHaveCount(0);
  await actions.getByRole('button', { name: 'Marquer comme non vu' }).click();
  await expect(actions.getByRole('button', { name: 'Marquer comme vu' })).toHaveAttribute('aria-pressed', 'false');
  expect(rec.played).toEqual([{ method: 'POST', itemId: 'movie-dune' }, { method: 'DELETE', itemId: 'movie-dune' }]);

  // Under the summary (asked 02/10): the trailer, TMDB, IMDb, each in a new tab.
  const links = page.getByRole('group', { name: 'Liens externes' });
  const trailer = links.getByRole('link', { name: 'Voir la bande-annonce (nouvel onglet)' });
  await expect(trailer).toHaveAttribute('href', 'https://www.youtube.com/watch?v=Way9Dexny3w');
  await expect(trailer).toHaveAttribute('target', '_blank');
  await expect(links.getByRole('link', { name: 'Voir sur TMDB (nouvel onglet)' })).toHaveAttribute('href', 'https://www.themoviedb.org/movie/693134');
  await expect(links.getByRole('link', { name: 'Voir sur IMDb (nouvel onglet)' })).toHaveAttribute('href', 'https://www.imdb.com/title/tt15239678');
  expect((await links.boundingBox())!.y).toBeLessThan((await actions.boundingBox())!.y);

  // "…": the rest, in a menu; the keyboard moves in it, Escape closes it and gives the focus back.
  const more = actions.getByRole('button', { name: 'Plus d’actions pour « Dune : Deuxième partie »' });
  await more.click();
  const menu = page.getByRole('menu', { name: 'Dune : Deuxième partie' });
  // « Informations du média » first, as on a card's "…" (02/10/2026).
  await expect(menu.getByRole('menuitem', { name: 'Informations du média' })).toBeFocused();
  await expect(menu.getByRole('menuitem')).toHaveText([/Informations du média/, /Rechercher des sous-titres/, /Signaler un problème/]);
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Rechercher des sous-titres' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Signaler un problème' })).toBeFocused();
  await shot(page, 'fiche-menu-fr-desktop');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole('menuitem', { name: 'Signaler un problème' }).click();
  await expect(page.getByRole('dialog', { name: 'Signaler un problème : Dune : Deuxième partie' })).toBeVisible();
  await page.keyboard.press('Escape');

  // The pill plays where it was left.
  await actions.getByRole('button', { name: 'Lecture', exact: true }).click();
  await expect(page).toHaveURL(/\/player\/movie-dune$/);
});

test('"Rechercher des sous-titres": the providers\' offer in a language, what each is, added for any member', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: crowd() });
  rec.subtitles.offered = [
    { Id: 'os-1', Name: 'Dune.Part.Two.2024.FRENCH.srt', Language: 'fre', Format: 'srt', Provider: 'Open Subtitles', Downloads: 22902, HashMatch: true },
    { Id: 'os-2', Name: 'Dune.Part.Two.2024.FRENCH.SDH.srt', Language: 'fre', Format: 'srt', Provider: 'Open Subtitles', Downloads: 410, HearingImpaired: true },
  ];
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/item/movie-dune');
  await page.getByRole('button', { name: 'Plus d’actions pour « Dune : Deuxième partie »' }).click();
  await page.getByRole('menuitem', { name: 'Rechercher des sous-titres' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sous-titres pour « Dune : Deuxième partie »' });
  const results = dialog.getByRole('list', { name: 'Sous-titres proposés' });
  await expect(results.getByRole('listitem')).toHaveCount(2);
  expect(rec.subtitles.searches).toEqual(['movie-dune fre']);
  await expect(results.getByRole('listitem').first()).toContainText('Fait pour ce fichier');
  await expect(results.getByRole('listitem').first()).toContainText('22 902 téléchargements');
  await expect(results.getByRole('listitem').nth(1)).toContainText('Malentendants');
  await page.waitForTimeout(300);
  await shot(page, 'fiche-subtitles-search');
  await dialog.getByRole('button', { name: 'Ajouter « Dune.Part.Two.2024.FRENCH.srt »' }).click();
  await expect(dialog.getByText('Sous-titres ajoutés : ils apparaissent dans le lecteur d’ici quelques instants.')).toBeVisible();
  expect(rec.subtitles.added).toEqual([{ itemId: 'movie-dune', subtitleId: 'os-1' }]);
  await dialog.getByRole('combobox', { name: 'Langue' }).selectOption('eng');
  await expect.poll(() => rec.subtitles.searches).toEqual(['movie-dune fre', 'movie-dune eng']);
});

test('a catalogue title\'s row: "Demander", "À voir", "…"; an administrator\'s "Demander au nom d\'un membre…"; each reachable on a phone', async ({ page, mock }) => {
  await mock({ jellycrowd: crowd() });
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  const actions = page.getByRole('group', { name: 'Actions' });
  await expect(actions.getByRole('button', { name: /Demander$/ })).toBeEnabled();
  await expect(actions.getByRole('button', { name: 'Ajouter à ta liste « À voir »' })).toHaveAttribute('aria-pressed', 'false');
  await actions.getByRole('button', { name: 'Plus d’actions pour « Le Comte de Monte-Cristo »' }).click();
  const menu = page.getByRole('menu', { name: 'Le Comte de Monte-Cristo' });
  await expect(menu.getByRole('menuitem')).toHaveText([/Signaler un problème/, /Demander pour Léa/]);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  // A phone: the pill across the width, the round buttons under it, "…" as a sheet.
  await page.setViewportSize({ width: 360, height: 800 });
  const pill = actions.getByRole('button', { name: /Demander$/ });
  await expect.poll(async () => Math.round((await pill.boundingBox())!.width)).toBe(360 - 32);
  await inside(page, actions);
  await actions.getByRole('button', { name: 'Plus d’actions pour « Le Comte de Monte-Cristo »' }).click();
  await expect(menu.getByRole('menuitem', { name: 'Signaler un problème' })).toBeVisible();
  await shot(page, 'fiche-menu-fr-phone360');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});

test('a film the member owns already: its catalogue page says so in the row ("Déjà dans tes médias"), its library page offers nothing', async ({ page, mock }) => {
  const owned = fx.record({ TmdbId: 693134, MediaType: 'movie', Title: 'Dune : Deuxième partie', Status: 'Available' });
  await mock({ jellycrowd: jellycrowdMock({ mine: [owned] }) });
  await seedSession(page);
  await page.goto('/discover/movie/693134');
  const actions = page.getByRole('group', { name: 'Actions' });
  await expect(actions.getByRole('button', { name: 'Déjà dans tes médias' })).toBeDisabled();
  await expect(actions.getByRole('button', { name: 'Ajouter à mes médias' })).toHaveCount(0);
  await page.goto('/item/movie-dune');
  await expect(page.getByRole('heading', { name: 'Dune : Deuxième partie', level: 1 })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: /médias/ })).toHaveCount(0);
});

test('an administrator\'s "…": "Demander au nom d\'un membre…" opens the request dialog, which offers it; the details hold their card', async ({ page, mock }) => {
  await mock({ admin: true, jellycrowd: crowd({ admin: true }) });
  await seedSession(page, { isAdmin: true });
  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('region', { name: 'Informations' }).getByRole('region', { name: 'Demandé par 2 membres' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Plus d’actions pour « Le Comte de Monte-Cristo »' }).click();
  await page.getByRole('menuitem', { name: 'Demander au nom d’un membre…' }).click();
  await expect(page.getByRole('dialog', { name: 'Demander « Le Comte de Monte-Cristo »' }).getByText('Demander au nom de')).toBeVisible();
});

// ---- the episodes

test('a series\' episodes: tabs on a computer, a sheet on a phone; compact rows that play, lead to the episode, say what was seen', async ({ page, mock }) => {
  await mock({ jellycrowd: crowd() });
  await seedSession(page);
  await page.goto('/item/series-severance');
  const episodes = page.getByRole('region', { name: 'Épisodes' });
  await expect(episodes.getByRole('tab', { name: 'Saison 1' })).toHaveAttribute('aria-selected', 'true');
  await expect(episodes.getByText('4 épisodes')).toBeVisible();
  const rows = episodes.getByRole('listitem');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0).getByText('É1 · 55 min')).toBeVisible();
  await expect(rows.nth(0).getByText('Vu', { exact: true })).toBeVisible();
  const third = rows.nth(2);
  await expect(third.getByText('É3 · 55 min')).toBeVisible();
  await expect(third.getByText('Vu à 40 %')).toBeVisible();
  await expect(third.getByRole('link', { name: 'Détails de 3. En perspective' })).toHaveAttribute('href', '/item/ep-s1e3');
  await expect(third.getByText('Résumé de l’épisode 3 de la saison 1.')).toBeVisible();
  const play = third.getByRole('button', { name: 'Lire 3. En perspective' });
  expect(Math.round((await play.boundingBox())!.width)).toBe(200);
  await play.hover();
  await shot(page, 'fiche-episodes-fr-desktop');
  await play.click();
  await expect(page).toHaveURL(/\/player\/ep-s1e3\?startTicks=13200000000$/);
  await page.goBack();

  // A phone: the season is a choice opening a sheet; smaller stills.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(episodes.getByRole('tablist')).toHaveCount(0);
  expect(Math.round((await episodes.getByRole('button', { name: 'Lire 3. En perspective' }).boundingBox())!.width)).toBe(128);
  await episodes.getByRole('button', { name: 'Saison 1 : changer de saison' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Saison 1' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('menuitemradio', { name: 'Saison 2' }).click();
  await expect(episodes.getByRole('link', { name: 'Détails de 1. Bonjour, M. Milchick' })).toBeVisible();
  await expect(episodes.getByRole('button', { name: 'Saison 2 : changer de saison' })).toBeVisible();
  await inside(page, episodes.getByRole('listitem').first());
  await shot(page, 'fiche-episodes-fr-phone390');
  // The season's "…": its claim.
  await episodes.getByRole('button', { name: 'Options de « Saison 2 »' }).click();
  await expect(page.getByRole('menuitem', { name: 'Ajouter la saison 2 à mes médias' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize(DESKTOP);
  await expect(episodes.getByRole('tab', { name: 'Saison 2' })).toHaveAttribute('aria-selected', 'true');
});

// ---- the reviews

test('the reviews: the average and the cards; "Donner mon avis" opens a dialog (Escape keeps nothing), then "Modifier mon avis"', async ({ page, mock }) => {
  const jc = crowd();
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  const reviews = page.getByRole('region', { name: 'Avis' });
  await expect(reviews.getByText('7,5 sur 10 · 2 notes')).toBeVisible();
  await expect(reviews.getByRole('list', { name: 'Avis des membres' }).getByRole('listitem')).toHaveCount(2);
  await reviews.getByRole('button', { name: 'Donner mon avis' }).click();
  const write = page.getByRole('dialog', { name: 'Ton avis sur « Le Comte de Monte-Cristo »' });
  await write.getByRole('textbox', { name: 'Ton commentaire' }).fill('Un brouillon');
  await page.keyboard.press('Escape');
  await expect(write).toHaveCount(0);
  expect(jcPosts(jc, '/Comments')).toEqual([]);
  await reviews.getByRole('button', { name: 'Donner mon avis' }).click();
  await expect(write.getByRole('textbox', { name: 'Ton commentaire' })).toHaveValue('');
  await write.getByRole('radio', { name: 'Noter 7 sur 10' }).click();
  await shot(page, 'fiche-review-fr-desktop');
  await write.getByRole('button', { name: 'Publier l’avis' }).click();
  await expect(write).toHaveCount(0);
  await expect(reviews.getByText('Ton avis est publié.')).toBeVisible();
  expect(jcPosts(jc, '/Comments').at(-1)!.body).toMatchObject({ Rating: 7, Text: '' });
  // A phone: the dialog is a sheet.
  await page.setViewportSize({ width: 360, height: 800 });
  await reviews.getByRole('button', { name: 'Modifier mon avis' }).click();
  await expect(write.getByRole('radio', { name: 'Noter 7 sur 10' })).toHaveAttribute('aria-checked', 'true');
  await inside(page, write.getByRole('button', { name: 'Mettre à jour' }));
  await shot(page, 'fiche-review-fr-phone360');
});

// ---- the details, the cast, similar titles

test('the details grid (credits, studio, date, length, age rating, languages, links), the cast and similar titles of a library title', async ({ page, mock }) => {
  await mock({ jellycrowd: crowd() });
  await seedSession(page);
  await page.goto('/item/movie-dune');
  const info = page.getByRole('region', { name: 'Informations' });
  const grid = info.getByRole('list', { name: 'Informations' });
  for (const name of [
    'Réalisation : Denis Villeneuve', 'Scénario : Jon Spaihts, Denis Villeneuve', 'Studio : Legendary Pictures, Warner Bros. Pictures',
    'Sortie : 27 février 2024', 'Durée : 2 h 46 min', 'Classification : 12', 'Titre original : Dune: Part Two',
    'Audio : Anglais, Français', 'Sous-titres : Français, Anglais',
  ]) await expect(grid.getByRole('listitem', { name })).toBeVisible();
  // The links are under the summary now (asked 02/10), not here.
  await expect(info.getByRole('group', { name: 'Liens externes' })).toHaveCount(0);

  const cast = page.getByRole('region', { name: 'Distribution' });
  await expect(cast.getByText('Timothée Chalamet')).toBeVisible();
  await expect(cast.getByText('Paul Atréides')).toBeVisible();
  await expect(cast.locator('img[src*="/Items/person-chalamet/Images/Primary"]')).toHaveCount(1);
  // No photo: the initial.
  await expect(cast.getByText('A', { exact: true })).toBeVisible();

  const similar = page.getByRole('region', { name: 'Similaires' });
  // A corner of the card: its middle is the "Lire" button under the mouse (as in jellyfin-web).
  await similar.getByRole('link', { name: /^Mad Max: Fury Road/ }).click({ position: { x: 6, y: 6 } });
  await expect(page).toHaveURL(/\/item\/movie-madmax$/);

  // A catalogue title: its credits lead to the people's pages; no administrator's card for a member.
  await page.goto('/discover/movie/1084736');
  const catalogInfo = page.getByRole('region', { name: 'Informations' });
  await expect(catalogInfo.getByRole('listitem', { name: 'Sortie : 28 juin 2024' })).toBeVisible();
  await expect(catalogInfo.getByRole('link', { name: 'La page de Alexandre de La Patellière' })).toBeVisible();
  await expect(catalogInfo.getByRole('region', { name: /^Demandé par/ })).toHaveCount(0);
});

// ---- a phone

for (const size of PHONES) {
  test(`a phone (${size.width}): the picture on top, the title block under it, nothing cut; no motion when asked for less`, async ({ page, mock }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mock({ jellycrowd: crowd() });
    await seedSession(page);
    await page.setViewportSize(size);
    for (const path of ['/item/movie-dune', '/item/series-severance', '/discover/movie/1084736']) {
      await page.goto(path);
      const heading = page.getByRole('heading', { level: 1 }).first();
      await expect(heading).toBeVisible();
      // At once (no fade) when the reader asks for less motion.
      expect(await heading.evaluate((el) => {
        for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) if (n.style.opacity && n.style.opacity !== '1') return n.style.opacity;
        return '1';
      })).toBe('1');
      const picture = page.locator('img[src*="Backdrop"], img[src*="backdrop"]').first();
      const pictureBox = (await picture.boundingBox())!;
      expect(Math.round(pictureBox.width)).toBe(size.width);
      expect(Math.round(pictureBox.height)).toBe(Math.round((size.width * 9) / 16));
      expect(pictureBox.y + pictureBox.height).toBeLessThanOrEqual((await heading.boundingBox())!.y + 24);
      await inside(page, heading);
      await inside(page, page.getByRole('group', { name: 'Actions' }));
      await inside(page, page.getByRole('list', { name: 'Informations' }));
    }
  });
}

/** The page at the top, then scrolled to a section, on a computer and both phones. */
async function shots(page: Page, name: string, lang: string, below?: string) {
  const sizes = [{ size: DESKTOP, tag: 'desktop' }, ...PHONES.map((size) => ({ size, tag: `phone${size.width}` }))];
  for (const { size, tag } of sizes) {
    await page.setViewportSize(size);
    await page.waitForTimeout(400);
    await page.mouse.move(size.width / 2, size.height / 2);
    await page.mouse.wheel(0, -20000);
    await page.waitForTimeout(350);
    await shot(page, `fiche-${name}-${lang}-${tag}`);
    if (below) {
      await page.getByRole('heading', { name: below, exact: true }).first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(350);
      await shot(page, `fiche-${name}-${lang}-${tag}-below`);
    }
  }
  await page.setViewportSize(DESKTOP);
}

for (const lang of ['fr', 'en'] as const) {
  test.describe(`screenshots (${lang})`, () => {
    test.use({ locale: lang === 'fr' ? 'fr-FR' : 'en-US' });
    const t = (fr: string, en: string) => (lang === 'fr' ? fr : en);

    test(`the title pages, ${lang}`, async ({ page, mock }) => {
      // Many pages at two sizes: 20 s alone, past the default 30 s on a busy machine.
      test.setTimeout(90_000);
      await mock({ jellycrowd: crowd() });
      await seedSession(page);

      await page.goto('/item/movie-dune');
      await expect(page.getByRole('heading', { name: 'Dune : Deuxième partie' })).toBeVisible();
      await shots(page, 'film-resume', lang, t('Informations', 'Details'));

      await page.goto('/item/series-severance');
      await expect(page.getByRole('heading', { name: 'Severance' })).toBeVisible();
      await shots(page, 'series', lang, t('Épisodes', 'Episodes'));

      await page.goto('/item/ep-s1e3');
      await expect(page.getByRole('heading', { name: 'En perspective' })).toBeVisible();
      await shots(page, 'episode', lang);

      await page.goto('/discover/movie/1084736');
      await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();
      await shots(page, 'catalogue-requestable', lang, t('Distribution', 'Cast'));

      await page.goto('/discover/movie/693134');
      await expect(page.getByRole('heading', { name: 'Dune : Deuxième partie' })).toBeVisible();
      await shots(page, 'catalogue-available', lang);
    });

    test(`an administrator's view, ${lang}`, async ({ page, mock }) => {
      await mock({ admin: true, jellycrowd: crowd({ admin: true }) });
      await seedSession(page, { isAdmin: true });
      await page.goto('/discover/movie/1084736');
      await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();
      await shots(page, 'admin', lang, t('Informations', 'Details'));
    });
  });
}

// « Télécharger » (lib/downloads.ts, 20/10/2026): for a member allowed to, once ViewLok's server answers; a link from
// it, followed by the browser as a download; the files left today said; the day's limit and a refused right said.
test(`« Télécharger »: the right, ${brand.name}'s server, the link followed as a download, what is left today said`, async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ canDownload: true, downloadTicket: { left: 9 } });
  await seedSession(page);
  await page.goto('/item/movie-madmax');
  const button = page.getByRole('button', { name: 'Télécharger « Mad Max: Fury Road »' });
  await expect(button).toBeVisible();
  await button.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Le fichier tel quel, dans tes Téléchargements. Il peut être gros (souvent 1 à 10 Go).');
  await shot(page, 'fiche-download');
  // The browser downloads the link (its download manager: Playwright's routes do not see it; the file's name comes
  // from ViewLok's server, gateway/test/downloads.test.ts).
  const download = page.waitForEvent('download');
  await button.click();
  expect((await download).url()).toMatch(/\/lokview-api\/Downloads\/File\/ticket-1$/);
  expect(rec.downloads.tickets).toEqual(['movie-madmax']);
  await expect(page.getByText('Le téléchargement de « Mad Max: Fury Road » commence. Il t’en reste 9 aujourd’hui.')).toBeVisible();
  // An episode has it too; a series does not.
  await page.goto('/item/ep-s1e4');
  await expect(page.getByRole('button', { name: 'Télécharger « Vous êtes vous »' })).toBeVisible();
  await page.goto('/item/series-severance');
  await expect(page.getByRole('heading', { name: 'Severance' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Télécharger/ })).toHaveCount(0);
});

test('« Télécharger »: the day\'s limit reached and a right taken back are said; no right: no button', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ canDownload: true, downloadTicket: { status: 429 } });
  await seedSession(page);
  await page.goto('/item/movie-madmax');
  await page.getByRole('button', { name: 'Télécharger « Mad Max: Fury Road »' }).click();
  await expect(page.getByText('Tu as atteint ton nombre de téléchargements pour aujourd’hui. Réessaie demain.')).toBeVisible();
  await shot(page, 'fiche-download-limit');

  await mock({ canDownload: true, downloadTicket: { status: 403 } });
  await page.goto('/item/movie-madmax');
  await page.getByRole('button', { name: 'Télécharger « Mad Max: Fury Road »' }).click();
  await expect(page.getByText('Ton compte n’a pas le droit de télécharger. Demande-le à l’administrateur.')).toBeVisible();

  await mock({ canDownload: false });
  await page.goto('/item/movie-madmax');
  await expect(page.getByRole('button', { name: 'Lecture' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Télécharger/ })).toHaveCount(0);
});
