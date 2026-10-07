// A saga of films Jellyfin keeps as a series (22/10/2026, lib/sagas.ts: « La Révolution française », two films shown in
// Séries; decided with the administrator: films in ViewLok only). Severance stands for it here, its first two episodes
// as its parts: among the films of the Films library, at their place A→Z; out of the Séries library; a part's page a
// film's, « Partie 1 de Severance » leading to the saga; the saga's page with its films. Light and dark, computer and
// phone: screenshots e2e/screenshots/saga-*.png.

import { expect, type Page } from '@playwright/test';
import { shot, test } from './harness';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession, type Recorded } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const sagas = {
  FilmsLibraryId: 'lib-films',
  Sagas: [{ SeriesId: 'series-severance', TmdbId: 95396, FilmTmdbId: 1, Parts: [
    { ItemId: 'ep-s1e1', Number: 1, SeasonNumber: 1, EpisodeNumber: 1 }, { ItemId: 'ep-s1e2', Number: 2, SeasonNumber: 1, EpisodeNumber: 2 },
  ] }],
};

/** A grid's titles, in order (each card's accessible name starts with its title). */
const titles = (page: Page, list: string) => page.getByRole('list', { name: list, exact: true }).getByRole('link')
  .evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? '').split(',')[0]));
/** The library grids' queries (they alone send collapseBoxSetItems=false). */
const gridCalls = (rec: Recorded) => rec.jellyfin
  .filter((c) => c.url.pathname === '/Items' && c.url.searchParams.get('collapseBoxSetItems') === 'false')
  .map((c) => Object.fromEntries(c.url.searchParams));

async function both(page: Page, name: string) {
  await page.waitForTimeout(250);
  await shot(page, name);
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await shot(page, `${name}-phone`);
  await page.setViewportSize(DESKTOP);
}

for (const theme of ['dark', 'light'] as const) {
  test(`a saga's parts are films: in Films at their place, out of Séries, a part's page and the saga's (${theme}, computer and phone)`, async ({ page, mock }) => {
    const rec = await mock({ sagas, displayPreferences: displayPreferencesMock({ theme: { preset: theme } }) });
    await seedSession(page);
    await page.setViewportSize(DESKTOP);

    await page.goto('/library/lib-films');
    // « Bon retour, Helly R. »: its name up to the comma.
    await expect.poll(() => titles(page, 'Films')).toContain('Bon retour');
    const films = await titles(page, 'Films');
    expect(films.indexOf('Bon retour')).toBe(films.indexOf('Alien') + 1);
    expect(films.indexOf('Demi-Loop')).toBeLessThan(films.indexOf('Dune : Deuxième partie'));
    await expect(page.getByRole('list', { name: 'Films', exact: true }).getByText('Partie 1 · Severance')).toBeVisible();
    await expect(page.getByText('11 titres')).toBeVisible();
    expect(gridCalls(rec).at(-1)!.fields).toBe('PrimaryImageAspectRatio,SortName,DateCreated');
    await both(page, `saga-films-${theme}`);

    await page.goto('/library/lib-series');
    await expect.poll(() => gridCalls(rec).at(-1)?.excludeItemIds).toBe('series-severance');
    await expect.poll(() => titles(page, 'Séries')).toContain('The Bear');
    expect(await titles(page, 'Séries')).not.toContain('Severance');

    await page.goto('/item/ep-s1e1');
    const toSaga = page.getByRole('link', { name: 'Voir la saga Severance' });
    await expect(toSaga).toContainText('Partie 1 de Severance');
    await expect(page.getByRole('heading', { name: 'Bon retour, Helly R.' })).toBeVisible();
    await both(page, `saga-part-${theme}`);

    await toSaga.click();
    await expect(page).toHaveURL(/\/item\/series-severance$/);
    await expect(page.getByText('Saga', { exact: true })).toBeVisible();
    await expect(page.getByText('2 films', { exact: true })).toBeVisible();
    const row = page.getByRole('region', { name: 'Les films' });
    await expect(row.getByRole('link')).toHaveCount(2);
    await expect(row.getByText('Partie 2 · Severance')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Épisodes' })).toHaveCount(0);
    await both(page, `saga-page-${theme}`);
  });
}
