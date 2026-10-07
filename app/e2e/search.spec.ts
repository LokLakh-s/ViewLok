// Recherche as a catalogue: the member's library ("Sur ViewLok") with every filter
// Jellyfin 12.1's GET /Items offers (e2e/library-mocks.ts answers as ItemsController.cs and
// FilterController.cs do, bodies shaped as QueryResult<BaseItemDto>, QueryFiltersLegacy,
// QueryFilters), each filter in the query sent, the chips, the sort, the address and a reload,
// the pages as one scrolls; "Tout le catalogue" (JellyCrowd's, e2e/jellycrowd-mocks.ts) with
// its own filters, several genres at once, a chip per genre, one reset for everything;
// Découvrir's platforms and a person's filmography leading there; words in either mode; the catalogue
// first when the address says no mode (19/10/2026), a person carried from one mode to the other; the
// catalogue hidden (no switch) and a child account. In French and in English, on a computer
// and on a 360-point phone: screenshots e2e/screenshots/search-*.png and discover-*.png.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { catalogueCalls, shot, test } from './harness';
import * as ex from './jellycrowd-explore-fixtures';
import * as fx from './jellycrowd-fixtures';
import { displayPreferencesMock } from './display-preferences-mocks';
import { jellycrowdMock } from './jellycrowd-mocks';
import { libraryMock } from './library-mocks';
import { seedSession, type Recorded } from './mocks';

const PHONE = { width: 360, height: 800 };
const DESKTOP = { width: 1440, height: 900 };
const YEAR = new Date().getFullYear();

/** Recherche's own grid queries (it alone sends collapseBoxSetItems=false), as objects. */
const gridCalls = (rec: Recorded) => rec.jellyfin
  .filter((c) => c.url.pathname === '/Items' && c.url.searchParams.get('collapseBoxSetItems') === 'false')
  .map((c) => Object.fromEntries(c.url.searchParams));
const lastGrid = (rec: Recorded) => gridCalls(rec).at(-1)!;
const jcCalls = (rec: Recorded, path: string) => rec.crowd.filter((c) => c.url.pathname === `/JellyCrowd${path}`);
/** The last query sent to Catalog/Discover: its first page (the next ones come as the grid scrolls); none yet: {}, for a poll to retry. */
const lastDiscover = (rec: Recorded): Record<string, string> => {
  const call = jcCalls(rec, '/Catalog/Discover').filter((c) => c.url.searchParams.get('page') === '1').at(-1);
  return call ? Object.fromEntries(call.url.searchParams) : {};
};

/** The grid's titles, in order (each card's accessible name starts with its title). */
const titles = (page: Page, list = `Sur ${brand.name}`) => page.getByRole('list', { name: list, exact: true }).getByRole('link')
  .evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? '').split(',')[0]));

/** The page's address parameters, whatever their order. */
const addressOf = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

async function phoneShot(page: Page, name: string) {
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await shot(page, name);
  await page.setViewportSize(DESKTOP);
  await page.waitForTimeout(150);
}

async function openPanel(page: Page) {
  await page.getByRole('button', { name: /^Filtres/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtres' });
  await expect(sheet).toBeVisible();
  return sheet;
}

// ---- the mode Recherche opens on

test('Recherche opens on "Tout le catalogue" (asked 19/10/2026); the library\'s addresses stay the library\'s', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ jellycrowd: jellycrowdMock({ providers: { movie: ex.providers, tv: [] } }) });
  await seedSession(page);
  await page.goto('/search');
  await expect(page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: 'Tout le catalogue' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true }).getByRole('listitem').first()).toBeVisible();
  // An address from before, with a filter only the library has: the library.
  await page.goto('/search?status=unplayed');
  await expect(page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: `Sur ${brand.name}` })).toHaveAttribute('aria-checked', 'true');
  await page.goto('/search?mode=library');
  await expect(page.getByRole('list', { name: `Sur ${brand.name}`, exact: true }).getByRole('listitem')).toHaveCount(16);
});

test(`a person carried from one mode to the other by their TMDB id: their titles on ${brand.name}, then their filmography, and back`, async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ jellycrowd: jellycrowdMock({ providers: { movie: ex.providers, tv: [] } }) });
  await seedSession(page);
  await page.goto('/search?mode=library&pid=person-tautou&pname=Audrey+Tautou');
  await expect(page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: `Sur ${brand.name}` })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: 'Tout le catalogue' }).click();
  await expect.poll(() => addressOf(page)).toEqual({ mode: 'catalog', person: '2405', name: 'Audrey Tautou' });
  await expect.poll(() => lastDiscover(rec).withPeople).toBe('2405');
  await page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: `Sur ${brand.name}` }).click();
  await expect.poll(() => addressOf(page)).toEqual({ mode: 'library', pid: 'person-tautou', pname: 'Audrey Tautou' });
  await expect.poll(() => lastGrid(rec)?.personIds).toBe('person-tautou');
});

// ---- "Sur ViewLok"

test(`Recherche, "Sur ${brand.name}": the library with its filters, the values the server has, a skeleton first`, async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/search?mode=library');
  const grid = page.getByRole('list', { name: `Sur ${brand.name}`, exact: true });
  await expect(grid.getByRole('listitem')).toHaveCount(16);
  await expect(page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: `Sur ${brand.name}` })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('16 titres')).toBeVisible();
  // By title, films and series together, each card saying which it is.
  await expect.poll(() => titles(page)).toEqual([
    'Alien', 'Arcane', 'Dark', 'Dune : Deuxième partie', 'Intouchables', 'Le Bureau des légendes', 'Le Fabuleux Destin d’Amélie Poulain',
    'Le Voyage de Chihiro', 'Mad Max: Fury Road', 'Matrix', 'Microcosmos', 'Parasite', 'Portrait de la jeune fille en feu', 'Severance', 'Shōgun', 'The Bear',
  ]);
  await expect(grid.getByRole('link', { name: /^Arcane, 2021 – 2024 · Série/ })).toBeVisible();
  expect(lastGrid(rec)).toEqual({
    includeItemTypes: 'Movie,Series', recursive: 'true', collapseBoxSetItems: 'false', sortBy: 'SortName', sortOrder: 'Ascending', startIndex: '0',
    limit: '60', fields: 'PrimaryImageAspectRatio', enableImageTypes: 'Primary', imageTypeLimit: '1', enableUserData: 'true', enableTotalRecordCount: 'true',
  });
  // The values to choose from, for the same types: FilterController (legacy and Filters2) and StudiosController.
  for (const path of ['/Items/Filters', '/Items/Filters2']) {
    const call = rec.jellyfin.find((c) => c.url.pathname === path)!;
    expect(Object.fromEntries(call.url.searchParams)).toEqual({ includeItemTypes: 'Movie,Series' });
  }
  expect(Object.fromEntries(rec.jellyfin.find((c) => c.url.pathname === '/Studios')!.url.searchParams))
    .toEqual({ includeItemTypes: 'Movie,Series', enableImages: 'false', enableTotalRecordCount: 'false' });
  await page.waitForTimeout(300);
  await shot(page, 'search-library');
  await phoneShot(page, 'search-library-phone');

  // The genres over the grid (15/10/2026, as in the catalogue): the server's, in its order, after "Tous".
  await expect(page.getByRole('group', { name: 'Genres', exact: true }).getByRole('checkbox')).toHaveText([
    'Tous', 'Action', 'Animation', 'Aventure', 'Comédie', 'Documentaire', 'Drame', 'Familial', 'Fantastique', 'Guerre', 'Horreur', 'Mystère', 'Romance',
    'Science-Fiction', 'Thriller',
  ].map((g) => new RegExp(`${g}$`)));
  const sheet = await openPanel(page);
  for (const section of ['Bibliothèque', 'Vus ou non', 'En cours', 'Note du public', 'Classification', 'Langue audio', 'Sous-titres',
    'Studios et chaînes', 'Étiquettes', 'Définition', 'Avec']) {
    await expect(sheet.getByRole(section === 'Vus ou non' || section === 'Bibliothèque' || section === 'Note du public' || section === 'Définition' ? 'radiogroup' : 'group',
      { name: section, exact: true })).toBeVisible();
  }
  await expect(sheet.getByRole('textbox', { name: 'Chercher une personne' })).toBeVisible();
  // Values from the server, in its order; languages in the reader's language.
  await expect(sheet.getByRole('group', { name: 'Langue audio' }).getByRole('checkbox')).toHaveText(['Allemand', 'Anglais', 'Coréen', 'Français', 'Japonais']);
  await expect(sheet.getByRole('radiogroup', { name: 'Bibliothèque' }).getByRole('radio')).toHaveText(['Toutes', 'Films', 'Séries', 'Documentaires']);
  await expect(sheet.getByRole('slider', { name: 'Années, à partir de' })).toHaveAttribute('aria-valuenow', '1979');
  await expect(sheet.getByRole('slider', { name: 'Années, jusqu’à' })).toHaveAttribute('aria-valuenow', '2024');
  // Only series have an airing status.
  await expect(sheet.getByRole('group', { name: 'Diffusion' })).toHaveCount(0);
  await shot(page, 'search-library-filters');
  await phoneShot(page, 'search-library-filters-phone');
});

test('each kind of filter changes the query sent, and the address', async ({ page, mock }) => {
  test.setTimeout(60_000);
  const rec = await mock();
  await seedSession(page);
  await page.goto('/search?mode=library');
  await expect(page.getByRole('list', { name: `Sur ${brand.name}`, exact: true }).getByRole('listitem')).toHaveCount(16);
  let sheet = await openPanel(page);
  const pick = async (group: string, name: string, role: 'radio' | 'checkbox' = 'checkbox') =>
    sheet.getByRole(role === 'radio' ? 'radiogroup' : 'group', { name: group, exact: true }).getByRole(role, { name, exact: true }).click();

  await pick('Vus ou non', 'Non vus', 'radio');
  await expect.poll(() => lastGrid(rec).filters).toBe('IsUnplayed');
  await expect(page).toHaveURL(/status=unplayed/);
  // "J'aime" and the genres are over the grid (15/10/2026).
  await sheet.getByRole('button', { name: 'Fermer les filtres' }).click();
  const liked = page.getByRole('button', { name: 'Seulement les titres que j’aime' });
  await liked.click();
  await expect.poll(() => lastGrid(rec).filters).toBe('IsUnplayed,IsFavorite');
  await liked.click();
  const genreRow = page.getByRole('group', { name: 'Genres', exact: true });
  await genreRow.getByRole('checkbox', { name: 'Drame' }).click();
  await genreRow.getByRole('checkbox', { name: 'Thriller' }).click();
  await expect.poll(() => lastGrid(rec).genres).toBe('Drame|Thriller');
  await expect(page).toHaveURL(/genres=Drame%7CThriller/);
  await genreRow.getByRole('checkbox', { name: 'Tous' }).click();
  await expect(page).not.toHaveURL(/genres=/);
  sheet = await openPanel(page);
  await pick('Vus ou non', 'Tous', 'radio');
  await pick('En cours', 'Seulement ceux commencés');
  await expect.poll(() => lastGrid(rec).filters).toBe('IsResumable');
  await expect.poll(() => titles(page)).toEqual(['Dune : Deuxième partie', 'Matrix']);
  await pick('En cours', 'Seulement ceux commencés');

  await sheet.getByRole('slider', { name: 'Années, à partir de' }).focus();
  await page.keyboard.press('PageUp');
  await page.keyboard.press('PageUp');
  await expect(page).toHaveURL(/minYear=1999/);
  await expect.poll(() => lastGrid(rec).years?.split(',').slice(0, 3).join(',')).toBe('1999,2000,2001');
  await page.keyboard.press('Home');
  await expect(page).not.toHaveURL(/minYear/);

  await pick('Note du public', '8 et plus', 'radio');
  await expect.poll(() => lastGrid(rec).minCommunityRating).toBe('8');
  await pick('Note du public', 'Toutes', 'radio');
  await pick('Classification', '12');
  await pick('Classification', '16');
  await expect.poll(() => lastGrid(rec).officialRatings).toBe('12|16');
  await pick('Classification', '12');
  await pick('Classification', '16');
  await pick('Langue audio', 'Japonais');
  await expect.poll(() => lastGrid(rec).audioLanguages).toBe('jpn');
  await expect.poll(() => titles(page)).toEqual(['Le Voyage de Chihiro', 'Shōgun']);
  await pick('Langue audio', 'Japonais');
  await pick('Sous-titres', 'Anglais');
  await expect.poll(() => lastGrid(rec).subtitleLanguages).toBe('eng');
  await pick('Sous-titres', 'Anglais');
  await pick('Studios et chaînes', 'Netflix');
  await expect.poll(() => lastGrid(rec).studioIds).toBe('studio-netflix');
  await expect.poll(() => titles(page)).toEqual(['Arcane', 'Dark']);
  await pick('Studios et chaînes', 'Netflix');
  await pick('Étiquettes', 'culte');
  await expect.poll(() => lastGrid(rec).tags).toBe('culte');
  await pick('Étiquettes', 'culte');
  await pick('Définition', '4K', 'radio');
  await expect.poll(() => lastGrid(rec).is4K).toBe('true');
  await pick('Définition', 'SD', 'radio');
  await expect.poll(() => lastGrid(rec).isHd).toBe('false');
  await expect.poll(() => titles(page)).toEqual(['Microcosmos']);
  await pick('Définition', 'Toutes', 'radio');
  await pick('Avec', 'Bande-annonce');
  await expect.poll(() => lastGrid(rec).hasTrailer).toBe('true');
  await pick('Avec', 'Bande-annonce');
  await pick('Bibliothèque', 'Documentaires', 'radio');
  await expect.poll(() => lastGrid(rec).parentId).toBe('lib-docs');
  // The values follow the library chosen.
  await expect.poll(() => rec.jellyfin.filter((c) => c.url.pathname === '/Items/Filters').at(-1)!.url.searchParams.get('parentId')).toBe('lib-docs');
  await pick('Bibliothèque', 'Toutes', 'radio');
  await sheet.getByRole('button', { name: /^Voir / }).click();

  // Series: their airing status.
  await page.getByRole('radiogroup', { name: 'Type de titre' }).getByRole('radio', { name: 'Séries' }).click();
  await expect.poll(() => lastGrid(rec).includeItemTypes).toBe('Series');
  sheet = await openPanel(page);
  await pick('Diffusion', 'En cours de diffusion');
  await expect.poll(() => lastGrid(rec).seriesStatus).toBe('Continuing');
  await expect.poll(() => titles(page)).toEqual(['Severance', 'Shōgun', 'The Bear']);
  await expect(page).toHaveURL(/type=series/);
  await expect(page).toHaveURL(/seriesStatus=Continuing/);
  await sheet.getByRole('button', { name: 'Fermer les filtres' }).click();
  // Films: the airing status goes.
  await page.getByRole('radiogroup', { name: 'Type de titre' }).getByRole('radio', { name: 'Films' }).click();
  await expect(page).not.toHaveURL(/seriesStatus/);
  await expect.poll(() => lastGrid(rec)).toMatchObject({ includeItemTypes: 'Movie' });
  expect(lastGrid(rec).seriesStatus).toBeUndefined();
});

test('chips: one per filter value, each removes its own, "Tout effacer" all of them; a filter with no match says so', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto(`/search?status=unplayed&genres=Drame%7CThriller&minYear=2010&audio=fre&studios=studio-netflix&quality=hd&has=extras`);
  const chips = page.getByRole('group', { name: 'Filtres actifs' });
  await expect(chips.getByRole('button')).toHaveText([
    /^Non vus/, /^Drame/, /^Thriller/, new RegExp(`^2010 – ${YEAR}`), /^Audio : Français/, /^Netflix/, /^Définition : HD/, /^Avec bonus/, /^Tout effacer$/,
  ]);
  await expect(page.getByRole('button', { name: 'Filtres, 8 actifs' })).toBeVisible();
  // Nothing matches all of that.
  await expect(page.getByText('Aucun titre ne correspond à ces filtres.')).toBeVisible();
  await shot(page, 'search-library-empty');
  await chips.getByRole('button', { name: 'Retirer le filtre « Thriller »' }).click();
  await expect.poll(() => lastGrid(rec).genres).toBe('Drame');
  await chips.getByRole('button', { name: 'Retirer le filtre « Netflix »' }).click();
  await chips.getByRole('button', { name: 'Retirer le filtre « Définition : HD »' }).click();
  await chips.getByRole('button', { name: 'Retirer le filtre « Avec bonus »' }).click();
  await expect(page).not.toHaveURL(/studios=|quality=|has=/);
  await expect.poll(() => titles(page)).toEqual(['Intouchables', 'Le Bureau des légendes', 'Portrait de la jeune fille en feu', 'Severance']);
  await shot(page, 'search-library-chips');
  await phoneShot(page, 'search-library-chips-phone');
  // "Tout effacer": every filter, the type and the sort stay.
  await chips.getByRole('button', { name: 'Tout effacer' }).click();
  await expect(page.getByRole('group', { name: 'Filtres actifs' })).toHaveCount(0);
  // An address from before (no mode): the library's mode written in with the first change, so it stays the library.
  await expect(page).toHaveURL(/\/search\?mode=library$/);
  await expect(page.getByRole('list', { name: `Sur ${brand.name}`, exact: true }).getByRole('listitem')).toHaveCount(16);
});

test('sort: a menu of orders, the same again reverses it, random draws again; all in the address', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/search?mode=library&type=movie');
  await expect.poll(() => titles(page)).toHaveLength(10);
  await page.getByRole('button', { name: 'Trier par : Titre, de A à Z' }).click();
  const menu = page.getByRole('menu', { name: 'Trier par' });
  await expect.poll(() => menu.getByRole('menuitemradio').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))))
    .toEqual(['Titre', 'Date d’ajout', 'Date de sortie', 'Note du public', 'Durée', 'Vus récemment', 'Au hasard', 'De A à Z', 'De Z à A']);
  await expect(menu.getByText('De A à Z · rechoisir pour inverser')).toBeVisible();
  // Both ways of the order, said plainly under « Ordre » (asked 07/10/2026).
  await expect(menu.getByRole('menuitemradio', { name: 'De A à Z' })).toHaveAttribute('aria-checked', 'true');
  // The menu grows out of its button: let it settle.
  await page.waitForTimeout(300);
  await shot(page, 'search-library-sort');
  await menu.getByRole('menuitemradio', { name: 'Note du public' }).click();
  await expect(page).toHaveURL(/sort=rating/);
  await expect.poll(() => [lastGrid(rec).sortBy, lastGrid(rec).sortOrder]).toEqual(['CommunityRating,SortName', 'Descending,Ascending']);
  await expect.poll(async () => (await titles(page)).slice(0, 3)).toEqual(['Le Voyage de Chihiro', 'Parasite', 'Dune : Deuxième partie']);
  // The same again: the other way.
  await page.getByRole('button', { name: 'Trier par : Note du public, les mieux notés d’abord' }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Note du public' }).click();
  await expect(page).toHaveURL(/order=asc/);
  await expect.poll(() => lastGrid(rec).sortOrder).toBe('Ascending,Ascending');
  await expect.poll(async () => (await titles(page))[0]).toBe('Microcosmos');
  // Or by its direction: back to the best first.
  await page.getByRole('button', { name: 'Trier par : Note du public, les moins bien notés d’abord' }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Les mieux notés d’abord' }).click();
  await expect.poll(() => lastGrid(rec).sortOrder).toBe('Descending,Ascending');
  await page.getByRole('button', { name: 'Trier par : Note du public, les mieux notés d’abord' }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Durée' }).click();
  await expect.poll(() => [lastGrid(rec).sortBy, lastGrid(rec).sortOrder]).toEqual(['Runtime,SortName', 'Ascending,Ascending']);
  await expect(page).not.toHaveURL(/order=/);
  // Random: one draw, and another on demand.
  await page.getByRole('button', { name: /^Trier par : Durée/ }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Au hasard' }).click();
  await expect.poll(() => lastGrid(rec).sortBy).toBe('Random');
  const draws = gridCalls(rec).length;
  await page.getByRole('button', { name: 'Mélanger à nouveau' }).click();
  await expect.poll(() => gridCalls(rec).length).toBe(draws + 1);
});

test('the address keeps the filters and the sort: an address opened as it is, a reload', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/search?type=series&sort=added&genres=Drame&status=played');
  await expect.poll(() => titles(page)).toEqual(['Dark']);
  expect(lastGrid(rec)).toMatchObject({ includeItemTypes: 'Series', sortBy: 'DateCreated,SortName', sortOrder: 'Descending,Ascending', genres: 'Drame', filters: 'IsPlayed' });
  await expect(page.getByRole('radiogroup', { name: 'Type de titre' }).getByRole('radio', { name: 'Séries' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: 'Trier par : Date d’ajout, les plus récents d’abord' })).toBeVisible();
  await page.reload();
  await expect.poll(() => titles(page)).toEqual(['Dark']);
  await page.getByRole('group', { name: 'Filtres actifs' }).getByRole('button', { name: 'Retirer le filtre « Vus »' }).click();
  // The newest first (DateCreated).
  await expect.poll(() => titles(page)).toEqual(['Severance', 'Shōgun', 'The Bear', 'Dark', 'Le Bureau des légendes']);
  // An address from before (no mode): the library's mode written in with the first change.
  await expect(page).toHaveURL(/\/search\?type=series&sort=added&genres=Drame&mode=library$/);
  await page.reload();
  await expect.poll(() => titles(page)).toEqual(['Severance', 'Shōgun', 'The Bear', 'Dark', 'Le Bureau des légendes']);
});

test('pages: the next one as the end comes near, skeleton cards meanwhile', async ({ page, mock }) => {
  const rec = await mock({ library: libraryMock({ filler: 100 }) });
  await seedSession(page);
  await page.goto('/search?mode=library&type=movie');
  const grid = page.getByRole('list', { name: `Sur ${brand.name}`, exact: true });
  await expect(grid.getByRole('listitem')).toHaveCount(60);
  await expect(page.getByText('110 titres')).toBeVisible();
  await grid.getByRole('listitem').last().scrollIntoViewIfNeeded();
  await expect(grid.getByRole('listitem')).toHaveCount(110);
  expect(gridCalls(rec).map((c) => c.startIndex)).toEqual(['0', '60']);
});

// ---- "Tout le catalogue": JellyCrowd's, with its filters

test('"Tout le catalogue": the switch keeps the kind of title; several genres, a chip each, the panel with the platform, one reset for all', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ providers: { movie: ex.providers, tv: ex.providers.slice(0, 3) } }) });
  await seedSession(page);
  await page.goto('/search?type=series&status=unplayed');
  await expect(page.getByRole('list', { name: `Sur ${brand.name}`, exact: true }).getByRole('listitem')).toHaveCount(5);
  await page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: 'Tout le catalogue' }).click();
  // Series stay series ("tv" in the catalogue); the library's filters go.
  await expect.poll(() => addressOf(page)).toEqual({ mode: 'catalog', type: 'tv' });
  const grid = page.getByRole('list', { name: 'Tout le catalogue', exact: true });
  await expect(grid.getByRole('listitem').nth(19)).toBeVisible();
  await expect(grid.getByRole('link', { name: /^Série n°1, .* · Série, À demander, note TMDB/ })).toBeVisible();
  expect(lastDiscover(rec)).toEqual({ mediaType: 'tv', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: '1' });
  await expect(page.getByRole('radiogroup', { name: 'Films ou séries' }).getByRole('radio', { name: 'Séries' })).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(300);
  await shot(page, 'search-catalog');
  await phoneShot(page, 'search-catalog-phone');

  // Several genres at once (catalog.js: genres=a,b), each a chip.
  const genres = page.getByRole('group', { name: 'Genres', exact: true });
  await genres.getByRole('checkbox', { name: 'Drame' }).click();
  await genres.getByRole('checkbox', { name: 'Animation' }).click();
  await expect(page).toHaveURL(/genre=18%2C16/);
  await expect.poll(() => lastDiscover(rec).genres).toBe('18,16');
  await expect(genres.getByRole('checkbox', { name: 'Tous' })).toHaveAttribute('aria-checked', 'false');
  const chips = page.getByRole('group', { name: 'Filtres actifs' });
  await expect(chips.getByRole('button')).toHaveText([/Drame/, /Animation/, /^Tout effacer$/]);
  await expect(page.getByRole('list', { name: 'Catalogue filtré' }).getByRole('link', { name: /^Drame \+ Animation n°1,/ })).toBeVisible();
  await chips.getByRole('button', { name: 'Retirer le filtre « Drame »' }).click();
  await expect.poll(() => lastDiscover(rec).genres).toBe('16');

  // The panel: JellyCrowd's filters and the platform.
  await page.getByRole('button', { name: 'Trier par : Popularité' }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Note' }).click();
  const sheet = await openPanel(page);
  await sheet.getByRole('radiogroup', { name: 'Plateforme' }).getByRole('radio', { name: 'Netflix' }).click();
  await expect.poll(() => lastDiscover(rec)).toMatchObject({ sortBy: 'rating', watchProviders: '8', watchRegion: 'FR', mediaType: 'tv' });
  await expect(page).toHaveURL(/provider=8/);
  await expect(sheet.getByRole('group', { name: 'Nombre de saisons' })).toBeVisible();
  await shot(page, 'search-catalog-filters');
  await phoneShot(page, 'search-catalog-filters-phone');
  // One reset for everything, genres included (catalog.js, resetFilters); the sort stays (no filter, 15/10/2026).
  await sheet.getByRole('button', { name: 'Réinitialiser' }).click();
  await expect.poll(() => addressOf(page)).toEqual({ mode: 'catalog', type: 'tv', sort: 'rating' });
  await expect.poll(() => lastDiscover(rec)).toEqual({ mediaType: 'tv', language: 'fr-FR', region: 'FR', sortBy: 'rating', page: '1' });
  await sheet.getByRole('button', { name: 'Voir les résultats' }).click();

  // A single chip can be cleared with "Tout effacer" too; the sort is no chip.
  await expect(page.getByRole('group', { name: 'Filtres actifs' })).toHaveCount(0);
  await genres.getByRole('checkbox', { name: 'Animation' }).click();
  await expect(chips.getByRole('button')).toHaveText([/Animation/, /^Tout effacer$/]);
  await chips.getByRole('button', { name: 'Tout effacer' }).click();
  await expect(page.getByRole('group', { name: 'Filtres actifs' })).toHaveCount(0);

  // Back to the library: the series stay, the catalogue's filters do not follow.
  await page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: `Sur ${brand.name}` }).click();
  await expect.poll(() => addressOf(page)).toEqual({ mode: 'library', type: 'series' });
  await expect(page.getByRole('list', { name: `Sur ${brand.name}`, exact: true }).getByRole('listitem')).toHaveCount(6);
});

test('a catalogue title, then « Retour » over its picture (computer, asked 19/10/2026): the grid as it was, its pages and its place', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  // Every title of the grid has its page (the fixtures' first film's, under its own id and name).
  const known = fx.catalog.find((i) => i.MediaType === 'movie')!;
  const details = (mediaType: string, tmdbId: number) => fx.details(mediaType, tmdbId) ?? { ...fx.details('movie', known.TmdbId)!, TmdbId: tmdbId, Title: `Film ${tmdbId}` };
  await mock({ jellycrowd: jellycrowdMock({ providers: { movie: ex.providers, tv: [] }, details }) });
  await seedSession(page);
  await page.goto('/search?mode=catalog&type=movie&sort=rating');
  const grid = page.getByRole('list', { name: 'Tout le catalogue', exact: true });
  await expect(grid.getByRole('listitem').nth(10)).toBeVisible();
  await grid.getByRole('listitem').nth(30).scrollIntoViewIfNeeded();
  await expect(grid.getByRole('listitem').nth(40)).toBeAttached();
  const before = { count: await grid.getByRole('listitem').count(), url: page.url() };
  const scrolled = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('*')].map((e) => e.scrollTop)));
  const top = await scrolled();
  expect(top).toBeGreaterThan(300);
  await grid.getByRole('link').nth(30).click();
  await expect(page).toHaveURL(/\/discover\/movie\/\d+$/);
  const back = page.getByRole('button', { name: 'Retour', exact: true });
  await expect(back).toBeVisible();
  await shot(page, 'title-back-wide');
  await back.click();
  await expect(page).toHaveURL(before.url);
  await expect(grid.getByRole('listitem')).toHaveCount(before.count);
  expect(Math.abs((await scrolled()) - top)).toBeLessThan(40);
  // On a phone, the header's arrow alone.
  await page.setViewportSize(PHONE);
  await grid.getByRole('link').nth(30).click();
  await expect(page.getByRole('button', { name: 'Retour', exact: true })).toHaveCount(1);
});

test('Découvrir keeps its rows; its platforms, "Voir plus" and the link lead to the catalogue mode; old addresses too', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ providers: { movie: ex.providers, tv: [] } }) });
  await seedSession(page);
  await page.goto('/discover');
  await expect(page.getByRole('heading', { name: 'Tendances de la semaine' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Netflix', exact: true }).getByRole('link').first()).toBeVisible();
  // No genre grid, no filters, no search here any more.
  await expect(page.getByRole('heading', { name: 'Par genre' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Filtres/ })).toHaveCount(0);
  await expect(page.getByLabel('Rechercher un film ou une série à demander')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Parcourir tout le catalogue' }).first()).toHaveAttribute('href', '/search?mode=catalog');
  expect(jcCalls(rec, '/Catalog/Genres/movie')).toHaveLength(0);
  await page.waitForTimeout(300);
  await shot(page, 'discover');
  await phoneShot(page, 'discover-phone');
  await page.getByRole('link', { name: 'Parcourir tout le catalogue' }).last().scrollIntoViewIfNeeded();
  await shot(page, 'discover-browse-all');

  // A platform picked: the catalogue filtered by it.
  await page.getByRole('region', { name: 'Plateformes de streaming' }).getByRole('button', { name: 'Voir les titres sur Disney Plus' }).click();
  await expect(page).toHaveURL(/\/search\?mode=catalog&provider=337$/);
  await expect(page.getByRole('group', { name: 'Filtres actifs' }).getByRole('button', { name: 'Retirer le filtre « Disney Plus »' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Catalogue filtré' }).getByRole('listitem')).toHaveCount(6);
  expect(lastDiscover(rec)).toMatchObject({ watchProviders: '337', watchRegion: 'FR', mediaType: 'movie' });
  await page.goBack();
  await page.getByRole('button', { name: 'Voir plus de titres sur Netflix' }).click();
  await expect(page).toHaveURL(/\/search\?mode=catalog&provider=8$/);
  await page.goBack();
  await page.getByRole('link', { name: 'Parcourir tout le catalogue' }).first().click();
  await expect(page).toHaveURL(/\/search\?mode=catalog$/);
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true }).getByRole('listitem').nth(19)).toBeVisible();

  // An old Découvrir address with a genre and a filter.
  await page.goto('/discover?type=tv&genre=18&minYear=2000');
  await expect(page).toHaveURL(/\/search\?mode=catalog&type=tv&genre=18&minYear=2000$/);
  await expect.poll(() => lastDiscover(rec)).toMatchObject({ mediaType: 'tv', genres: '18', minYear: '2000' });
});

test('a person\'s filmography in the catalogue mode, by its address', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ details: ex.details }) });
  await seedSession(page);
  await page.goto('/search?mode=catalog&person=1136406&name=Pierre+Niney');
  await expect(page.getByRole('heading', { name: 'Filmographie : Pierre Niney' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Filmographie : Pierre Niney' }).getByRole('listitem')).toHaveCount(4);
  expect(lastDiscover(rec)).toEqual({ mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: '1', withPeople: '1136406' });
  await shot(page, 'search-catalog-filmography');
});

// ---- words

test('words: the library\'s results then what can be requested; in the catalogue mode, the catalogue\'s; a chip, the filters set aside', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ providers: { movie: ex.providers, tv: [] } }) });
  await seedSession(page);
  await page.goto('/search?status=unplayed');
  await page.getByLabel('Rechercher un film, une série, un épisode').fill('dune');
  await expect(page).toHaveURL(/q=dune/);
  const films = page.getByRole('region', { name: 'Films' });
  await expect(films.getByRole('link', { name: /^Dune : Deuxième partie/ })).toBeVisible();
  await expect(page.getByRole('region', { name: `Pas encore sur ${brand.name} - à demander` }).getByRole('link', { name: 'Dune, 1984 · Film, À demander' })).toBeVisible();
  // The words as a chip; the grid and its filters wait.
  await expect(page.getByRole('button', { name: 'Effacer la recherche « dune »' })).toBeVisible();
  await expect(page.getByText('La recherche porte sur tout ; ton filtre revient quand tu l’effaces.')).toBeVisible();
  await expect(page.getByRole('list', { name: `Sur ${brand.name}`, exact: true })).toHaveCount(0);
  await page.waitForTimeout(250);
  await shot(page, 'search-words');
  await phoneShot(page, 'search-words-phone');

  // The catalogue mode: its own search, every title with its state.
  await page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: 'Tout le catalogue' }).click();
  await expect(page).toHaveURL(/mode=catalog/);
  await expect(page).toHaveURL(/q=dune/);
  const results = page.getByRole('list', { name: 'Résultats pour « dune »' });
  await expect(results.getByRole('link', { name: 'Dune, 1984 · Film, À demander' })).toBeVisible();
  await expect(results.getByRole('link', { name: 'Dune : Deuxième partie, 2024 · Film, Disponible' })).toBeVisible();
  expect(Object.fromEntries(jcCalls(rec, '/Catalog/Search').at(-1)!.url.searchParams)).toMatchObject({ query: 'dune', page: '1' });
  await expect(page.getByLabel('Rechercher un film ou une série à demander')).toHaveValue('dune');
  await shot(page, 'search-catalog-words');

  // The chip clears the words: the browse comes back.
  await page.getByRole('button', { name: 'Effacer la recherche « dune »' }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true }).getByRole('listitem').nth(19)).toBeVisible();

  // A platform, then words, then none: the platform goes too (catalog.js, search).
  await page.goto('/search?mode=catalog&provider=8');
  await expect(page.getByRole('group', { name: 'Filtres actifs' }).getByRole('button', { name: 'Retirer le filtre « Netflix »' })).toBeVisible();
  await page.getByLabel('Rechercher un film ou une série à demander').fill('monte');
  await expect(page).toHaveURL(/q=monte/);
  await expect(page.getByText('La recherche porte sur tout ; ton filtre revient quand tu l’effaces.')).toBeVisible();
  await page.getByLabel('Rechercher un film ou une série à demander').fill('');
  await expect(page).toHaveURL(/\/search\?mode=catalog$/);
  await expect(page.getByRole('group', { name: 'Filtres actifs' })).toHaveCount(0);
});

test('words found nowhere, again in pieces (21/10/2026): the part\'s number left out, then each piece, until the library answers', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/search?mode=library');
  const typed = 'Dune - 2ème partie : Arrakis';
  await page.getByLabel('Rechercher un film, une série, un épisode').fill(typed);
  await expect(page.getByRole('region', { name: 'Films' }).getByRole('link', { name: /^Dune : Deuxième partie/ })).toBeVisible();
  const terms = rec.jellyfin
    .filter((c) => c.url.pathname === '/Items' && c.url.searchParams.get('includeItemTypes') === 'Movie' && c.url.searchParams.get('searchTerm'))
    .map((c) => c.url.searchParams.get('searchTerm'));
  expect(terms.slice(-3)).toEqual([typed, 'Dune Arrakis', 'Dune']);
  // The catalogue's own search gets the words as typed: ViewLok's server cuts them the same way (gateway/src/catalog/queries.ts).
  await expect.poll(() => jcCalls(rec, '/Catalog/Search').at(-1)?.url.searchParams.get('query')).toBe(typed);
});

for (const theme of ['dark', 'light'] as const) {
  test(`a saga of films (21/10/2026): each part its card after the saga's, its name and « Partie n », one on ${brand.name} leads to it (${theme}, computer and phone)`, async ({ page, mock }) => {
    await mock({
      jellycrowd: jellycrowdMock({ search: fx.revolutionSaga }),
      displayPreferences: displayPreferencesMock({ theme: { preset: theme } }),
    });
    await seedSession(page);
    await page.setViewportSize(DESKTOP);
    await page.goto(`/search?mode=catalog&q=${encodeURIComponent('La Révolution française')}`);
    const results = page.getByRole('list', { name: 'Résultats pour « La Révolution française »' });
    const cards = results.getByRole('link');
    await expect(cards).toHaveCount(4);
    // Polled: the list is drawn again as the requests come.
    await expect.poll(() => cards.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))).toEqual([
      expect.stringMatching(/^La Révolution Française, 1989 · Série, À demander, note TMDB/),
      'La Révolution Française, partie 1 : Les Années Lumière, À demander',
      'La Révolution Française, partie 2 : Les Années Terribles, Disponible',
      expect.stringMatching(/^La Révolution française, 1989 · Film, Disponible, note TMDB/),
    ]);
    await expect(cards.nth(1)).toHaveAttribute('href', '/discover/tv/292496');
    await expect(cards.nth(2)).toHaveAttribute('href', '/item/episode-terribles');
    await expect(results.getByText('Partie 2 · La Révolution Française')).toBeVisible();
    // The saga's bookmark on its own card only.
    await expect(results.getByRole('button', { name: 'Ajouter « La Révolution Française » à « À voir »', exact: true })).toHaveCount(1);
    await page.waitForTimeout(250);
    await shot(page, `search-saga-${theme}`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await shot(page, `search-saga-${theme}-phone`);
  });
}

// ---- who sees what

test('catalogue hidden from the member: the library only, no switch, no call to the catalogue', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ Hidden: true }), visibility: fx.visibilitySettings({ Visible: false }) }) });
  await seedSession(page);
  await page.goto('/search');
  await expect(page.getByRole('list', { name: `Sur ${brand.name}`, exact: true }).getByRole('listitem')).toHaveCount(16);
  await expect.poll(() => jcCalls(rec, '/Settings/Visibility').length).toBeGreaterThan(0);
  await expect(page.getByRole('radiogroup', { name: 'Où chercher' })).toHaveCount(0);
  // An address asking for the catalogue: the library.
  await page.goto('/search?mode=catalog&genre=18');
  await expect(page.getByRole('list', { name: `Sur ${brand.name}`, exact: true }).getByRole('listitem')).toHaveCount(16);
  await page.getByLabel('Rechercher un film, une série, un épisode').fill('dune');
  await expect(page.getByRole('region', { name: 'Films' })).toBeVisible();
  await expect(page.getByRole('region', { name: `Pas encore sur ${brand.name} - à demander` })).toHaveCount(0);
  expect(catalogueCalls(rec, /^\/JellyCrowd\/(Catalog|Requests|Quota)/)).toEqual([]);
  await phoneShot(page, 'search-hidden-phone');
});

test(`child account: the catalogue to browse, what the server gives; words search ${brand.name}`, async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ visibility: fx.visibilitySettings({ IsChild: true }) }) });
  await seedSession(page);
  await page.goto('/search?mode=catalog');
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true }).getByRole('listitem').nth(19)).toBeVisible();
  // The server applies its age filter to Discover; the region goes with it.
  expect(lastDiscover(rec).region).toBe('FR');
  await expect(page.getByLabel('Rechercher un film ou une série à demander')).toHaveCount(0);
  await page.getByLabel('Rechercher un film, une série, un épisode').fill('dune');
  await expect(page.getByText(`La recherche dans le catalogue n’est pas ouverte à ce compte : voici ce qu’il y a sur ${brand.name}.`)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Films' }).getByRole('link', { name: /^Dune : Deuxième partie/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Résultats pour « dune »' })).toHaveCount(0);
  // As before: the section asks, the server answers nothing to a child.
  await expect.poll(() => jcCalls(rec, '/Catalog/Search').length).toBe(1);
  await expect(page.getByRole('region', { name: `Pas encore sur ${brand.name} - à demander` })).toHaveCount(0);
  await shot(page, 'search-child');
});

// ---- in English

test.describe('in English', () => {
  test.use({ locale: 'en-US' });

  test('Search and Discover read in English', async ({ page, mock }) => {
    await mock({ jellycrowd: jellycrowdMock({ providers: { movie: ex.providers, tv: [] } }) });
    await seedSession(page);
    await page.goto('/search?genres=Drame');
    await expect(page.getByRole('radiogroup', { name: 'Where to search' }).getByRole('radio', { name: `On ${brand.name}` })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('list', { name: `On ${brand.name}`, exact: true }).getByRole('listitem')).toHaveCount(8);
    await expect(page.getByText('8 titles')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sort by: Title, A to Z' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Filters, 1 active' })).toBeVisible();
    await page.waitForTimeout(250);
    await shot(page, 'search-library-en');
    await phoneShot(page, 'search-library-en-phone');
    await page.getByRole('button', { name: 'Filters, 1 active' }).click();
    const sheet = page.getByRole('dialog', { name: 'Filters' });
    await expect(sheet.getByRole('group', { name: 'Audio language' }).getByRole('checkbox')).toHaveText(['English', 'French', 'German', 'Japanese', 'Korean']);
    await expect(sheet.getByRole('button', { name: 'Show 8 titles' })).toBeVisible();
    await shot(page, 'search-library-filters-en');
    await sheet.getByRole('button', { name: 'Close the filters' }).click();

    await page.getByRole('radiogroup', { name: 'Where to search' }).getByRole('radio', { name: 'Whole catalogue' }).click();
    await expect(page.getByRole('list', { name: 'Whole catalogue', exact: true }).getByRole('listitem').nth(19)).toBeVisible();
    await page.waitForTimeout(250);
    await shot(page, 'search-catalog-en');
    await phoneShot(page, 'search-catalog-en-phone');

    await page.goto('/discover');
    await expect(page.getByRole('link', { name: 'Browse the whole catalogue' }).first()).toBeVisible();
    await page.waitForTimeout(250);
    await shot(page, 'discover-en');
    await phoneShot(page, 'discover-en-phone');
  });
});
