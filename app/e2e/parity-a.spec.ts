// JellyCrowd 1.5.0.0's catalogue, the zone A gaps closed (docs/inventaire-jellycrowd/
// A-catalogue-demandes.md) and the owner's choices of 01/10/2026 (ROADMAP.md, « Tranché le
// 01/10/2026 »), against the mocked plugin. Bodies are shaped as its C# models:
// Models/CatalogItem.cs, WatchProvider.cs, WatchlistEntry.cs, MediaReviewsDto.cs and
// ReviewView.cs (e2e/jellycrowd-*-fixtures.ts), Models/MediaAdminRequestDto.cs (below, for
// Api/RequestsController.cs, Media). What each scenario mirrors, in JellyCrowd's
// Web/catalog.js:
//
//   child account      no JellyCrowd row, no Découvrir, its address → Recherche's catalogue
//   platforms          the hard-coded list when Catalog/Providers has none (PLATFORMS; A-23)
//   endless grids      a library page and the catalogue load as the end comes near (A-29),
//                      a screen reader told how many titles came (A-135)
//   rows               "Les mieux notés", "Science-fiction" and their "Voir plus" (A-25, A-26)
//   card bookmark      "À voir" from any card, shared by every card (watchlistStar; A-58)
//   ratings and facts  TMDB's on cards (A-57), the members' in the header (A-62), the full date
//                      and an episode's runtime (A-61), "Aucune description disponible." (A-64)
//   saga               each film of the saga's preview opens its page (A-86)
//   administrator      "Demandé par N membres" (A-71), hide or delete a review in place (A-126),
//                      no "anonymous" promise the server may not keep (A-05)
//
// In French and in English, on a computer and a 360-point phone (screenshots parity-a-*.png).

import { expect, type Page, type Route } from '@playwright/test';
import { brand } from '../src/brand';
import type { BaseItem } from '../src/lib/jellyfin/types';
import type { MediaAdminRequestDto } from '../src/lib/jellycrowd/catalogExtras';
import type { MediaReviewsDto } from '../src/lib/jellycrowd/comments';
import { SERVER_ID } from './fixtures';
import { shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import { jellycrowdMock, type JellyCrowdMock } from './jellycrowd-mocks';
import { JELLYFIN, seedSession, type Recorded } from './mocks';

const PHONE = { width: 360, height: 800 };
const DESKTOP = { width: 1440, height: 900 };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, accept' };

const jcCalls = (rec: Recorded, path: string | RegExp) =>
  rec.crowd.filter((c) => (typeof path === 'string' ? c.url.pathname === `/JellyCrowd${path}` : path.test(c.url.pathname)));
const discoverCalls = (rec: Recorded) => jcCalls(rec, '/Catalog/Discover').map((c) => Object.fromEntries(c.url.searchParams));
const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });

async function phoneShot(page: Page, name: string) {
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(350);
  await shot(page, name);
  await page.setViewportSize(DESKTOP);
  await page.waitForTimeout(150);
}

/** Scrolls the page's own scroll view to its end (the endless grids watch it). */
async function scrollToEnd(page: Page) {
  await page.mouse.move(DESKTOP.width / 2, DESKTOP.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 4000);
}

// ---- the owner's choice: no JellyCrowd row for a child account

test('child account: no Découvrir in the navigation, its address leads to Recherche\'s catalogue; no row asked', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ visibility: fx.visibilitySettings({ IsChild: true }) }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: 'Recherche', exact: true })).toBeVisible();
  // The rest of the catalogue's entries stay; Découvrir does not.
  await expect(sidebar(page).getByRole('link', { name: 'Mes médias', exact: true })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: 'Découvrir', exact: true })).toHaveCount(0);

  await page.goto('/discover');
  await expect(page).toHaveURL(/\/search\?mode=catalog$/);
  await expect(page.getByRole('radio', { name: 'Tout le catalogue' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true }).getByRole('listitem').first()).toBeVisible();
  // Not one of Découvrir's rows was asked (Tendances, Les plus demandés, Pour toi, a platform's, the new ones);
  // Recherche's catalogue asks the platforms only for its filters' panel.
  expect(jcCalls(rec, /^\/JellyCrowd\/Catalog\/(Trending|Popular|Recommendations)/)).toEqual([]);
  expect(discoverCalls(rec).filter((q) => q.sortBy === 'rating' || q.watchProviders || q.genres)).toEqual([]);
  await shot(page, 'parity-a-child-fr');
  // A phone: Accueil, Recherche and "Plus".
  await page.setViewportSize(PHONE);
  const tabs = page.getByRole('navigation', { name: 'Navigation principale' });
  await expect(tabs.getByRole('link', { name: 'Recherche', exact: true })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Découvrir', exact: true })).toHaveCount(0);
  await page.waitForTimeout(300);
  await shot(page, 'parity-a-child-fr-phone');
});

// ---- platforms: JellyCrowd's own list when the server has none (A-23)

test('no platform from the server: JellyCrowd\'s five, names only; the first four get a row; one picked filters the catalogue', async ({ page, mock }) => {
  // The default mock: Catalog/Providers answers [] for both types.
  const rec = await mock();
  await seedSession(page);
  await page.goto('/discover');
  const chips = page.getByRole('region', { name: 'Plateformes de streaming' });
  await expect(chips.getByRole('button')).toHaveCount(5);
  expect(await chips.getByRole('button').allTextContents()).toEqual(['Netflix', 'Prime Video', 'Disney+', 'Apple TV+', 'Max']);
  // No logo: catalog.js draws an <img> only for a LogoPath.
  await expect(chips.locator('img')).toHaveCount(0);
  for (const name of ['Netflix', 'Prime Video', 'Disney+', 'Apple TV+']) {
    await expect(page.getByRole('region', { name, exact: true }).getByRole('link').first()).toBeVisible();
  }
  await expect(page.getByRole('region', { name: 'Max', exact: true })).toHaveCount(0);
  // Each row: Discover by popularity with the platform and the reader's region (catalog.js, providerRowPath).
  await expect.poll(() => discoverCalls(rec).filter((q) => q.watchProviders).map((q) => q.watchProviders).sort()).toEqual(['119', '337', '350', '8']);
  expect(discoverCalls(rec).find((q) => q.watchProviders === '8')).toEqual({
    mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: '1', watchProviders: '8', watchRegion: 'FR',
  });
  await chips.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, 'parity-a-platforms-fr');
  await phoneShot(page, 'parity-a-platforms-fr-phone');

  await chips.getByRole('button', { name: 'Voir les titres sur Max' }).click();
  await expect(page).toHaveURL(/\/search\?mode=catalog&provider=1899$/);
  // The chip names it, the panel offers the same five.
  await expect(page.getByRole('button', { name: 'Retirer le filtre « Max »' })).toBeVisible();
  await page.getByRole('button', { name: 'Filtres, 1 actif' }).click();
  const platforms = page.getByRole('dialog', { name: 'Filtres' }).getByRole('radiogroup', { name: 'Plateforme' });
  await expect(platforms.getByRole('radio')).toHaveText(['Toutes', 'Netflix', 'Prime Video', 'Disney+', 'Apple TV+', 'Max']);
  await expect(platforms.getByRole('radio', { name: 'Max' })).toHaveAttribute('aria-checked', 'true');
});

// ---- endless grids (A-29) and what a screen reader hears (A-135)

/** A films library of 150 titles, paged as Jellyfin pages GET /Items (StartIndex, Limit, TotalRecordCount). */
async function bigLibrary(page: Page): Promise<URLSearchParams[]> {
  const asked: URLSearchParams[] = [];
  const titles: BaseItem[] = Array.from({ length: 150 }, (_, i) => ({
    Id: `movie-big-${i + 1}`, Name: `Film ${String(i + 1).padStart(3, '0')}`, Type: 'Movie', MediaType: 'Video', IsFolder: false, ServerId: SERVER_ID,
    ProductionYear: 1970 + (i % 50), ImageTags: { Primary: `big-${i + 1}` }, BackdropImageTags: [], UserData: { PlaybackPositionTicks: 0, Played: false, IsFavorite: false },
  }));
  await page.route(`${JELLYFIN}/Items?**`, async (route: Route, req) => {
    const q = new URL(req.url()).searchParams;
    // The library page's grid (Recherche's, for that library: parentId).
    if (req.method() !== 'GET' || q.get('parentId') !== 'lib-films' || q.has('searchTerm')) return route.fallback();
    asked.push(q);
    const start = Number(q.get('startIndex') ?? 0);
    const limit = Number(q.get('limit') ?? 60);
    await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify({ Items: titles.slice(start, start + limit), TotalRecordCount: titles.length, StartIndex: start }) });
  });
  return asked;
}

test('a library page loads as the end comes near: no "Afficher la suite", poster shapes, a sentence per page for a screen reader', async ({ page, mock }) => {
  await mock();
  const asked = await bigLibrary(page);
  await seedSession(page);
  await page.goto('/library/lib-films');
  const grid = page.getByRole('list', { name: 'Films', exact: true });
  await expect(grid.getByRole('listitem').first()).toBeVisible();
  await expect(page.getByText('150 titres')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Afficher la suite' })).toHaveCount(0);
  // Scrolled to the end, page after page, until the last one.
  await expect(async () => {
    await scrollToEnd(page);
    await expect(grid.getByRole('listitem')).toHaveCount(150, { timeout: 1000 });
  }).toPass();
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: '30 titres de plus, 150 en tout' })).toHaveCount(1);
  expect(asked.map((q) => q.get('startIndex'))).toEqual(['0', '60', '120']);
  // The last page in: nothing more is asked, however far one scrolls.
  await scrollToEnd(page);
  await page.waitForTimeout(300);
  expect(asked).toHaveLength(3);
  await expect(page.getByRole('button', { name: 'Afficher la suite' })).toHaveCount(0);
  await shot(page, 'parity-a-library-fr');
  // The sort starts over at the first page (still scrolled to the end, the next one may follow it at once).
  await page.getByRole('button', { name: 'Trier par : Titre, de A à Z' }).click();
  await page.getByRole('menu', { name: 'Trier par' }).getByRole('menuitemradio', { name: 'Date de sortie' }).click();
  await expect.poll(() => asked.length).toBeGreaterThanOrEqual(4);
  expect(asked[3]!.get('startIndex')).toBe('0');
  await phoneShot(page, 'parity-a-library-fr-phone');
});

test('the catalogue\'s grid: pages as the end comes near, never a button, each page told to a screen reader', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/search?mode=catalog');
  const grid = page.getByRole('list', { name: 'Tout le catalogue', exact: true });
  await expect(grid.getByRole('listitem').first()).toBeVisible();
  await expect(async () => {
    await scrollToEnd(page);
    await expect(grid.getByRole('listitem')).toHaveCount(45, { timeout: 1000 });
  }).toPass();
  // The last page (five titles) said to a screen reader.
  await expect(page.locator('[aria-live="polite"]').filter({ hasText: '5 titres de plus, 45 en tout' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Afficher la suite' })).toHaveCount(0);
  expect(discoverCalls(rec).filter((q) => !q.watchProviders && q.sortBy === 'popularity' && !q.genres).map((q) => q.page)).toEqual(['1', '2', '3']);
});

// ---- Découvrir's last rows (A-25, A-26)

test('"Les mieux notés" and "Science-fiction" after the platforms; "Voir plus" leads to the catalogue sorted or filtered the same way', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/discover');
  const topRated = page.getByRole('region', { name: 'Les mieux notés', exact: true });
  const sciFi = page.getByRole('region', { name: 'Science-fiction', exact: true });
  await expect(topRated.getByRole('link').first()).toBeVisible();
  await expect(sciFi.getByRole('link', { name: /^Science-Fiction n°1,/ })).toBeVisible();
  // After the platforms' rows, as catalog.js queues them.
  const headings = await page.getByRole('main').getByRole('heading').allTextContents();
  expect(headings.indexOf('Les mieux notés')).toBeGreaterThan(headings.indexOf('Apple TV+'));
  expect(headings.indexOf('Science-fiction')).toBe(headings.indexOf('Les mieux notés') + 1);
  // The queries JellyCrowd sends (catalog.js, buildRowQueue).
  expect(discoverCalls(rec)).toContainEqual({ mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'rating', page: '1' });
  expect(discoverCalls(rec)).toContainEqual({ mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: '1', genres: '878' });
  // At most twenty cards a row.
  expect(await topRated.getByRole('link').count()).toBeLessThanOrEqual(20);
  await sciFi.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, 'parity-a-rows-fr');
  await phoneShot(page, 'parity-a-rows-fr-phone');

  await page.getByRole('button', { name: 'Voir plus de titres : Les mieux notés' }).click();
  await expect(page).toHaveURL(/\/search\?mode=catalog&sort=rating$/);
  await expect(page.getByRole('button', { name: 'Trier par : Note' })).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: 'Voir plus de titres : Science-fiction' }).click();
  await expect(page).toHaveURL(/\/search\?mode=catalog&genre=878$/);
  await expect(page.getByRole('button', { name: 'Retirer le filtre « Science-Fiction »' })).toBeVisible();
});

test(`${brand.name}'s « Documentaires » and « Spectacles d'humoristes » (27/10/2026) before « Les mieux notés »; « Voir plus » to the catalogue in that genre`, async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/discover');
  const docs = page.getByRole('region', { name: 'Documentaires', exact: true });
  const shows = page.getByRole('region', { name: 'Spectacles d’humoristes', exact: true });
  await expect(docs.getByRole('link').first()).toBeVisible();
  await expect(shows.getByRole('link').first()).toBeVisible();
  const headings = await page.getByRole('main').getByRole('heading').allTextContents();
  expect(headings.indexOf('Spectacles d’humoristes')).toBe(headings.indexOf('Documentaires') + 1);
  expect(headings.indexOf('Les mieux notés')).toBe(headings.indexOf('Spectacles d’humoristes') + 1);
  // « Spectacles » is ViewLok's own genre: its server asks TMDB for the stand-up keywords (gateway/src/tmdb.ts).
  expect(discoverCalls(rec)).toContainEqual({ mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: '1', genres: '99' });
  expect(discoverCalls(rec)).toContainEqual({ mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: '1', genres: '9716' });
  await docs.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, 'discover-docs-shows');
  await page.getByRole('button', { name: 'Voir plus de titres : Spectacles d’humoristes' }).click();
  await expect(page).toHaveURL(/\/search\?mode=catalog&genre=9716$/);
});

test(`a server offering only series: science fiction alone (878, which ${brand.name}'s server tells from fantasy), and "Voir plus" keeps the type`, async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ MoviesEnabled: false }) }) });
  await seedSession(page);
  await page.goto('/discover');
  await expect(page.getByRole('region', { name: 'Science-fiction', exact: true }).getByRole('link').first()).toBeVisible();
  expect(discoverCalls(rec)).toContainEqual({ mediaType: 'tv', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: '1', genres: '878' });
  await page.getByRole('button', { name: 'Voir plus de titres : Science-fiction' }).click();
  // Series are the only type here, the catalogue's default: no type in the address.
  await expect(page).toHaveURL(/\/search\?mode=catalog&genre=878$/);
  await expect(page.getByRole('button', { name: 'Retirer le filtre « Science-Fiction »' })).toBeVisible();
});

// ---- the bookmark on every card (A-58), the TMDB rating on cards (A-57)

test('a card\'s bookmark adds the title to "À voir" or takes it out, without opening it; every card of the title follows', async ({ page, mock }) => {
  const jc = jellycrowdMock({ member: { watchlist: [mx.watchEntry(fx.dune)] } });
  const rec = await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover');
  const trending = page.getByRole('region', { name: 'Tendances de la semaine' });
  const popular = page.getByRole('region', { name: 'Les plus demandés' });
  // Already followed: its bookmark is pressed.
  await expect(trending.getByRole('button', { name: 'Retirer « Dune : Deuxième partie » de « À voir »' })).toHaveAttribute('aria-pressed', 'true');
  // TMDB's rating, under the title (catalog.js, renderCard: "★ 8.2 · 2024").
  const card = trending.getByRole('link', { name: /^Le Comte de Monte-Cristo,/ });
  await expect(card).toHaveAccessibleName(/note TMDB 8,2 sur 10/);
  await expect(card.getByText('8,2', { exact: true })).toBeVisible();

  // "Anatomie d'une chute" is in two rows: one press, both follow.
  const add = trending.getByRole('button', { name: 'Ajouter « Anatomie d’une chute » à « À voir »' });
  await expect(add).toHaveAttribute('aria-pressed', 'false');
  await add.click();
  await expect(trending.getByRole('button', { name: 'Retirer « Anatomie d’une chute » de « À voir »' })).toHaveAttribute('aria-pressed', 'true');
  await expect(popular.getByRole('button', { name: 'Retirer « Anatomie d’une chute » de « À voir »' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/\/discover$/);
  const added = jc.member.posts.find((p) => p.path === '/Watchlist')!;
  expect(added.body).toEqual({ TmdbId: fx.anatomie.TmdbId, MediaType: 'movie', Title: fx.anatomie.Title, PosterPath: fx.anatomie.PosterPath, ReleaseDate: fx.anatomie.ReleaseDate });
  await trending.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, 'parity-a-cards-fr');
  await phoneShot(page, 'parity-a-cards-fr-phone');

  // The title's page knows it, and taking it out there shows on the cards.
  await card.click();
  await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();
  await page.goto('/discover/movie/915935');
  await expect(page.getByRole('button', { name: 'Retirer de ta liste « À voir »' })).toBeVisible();
  await page.getByRole('button', { name: 'Retirer de ta liste « À voir »' }).click();
  await expect(page.getByRole('button', { name: 'Ajouter à ta liste « À voir »' })).toBeVisible();
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/Watchlist/Remove', body: { TmdbId: fx.anatomie.TmdbId, MediaType: 'movie' } });

  // The "À voir" page: a card's bookmark takes the title out, and its card goes.
  await page.goto('/watchlist');
  const list = page.getByRole('list', { name: 'Ta liste « À voir »' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('button', { name: 'Retirer « Dune : Deuxième partie » de « À voir »' }).click();
  await expect(page.getByText('Ta liste « À voir » est vide', { exact: false })).toBeVisible();
  // One list for the cards of a page (the "À voir" row and pages that list it ask their own).
  expect(jcCalls(rec, '/Watchlist').filter((c) => c.method === 'GET').length).toBeGreaterThan(0);
});

test('a refused bookmark: the card stays as it was and says so; the server error reported to the gateway\'s log', async ({ page, mock }) => {
  const jc = jellycrowdMock({ member: { answer: (path) => (path === '/Watchlist' ? { status: 500 } : undefined) } });
  const rec = await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover');
  const trending = page.getByRole('region', { name: 'Tendances de la semaine' });
  await trending.getByRole('button', { name: 'Ajouter « Shōgun » à « À voir »' }).click();
  const mark = trending.getByRole('button', { name: 'Ajouter « Shōgun » à « À voir » - Ta liste « À voir » n’a pas pu être modifiée. Réessaie.' });
  await expect(mark).toHaveAttribute('aria-pressed', 'false');
  expect(jc.member.posts.filter((p) => p.path === '/Watchlist')).toHaveLength(1);
  // lib/report: POST /lokview-api/ClientLog, with the screen and the platform.
  await expect.poll(() => rec.reports.map((r) => r.Kind)).toContain('request');
  const report = rec.reports.find((r) => r.Kind === 'request')!;
  expect(report.Message).toBe('The server answered 500 to POST /JellyCrowd/Watchlist');
  expect([report.Route, report.Platform, report.Count]).toEqual(['/discover', 'web', 1]);
  expect(report.Context).toMatchObject({ status: 500, method: 'POST', path: '/JellyCrowd/Watchlist' });
});

// ---- a title's page: facts, ratings, summary (A-61, A-62, A-64), the saga (A-86)

/** Models/MediaAdminRequestDto.cs, newest first, as RequestsController.Media lists them (e2e/jellycrowd-mocks.ts serves them). */
const titleRequests: Record<string, MediaAdminRequestDto[]> = {
  'movie/1084736': [
    { UserName: 'Bob', Status: 'Pending', RequestedAt: '2026-09-30T18:12:00.0000000Z' },
    { UserName: 'Chloé', Status: 'Approved', RequestedAt: '2026-09-21T09:40:00.0000000Z' },
    { UserName: 'Bob', Status: 'Denied', RequestedAt: '2026-08-02T21:05:00.0000000Z' },
  ],
  'tv/126308': [
    { UserName: 'Djamel', Status: 'Approved', Season: 2, RequestedAt: '2026-09-28T10:00:00.0000000Z' },
    { UserName: 'Emma', Status: 'Available', Season: 1, Episode: 3, RequestedAt: '2026-09-01T10:00:00.0000000Z' },
  ],
};

/** An administrator always gets the authors' names (CommentsController.Get: showAuthors = isAdmin || ShowReviewAuthors). */
const namedReviews = (): MediaReviewsDto => {
  const dto = mx.reviews();
  return { ...dto, Reviews: dto.Reviews.map((r) => ({ ...r, UserName: r.UserName ?? 'Chloé' })) };
};

const withReviews = (o: { admin?: boolean } = {}) => jellycrowdMock({
  language: fx.languageSettings({ CommentsEnabled: true }),
  visibility: fx.visibilitySettings({ IsAdmin: o.admin === true }),
  member: { reviews: { [`movie:${fx.monteCristo.TmdbId}`]: o.admin ? namedReviews() : mx.reviews() } },
  mediaRequests: titleRequests,
});

test('a title\'s header: the full release date, TMDB\'s rating and the members\' average with how many reviews', async ({ page, mock }) => {
  await mock({ jellycrowd: withReviews() });
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();
  await expect(page.getByLabel('Sortie le 28 juin 2024')).toHaveText('28 juin 2024');
  await expect(page.getByText('2 h 58 min').first()).toBeVisible();
  await expect(page.getByLabel('Note TMDB : 8,2 sur 10')).toBeVisible();
  const members = page.getByLabel('Note des membres : 7,5 sur 10, 2 avis');
  await expect(members).toBeVisible();
  await expect(members).toContainText('7,5/10');
  // No promise of anonymity the server may not keep (A-05): said where a review is written.
  await page.getByRole('region', { name: 'Avis' }).getByRole('button', { name: 'Donner mon avis' }).click();
  const write = page.getByRole('dialog', { name: 'Ton avis sur « Le Comte de Monte-Cristo »' });
  await expect(write.getByText('Les avis sont anonymes', { exact: false })).toHaveCount(0);
  await expect(write.getByText('Les administrateurs voient l’auteur de chaque avis ; les autres membres, seulement si l’administrateur l’autorise.')).toBeVisible();
  // Posting a review updates the header's average (one answer for both).
  await write.getByRole('radio', { name: 'Noter 10 sur 10' }).click();
  await write.getByRole('button', { name: 'Publier l’avis' }).click();
  await expect(write).toHaveCount(0);
  await expect(page.getByLabel('Note des membres : 8,3 sur 10, 3 avis')).toBeVisible();
  await shot(page, 'parity-a-title-fr');
  await phoneShot(page, 'parity-a-title-fr-phone');
});

test('a series\' header: its first air date, its seasons and an episode\'s runtime; no summary: said so; no average without reviews', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ CommentsEnabled: true }) }) });
  await seedSession(page);
  await page.goto('/discover/tv/126308');
  await expect(page.getByRole('heading', { name: 'Shōgun' })).toBeVisible();
  await expect(page.getByLabel('Première diffusion le 27 février 2024')).toBeVisible();
  await expect(page.getByText('2 saisons')).toBeVisible();
  await expect(page.getByText('58 min par épisode')).toBeVisible();
  await expect(page.getByLabel(/^Note des membres/)).toHaveCount(0);
  // A title without TMDB summary (catalog.js: no_overview).
  await page.goto('/discover/movie/915935');
  await expect(page.getByRole('heading', { name: 'Anatomie d’une chute' })).toBeVisible();
  await expect(page.getByText('Aucune description disponible.')).toBeVisible();
});

test('the saga\'s preview: each other film opens its own page, the dialog closed', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/discover/movie/558449');
  await page.getByRole('button', { name: /Demander$/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Demander « Gladiator II »' });
  await dialog.getByRole('button', { name: 'Demander toute la saga' }).click();
  const saga = dialog.getByRole('group', { name: 'Films de cette saga' });
  await expect(saga.getByRole('link', { name: 'Ouvrir la fiche de « Gladiator »' })).toBeVisible();
  // The film whose page this is: no link to itself.
  await expect(saga.getByRole('link', { name: 'Ouvrir la fiche de « Gladiator II »' })).toHaveCount(0);
  await expect(saga.getByText('Gladiator II (2024)')).toBeVisible();
  await saga.getByRole('link', { name: 'Ouvrir la fiche de « Gladiator »' }).hover();
  await shot(page, 'parity-a-saga-fr');
  await phoneShot(page, 'parity-a-saga-fr-phone');
  await saga.getByRole('link', { name: 'Ouvrir la fiche de « Gladiator »' }).click();
  await expect(page).toHaveURL(/\/discover\/movie\/98$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Gladiator', exact: true })).toBeVisible();
});

// ---- an administrator on a title's page (A-71, A-126)

/**
 * The admin's Hide / Delete of a review (CommentsController, RequiresElevation: 204), acting
 * on the reviews the members' list reads (a hidden or deleted review leaves it).
 */
async function moderationApi(page: Page, jc: JellyCrowdMock) {
  const calls: { method: string; path: string }[] = [];
  await page.route('**/lokview-api/**', async (route: Route, req) => {
    const path = new URL(req.url()).pathname.replace(/^\/lokview-api/, '');
    const moderate = /^\/Comments\/([0-9a-f]{32})\/(Hide|Delete)$/.exec(path);
    if (!moderate || req.method() !== 'POST') return route.fallback();
    calls.push({ method: req.method(), path });
    if (!jc.visibility.IsAdmin) return route.fulfill({ status: 403, headers: CORS, body: '' });
    for (const [key, dto] of Object.entries(jc.member.reviews) as [string, MediaReviewsDto][]) {
      const rest = dto.Reviews.filter((r) => r.Id !== moderate![1]);
      if (rest.length === dto.Reviews.length) continue;
      const rated = rest.filter((r) => r.Rating > 0);
      jc.member.reviews[key] = { Average: rated.length ? Math.round((rated.reduce((n, r) => n + r.Rating, 0) / rated.length) * 10) / 10 : 0, Count: rated.length, Reviews: rest };
      return route.fulfill({ status: 204, headers: CORS, body: '' });
    }
    return route.fulfill({ status: 404, headers: CORS, body: '' });
  });
  return calls;
}

test('an administrator: who asked for the title, and each review hidden or deleted in place', async ({ page, mock }) => {
  const jc = withReviews({ admin: true });
  const rec = await mock({ admin: true, jellycrowd: jc });
  const calls = await moderationApi(page, jc);
  await seedSession(page, { isAdmin: true });
  await page.goto('/discover/movie/1084736');
  const asked = page.getByRole('region', { name: 'Demandé par 2 membres' });
  await expect(asked).toBeVisible();
  await expect(asked.getByText('Visible des administrateurs seulement.')).toBeVisible();
  const lines = asked.getByRole('list', { name: 'Les demandes de ce titre' }).getByRole('listitem');
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText('Bob');
  await expect(lines.nth(0)).toContainText('En attente');
  await expect(lines.nth(0)).toContainText('le 30 septembre 2026');
  await expect(lines.nth(1)).toContainText('Chloé');
  await expect(lines.nth(1)).toContainText('Approuvée');
  await expect(lines.nth(2)).toContainText('Refusée');
  expect(jcCalls(rec, '/Requests/Media/movie/1084736')).toHaveLength(1);
  await shot(page, 'parity-a-admin-requests-fr');
  await phoneShot(page, 'parity-a-admin-requests-fr-phone');

  // Reviews: hide one (no question asked: it can be shown again), delete another (after confirmation).
  const reviews = page.getByRole('list', { name: 'Avis des membres' });
  await expect(reviews.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByLabel('Note des membres : 7,5 sur 10, 2 avis')).toBeVisible();
  await reviews.getByRole('button', { name: 'Masquer l’avis de Bob' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, 'parity-a-admin-fr');
  await page.setViewportSize(PHONE);
  await reviews.getByRole('button', { name: 'Masquer l’avis de Bob' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, 'parity-a-admin-fr-phone');
  await page.setViewportSize(DESKTOP);
  await reviews.getByRole('button', { name: 'Masquer l’avis de Bob' }).click();
  await expect(page.getByText('L’avis est masqué. Il peut être réaffiché depuis Administration, Modération.')).toBeVisible();
  await expect(reviews.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByLabel('Note des membres : 9,0 sur 10, 1 avis')).toBeVisible();

  await reviews.getByRole('button', { name: 'Supprimer l’avis de Chloé' }).click();
  const confirm = page.getByRole('dialog', { name: 'Supprimer cet avis ?' });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByText('L’avis de Chloé sera supprimé pour tout le monde. Cela ne peut pas être annulé.')).toBeVisible();
  await confirm.getByRole('button', { name: 'Annuler' }).click();
  await expect(confirm).toHaveCount(0);
  expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([`/Comments/${fx.guid('review-2')}/Hide`]);
  await reviews.getByRole('button', { name: 'Supprimer l’avis de Chloé' }).click();
  await page.getByRole('dialog', { name: 'Supprimer cet avis ?' }).getByRole('button', { name: 'Supprimer l’avis' }).click();
  await expect(page.getByText('L’avis est supprimé.')).toBeVisible();
  await expect(reviews).toHaveCount(0);
  expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
    `/Comments/${fx.guid('review-2')}/Hide`, `/Comments/${fx.guid('review-1')}/Delete`,
  ]);

  // A series: each request's season and episode.
  await page.goto('/discover/tv/126308');
  const series = page.getByRole('region', { name: 'Demandé par 2 membres' }).getByRole('listitem');
  await expect(series.nth(0)).toContainText('Djamel · S2');
  await expect(series.nth(1)).toContainText('Emma · S1E3');
  await expect(series.nth(1)).toContainText('Disponible');
});

test('a member: neither who asked nor the moderation, and nothing asked for them', async ({ page, mock }) => {
  const jc = withReviews();
  const rec = await mock({ jellycrowd: jc });
  const calls = await moderationApi(page, jc);
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('list', { name: 'Avis des membres' }).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('region', { name: /^Demandé par/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Masquer l’avis/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Supprimer l’avis de/ })).toHaveCount(0);
  expect(calls).toEqual([]);
  expect(jcCalls(rec, /^\/JellyCrowd\/Requests\/Media/)).toEqual([]);
});

// ---- in English

test.describe('in English', () => {
  test.use({ locale: 'en-US' });

  test('the same, in English: the rows, the platforms, the cards, a title\'s header, the admin blocks; a child account', async ({ page, mock }) => {
    const jc = jellycrowdMock({
      language: fx.languageSettings({ CommentsEnabled: true }),
      visibility: fx.visibilitySettings({ IsAdmin: true }),
      member: { reviews: { [`movie:${fx.monteCristo.TmdbId}`]: namedReviews() }, watchlist: [mx.watchEntry(fx.dune)] },
      mediaRequests: titleRequests,
    });
    const rec = await mock({ admin: true, jellycrowd: jc });
    await moderationApi(page, jc);
    await seedSession(page, { isAdmin: true });
    await page.goto('/discover');
    await expect(page.getByRole('region', { name: 'Top rated', exact: true }).getByRole('link').first()).toBeVisible();
    await expect(page.getByRole('region', { name: 'Science fiction', exact: true }).getByRole('link').first()).toBeVisible();
    expect(await page.getByRole('region', { name: 'Streaming platforms' }).getByRole('button').allTextContents()).toEqual(['Netflix', 'Prime Video', 'Disney+', 'Apple TV+', 'Max']);
    expect(discoverCalls(rec)).toContainEqual({ mediaType: 'movie', language: 'en-US', region: 'US', sortBy: 'rating', page: '1' });
    const trending = page.getByRole('region', { name: 'Trending this week' });
    await expect(trending.getByRole('button', { name: 'Remove “Dune : Deuxième partie” from “To watch”' })).toHaveAttribute('aria-pressed', 'true');
    await expect(trending.getByRole('link', { name: /^Le Comte de Monte-Cristo,/ })).toHaveAccessibleName(/TMDB rating 8\.2 out of 10/);
    await shot(page, 'parity-a-discover-en');
    await phoneShot(page, 'parity-a-discover-en-phone');

    await page.goto('/discover/movie/1084736');
    await expect(page.getByLabel('Released on June 28, 2024')).toBeVisible();
    await expect(page.getByLabel('Members’ rating: 7.5 out of 10, 2 reviews')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Requested by 2 members' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Members’ reviews' }).getByRole('button', { name: 'Hide Bob’s review' })).toBeVisible();
    await page.getByRole('region', { name: 'Reviews' }).getByRole('button', { name: 'Write a review' }).click();
    const write = page.getByRole('dialog', { name: 'Your review of “Le Comte de Monte-Cristo”' });
    await expect(write.getByText('Administrators see who wrote each review; other members see it only if the administrator allows it.')).toBeVisible();
    await write.getByRole('button', { name: 'Cancel' }).click();
    await expect(write).toHaveCount(0);
    await shot(page, 'parity-a-title-en');
    await phoneShot(page, 'parity-a-title-en-phone');
  });

  test('a child account, in English: no Discover, its address leads to the catalogue', async ({ page, mock }) => {
    await mock({ jellycrowd: jellycrowdMock({ visibility: fx.visibilitySettings({ IsChild: true }) }) });
    await seedSession(page);
    await page.goto('/discover');
    await expect(page).toHaveURL(/\/search\?mode=catalog$/);
    await expect(page.getByRole('list', { name: 'Whole catalogue', exact: true }).getByRole('listitem').first()).toBeVisible();
    await expect(sidebar(page).getByRole('link', { name: 'Discover', exact: true })).toHaveCount(0);
    await shot(page, 'parity-a-child-en');
    await page.setViewportSize(PHONE);
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Discover', exact: true })).toHaveCount(0);
    await page.waitForTimeout(300);
    await shot(page, 'parity-a-child-en-phone');
  });
});
