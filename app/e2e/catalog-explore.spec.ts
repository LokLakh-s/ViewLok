// Exploring JellyCrowd's catalogue further, against the mocked plugin (e2e/jellycrowd-mocks.ts;
// bodies shaped as its C# models: Models/WatchProvider.cs, CastMember.cs, CatalogItem.cs in
// e2e/jellycrowd-explore-fixtures.ts; Models/LanguageSettingDto.cs in e2e/jellycrowd-fixtures.ts),
// under the site's CSP: the catalogue's filters, now in Recherche's "Tout le catalogue" mode
// (the address, the query sent to Catalog/Discover, the chips; old Découvrir addresses lead
// there), Découvrir's streaming platforms, a title's cast and a person's filmography, the TMDB /
// IMDb links, the instance's Discord and support links; and who sees them (a child account
// too, as in JellyCrowd's own pages; nobody when the catalogue is hidden). In French, then
// in English.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import * as ex from './jellycrowd-explore-fixtures';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { seedSession, type Recorded } from './mocks';

const PHONE = { width: 360, height: 800 };
const DESKTOP = { width: 1440, height: 900 };
const YEAR = new Date().getFullYear();

const jcCalls = (rec: Recorded, path: string) => rec.crowd.filter((c) => c.url.pathname === `/JellyCrowd${path}`);
/** The last query sent to Catalog/Discover: its first page (the next ones come as the grid scrolls). */
const lastDiscover = (rec: Recorded) => Object.fromEntries(jcCalls(rec, '/Catalog/Discover').filter((c) => c.url.searchParams.get('page') === '1').at(-1)!.url.searchParams);
const withProviders = () => jellycrowdMock({ providers: { movie: ex.providers, tv: ex.providers.slice(0, 3) }, details: ex.details });

async function phoneShot(page: Page, name: string) {
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(250);
  await shot(page, name);
  await page.setViewportSize(DESKTOP);
}

async function press(page: Page, key: string, times: number) {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

// ---- filters (Web/catalog.js: the filter bar, pagePath, renderActiveFilters)

test('filters: the panel, the address, the query sent, the chips; reload keeps them, a chip or "Tout effacer" takes them off', async ({ page, mock }) => {
  test.setTimeout(60_000);
  const rec = await mock({ jellycrowd: jellycrowdMock({ details: ex.details }) });
  await seedSession(page);
  // The filters moved from Découvrir to Recherche's catalogue mode.
  await page.goto('/search?mode=catalog');
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true }).getByRole('listitem').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Filtres', exact: true })).toBeVisible();

  // The sort: its button only (15/10/2026: it was in the panel too, and a chip).
  await page.getByRole('button', { name: 'Trier par : Popularité' }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Note' }).click();
  await expect(page).toHaveURL(/sort=rating/);
  await page.getByRole('button', { name: 'Filtres', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtres' });
  await expect(sheet).toBeVisible();
  // JellyCrowd's defaults: 1900 to this year, 0 to 10, every language and country; no seasons on films.
  await expect(sheet.getByRole('radiogroup', { name: 'Trier par' })).toHaveCount(0);
  await expect(sheet.getByRole('slider', { name: 'Années, à partir de' })).toHaveAttribute('aria-valuenow', '1900');
  await expect(sheet.getByRole('slider', { name: 'Années, jusqu’à' })).toHaveAttribute('aria-valuenow', String(YEAR));
  await expect(sheet.getByRole('slider', { name: 'Note, au plus' })).toHaveAttribute('aria-valuenow', '10');
  await expect(sheet.getByRole('group', { name: 'Nombre de saisons' })).toHaveCount(0);
  await expect(sheet.getByRole('radiogroup', { name: 'Langue originale' }).getByRole('radio', { name: 'Toutes' })).toHaveAttribute('aria-checked', 'true');

  await sheet.getByRole('slider', { name: 'Années, à partir de' }).focus();
  await press(page, 'PageUp', 9);
  await expect(page).toHaveURL(/minYear=1990/);
  await sheet.getByRole('slider', { name: 'Note, au moins' }).focus();
  await press(page, 'PageUp', 6);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/minRating=6\.5/);
  await sheet.getByRole('radiogroup', { name: 'Langue originale' }).getByRole('radio', { name: 'Japonais' }).click();
  await sheet.getByRole('radiogroup', { name: 'Pays d’origine' }).getByRole('radio', { name: 'Japon' }).click();
  await expect(page).toHaveURL(/country=JP/);
  await expect(sheet.getByText('1990 – ' + YEAR)).toBeVisible();
  await shot(page, 'catalog-filters');
  await phoneShot(page, 'catalog-filters-phone');

  // The query, as JellyCrowd builds it: a bound only when it narrows.
  await expect.poll(() => lastDiscover(rec)).toEqual({
    mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'rating', page: '1', minYear: '1990', minRating: '6.5', originalLanguage: 'ja', originCountry: 'JP',
  });
  await sheet.getByRole('button', { name: 'Voir les résultats' }).click();
  await expect(sheet).toHaveCount(0);

  // The chips say what narrows the grid.
  const chips = page.getByRole('group', { name: 'Filtres actifs' });
  await expect(chips.getByRole('button')).toHaveText([new RegExp(`^1990 – ${YEAR}`), /^Note 6,5 – 10/, /^Langue : Japonais/, /^Pays : Japon/, /^Tout effacer$/]);
  await expect(page.getByRole('button', { name: 'Filtres, 4 actifs' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Catalogue filtré' }).getByRole('listitem').nth(19)).toBeVisible();
  await shot(page, 'catalog-filters-chips');
  await phoneShot(page, 'catalog-filters-chips-phone');

  // Kept in the address: a reload finds them again.
  await page.reload();
  await expect(chips.getByRole('button', { name: 'Retirer le filtre « Langue : Japonais »' })).toBeVisible();
  await chips.getByRole('button', { name: 'Retirer le filtre « Langue : Japonais »' }).click();
  await expect(page).not.toHaveURL(/lang=/);
  await expect.poll(() => lastDiscover(rec).originalLanguage).toBeUndefined();
  expect(lastDiscover(rec).originCountry).toBe('JP');
  await expect(page.getByRole('button', { name: 'Filtres, 3 actifs' })).toBeVisible();

  // "Tout effacer": every filter, the sort kept (it is no filter, as on ViewLok).
  await chips.getByRole('button', { name: 'Tout effacer' }).click();
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Filtres actifs' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/search\?mode=catalog&sort=rating$/);
  await expect.poll(() => lastDiscover(rec)).toEqual({ mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'rating', page: '1' });
});

test('filters on series: the season range, a sparse feed that goes on past empty pages; a filter survives the switch of type', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/search?mode=catalog&minYear=2000');
  await expect(page.getByRole('button', { name: 'Filtres, 1 actif' })).toBeVisible();
  await page.getByRole('radio', { name: 'Séries' }).click();
  await expect(page).toHaveURL(/type=tv/);
  // The years stay (catalog.js, setMediaType).
  await expect(page).toHaveURL(/minYear=2000/);

  await page.getByRole('button', { name: 'Filtres, 1 actif' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtres' });
  const seasons = sheet.getByRole('group', { name: 'Nombre de saisons' });
  await expect(seasons.getByRole('slider', { name: 'Saisons, au plus' })).toHaveAttribute('aria-valuetext', '20+');
  await seasons.getByRole('slider', { name: 'Saisons, au plus' }).focus();
  await page.keyboard.press('Home');
  await press(page, 'ArrowRight', 2);
  await expect(page).toHaveURL(/maxSeasons=3/);
  await expect(sheet.getByText('Pour les séries : la recherche peut prendre un peu plus de temps.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Fermer les filtres' }).click();

  await expect(page.getByRole('group', { name: 'Filtres actifs' }).getByRole('button', { name: 'Retirer le filtre « Saisons 1 – 3 »' })).toBeVisible();
  const grid = page.getByRole('list', { name: 'Catalogue filtré' });
  const seasonCalls = () => jcCalls(rec, '/Catalog/Discover').filter((c) => c.url.searchParams.get('maxSeasons') === '3');
  // Page 1: three (a short page is not the end here).
  await expect.poll(() => seasonCalls().length).toBeGreaterThan(0);
  expect(Object.fromEntries(seasonCalls()[0]!.url.searchParams)).toMatchObject({ mediaType: 'tv', maxSeasons: '3', minYear: '2000', page: '1' });
  expect(seasonCalls()[0]!.url.searchParams.get('minSeasons')).toBeNull();
  // The grid is short of the window: the next pages come by themselves; page 2 is empty, page 3
  // is asked at once (two more titles), then six empty pages in a row end it.
  const pages = () => seasonCalls().map((c) => c.url.searchParams.get('page'));
  await expect.poll(pages).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Afficher la suite' })).toHaveCount(0);
  await expect(grid.getByRole('listitem')).toHaveCount(5);

  // Back to films: the season range goes.
  await page.getByRole('radio', { name: 'Films' }).click();
  await expect(page).not.toHaveURL(/maxSeasons/);
  await expect(page).not.toHaveURL(/type=/);
});

// ---- platforms (Api/CatalogController.cs, Providers; Web/catalog.js, buildRowQueue)

test('platforms: the region\'s, with their logos; a row for the first four; one picked filters the catalogue', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: withProviders() });
  await seedSession(page);
  await page.goto('/discover');
  const picker = page.getByRole('region', { name: 'Plateformes de streaming' });
  await expect(picker.getByRole('button', { name: /^Voir les titres sur / })).toHaveCount(6);
  await expect(picker.getByRole('button', { name: 'Voir les titres sur Netflix' })).toBeVisible();
  // Logos from TMDB's CDN (the CSP allows it), the initial when there is none.
  await expect(picker.locator('img[src^="https://image.tmdb.org/t/p/w"][src$="/logo-netflix.jpg"]')).toHaveCount(1);
  await expect(picker.getByRole('button', { name: 'Voir les titres sur OCS' }).locator('img')).toHaveCount(0);
  const providerCall = jcCalls(rec, '/Catalog/Providers/movie')[0]!;
  expect(Object.fromEntries(providerCall.url.searchParams)).toEqual({ region: 'FR', language: 'fr-FR' });

  for (const name of ['Netflix', 'Amazon Prime Video', 'Disney Plus', 'Canal+']) {
    await expect(page.getByRole('region', { name, exact: true }).getByRole('link', { name: new RegExp(`^${name.replace('+', '\\+')} n°1,`) })).toBeVisible();
  }
  await expect(page.getByRole('region', { name: 'Apple TV+', exact: true })).toHaveCount(0);
  const netflixRow = jcCalls(rec, '/Catalog/Discover').find((c) => c.url.searchParams.get('watchProviders') === '8')!;
  expect(Object.fromEntries(netflixRow.url.searchParams)).toEqual({
    mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: '1', watchProviders: '8', watchRegion: 'FR',
  });
  await page.getByRole('region', { name: 'Plateformes de streaming' }).scrollIntoViewIfNeeded();
  await shot(page, 'catalog-platforms');
  await page.setViewportSize(PHONE);
  await page.getByRole('region', { name: 'Plateformes de streaming' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot(page, 'catalog-platforms-phone');
  await page.setViewportSize(DESKTOP);

  // "Voir plus": the full grid of that platform, in Recherche's catalogue mode.
  await page.getByRole('button', { name: 'Voir plus de titres sur Netflix' }).click();
  await expect(page).toHaveURL(/\/search\?mode=catalog&provider=8$/);
  const chips = page.getByRole('group', { name: 'Filtres actifs' });
  await expect(chips.getByRole('button', { name: 'Retirer le filtre « Netflix »' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Catalogue filtré' }).getByRole('listitem')).toHaveCount(6);
  expect(lastDiscover(rec)).toMatchObject({ watchProviders: '8', watchRegion: 'FR', page: '1' });
  await shot(page, 'catalog-platform-filtered');
  await chips.getByRole('button', { name: 'Retirer le filtre « Netflix »' }).click();
  await expect(page).not.toHaveURL(/provider=/);

  // A platform from the picker; then another type of title: the platform goes, the type's platforms come (in the panel).
  await page.goto('/discover');
  await page.getByRole('region', { name: 'Plateformes de streaming' }).getByRole('button', { name: 'Voir les titres sur Disney Plus' }).click();
  await expect(page).toHaveURL(/\/search\?mode=catalog&provider=337$/);
  await page.getByRole('radio', { name: 'Séries' }).click();
  await expect(page).not.toHaveURL(/provider=/);
  await page.getByRole('button', { name: 'Filtres', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Filtres' }).getByRole('radiogroup', { name: 'Plateforme' }).getByRole('radio'))
    .toHaveText(['Toutes', 'Netflix', 'Amazon Prime Video', 'Disney Plus']);
  expect(jcCalls(rec, '/Catalog/Providers/tv')).toHaveLength(1);
});

// ---- cast, filmography and links (Web/catalog.js: openModal, renderCast, applyPersonFilter)

test('a title\'s cast with photos, its credits and TMDB / IMDb links, a name leading to the person\'s page; a filmography by its address', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: withProviders() });
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();

  const links = page.getByRole('group', { name: 'Liens externes' });
  const tmdb = links.getByRole('link', { name: 'Voir sur TMDB (nouvel onglet)' });
  await expect(tmdb).toHaveAttribute('href', 'https://www.themoviedb.org/movie/1084736');
  await expect(tmdb).toHaveAttribute('target', '_blank');
  await expect(tmdb).toHaveAttribute('rel', 'noopener noreferrer');
  const imdb = links.getByRole('link', { name: 'Voir sur IMDb (nouvel onglet)' });
  await expect(imdb).toHaveAttribute('href', 'https://www.imdb.com/title/tt1084736');
  await expect(imdb).toHaveAttribute('target', '_blank');
  await expect(imdb).toHaveAttribute('rel', 'noopener noreferrer');

  // The credits: in the details grid (« Informations »), each name the person's page (20/10/2026).
  await expect(page.getByRole('list', { name: 'Informations' }).getByRole('listitem', { name: 'Réalisation : Matthieu Delaporte' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Informations' }).getByRole('listitem', { name: 'Scénario : Matthieu Delaporte, Alexandre de La Patellière' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'La page de Alexandre de La Patellière' })).toHaveAttribute('href', '/person/77');

  const cast = page.getByRole('region', { name: 'Distribution' });
  await expect(cast.getByRole('link')).toHaveCount(5);
  const niney = cast.getByRole('link', { name: 'La page de Pierre Niney' });
  await expect(niney).toHaveAttribute('href', '/person/1136406');
  await expect(niney.locator('img[src="https://image.tmdb.org/t/p/w185/profile-niney.jpg"]')).toHaveCount(1);
  // No photo: the initial.
  await expect(cast.getByRole('link', { name: 'La page de Vassili Schneider' }).locator('img')).toHaveCount(0);
  await page.getByRole('region', { name: 'Distribution' }).scrollIntoViewIfNeeded();
  await shot(page, 'catalog-cast');
  await page.setViewportSize(PHONE);
  await page.getByRole('group', { name: 'Liens externes' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot(page, 'catalog-cast-phone');
  await page.setViewportSize(DESKTOP);

  // The filmography (where the person's page leads, e2e/person.spec.ts): Recherche's catalogue mode filtered by the person, films only.
  await page.goto('/search?mode=catalog&person=1136406&name=Pierre+Niney');
  await expect(page.getByRole('heading', { name: 'Filmographie : Pierre Niney' })).toBeVisible();
  const grid = page.getByRole('list', { name: 'Filmographie : Pierre Niney' });
  await expect(grid.getByRole('listitem')).toHaveCount(4);
  await expect(grid.getByRole('link', { name: /^Frantz, 2016 · Film/ })).toBeVisible();
  expect(lastDiscover(rec)).toEqual({ mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: '1', withPeople: '1136406' });
  await expect(page.getByRole('radio', { name: 'Films' })).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'catalog-filmography');
  await phoneShot(page, 'catalog-filmography-phone');
  await page.getByRole('group', { name: 'Filtres actifs' }).getByRole('button', { name: 'Retirer le filtre « Pierre Niney »' }).click();
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true })).toBeVisible();

  // A series' cast leads to the people's pages too.
  await page.goto('/discover/tv/126308');
  await expect(page.getByRole('heading', { name: 'Shōgun', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Distribution' }).getByRole('link', { name: 'La page de Anaïs Demoustier' })).toHaveAttribute('href', '/person/1379280');
  await expect(page.getByRole('link', { name: 'Voir sur TMDB (nouvel onglet)' })).toHaveAttribute('href', 'https://www.themoviedb.org/tv/126308');
  // A search leaves a filmography.
  await page.goto('/discover?person=1136406&name=Pierre+Niney');
  await page.getByLabel('Rechercher un film ou une série à demander').fill('monte');
  await expect(page).toHaveURL(/q=monte/);
  await expect(page).not.toHaveURL(/person=/);
});

test('no IMDb id: TMDB only; films not offered: the people\'s pages still, no filmography (it is films)', async ({ page, mock }) => {
  const jc = jellycrowdMock({
    language: fx.languageSettings({ MoviesEnabled: false }),
    details: (type, id) => { const d = ex.details(type, id); return d ? { ...d, ImdbId: undefined } : null; },
  });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/tv/126308');
  await expect(page.getByRole('heading', { name: 'Shōgun', exact: true })).toBeVisible();
  const links = page.getByRole('group', { name: 'Liens externes' });
  await expect(links.getByRole('link')).toHaveCount(1);
  await expect(links.getByRole('link', { name: 'Voir sur TMDB (nouvel onglet)' })).toBeVisible();
  const cast = page.getByRole('region', { name: 'Distribution' });
  await expect(cast.getByRole('link', { name: 'La page de Pierre Niney' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Informations' }).getByRole('listitem', { name: 'Création : Rachel Kondo' })).toBeVisible();
  // An address with a person (an old Découvrir one too): nothing to show for films, the series browse as usual.
  await page.goto('/discover?person=1136406&name=Pierre+Niney');
  await expect(page).toHaveURL(/\/search\?mode=catalog&person=1136406/);
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true }).getByRole('link', { name: /^Série n°1,/ })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Filtres actifs' })).toHaveCount(0);
});

// ---- Discord (Web/header.js: insertHeaderLinks; Settings/Language), « Soutenir » and « Donner mon avis » (09/12/2026,
// lib/accountLinks.ts: the administrator's links)

test('Discord and donations: in the account menu, in a new tab', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ DiscordInviteUrl: 'https://discord.gg/lokview', SupportLinkUrl: 'https://ko-fi.com/lokview' }) }) });
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Ton compte (Alice)' }).click();
  const menu = page.getByRole('menu', { name: 'Menu du compte' });
  const discord = menu.getByRole('menuitem', { name: 'Rejoindre notre Discord (nouvel onglet)' });
  await expect(discord).toHaveAttribute('href', 'https://discord.gg/lokview');
  await expect(discord).toHaveAttribute('target', '_blank');
  await expect(discord).toHaveAttribute('rel', 'noopener noreferrer');
  // The administrator's own page: the core's words.
  const donate = menu.getByRole('menuitem', { name: 'Soutenir (nouvel onglet)' });
  await expect(donate).toHaveAttribute('href', 'https://ko-fi.com/lokview');
  await expect(donate).toHaveAttribute('rel', 'noopener noreferrer');
  await shot(page, 'catalog-account-links');
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(250);
  await shot(page, 'catalog-account-links-phone');
  await page.setViewportSize(DESKTOP);
});

test('Discord: only when set (and well-formed), not when the catalogue is hidden; the administrator\'s feedback form', async ({ page, mock }) => {
  const jc = jellycrowdMock({ language: fx.languageSettings({ DiscordInviteUrl: 'https://discord.gg/lokview', FeedbackLinkUrl: 'https://forms.example/avis' }) });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/');
  const open = async () => {
    await page.getByRole('button', { name: 'Ton compte (Alice)' }).click();
    return page.getByRole('menu', { name: 'Menu du compte' });
  };
  let menu = await open();
  await expect(menu.getByRole('menuitem', { name: /^Rejoindre notre Discord/ })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Donner mon avis (nouvel onglet)' })).toHaveAttribute('href', 'https://forms.example/avis');
  await page.keyboard.press('Escape');

  // Not set: nothing.
  jc.language = fx.languageSettings();
  await page.reload();
  menu = await open();
  await expect(menu.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /^Rejoindre notre Discord/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Set, but JellyCrowd is hidden from this member (header.js: pluginVisible): nothing.
  jc.language = fx.languageSettings({ Hidden: true, DiscordInviteUrl: 'https://discord.gg/lokview', SupportLinkUrl: 'https://ko-fi.com/lokview' });
  jc.visibility = fx.visibilitySettings({ Visible: false });
  await page.reload();
  menu = await open();
  await expect(menu.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /^Rejoindre notre Discord/ })).toHaveCount(0);
  // « Soutenir » is every member's, whatever the catalogue's visibility.
  await expect(menu.getByRole('menuitem', { name: 'Soutenir (nouvel onglet)' })).toHaveAttribute('href', 'https://ko-fi.com/lokview');
});

// ---- a child account: JellyCrowd hides its search (and reviews); ViewLok also leaves its rows out (01/10/2026)

test('child account: filters, cast, links and the Discord link stay, as in JellyCrowd; the search, Découvrir\'s rows and the donations do not', async ({ page, mock }) => {
  const jc = jellycrowdMock({
    visibility: fx.visibilitySettings({ IsChild: true }),
    language: fx.languageSettings({ DiscordInviteUrl: 'https://discord.gg/lokview', SupportLinkUrl: 'https://ko-fi.com/lokview' }),
    providers: { movie: ex.providers, tv: [] },
    details: ex.details,
  });
  const rec = await mock({ jellycrowd: jc });
  await seedSession(page);
  // No row for a child, platforms included: Découvrir leads to Recherche's catalogue, with its filters.
  await page.goto('/discover');
  await expect(page).toHaveURL(/\/search\?mode=catalog$/);
  await expect(page.getByLabel('Rechercher un film ou une série à demander')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Plateformes de streaming' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Trier par/ }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Date de sortie' }).click();
  // The server applies the age filter (CatalogController.Discover, ApplyChildFilter): the app sends the region for it.
  await expect.poll(() => lastDiscover(rec).sortBy).toBe('release');
  expect(lastDiscover(rec).region).toBe('FR');
  await page.getByRole('button', { name: 'Filtres', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Filtres' }).getByRole('slider', { name: 'Années, à partir de' })).toBeVisible();
  await page.getByRole('button', { name: 'Fermer les filtres' }).click();

  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('region', { name: 'Distribution' }).getByRole('link')).toHaveCount(5);
  await expect(page.getByRole('link', { name: 'Voir sur TMDB (nouvel onglet)' })).toBeVisible();
  await page.getByRole('button', { name: 'Ton compte (Alice)' }).click();
  await expect(page.getByRole('menuitem', { name: 'Rejoindre notre Discord (nouvel onglet)' })).toBeVisible();
  // Its parents give, not the child (27/10/2026).
  await expect(page.getByRole('menuitem', { name: /^Soutenir/ })).toHaveCount(0);
});

// ---- in English (the owner's browser)

test.describe('in English', () => {
  test.use({ locale: 'en-US' });

  test('filters, platforms, cast, links and the account menu read in English', async ({ page, mock }) => {
    const jc = withProviders();
    jc.language = fx.languageSettings({ DiscordInviteUrl: 'https://discord.gg/lokview', SupportLinkUrl: 'https://ko-fi.com/lokview' });
    const rec = await mock({ jellycrowd: jc });
    await seedSession(page);
    // An old Découvrir address with filters: Search's catalogue mode.
    await page.goto('/discover?lang=ja&minRating=7&sort=release');
    await expect(page.getByRole('list', { name: 'Filtered catalogue' })).toBeVisible();
    const chips = page.getByRole('group', { name: 'Active filters' });
    await expect(chips.getByRole('button')).toHaveText([/^Rating 7 – 10/, /^Language: Japanese/, /^Clear all$/]);
    await expect(page.getByRole('button', { name: /^Sort by: Release date/ })).toBeVisible();
    await expect(chips.getByRole('button', { name: 'Remove the filter “Language: Japanese”' })).toBeVisible();
    expect(lastDiscover(rec)).toMatchObject({ language: 'en-US', region: 'US', originalLanguage: 'ja', minRating: '7', sortBy: 'release' });
    await page.getByRole('button', { name: 'Filters, 2 active' }).click();
    const sheet = page.getByRole('dialog', { name: 'Filters' });
    await expect(sheet.getByRole('radiogroup', { name: 'Original language' }).getByRole('radio', { name: 'Japanese' })).toHaveAttribute('aria-checked', 'true');
    await expect(sheet.getByRole('slider', { name: 'Rating, at least' })).toHaveAttribute('aria-valuetext', '7');
    await expect(sheet.getByText('TMDB rating')).toBeVisible();
    await shot(page, 'catalog-filters-en');
    await sheet.getByRole('button', { name: 'Reset' }).click();
    await expect(page).not.toHaveURL(/lang=|minRating=/);
    await sheet.getByRole('button', { name: 'Show results' }).click();

    await page.goto('/discover');
    await expect(page.getByRole('region', { name: 'Streaming platforms' }).getByRole('button', { name: 'See the titles on Netflix' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'See more titles on Netflix' })).toBeVisible();
    expect(Object.fromEntries(jcCalls(rec, '/Catalog/Providers/movie')[0]!.url.searchParams)).toEqual({ region: 'US', language: 'en-US' });

    await page.goto('/discover/movie/1084736');
    await expect(page.getByRole('region', { name: 'Cast' }).getByRole('link', { name: 'Pierre Niney’s page' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'See on TMDB (new tab)' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'See on IMDb (new tab)' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Matthieu Delaporte’s page' }).first()).toBeVisible();
    await page.getByRole('region', { name: 'Cast' }).scrollIntoViewIfNeeded();
    await shot(page, 'catalog-cast-en');
    await page.getByRole('button', { name: 'Your account (Alice)' }).click();
    await expect(page.getByRole('menuitem', { name: 'Join our Discord (new tab)' })).toHaveAttribute('href', 'https://discord.gg/lokview');
    await expect(page.getByRole('menuitem', { name: 'Support (new tab)' })).toHaveAttribute('href', 'https://ko-fi.com/lokview');
    await shot(page, 'catalog-account-links-en');
  });
});
