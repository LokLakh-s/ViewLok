// Asked 07/10/2026: a series' pages say clearly what of it is there and what is left to request (« Saisons »: each
// season in the library, in part, asked for, not out yet or to request, with « Demander » / « Compléter » opening
// the request dialog on it); a catalogue card shows « Demander » under the mouse; a library's grid sorts both ways
// (« de A à Z », « de Z à A ») and keeps to the titles seen or not. Against the mocked servers: the seasons with
// what ViewLok's server adds (AiredEpisodes, PresentEpisodes; an episode's Available).

import { expect, type Page } from '@playwright/test';
import type { CatalogItem, Episode, Season } from '../src/lib/jellycrowd/types';
import { shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { seedSession, type Recorded } from './mocks';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const dialog = (page: Page, title: string) => page.getByRole('dialog', { name: `Demander « ${title} »` });
const seasonsOf = (page: Page) => page.getByRole('list', { name: 'Les saisons et ce qui est disponible' });
const tile = (page: Page, name: string) => seasonsOf(page).getByRole('listitem', { name: new RegExp(`^${name},`) });

/** The Bear as ViewLok's server tells it: season 1 all there, season 2 four episodes of ten, season 3 asked for. */
const BEAR_SEASONS: Season[] = [
  { SeasonNumber: 1, Name: 'Saison 1', EpisodeCount: 8, AiredEpisodes: 8, PresentEpisodes: 8, AirDate: '2022-06-23' },
  { SeasonNumber: 2, Name: 'Saison 2', EpisodeCount: 10, AiredEpisodes: 10, PresentEpisodes: 4, AirDate: '2023-06-22' },
  { SeasonNumber: 3, Name: '', EpisodeCount: 10, AiredEpisodes: 10, PresentEpisodes: 0, AirDate: '2024-06-26' },
];

/** Severance: season 1 there, season 2 half there, season 3 announced. */
const SEVERANCE_TMDB = 95396;
const SEVERANCE_SEASONS: Season[] = [
  { SeasonNumber: 1, Name: 'Saison 1', EpisodeCount: 9, AiredEpisodes: 9, PresentEpisodes: 9, AirDate: '2022-02-18' },
  { SeasonNumber: 2, Name: 'Saison 2', EpisodeCount: 10, AiredEpisodes: 10, PresentEpisodes: 5, AirDate: '2025-01-17' },
  { SeasonNumber: 3, Name: 'Saison 3', EpisodeCount: 10, AiredEpisodes: 0, PresentEpisodes: 0, AirDate: '2027-01-15' },
];
const severanceItem: CatalogItem = {
  TmdbId: SEVERANCE_TMDB, MediaType: 'tv', Title: 'Severance', PosterPath: '/poster-95396.jpg', ReleaseDate: '2022-02-17', VoteAverage: 8.4,
  Available: true, JellyfinItemId: 'series-severance', Genres: ['Drame'], Cast: [], Directors: [], Writers: [], Requested: false,
};

/** A season's episodes, the first `present` of them in the library. */
const episodesWith = (seasons: Season[]) => (tmdbId: number, season: number): Episode[] => {
  const s = seasons.find((x) => x.SeasonNumber === season);
  return Array.from({ length: s?.EpisodeCount ?? 0 }, (_, i) => ({
    SeasonNumber: season, EpisodeNumber: i + 1, Name: `Épisode ${i + 1}`, AirDate: '2023-06-22', Available: i < (s?.PresentEpisodes ?? 0),
  }));
};

test('a catalogue series: each season at a glance, « Compléter » opens the dialog on that season', async ({ page, mock }) => {
  const jc = jellycrowdMock({ seasons: (id) => (id === fx.bear.TmdbId ? BEAR_SEASONS : fx.seasons[id] ?? []), episodes: episodesWith(BEAR_SEASONS) });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/tv/136315');
  await expect(page.getByRole('heading', { name: 'Saisons' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '1 disponible · 1 incomplète · 1 demandée' })).toBeVisible();
  await expect(tile(page, 'Saison 1')).toHaveAccessibleName('Saison 1, Disponible, 8 épisodes');
  await expect(tile(page, 'Saison 2')).toHaveAccessibleName('Saison 2, Incomplète, 4 épisodes sur 10');
  await expect(tile(page, 'Saison 3')).toHaveAccessibleName('Saison 3, Demandée · approuvée, 10 épisodes');
  // Only what is not there nor asked for can be asked for.
  await expect(seasonsOf(page).getByRole('button')).toHaveCount(1);
  await shot(page, 'seasons-catalogue');
  await page.setViewportSize(PHONE);
  await seasonsOf(page).scrollIntoViewIfNeeded();
  await shot(page, 'seasons-catalogue-phone');
  await page.setViewportSize(DESKTOP);

  await page.getByRole('button', { name: 'Demander les épisodes manquants de Saison 2' }).click();
  const d = dialog(page, 'The Bear');
  await expect(d).toBeVisible();
  // The dialog says it too: season 1 there, season 2 in part, its episodes shown, those there marked.
  await expect(d.getByRole('status', { name: 'Saison 1 : Disponible' })).toBeVisible();
  await expect(d.getByText('4 épisodes sur 10 disponibles')).toBeVisible();
  await expect(d.getByRole('status', { name: 'Saison 2 · É4 · Épisode 4 : Disponible' })).toBeVisible();
  await expect(d.getByRole('button', { name: 'Demander · Saison 2 · É5 · Épisode 5' })).toBeEnabled();
  await expect(d.getByRole('button', { name: 'Demander la saison 2' })).toBeEnabled();
  await shot(page, 'seasons-dialog');
  await d.getByRole('button', { name: 'Demander · Saison 2 · É5 · Épisode 5' }).click();
  await expect(d.getByRole('status', { name: 'Demander · Saison 2 · É5 · Épisode 5 : Demandé' })).toBeVisible();
  expect(jc.created).toEqual([expect.objectContaining({ TmdbId: 136315, Season: 2, Episode: 5 })]);
  await d.getByRole('button', { name: 'Fermer' }).last().click();
  // Its request made, the season reads as asked for.
  await expect(tile(page, 'Saison 2')).toHaveAccessibleName(/^Saison 2, Demandée · en attente/);
});

test('a library series: its seasons above the episodes; « Demander » there asks the catalogue', async ({ page, mock }) => {
  const jc = jellycrowdMock({
    seasons: (id) => (id === SEVERANCE_TMDB ? SEVERANCE_SEASONS : fx.seasons[id] ?? []),
    episodes: episodesWith(SEVERANCE_SEASONS),
    details: (type, id) => (type === 'tv' && id === SEVERANCE_TMDB ? severanceItem : fx.details(type, id)),
  });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/item/series-severance');
  await expect(page.getByRole('heading', { name: 'Saisons' })).toBeVisible();
  await expect(tile(page, 'Saison 1')).toHaveAccessibleName('Saison 1, Disponible, 9 épisodes');
  await expect(tile(page, 'Saison 2')).toHaveAccessibleName('Saison 2, Incomplète, 5 épisodes sur 10');
  await expect(tile(page, 'Saison 3')).toHaveAccessibleName('Saison 3, Pas encore sortie, Sortie le 15 janvier 2027');
  // Above the episodes.
  const order = await page.getByRole('heading').evaluateAll((els) => els.map((e) => e.textContent));
  expect(order.indexOf('Saisons')).toBeLessThan(order.indexOf('Épisodes'));
  await shot(page, 'seasons-library');
  await page.setViewportSize(PHONE);
  await seasonsOf(page).scrollIntoViewIfNeeded();
  await shot(page, 'seasons-library-phone');
  await page.setViewportSize(DESKTOP);

  await page.getByRole('button', { name: 'Demander Saison 3' }).click();
  const d = dialog(page, 'Severance');
  await expect(d).toBeVisible();
  await expect(d.getByText('Sortie le 15 janvier 2027')).toBeVisible();
  await d.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(d).toHaveCount(0);

  // Everything there: one sentence.
  const full = SEVERANCE_SEASONS.slice(0, 1);
  await mock({ jellycrowd: jellycrowdMock({ seasons: (id) => (id === SEVERANCE_TMDB ? full : []) }) });
  await page.goto('/item/series-severance');
  await expect(page.getByText('La saison est disponible en entier.')).toBeVisible();
  await expect(seasonsOf(page)).toHaveCount(0);
});

test('a catalogue card: « Demander » under the mouse, the dialog there, the card says it is asked for', async ({ page, mock }) => {
  const jc = jellycrowdMock();
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover');
  const row = page.getByRole('region', { name: 'Tendances de la semaine' });
  const card = row.getByRole('link', { name: /^Le Comte de Monte-Cristo/ });
  await expect(card).toBeVisible();
  const ask = page.getByRole('button', { name: 'Demander « Le Comte de Monte-Cristo »' });
  await expect(ask).toHaveCount(0);
  await card.hover();
  await expect(ask).toBeVisible();
  await shot(page, 'card-request-hover');
  // A title in the library: nothing to request.
  await row.getByRole('link', { name: /^The Bear/ }).hover();
  await expect(page.getByRole('button', { name: /^Demander « / })).toHaveCount(0);

  await card.hover();
  // Pressed from the keyboard once there: Playwright's click scrolls the card (grown under the mouse, past its row's
  // edge) and measures the button while the page moves, so its click could land beside the card, and the button go
  // with the hover. Focused, the button stays whatever the mouse does.
  await expect(ask).toBeVisible();
  await ask.focus();
  await page.keyboard.press('Enter');
  const d = dialog(page, 'Le Comte de Monte-Cristo');
  await d.getByRole('button', { name: 'Demander ce film' }).click();
  await expect(d.getByText('Demandé', { exact: true })).toBeVisible();
  expect(jc.created).toEqual([expect.objectContaining({ TmdbId: 1084736, MediaType: 'movie' })]);
  await d.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(row.getByRole('link', { name: /^Le Comte de Monte-Cristo, .*Demandé · en attente/ })).toBeVisible();
});

/** The library page's own grid queries (Recherche's grid sends collapseBoxSetItems=false). */
const lastGrid = (rec: Recorded) => Object.fromEntries(rec.jellyfin
  .filter((c) => c.url.pathname === '/Items' && c.url.searchParams.get('collapseBoxSetItems') === 'false').at(-1)!.url.searchParams);
const names = (page: Page) => page.getByRole('list', { name: 'Films' }).getByRole('link')
  .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!.split(',')[0]));

test('a library: sorted both ways, the titles seen or not, all in the address', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/library/lib-films');
  await expect(page.getByRole('heading', { name: 'Films' })).toBeVisible();
  // A library of films: no choice of type; the titles of this library only.
  await expect(page.getByRole('radiogroup', { name: 'Films ou séries' })).toHaveCount(0);
  await expect.poll(() => lastGrid(rec)).toMatchObject({ parentId: 'lib-films', includeItemTypes: 'Movie', sortBy: 'SortName', sortOrder: 'Ascending' });

  await page.getByRole('button', { name: 'Trier par : Titre, de A à Z' }).click();
  const menu = page.getByRole('menu', { name: 'Trier par' });
  await expect(menu.getByRole('menuitemradio', { name: 'De A à Z' })).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'library-sort-menu');
  await menu.getByRole('menuitemradio', { name: 'De Z à A' }).click();
  await expect(page).toHaveURL(/order=desc/);
  await expect.poll(() => lastGrid(rec).sortOrder).toBe('Descending');
  await expect.poll(async () => (await names(page))[0]).toBe('Portrait de la jeune fille en feu');

  // « Non vus »: Amélie, seen, goes.
  await expect.poll(async () => (await names(page)).includes('Le Fabuleux Destin d’Amélie Poulain')).toBe(true);
  await page.getByRole('radiogroup', { name: 'Vus ou non' }).getByRole('radio', { name: 'Non vus' }).click();
  await expect(page).toHaveURL(/status=unplayed/);
  await expect.poll(() => lastGrid(rec).filters).toBe('IsUnplayed');
  await expect.poll(async () => (await names(page)).includes('Le Fabuleux Destin d’Amélie Poulain')).toBe(false);
  await shot(page, 'library-unplayed');
  await page.setViewportSize(PHONE);
  await shot(page, 'library-unplayed-phone');
  await page.setViewportSize(DESKTOP);

  // An address of before: ?sort=year is the release date now.
  await page.goto('/library/lib-films?sort=year');
  await expect(page.getByRole('button', { name: 'Trier par : Date de sortie, les plus récents d’abord' })).toBeVisible();
  await expect.poll(() => lastGrid(rec).sortBy).toBe('PremiereDate,ProductionYear,SortName');
});
