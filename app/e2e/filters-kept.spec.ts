// What was asked on 15/10/2026, against the mocked server (library: e2e/library-mocks.ts; display preferences:
// e2e/display-preferences-mocks.ts; JellyCrowd: e2e/jellycrowd-mocks.ts):
//   - a low screen (1366 × 641, a laptop's browser): every genre of the catalogue in sight, "Plus de filtres" in the panel;
//   - the padlock: filters and sort kept on the account, back from the menu, a reload, another device; off again;
//   - "J'aime": its entry, its page (films, series, the episodes liked), the button in Recherche, the home's row;
//   - the catalogue: "Masquer" what is on ViewLok or asked for, left out by the app; a film's length and a series' status;
//   - a person: picked in the panel, or from a title's credits.
// Screenshots e2e/screenshots/kept-*.png, liked-*.png (dark and light, computer and phone).

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import { displayPreferencesMock, savedKept } from './display-preferences-mocks';
import { brickMenu } from './installed';
import * as ex from './jellycrowd-explore-fixtures';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { libraryMock } from './library-mocks';
import { seedSession, type Recorded } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const LOW = { width: 1366, height: 641 };
const PHONE = { width: 390, height: 844 };

/** The library's grid queries (Recherche's own: collapseBoxSetItems=false, films and series), as objects. */
const gridCalls = (rec: Recorded) => rec.jellyfin
  .filter((c) => c.url.pathname === '/Items' && c.url.searchParams.get('collapseBoxSetItems') === 'false' && c.url.searchParams.get('includeItemTypes') !== 'Episode')
  .map((c) => Object.fromEntries(c.url.searchParams));
const lastGrid = (rec: Recorded) => gridCalls(rec).at(-1);
const titles = (page: Page, list: string) => page.getByRole('list', { name: list, exact: true }).getByRole('link')
  .evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? '').split(',')[0]));
const addressOf = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);
const keepButton = (page: Page) => page.getByRole('button', { name: /^(Garder ces filtres et ce tri|Filtres et tri gardés)/ });

/** TMDB's French film genres, as JellyCrowd lists them (19). */
const FILM_GENRES = ['Action', 'Animation', 'Aventure', 'Comédie', 'Crime', 'Documentaire', 'Drame', 'Familial', 'Fantastique', 'Guerre', 'Histoire', 'Horreur',
  'Musique', 'Mystère', 'Romance', 'Science-Fiction', 'Téléfilm', 'Thriller', 'Western'];
const FILM_GENRE_IDS = [28, 16, 12, 35, 80, 99, 18, 10751, 14, 10752, 36, 27, 10402, 9648, 10749, 878, 10770, 53, 37];

// ---- a low screen

test('a low screen: every genre of the catalogue in sight, on two lines then "Tous les genres"; "Plus de filtres" in the panel', async ({ page, mock }) => {
  await page.setViewportSize(LOW);
  await mock({ jellycrowd: jellycrowdMock({ details: ex.details, providers: { movie: ex.providers, tv: ex.providers.slice(0, 3) } }) });
  await page.route(/\/lokview-api\/Catalog\/Genres\/movie/, (r) => r.fulfill({ json: FILM_GENRES.map((Name, i) => ({ Id: FILM_GENRE_IDS[i], Name })) }));
  await seedSession(page);
  await page.goto('/search?mode=catalog');
  const genres = page.getByRole('group', { name: 'Genres', exact: true });
  await expect(genres.getByRole('checkbox')).toHaveCount(20);
  // Each chip either in sight (within the window, within the two lines shown) or behind "Tous les genres".
  const inSight = () => genres.evaluate((group) => {
    const clip = group.parentElement!.getBoundingClientRect();
    return Array.from(group.querySelectorAll('[role=checkbox]')).filter((e) => {
      const r = e.getBoundingClientRect();
      return r.right <= window.innerWidth && r.bottom <= clip.bottom + 1;
    }).length;
  });
  const more = page.getByRole('button', { name: /^Tous les genres/ });
  // 1366 points: a laptop's browser. Before, a single line showed 12 of them, the rest out of reach of a mouse.
  if (await more.count()) {
    expect(await inSight()).toBeGreaterThanOrEqual(16);
    await more.click();
  }
  expect(await inSight()).toBe(20);
  await shot(page, 'kept-genres-low');
  // Narrower (a small laptop, or a big zoom): two lines, then "Tous les genres (19)", which unfolds them all.
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.reload();
  await expect(genres.getByRole('checkbox')).toHaveCount(20);
  await expect(more).toHaveText(/Tous les genres \(19\)/);
  const folded = await inSight();
  expect(folded).toBeGreaterThanOrEqual(10);
  expect(folded).toBeLessThan(20);
  await shot(page, 'kept-genres-folded');
  await more.click();
  await expect(page.getByRole('button', { name: /^Moins de genres/ })).toHaveAttribute('aria-expanded', 'true');
  expect(await inSight()).toBe(20);
  await genres.getByRole('checkbox', { name: 'Western' }).click();
  await expect(page).toHaveURL(/genre=37/);
  await shot(page, 'kept-genres-open');

  // The panel: on a low screen, its sections closer, and "Plus de filtres" while some are below.
  await page.setViewportSize(LOW);
  await page.getByRole('button', { name: /^Filtres/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtres' });
  const below = sheet.getByRole('button', { name: 'Faire défiler vers les filtres suivants' });
  await expect(below).toBeVisible();
  await shot(page, 'kept-panel-low');
  // It scrolls the panel on; at the end, it goes.
  await below.click();
  await expect(sheet.getByRole('radiogroup', { name: 'Langue originale' })).toBeInViewport();
  await sheet.getByRole('radiogroup', { name: 'Pays d’origine' }).scrollIntoViewIfNeeded();
  await expect(below).toHaveCount(0);
  // The sort is no longer here (its button is beside "Filtres").
  await expect(sheet.getByRole('radiogroup', { name: 'Trier par' })).toHaveCount(0);
});

// ---- the padlock

test('the padlock: filters and sort kept on the account; back from the menu, after a reload; off again', async ({ page, mock }) => {
  const prefs = displayPreferencesMock();
  const rec = await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/search?mode=library');
  await expect(page.getByRole('list', { name: `Sur ${brand.name}`, exact: true }).getByRole('listitem')).toHaveCount(16);
  // A genre from the row over the grid, and a sort.
  await page.getByRole('group', { name: 'Genres', exact: true }).getByRole('checkbox', { name: 'Drame' }).click();
  await page.getByRole('button', { name: /^Trier par/ }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Date de sortie' }).click();
  await expect.poll(() => addressOf(page)).toEqual({ mode: 'library', genres: 'Drame', sort: 'released' });
  await expect(keepButton(page)).toHaveAttribute('aria-pressed', 'false');
  await keepButton(page).click();
  await expect(page.getByRole('button', { name: 'Filtres et tri gardés : cliquer pour ne plus les garder' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status').filter({ hasText: 'Filtres et tri gardés : tu les retrouveras en revenant ici' })).toBeVisible();
  await expect.poll(() => savedKept(prefs)).toEqual({ 'search:library': { genres: 'Drame', sort: 'released' } });
  await shot(page, 'kept-library-on');

  // While locked, each change is kept too.
  await page.getByRole('radiogroup', { name: 'Type de titre' }).getByRole('radio', { name: 'Séries' }).click();
  await expect.poll(() => savedKept(prefs)?.['search:library']).toEqual({ type: 'series', genres: 'Drame', sort: 'released' });

  // Away, then back by the menu (the catalogue first, since 19/10/2026) and "Sur ViewLok": the same filters, in the
  // address too.
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Accueil' }).click();
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Recherche' }).click();
  await page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: `Sur ${brand.name}` }).click();
  await expect.poll(() => addressOf(page)).toEqual({ mode: 'library', type: 'series', genres: 'Drame', sort: 'released' });
  await expect.poll(() => lastGrid(rec)?.genres).toBe('Drame');
  expect(lastGrid(rec)?.includeItemTypes).toBe('Series');
  await expect(page.getByRole('group', { name: 'Genres', exact: true }).getByRole('checkbox', { name: 'Drame' })).toHaveAttribute('aria-checked', 'true');
  // A new visit, the same.
  await page.goto('/search?mode=library');
  await expect.poll(() => addressOf(page)).toEqual({ mode: 'library', type: 'series', genres: 'Drame', sort: 'released' });
  await expect(keepButton(page)).toHaveAttribute('aria-pressed', 'true');
  // The words of a search are not kept, and a link with filters of its own shows those.
  await page.goto('/search?mode=library&type=movie');
  await expect.poll(() => lastGrid(rec)?.includeItemTypes).toBe('Movie');
  expect(lastGrid(rec)?.genres).toBeUndefined();
  expect(savedKept(prefs)?.['search:library']).toEqual({ type: 'series', genres: 'Drame', sort: 'released' });

  // Off: forgotten, here and on the account; the menu leads to Recherche as it was.
  await page.goto('/search?mode=library');
  await keepButton(page).click();
  await expect(page.getByRole('status').filter({ hasText: 'Les filtres ne sont plus gardés.' })).toBeVisible();
  await expect.poll(() => savedKept(prefs)).toEqual({});
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Recherche' }).click();
  await expect.poll(() => addressOf(page)).toEqual({});
  // The other mode has its own: nothing kept there.
  await page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: 'Tout le catalogue' }).click();
  await expect(keepButton(page)).toHaveAttribute('aria-pressed', 'false');
});

test('the padlock: kept on another device (the account), a library page and the catalogue each their own', async ({ page, mock }) => {
  const prefs = displayPreferencesMock({ kept: { 'library:lib-films': { status: 'unplayed', sort: 'added' }, 'search:catalog': { type: 'tv', genre: '18' } } });
  const rec = await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/library/lib-films');
  await expect.poll(() => addressOf(page)).toEqual({ status: 'unplayed', sort: 'added' });
  await expect.poll(() => lastGrid(rec)?.filters).toBe('IsUnplayed');
  await expect(keepButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('radiogroup', { name: 'Vus ou non' }).getByRole('radio', { name: 'Non vus' })).toHaveAttribute('aria-checked', 'true');
  // Another library: nothing kept there.
  await page.goto('/library/lib-series');
  await expect(keepButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => addressOf(page)).toEqual({});
  // The catalogue's: Recherche opens on it (19/10/2026), its kept filters with it.
  await page.goto('/search');
  await expect.poll(() => addressOf(page)).toEqual({ type: 'tv', genre: '18' });
  await expect(page.getByRole('radiogroup', { name: 'Films ou séries' }).getByRole('radio', { name: 'Séries' })).toHaveAttribute('aria-checked', 'true');
  await expect(keepButton(page)).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'kept-catalog-on');
});

// ---- a library's sort, without the padlock (asked 17/10/2026)

test('a library remembers its sort without the padlock: back from the menu, a reload, the account; each library its own; "Titre" again forgets it', async ({ page, mock }) => {
  const prefs = displayPreferencesMock();
  const rec = await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/library/lib-films');
  await expect(keepButton(page)).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Trier par : Titre, de A à Z' }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Date d’ajout' }).click();
  await expect.poll(() => addressOf(page)).toEqual({ sort: 'added' });
  await expect.poll(() => savedKept(prefs)).toEqual({ 'last:library:lib-films': { sort: 'added' } });
  // The padlock is still off, and no toast says otherwise.
  await expect(keepButton(page)).toHaveAttribute('aria-pressed', 'false');

  // Away, then back by the menu: the same sort, in the address too.
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  await nav.getByRole('link', { name: 'Accueil' }).click();
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await nav.getByRole('link', { name: 'Films', exact: true }).click();
  await expect.poll(() => addressOf(page)).toEqual({ sort: 'added' });
  await expect(page.getByRole('button', { name: 'Trier par : Date d’ajout, les plus récents d’abord' })).toBeVisible();
  await expect.poll(() => lastGrid(rec)).toMatchObject({ parentId: 'lib-films', sortBy: 'DateCreated,SortName', sortOrder: 'Descending,Ascending' });
  // A new visit, the same; other filters change nothing to it.
  await page.goto('/library/lib-films');
  await expect.poll(() => addressOf(page)).toEqual({ sort: 'added' });
  await page.getByRole('radiogroup', { name: 'Vus ou non' }).getByRole('radio', { name: 'Non vus' }).click();
  await expect.poll(() => addressOf(page)).toEqual({ sort: 'added', status: 'unplayed' });
  expect(savedKept(prefs)).toEqual({ 'last:library:lib-films': { sort: 'added' } });
  await page.goto('/library/lib-films');
  await expect.poll(() => addressOf(page)).toEqual({ sort: 'added' });
  // Another library: its own (none yet).
  await page.goto('/library/lib-series');
  await expect(page.getByRole('button', { name: 'Trier par : Titre, de A à Z' })).toBeVisible();
  await expect.poll(() => addressOf(page)).toEqual({});

  // The direction alone (Z to A) is remembered too; "Titre, de A à Z" again forgets it all.
  await page.getByRole('button', { name: 'Trier par : Titre, de A à Z' }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'De Z à A' }).click();
  await expect.poll(() => savedKept(prefs)?.['last:library:lib-series']).toEqual({ order: 'desc' });
  await page.goto('/library/lib-films');
  await page.getByRole('button', { name: /^Trier par : Date d’ajout/ }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Titre' }).click();
  await expect.poll(() => addressOf(page)).toEqual({});
  await expect.poll(() => savedKept(prefs)).toEqual({ 'last:library:lib-series': { order: 'desc' } });
  await page.goto('/library/lib-films');
  await expect(page.getByRole('button', { name: 'Trier par : Titre, de A à Z' })).toBeVisible();
  await page.goto('/library/lib-series');
  await expect.poll(() => addressOf(page)).toEqual({ order: 'desc' });
});

test('a library\'s sort: from the account on another device, the padlock\'s own winning; another kind of library remembers its own', async ({ page, mock }) => {
  const prefs = displayPreferencesMock({ kept: { 'last:library:lib-films': { sort: 'rating' }, 'library:lib-series': { status: 'unplayed' }, 'last:library:lib-series': { sort: 'added' } } });
  const rec = await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/library/lib-films');
  await expect.poll(() => addressOf(page)).toEqual({ sort: 'rating' });
  await expect.poll(() => lastGrid(rec)?.sortBy).toBe('CommunityRating,SortName');
  // Locked: what the padlock keeps, whole.
  await page.goto('/library/lib-series');
  await expect.poll(() => addressOf(page)).toEqual({ status: 'unplayed' });
  await expect(keepButton(page)).toHaveAttribute('aria-pressed', 'true');

  // A library of music: its own sorts, remembered the same way.
  await page.goto('/library/lib-music');
  const sorts = page.getByRole('radiogroup', { name: 'Trier par' });
  await expect(sorts.getByRole('radio', { name: 'Titre' })).toHaveAttribute('aria-checked', 'true');
  await sorts.getByRole('radio', { name: 'Année' }).click();
  await expect.poll(() => addressOf(page)).toEqual({ sort: 'year' });
  await expect.poll(() => savedKept(prefs)?.['last:library:lib-music']).toEqual({ sort: 'year' });
  await page.goto('/library/lib-music');
  await expect(sorts.getByRole('radio', { name: 'Année' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => addressOf(page)).toEqual({ sort: 'year' });
});

// ---- "J'aime"

test('"J\'aime": a tab of "Mes médias", its page (liked films and series, then the episodes), the button in Recherche', async ({ page, mock }) => {
  const rec = await mock({ library: libraryMock() });
  await seedSession(page);
  await page.goto('/search?mode=library');
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  await expect.poll(() => nav.getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent)))
    .toEqual(['Accueil', 'Recherche', 'Découvrir', ...brickMenu, 'Films', 'Séries', 'Documentaires', 'Mes médias', 'À voir', 'Calendrier', 'Mon activité', 'Réglages']);

  // Recherche: "J'aime" beside the type, on or off; no chip for it (the button says it).
  const liked = page.getByRole('button', { name: 'Seulement les titres que j’aime' });
  await expect(liked).toHaveAttribute('aria-pressed', 'false');
  await liked.click();
  await expect(liked).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => lastGrid(rec)?.filters).toBe('IsFavorite');
  await expect(page).toHaveURL(/favorite=1/);
  await expect.poll(() => titles(page, `Sur ${brand.name}`)).toEqual(['Arcane', 'Le Fabuleux Destin d’Amélie Poulain', 'Parasite']);
  await expect(page.getByRole('group', { name: 'Filtres actifs' })).toHaveCount(0);
  await shot(page, 'liked-search');
  await liked.click();
  await expect(page).not.toHaveURL(/favorite/);

  // The page: the second tab of « Mes médias » (21/10/2026), whose entry stays marked.
  await nav.getByRole('link', { name: 'Mes médias' }).click();
  const tabs = page.getByRole('navigation', { name: 'Mes médias' });
  await expect(tabs.getByRole('link', { name: 'Mes médias' })).toHaveAttribute('aria-current', 'page');
  await tabs.getByRole('link', { name: 'J’aime' }).click();
  await expect(page).toHaveURL(/\/liked$/);
  await expect(tabs.getByRole('link', { name: 'J’aime' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Mes médias' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('region', { name: 'Épisodes' }).getByRole('link')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Épisodes' }).getByRole('link').first()).toHaveAccessibleName(/Demi-Loop/);
  const episodeCall = rec.jellyfin.find((c) => c.url.pathname === '/Items' && c.url.searchParams.get('includeItemTypes') === 'Episode')!;
  expect(Object.fromEntries(episodeCall.url.searchParams)).toMatchObject({ filters: 'IsFavorite', recursive: 'true', sortBy: 'SeriesSortName,ParentIndexNumber,IndexNumber' });
  await expect.poll(() => titles(page, 'Films et séries que j’aime')).toEqual(['Arcane', 'Le Fabuleux Destin d’Amélie Poulain', 'Parasite']);
  expect(lastGrid(rec)?.filters).toBe('IsFavorite');
  // No "J'aime" button there (the page is it), its type and filters as in Recherche, its heart never in the address.
  await expect(page.getByRole('button', { name: 'Seulement les titres que j’aime' })).toHaveCount(0);
  await page.getByRole('radiogroup', { name: 'Type de titre' }).getByRole('radio', { name: 'Films' }).click();
  await expect.poll(() => titles(page, 'Films et séries que j’aime')).toEqual(['Le Fabuleux Destin d’Amélie Poulain', 'Parasite']);
  await expect.poll(() => addressOf(page)).toEqual({ type: 'movie' });
  await page.getByRole('radiogroup', { name: 'Type de titre' }).getByRole('radio', { name: 'Tout' }).click();
  await page.waitForTimeout(300);
  await shot(page, 'liked-page');
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await shot(page, 'liked-page-phone');
});

test('"J\'aime": in light, on a phone; the home\'s row (turned on) with "Tout voir"', async ({ page, mock }) => {
  await mock({ displayPreferences: displayPreferencesMock({ theme: { preset: 'light' }, layout: { order: ['liked', 'resume', 'nextUp', 'libraries'], hidden: [] } }) });
  await seedSession(page);
  await page.goto('/');
  const row = page.getByRole('region', { name: 'J’aime' });
  await expect(row.getByRole('link', { name: /^(Arcane|Parasite|Le Fabuleux Destin d’Amélie Poulain)/ })).toHaveCount(3);
  await shot(page, 'liked-home-light');
  await row.getByRole('button', { name: 'Tout voir : J’aime' }).click();
  await expect(page).toHaveURL(/\/liked$/);
  await expect(page.getByRole('list', { name: 'Films et séries que j’aime', exact: true }).getByRole('listitem')).toHaveCount(3);
  await page.waitForTimeout(300);
  await shot(page, 'liked-page-light');
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await shot(page, 'liked-page-light-phone');
  // On a phone: « Mes médias » a tab (26/10/2026), marked on « J'aime », its own tab; « J'aime » not in the ≡ panel.
  await expect(page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Mes médias' })).toHaveAttribute('aria-current', 'page');
  await page.goto('/search?mode=library');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.getByRole('menu', { name: 'Menu' }).getByRole('menuitem', { name: 'À voir' })).toBeVisible();
  await expect(page.getByRole('menu', { name: 'Menu' }).getByRole('menuitem', { name: 'J’aime' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // Recherche on a phone: "J'aime" and the padlock on a line of their own, with their words.
  await expect(page.getByRole('button', { name: 'Seulement les titres que j’aime' })).toHaveText(/J’aime$/);
  await expect(keepButton(page)).toHaveText(/Garder$/);
  await shot(page, 'kept-search-light-phone');
});

// ---- the catalogue

test(`catalogue: "Masquer" what is on ${brand.name} or asked for, left out by the app`, async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ details: ex.details }) });
  // A first page with a title on ViewLok (Dune) and one this member asked for (Anatomie d'une chute).
  await page.route(/\/lokview-api\/Catalog\/Discover/, (r) => {
    const url = new URL(r.request().url());
    const pageNo = Number(url.searchParams.get('page'));
    const filler = fx.discoverPage(url.searchParams.get('mediaType') ?? 'movie', 0, pageNo);
    return r.fulfill({ json: pageNo === 1 ? [fx.dune, fx.anatomie, ...filler.slice(2)] : filler });
  });
  await seedSession(page);
  await page.goto('/search?mode=catalog');
  // (Filtered, the grid is "Catalogue filtré".)
  const grid = page.getByRole('list', { name: /^(Tout le catalogue|Catalogue filtré)$/ });
  await expect(grid.getByRole('link', { name: /^Dune : Deuxième partie/ })).toBeVisible();
  await expect(grid.getByRole('link', { name: /^Anatomie d’une chute/ })).toBeVisible();
  await page.getByRole('button', { name: /^Filtres/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtres' });
  await sheet.getByRole('group', { name: 'Masquer' }).getByRole('checkbox', { name: `Ce qui est sur ${brand.name}` }).click();
  await expect(page).toHaveURL(/hide=library/);
  await expect(grid.getByRole('link', { name: /^Dune : Deuxième partie/ })).toHaveCount(0);
  await expect(grid.getByRole('link', { name: /^Anatomie d’une chute/ })).toBeVisible();
  await sheet.getByRole('group', { name: 'Masquer' }).getByRole('checkbox', { name: 'Ce que j’ai demandé' }).click();
  await expect(page).toHaveURL(/hide=library%2Cmine/);
  await expect(grid.getByRole('link', { name: /^Anatomie d’une chute/ })).toHaveCount(0);
  // Not sent to the server: the app leaves them out.
  expect(rec.crowd.filter((c) => c.url.pathname === '/JellyCrowd/Catalog/Discover').every((c) => !c.url.searchParams.has('hide'))).toBe(true);
  await sheet.getByRole('button', { name: 'Fermer les filtres' }).click();
  await expect(page.getByRole('group', { name: 'Filtres actifs' }).getByRole('button')).toHaveText([new RegExp(`Sans ce qui est sur ${brand.name}`), /Sans mes demandes/, /^Tout effacer$/]);
  await shot(page, 'kept-catalog-hide');
  // Still 18 + the next pages: the grid goes on.
  await expect.poll(() => grid.getByRole('listitem').count()).toBeGreaterThanOrEqual(18);
});

test(`catalogue with ${brand.name}'s server: a film's length, a series' status, sent with the query`, async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ details: ex.details }) });
  await seedSession(page);
  await page.goto('/search?mode=catalog');
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true }).getByRole('listitem').first()).toBeVisible();
  await page.getByRole('button', { name: /^Filtres/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtres' });
  const longest = sheet.getByRole('slider', { name: 'Durée, au plus' });
  await expect(longest).toHaveAttribute('aria-valuenow', '240');
  const asked = page.waitForRequest((r) => r.url().includes('/lokview-api/Catalog/Discover') && r.url().includes('maxRuntime=180'));
  await longest.focus();
  await page.keyboard.press('PageDown');
  await asked;
  await expect(page).toHaveURL(/maxRuntime=180/);
  await expect(sheet.getByRole('group', { name: 'Diffusion' })).toHaveCount(0);
  await shot(page, 'kept-catalog-runtime');
  await sheet.getByRole('button', { name: 'Fermer les filtres' }).click();
  await expect(page.getByRole('group', { name: 'Filtres actifs' }).getByRole('button', { name: 'Retirer le filtre « Durée : 3 h au plus »' })).toBeVisible();
  // Series: their status (the length goes with the switch).
  await page.getByRole('radiogroup', { name: 'Films ou séries' }).getByRole('radio', { name: 'Séries' }).click();
  await expect(page).not.toHaveURL(/maxRuntime/);
  await page.getByRole('button', { name: /^Filtres/ }).click();
  const status = page.waitForRequest((r) => r.url().includes('/lokview-api/Catalog/Discover') && r.url().includes('seriesStatus=continuing'));
  await sheet.getByRole('group', { name: 'Diffusion' }).getByRole('checkbox', { name: 'En cours de diffusion' }).click();
  await status;
  await expect(sheet.getByRole('slider', { name: 'Durée, au plus' })).toHaveCount(0);
});

// ---- a person

test('a person: found by name in the panel, their titles whatever their part; a title\'s credits lead there', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/search?mode=library');
  await page.getByRole('button', { name: /^Filtres/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Filtres' });
  await sheet.getByRole('textbox', { name: 'Chercher une personne' }).fill('kasso');
  await expect.poll(() => rec.jellyfin.filter((c) => c.url.pathname === '/Persons').map((c) => c.url.searchParams.get('searchTerm'))).toContain('kasso');
  await sheet.getByRole('button', { name: 'Voir les titres avec Mathieu Kassovitz' }).click();
  await expect(page).toHaveURL(/pid=person-kassovitz&pname=Mathieu(\+|%20)Kassovitz/);
  await expect.poll(() => lastGrid(rec)?.personIds).toBe('person-kassovitz');
  // A film where he acts, a series where he acts: both.
  await expect.poll(() => titles(page, `Sur ${brand.name}`)).toEqual(['Le Bureau des légendes', 'Le Fabuleux Destin d’Amélie Poulain']);
  await expect(sheet.getByRole('button', { name: 'Retirer Mathieu Kassovitz' })).toBeVisible();
  await shot(page, 'kept-person');
  await sheet.getByRole('textbox', { name: 'Chercher une personne' }).fill('zzz');
  await expect(sheet.getByText('Personne de ce nom dans tes titres.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Fermer les filtres' }).click();
  await page.getByRole('group', { name: 'Filtres actifs' }).getByRole('button', { name: 'Retirer le filtre « Avec Mathieu Kassovitz »' }).click();
  await expect(page).not.toHaveURL(/pid=/);
});

test.describe('in English', () => {
  test.use({ locale: 'en-US' });
  test('the padlock, "Liked" and the hidden titles say so in English', async ({ page, mock }) => {
    await mock();
    await seedSession(page);
    await page.goto('/search?mode=library');
    await expect(page.getByRole('button', { name: 'Only the titles I like' })).toHaveText(/Liked$/);
    await expect(page.getByRole('button', { name: 'Keep these filters and this sort' })).toHaveText(/Keep$/);
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'My media' })).toBeVisible();
    await page.getByRole('button', { name: /^Filters/ }).click();
    await expect(page.getByRole('dialog', { name: 'Filters' }).getByRole('group', { name: 'In progress' }).getByRole('checkbox', { name: 'Only those started' })).toBeVisible();
  });
});
