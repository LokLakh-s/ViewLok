// "Mes médias" in a music app's look, against the mocked plugin (e2e/jellycrowd-mocks.ts): the
// quota first (above 85 %, over, unlimited), the rows and their "…" menu (every action of
// the page still there), a filter and an order kept in the address, a series opened in
// place, skeleton rows while loading, the empty page, the posters JellyCrowd lacks taken
// from the library, the requests on their way (« Mes demandes » joined the page on 22/10/2026: « En cours »), the
// renewal of a series or a season (ViewLok's server), and the quota at a glance in the navigation (the
// ring around the avatar, the sidebar's block, the phone's account menu). In French and in English, on a computer and on
// a 360-point phone; screenshots in e2e/screenshots/my-media-*.png.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { displayPreferencesMock } from './display-preferences-mocks';
import { JELLYFIN, seedSession, type Recorded } from './mocks';
import type { RequestRecord } from '../src/lib/jellycrowd/types';

const PHONE = { width: 360, height: 780 };
const DESKTOP = { width: 1440, height: 900 };
const GiB = 1024 ** 3;

const quotaCalls = (rec: Recorded) => rec.crowd.filter((c) => c.url.pathname === '/JellyCrowd/Quota/Me').length;

/** The list's own rows (not the seasons inside them), by name, in order. */
const rowNames = (page: Page, list = 'Tes médias') => page.getByRole('list', { name: list, exact: true }).locator('[role=listitem]')
  .evaluateAll((els) => els.filter((e) => !e.parentElement?.closest('[role=listitem]')).map((e) => e.getAttribute('aria-label')));

/** The entries of a menu once it is open, by name. */
async function entries(page: Page, menu: string) {
  const m = page.getByRole('menu', { name: menu, exact: true });
  await expect(m.locator('[role^=menuitem]').first()).toBeVisible();
  return m.locator('[role^=menuitem]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
}

async function phoneShot(page: Page, name: string) {
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await shot(page, name);
  await page.setViewportSize(DESKTOP);
  await page.waitForTimeout(100);
}

async function openMyMedia(page: Page, path = '/my-media') {
  await seedSession(page);
  await page.goto(path);
  await expect(page.getByRole('list', { name: 'Tes médias' })).toBeVisible();
  // Rows appear gently: let them settle before a screenshot.
  await page.waitForTimeout(450);
}

// ---- the quota first, the list

test('"Mes médias": the quota first, rows by size, the posters JellyCrowd lacks from the library, one Quota/Me for the whole page', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await openMyMedia(page);

  const quota = page.getByRole('region', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %)' });
  await expect(quota.getByText('120,5 Gio', { exact: true })).toBeVisible();
  await expect(quota.getByText('sur 500 Gio', { exact: true })).toBeVisible();
  await expect(quota.getByText('24 %', { exact: true })).toBeVisible();
  await expect(quota.getByRole('meter')).toHaveAttribute('aria-valuenow', '24');
  await expect(quota.getByText('379,5 Gio libres · 5 titres · 2 expirent dans les 30 jours', { exact: true })).toBeVisible();

  // The largest first: what frees the most space.
  await expect.poll(() => rowNames(page)).toEqual(['Severance', 'Mad Max: Fury Road', 'Dune : Deuxième partie', 'The Bear', 'Le Fabuleux Destin d’Amélie Poulain']);
  const list = page.getByRole('list', { name: 'Tes médias' });
  const madmax = list.getByRole('listitem', { name: 'Mad Max: Fury Road' });
  await expect(madmax.getByText('Film · partagé avec 1 autre membre · expire dans 86 j', { exact: true })).toBeVisible();
  const severance = list.getByRole('listitem', { name: 'Severance', exact: true });
  await expect(severance.getByText('Série · 1 saison · partagée avec 3 autres membres', { exact: true })).toBeVisible();
  await expect(severance.getByText(/^Expire dans 3 j [56] h$/)).toBeVisible();
  await expect(list.getByRole('listitem', { name: 'The Bear', exact: true }).getByText(/^Série\s·\s2\ssaisons\s·\spartagée\savec\s1\sautre\smembre\s·\sexpire\sdans\s(39|40)\sj$/)).toBeVisible();
  // Nothing to say about a title far from its expiry: no pill.
  await expect(madmax.getByText(/^Expire dans/)).toHaveCount(0);

  // No TMDB poster: the library's picture (JellyCrowd's own page shows a placeholder there).
  await expect(madmax.locator(`img[src^="${JELLYFIN}/Items/movie-madmax/Images/Primary"]`)).toHaveCount(1);
  await expect(severance.locator(`img[src^="${JELLYFIN}/Items/series-severance/Images/Primary"]`)).toHaveCount(1);
  await expect(list.getByRole('listitem', { name: 'Dune : Deuxième partie' }).locator('img[src^="https://image.tmdb.org/"]')).toHaveCount(1);

  // The top bar's ring and this page share one answer.
  await expect(page.locator('[data-quota-ring]')).toHaveCount(1);
  await page.waitForTimeout(300);
  expect(quotaCalls(rec)).toBe(1);

  await shot(page, 'my-media-fr-desktop');
  await phoneShot(page, 'my-media-fr-phone');

  // A row opens its title in the library (anywhere on it, not only its title).
  await madmax.getByText('Film · partagé avec 1 autre membre · expire dans 86 j').click();
  await expect(page).toHaveURL(/\/item\/movie-madmax$/);
});

test('"Mes médias": skeleton rows while loading, no spinner', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock() });
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/lokview-api/Quota/MyMedia', async (route) => { await held; await route.fallback(); });
  await seedSession(page);
  await page.goto('/my-media');
  await expect(page.getByRole('progressbar', { name: 'Chargement de tes médias…' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Chargement…' })).toHaveCount(0);
  await shot(page, 'my-media-fr-loading-desktop');
  release();
  await expect(page.getByRole('list', { name: 'Tes médias' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Chargement de tes médias…' })).toHaveCount(0);
});

test('"Mes médias" with less motion asked (prefers-reduced-motion): everything is there at once', async ({ page, mock }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/my-media');
  const row = page.getByRole('listitem', { name: 'Mad Max: Fury Road' });
  await expect(row).toBeVisible();
  // The row's appearing layer, and the quota bar's fill, at their end state from the start.
  expect(await row.evaluate((e) => getComputedStyle(e.parentElement!).opacity)).toBe('1');
  const fill = await page.getByRole('region', { name: /^Stockage/ }).getByRole('meter').evaluate((m) => (m.firstElementChild as HTMLElement).style.width);
  expect(fill).toMatch(/%$/);
  expect(parseFloat(fill)).toBeCloseTo(24.1, 1);
});

// ---- every action of the page in sight, at the end of its row (a « … » until 01/11/2026)

test('"Mes médias": every action of a film, a series and a season at the end of its row, and each works', async ({ page, mock }) => {
  const jc = jellycrowdMock();
  const rec = await mock({ jellycrowd: jc });
  await openMyMedia(page);
  const list = page.getByRole('list', { name: 'Tes médias' });
  await expect(page.getByRole('button', { name: /^Actions · / })).toHaveCount(0);

  // A film: renew, request its deletion; its name in a bubble under the mouse.
  const dune = list.getByRole('listitem', { name: 'Dune : Deuxième partie' });
  const renew = dune.getByRole('button', { name: 'Conserver (renouveler) · Dune : Deuxième partie' });
  const remove = dune.getByRole('button', { name: 'Demander la suppression · Dune : Deuxième partie' });
  await expect(renew).toBeVisible();
  await expect(remove).toBeVisible();
  await remove.hover();
  await expect(dune.getByRole('tooltip')).toHaveText('Demander la suppression');
  await page.waitForTimeout(200);
  await shot(page, 'my-media-fr-actions-desktop');
  // The last of a row is at its edge, every row's at the same place.
  const mad = list.getByRole('listitem', { name: 'Mad Max: Fury Road' }).getByRole('button', { name: /^Demander la suppression · / });
  expect((await mad.boundingBox())!.x).toBeCloseTo((await remove.boundingBox())!.x, 0);
  // From the keyboard: one after the other, the bubble on the focused one.
  await page.mouse.move(0, 0);
  await renew.focus();
  await expect(dune.getByRole('tooltip')).toHaveText('Conserver (renouveler)');
  await page.keyboard.press('Tab');
  await expect(remove).toBeFocused();
  await page.mouse.move(0, 0);

  // A deletion under way: its « Conserver » by its status, nothing else. While it runs, the row says so; then a word.
  const amelie = list.getByRole('listitem', { name: 'Le Fabuleux Destin d’Amélie Poulain' });
  await expect(amelie.getByRole('button', { name: /^(Conserver \(renouveler\)|Demander la suppression) · / })).toHaveCount(0);
  const quotaBefore = quotaCalls(rec);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/lokview-api/Requests/*/CancelDeletion', async (route) => { await held; await route.fallback(); });
  await amelie.getByRole('button', { name: 'Conserver · Le Fabuleux Destin d’Amélie Poulain' }).click();
  await expect(amelie).toHaveAttribute('aria-busy', 'true');
  await expect(amelie.getByRole('progressbar', { name: 'En cours…' })).toBeVisible();
  // The other actions wait for it.
  await expect(list.getByRole('button', { name: 'Conserver · Le Fabuleux Destin d’Amélie Poulain' })).toBeDisabled();
  await expect(remove).toBeDisabled();
  await shot(page, 'my-media-fr-busy-desktop');
  release();
  await expect(page.getByText('« Le Fabuleux Destin d’Amélie Poulain » est conservé.')).toBeVisible();
  await expect(amelie).toHaveAttribute('aria-busy', 'false');
  await page.waitForTimeout(250);
  await shot(page, 'my-media-fr-toast-desktop');
  expect(jc.member.posts.at(-1)!.path).toBe(`/Requests/${fx.guid('own-amelie')}/CancelDeletion`);
  // What changes the quota asks it again (the ring follows).
  await expect.poll(() => quotaCalls(rec)).toBe(quotaBefore + 1);

  // A series: renew it or delete it whole; its seasons by the chevron, each deleted alone.
  const bear = list.getByRole('listitem', { name: 'The Bear', exact: true });
  await expect(bear.getByRole('button', { name: 'Supprimer la série · The Bear', exact: true })).toBeVisible();
  await expect(bear.getByRole('button', { name: 'Conserver (renouveler) · The Bear', exact: true })).toBeVisible();
  await list.getByRole('button', { name: 'Afficher les saisons · The Bear' }).click();
  await expect(page.getByRole('list', { name: 'Saisons de The Bear' })).toBeVisible();
  await expect(list.getByRole('button', { name: 'Supprimer la saison · The Bear · Saison 1' })).toBeVisible();
  await expect(list.getByRole('button', { name: 'Supprimer la saison · The Bear · Saison 2' })).toBeVisible();
  await expect(list.getByRole('button', { name: 'Afficher les épisodes · Saison 2' })).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'my-media-fr-actions-seasons-desktop');
  // A series owned whole: "Toute la série".
  await list.getByRole('button', { name: 'Afficher les saisons · Severance' }).click();
  await expect(list.getByRole('button', { name: 'Supprimer la série · Severance · Toute la série' })).toBeVisible();

  await bear.getByRole('button', { name: 'Supprimer la série · The Bear', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Demander la suppression' });
  await expect(confirm.getByText(/« The Bear » sera supprimé/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Demander la suppression' }).click();
  await expect.poll(() => jc.member.posts.slice(-3).map((x) => x.path).sort()).toEqual(
    ['own-bear-s1', 'own-bear-s2e1', 'own-bear-s2e2'].map((k) => `/Requests/${fx.guid(k)}/RequestDeletion`).sort());
  await expect(page.getByText('Suppression demandée pour « The Bear ».')).toBeVisible();
  await expect(bear.getByText(/^Suppression dans 2[34] h/).first()).toBeVisible();

  // The title (the menu's « Regarder » before) opens it in the library.
  await dune.getByRole('link', { name: 'Dune : Deuxième partie' }).click();
  await expect(page).toHaveURL(/\/item\/movie-dune$/);
});

test('"Mes médias" on a phone: the buttons in sight too, a finger\'s size, nothing wider than the screen', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock() });
  await page.setViewportSize(PHONE);
  await openMyMedia(page);
  const remove = page.getByRole('button', { name: 'Demander la suppression · Dune : Deuxième partie' });
  await remove.scrollIntoViewIfNeeded();
  await expect(remove).toBeInViewport({ ratio: 1 });
  for (const name of ['Conserver (renouveler) · Dune : Deuxième partie', 'Demander la suppression · Dune : Deuxième partie']) {
    const box = (await page.getByRole('button', { name }).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // The title keeps room to be read.
  const title = (await page.getByRole('listitem', { name: 'Dune : Deuxième partie' }).getByRole('link', { name: 'Dune : Deuxième partie' }).boundingBox())!;
  expect(title.width).toBeGreaterThan(100);
  await page.waitForTimeout(300);
  await shot(page, 'my-media-fr-actions-phone');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
});

// ---- series opened in place

test('"Mes médias": a series opens on its seasons, a season on its episodes', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock() });
  await openMyMedia(page);
  const list = page.getByRole('list', { name: 'Tes médias' });
  const chevron = list.getByRole('button', { name: 'Afficher les saisons · The Bear' });
  await expect(chevron).toHaveAttribute('aria-expanded', 'false');
  await chevron.click();
  const seasons = page.getByRole('list', { name: 'Saisons de The Bear' });
  await expect(seasons.getByRole('listitem', { name: 'The Bear · Saison 1' }).getByText('partagée avec 1 autre membre · expire dans', { exact: false })).toBeVisible();
  await expect(seasons.getByRole('listitem', { name: 'The Bear · Saison 1' }).getByRole('img', { name: /^9,6 Gio, / })).toBeVisible();
  await expect(seasons.getByRole('listitem', { name: 'The Bear · Saison 2' }).getByText('2 épisodes · rien qu’à toi', { exact: true })).toBeVisible();
  await list.getByRole('button', { name: 'Afficher les épisodes · Saison 2' }).click();
  const episodes = page.getByRole('list', { name: 'Épisodes de The Bear · Saison 2' });
  await expect(episodes.getByRole('listitem')).toHaveCount(2);
  await expect(episodes.getByText('La suppression se demande pour une saison entière.')).toBeVisible();
  await expect(list.getByRole('button', { name: 'Masquer les saisons · The Bear' })).toHaveAttribute('aria-expanded', 'true');
  await page.waitForTimeout(300);
  await shot(page, 'my-media-fr-series-desktop');
  await phoneShot(page, 'my-media-fr-series-phone');
  await list.getByRole('button', { name: 'Masquer les saisons · The Bear' }).click();
  await expect(seasons).toHaveCount(0);
});

// ---- the filter and the order, in the address

test('"Mes médias": Tout / Films / Séries and the order stay in the address', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock() });
  await openMyMedia(page);
  await page.getByRole('radio', { name: 'Séries (2)' }).click();
  await expect(page).toHaveURL(/\/my-media\?type=tv$/);
  await expect.poll(() => rowNames(page)).toEqual(['Severance', 'The Bear']);

  await page.getByRole('button', { name: 'Trier : Taille' }).click();
  const sorts = page.getByRole('menu', { name: 'Trier' });
  await expect(sorts.getByRole('menuitemradio', { name: 'Taille' })).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(200);
  await shot(page, 'my-media-fr-sort-desktop');
  await sorts.getByRole('menuitemradio', { name: 'Titre' }).click();
  await expect(page).toHaveURL(/[?&]sort=title/);
  await expect(page).toHaveURL(/[?&]type=tv/);
  await expect.poll(() => rowNames(page)).toEqual(['Severance', 'The Bear']);

  // Straight from an address: films, what leaves first (a deletion under way, then the expiries).
  await page.goto('/my-media?type=movie&sort=expiry');
  await expect(page.getByRole('radio', { name: 'Films (3)' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: 'Trier : Expiration' })).toBeVisible();
  await expect.poll(() => rowNames(page)).toEqual(['Le Fabuleux Destin d’Amélie Poulain', 'Dune : Deuxième partie', 'Mad Max: Fury Road']);
  // A deletion under way first: its countdown and "Conserver" at hand.
  await page.waitForTimeout(450);
  await shot(page, 'my-media-fr-deletion-desktop');
  await phoneShot(page, 'my-media-fr-deletion-phone');
  await page.getByRole('radio', { name: 'Tout (5)' }).click();
  await expect(page).toHaveURL(/\/my-media\?sort=expiry$/);
  await expect.poll(() => rowNames(page)).toEqual(['Le Fabuleux Destin d’Amélie Poulain', 'Severance', 'Dune : Deuxième partie', 'The Bear', 'Mad Max: Fury Road']);
  await page.getByRole('button', { name: 'Trier : Expiration' }).click();
  await page.getByRole('menu', { name: 'Trier' }).getByRole('menuitemradio', { name: 'Titre' }).click();
  await expect.poll(() => rowNames(page)).toEqual(['Dune : Deuxième partie', 'Le Fabuleux Destin d’Amélie Poulain', 'Mad Max: Fury Road', 'Severance', 'The Bear']);
  // Back to the default order: it leaves the address.
  await page.getByRole('button', { name: 'Trier : Titre' }).click();
  await page.getByRole('menu', { name: 'Trier' }).getByRole('menuitemradio', { name: 'Taille' }).click();
  await expect(page).toHaveURL(/\/my-media$/);
});

test('"Mes médias": a filter with nothing in it says so, and shows everything again', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ member: { myMedia: mx.myMedia().filter((m) => m.MediaType === 'movie') } }) });
  await seedSession(page);
  await page.goto('/my-media?type=tv');
  await expect(page.getByText('Aucune série dans tes médias.')).toBeVisible();
  await page.getByRole('button', { name: 'Tout afficher' }).click();
  await expect(page).toHaveURL(/\/my-media$/);
  await expect.poll(() => rowNames(page)).toEqual(['Mad Max: Fury Road', 'Dune : Deuxième partie', 'Le Fabuleux Destin d’Amélie Poulain']);
});

// ---- the quota's colours, an unlimited quota

test('"Mes médias": above 85 % the quota turns amber, at 100 % red ("Quota plein", no renewal)', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ quota: fx.quota({ UsedBytes: 450 * GiB }) }) });
  await openMyMedia(page);
  const amber = page.getByRole('region', { name: 'Stockage : 450 Gio sur 500 Gio (90 %)' });
  await expect(amber.getByText('90 %', { exact: true })).toHaveCSS('color', 'rgb(245, 184, 46)');
  await expect(amber.getByText('50 Gio libres · 5 titres · 2 expirent dans les 30 jours', { exact: true })).toBeVisible();
  await expect(page.locator('[data-quota-ring]')).toHaveAttribute('data-quota-ring', 'warn');
  await shot(page, 'my-media-fr-quota-warn-desktop');

  await mock({ jellycrowd: jellycrowdMock({ quota: fx.quota({ UsedBytes: 520 * GiB }) }) });
  await page.reload();
  const red = page.getByRole('region', { name: 'Stockage : 520 Gio sur 500 Gio (104 %)' });
  await expect(red.getByText('104 %', { exact: true })).toHaveCSS('color', 'rgb(255, 92, 108)');
  await expect(red.getByText('Quota plein')).toBeVisible();
  await expect(red.getByText('20 Gio au-delà du quota · 5 titres · 2 expirent dans les 30 jours', { exact: true })).toBeVisible();
  await expect(page.locator('[data-quota-ring]')).toHaveAttribute('data-quota-ring', 'danger');
  // Over the quota, an ownership cannot be renewed: the button says why, and does nothing.
  const renew = page.getByRole('button', { name: 'Conserver (renouveler) · Dune : Deuxième partie' });
  await expect(renew).toHaveAttribute('aria-disabled', 'true');
  await expect(renew).toHaveAccessibleDescription('Conserver (renouveler) · Ta bibliothèque dépasse ton quota : libère de l’espace avant de pouvoir renouveler.');
  await renew.hover();
  await expect(page.getByRole('tooltip')).toContainText('libère de l’espace');
  await page.waitForTimeout(200);
  await shot(page, 'my-media-fr-quota-over-desktop');
  await renew.click({ force: true });
  await expect(page.getByText('« Dune : Deuxième partie » est renouvelé.')).toHaveCount(0);
  await page.mouse.move(0, 0);
  await phoneShot(page, 'my-media-fr-quota-over-phone');
});

test('"Mes médias": an unlimited quota says so and shows what is used; no ring around the avatar', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ quota: fx.quota({ Unlimited: true, QuotaBytes: 0 }) }) });
  await openMyMedia(page);
  const quota = page.getByRole('region', { name: 'Stockage : 120,5 Gio utilisés (quota illimité)' });
  await expect(quota.getByText('Quota illimité')).toBeVisible();
  await expect(quota.getByText('120,5 Gio', { exact: true })).toBeVisible();
  await expect(quota.getByText('utilisés', { exact: true })).toBeVisible();
  await expect(quota.getByRole('meter')).toHaveCount(0);
  await expect(quota.getByText('5 titres · 2 expirent dans les 30 jours', { exact: true })).toBeVisible();
  // Shares are of what is used.
  await expect(page.getByRole('listitem', { name: 'Dune : Deuxième partie' }).getByRole('img', { name: '14,2 Gio, 12 % de ton stockage' })).toBeVisible();
  await expect(page.locator('[data-quota-ring]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ton compte (Alice)', exact: true })).toBeVisible();
  // The sidebar's block says it too.
  await expect(page.getByRole('link', { name: 'Stockage : 120,5 Gio utilisés (quota illimité), voir tes médias' })).toBeVisible();
  await shot(page, 'my-media-fr-quota-unlimited-desktop');
});

// ---- the empty page

test('"Mes médias" empty: an icon, a sentence, "Découvrir"; requests on their way, the library waits for them', async ({ page, mock }) => {
  const jc = jellycrowdMock({ mine: [], member: { myMedia: [] } });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/my-media');
  const empty = page.getByRole('group', { name: 'Tu n’as encore rien demandé : ce que tu demandes apparaîtra ici, puis dans ta bibliothèque dès son arrivée.' });
  await expect(empty).toBeVisible();
  await expect(page.getByRole('radiogroup')).toHaveCount(0);
  await expect(page.getByRole('region', { name: /^Stockage/ }).getByText('379,5 Gio libres · 0 titre', { exact: true })).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'my-media-fr-empty-desktop');
  await phoneShot(page, 'my-media-fr-empty-phone');
  await empty.getByRole('link', { name: 'Découvrir' }).click();
  await expect(page).toHaveURL(/\/discover$/);

  // A request on its way: « En cours », and the library says it waits for it.
  jc.mine = fx.everyStatus().mine.filter((r) => r.Title === 'Joker');
  await page.goto('/my-media');
  await expect(page.getByRole('list', { name: 'Tes demandes pas encore arrivées' }).getByRole('listitem', { name: 'Joker (2019)' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Rien encore dans ta bibliothèque : tes demandes arriveront ici.' })).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'my-media-fr-waiting-desktop');
  await phoneShot(page, 'my-media-fr-waiting-phone');
});

// ---- the quota at a glance: the ring around the avatar, the sidebar's block, the phone's menu

test('navigation: a ring around the avatar for the quota, the sidebar\'s block (the phone\'s avatar menu) leads to "Mes médias"', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/');
  const account = page.getByRole('button', { name: 'Ton compte (Alice), Stockage : 120,5 Gio sur 500 Gio (24 %)' });
  await expect(account).toBeVisible();
  const ring = page.locator('[data-quota-ring]');
  await expect(ring).toHaveAttribute('data-quota-ring', 'accent');
  await expect(ring).toHaveAttribute('title', 'Stockage : 120,5 Gio sur 500 Gio (24 %)');
  const block = page.getByRole('link', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %), voir tes médias' });
  await expect(block.getByRole('meter')).toHaveAttribute('aria-valuenow', '24');
  await expect(block.getByText('24 %', { exact: true })).toBeVisible();
  await page.waitForTimeout(600);
  await shot(page, 'my-media-fr-topbar-desktop');

  // A phone: the avatar's menu has it at its top.
  await page.setViewportSize(PHONE);
  await expect(ring).toHaveAttribute('data-quota-ring', 'accent');
  await page.getByRole('button', { name: 'Ton compte (Alice), Stockage : 120,5 Gio sur 500 Gio (24 %)' }).click();
  const storage = page.getByRole('menu', { name: 'Menu du compte' }).getByRole('menuitem', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %), voir tes médias' });
  await expect(storage.getByRole('meter')).toHaveAttribute('aria-valuenow', '24');
  await page.waitForTimeout(600);
  await shot(page, 'my-media-fr-topbar-phone');
  await storage.click();
  await expect(page).toHaveURL(/\/my-media$/);
  await expect(page.getByRole('list', { name: 'Tes médias' })).toBeVisible();
  await page.setViewportSize(DESKTOP);
  // One answer for the sidebar, the menu and the page.
  expect(quotaCalls(rec)).toBe(1);
});

// ---- the posters JellyCrowd lacks: from the library, everywhere

test('posters: a TMDB poster that fails, and a season on its way without one, take the library\'s picture', async ({ page, mock }) => {
  const ep = (e: number, o: Partial<RequestRecord> & Pick<RequestRecord, 'Status'>) => fx.record({ TmdbId: 77338, MediaType: 'tv', Title: 'Intouchables', Season: 1, Episode: e, PosterPath: undefined, ...o });
  const mine = [ep(1, { Status: 'Available', JellyfinItemId: 'movie-intouchables', AvailableAt: fx.instant(Date.now() - 86_400_000) }), ep(2, { Status: 'Approved' })];
  await mock({ jellycrowd: jellycrowdMock({ mine }) });
  await page.route('https://image.tmdb.org/t/p/*/poster-194.jpg', (route) => route.fulfill({ status: 404, body: '' }));
  await openMyMedia(page);
  await expect(page.getByRole('listitem', { name: 'Le Fabuleux Destin d’Amélie Poulain' })
    .locator(`img[src^="${JELLYFIN}/Items/movie-amelie/Images/Primary"]`)).toHaveCount(1);

  const row = page.getByRole('list', { name: 'Tes demandes pas encore arrivées' }).getByRole('listitem', { name: /^Intouchables/ });
  await expect(row.locator(`img[src^="${JELLYFIN}/Items/movie-intouchables/Images/Primary"]`)).toHaveCount(1);
});

// ---- one page with « Mes demandes » (22/10/2026)

for (const theme of ['dark', 'light'] as const) {
  test(`« Mes médias », one page (${theme}, 26/10/2026): a discreet band, the library, « Pas encore arrivées », each section folds; a computer and a phone`, async ({ page, mock }) => {
    const { mine, statuses } = fx.everyStatus();
    const prefs = displayPreferencesMock({ theme: { preset: theme } });
    await mock({ jellycrowd: jellycrowdMock({ mine, statuses }), displayPreferences: prefs });
    await openMyMedia(page);
    // The settings: summed up on one line, opened on demand.
    await expect(page.getByRole('region', { name: 'Réglages' })).toHaveCount(0);
    await page.getByRole('button', { name: /^Réglages : Films 30 jours, séries 45 jours/ }).click();
    const settings = page.getByRole('region', { name: 'Réglages' });
    await expect(settings.getByRole('button', { name: 'Garder mes films : 30 jours' })).toBeVisible();
    await expect(settings.getByRole('button', { name: 'Garder mes séries : 45 jours' })).toBeVisible();
    await expect(settings.getByRole('switch', { name: 'Demander automatiquement la saison suivante' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Tes demandes pas encore arrivées' }).getByRole('listitem')).toHaveCount(8);
    // The library first, then what is not here yet.
    const [library, progress] = await Promise.all([
      page.getByRole('button', { name: 'Dans ta bibliothèque' }).boundingBox(), page.getByRole('button', { name: 'Pas encore arrivées' }).boundingBox(),
    ]);
    expect(library!.y).toBeLessThan(progress!.y);
    await page.waitForTimeout(400);
    await shot(page, `my-media-merged-${theme}`);
    await page.getByRole('button', { name: /^Réglages : / }).click();
    await page.getByRole('heading', { name: 'Mes médias', exact: true }).scrollIntoViewIfNeeded();
    await phoneShot(page, `my-media-merged-${theme}-phone`);

    // Folded: the section's content goes, kept on the account (after a reload too).
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Dans ta bibliothèque' }).click();
    await expect(page.getByRole('button', { name: 'Dans ta bibliothèque' })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('list', { name: 'Tes médias' })).toHaveCount(0);
    await expect.poll(() => prefs.calls.filter((c) => c.method === 'POST' && c.id === 'lokview-folds').length).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    await shot(page, `my-media-folded-${theme}`);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Dans ta bibliothèque' })).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'Dans ta bibliothèque' }).click();
    await expect(page.getByRole('list', { name: 'Tes médias' })).toBeVisible();
  });
}

test(`« Conserver (renouveler) » a series and a season too (${brand.name}’s server, 22/10/2026): each of its ownerships that lapses`, async ({ page, mock }) => {
  const jc = jellycrowdMock();
  await mock({ jellycrowd: jc });
  await openMyMedia(page);
  const list = page.getByRole('list', { name: 'Tes médias' });
  const renew = list.getByRole('button', { name: 'Conserver (renouveler) · The Bear', exact: true });
  await renew.hover();
  await page.waitForTimeout(300);
  await shot(page, 'my-media-fr-renew-series');
  await renew.click();
  await expect(page.getByText('« The Bear » est renouvelé.')).toBeVisible();
  // Season 1 lapses; the episodes of season 2 do not.
  expect(jc.member.posts.filter((x) => x.path.endsWith('/Renew')).map((x) => x.path)).toEqual([`/Requests/${fx.guid('own-bear-s1')}/Renew`]);

  // A season of it.
  await list.getByRole('button', { name: 'Afficher les saisons · The Bear' }).click();
  await expect(list.getByRole('button', { name: 'Conserver (renouveler) · The Bear · Saison 1' })).toBeVisible();
  await expect(list.getByRole('button', { name: 'Supprimer la saison · The Bear · Saison 1' })).toBeVisible();
  // Nothing of season 2 lapses.
  await expect(list.getByRole('button', { name: 'Conserver (renouveler) · The Bear · Saison 2' })).toHaveCount(0);
  await expect(list.getByRole('button', { name: 'Supprimer la saison · The Bear · Saison 2' })).toBeVisible();
});

test('the old address of « Mes demandes » leads to « Mes médias », its request put forward (?focus=)', async ({ page, mock }) => {
  const { mine, statuses } = fx.everyStatus();
  await mock({ jellycrowd: jellycrowdMock({ mine, statuses }) });
  await seedSession(page);
  const shang = mine.find((r) => r.Title === 'Shang-Chi')!;
  await page.goto(`/requests?focus=${shang.Id}`);
  await expect(page).toHaveURL(new RegExp(`/my-media\\?focus=${shang.Id}$`));
  await expect(page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Mes médias' })).toHaveAttribute('aria-current', 'page');
  const card = page.getByRole('list', { name: 'Tes demandes pas encore arrivées' }).getByRole('listitem', { name: 'Shang-Chi (2021)' });
  await expect(card).toBeInViewport();
  await expect(card).toHaveCSS('border-top-width', '2px');
  // A denied one: its fold opened.
  const denied = mine.find((r) => r.Status === 'Denied')!;
  await page.goto(`/my-media?focus=${denied.Id}`);
  await expect(page.getByRole('button', { name: '1 demande refusée' })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('list', { name: 'Tes demandes refusées' }).getByRole('listitem', { name: 'La Guerre des étoiles (1977)' })).toBeInViewport();
});

// ---- in English (the owner's browser)

test.describe('in English', () => {
  test.use({ locale: 'en-US' });

  test('"My media" reads in English: the quota, the rows, the menu, a series, the top bar', async ({ page, mock }) => {
    await mock({ jellycrowd: jellycrowdMock() });
    await seedSession(page);
    await page.goto('/my-media');
    const list = page.getByRole('list', { name: 'Your media' });
    await expect(list).toBeVisible();
    await page.waitForTimeout(450);
    const quota = page.getByRole('region', { name: 'Storage: 120.5 GiB of 500 GiB (24%)' });
    await expect(quota.getByText('120.5 GiB', { exact: true })).toBeVisible();
    await expect(quota.getByText('of 500 GiB', { exact: true })).toBeVisible();
    await expect(quota.getByText('24%', { exact: true })).toBeVisible();
    await expect(quota.getByText('379.5 GiB free · 5 titles · 2 expire within 30 days', { exact: true })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'All (5)' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('button', { name: 'Sort: Size' })).toBeVisible();
    await expect(list.getByRole('listitem', { name: 'Mad Max: Fury Road' }).getByText('Movie · shared with 1 other member · expires in 86 d', { exact: true })).toBeVisible();
    await expect(list.getByRole('listitem', { name: 'Severance', exact: true }).getByText(/^Expires in 3 d [56] h$/)).toBeVisible();
    await expect(list.getByRole('listitem', { name: 'Le Fabuleux Destin d’Amélie Poulain' }).getByText(/^Deleted in 2[23] h \d+ min$/)).toBeVisible();
    await expect(list.getByRole('button', { name: 'Keep · Le Fabuleux Destin d’Amélie Poulain' })).toBeVisible();
    await shot(page, 'my-media-en-desktop');
    await phoneShot(page, 'my-media-en-phone');

    await expect(list.getByRole('button', { name: 'Keep (renew) · Dune : Deuxième partie' })).toBeVisible();
    await list.getByRole('button', { name: 'Request deletion · Dune : Deuxième partie' }).hover();
    await expect(list.getByRole('tooltip')).toHaveText('Request deletion');
    await page.waitForTimeout(200);
    await shot(page, 'my-media-en-actions-desktop');
    await page.mouse.move(0, 0);
    await expect(list.getByRole('button', { name: 'Delete the series · The Bear', exact: true })).toBeVisible();

    await list.getByRole('button', { name: 'Show the seasons · The Bear' }).click();
    await list.getByRole('button', { name: 'Show the episodes · Season 2' }).click();
    await expect(page.getByRole('list', { name: 'Seasons of The Bear' }).getByText('2 episodes · only yours', { exact: true })).toBeVisible();
    await expect(page.getByText('Deletion is requested for a whole season.')).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, 'my-media-en-series-desktop');
    await phoneShot(page, 'my-media-en-series-phone');


    await page.getByRole('button', { name: 'Sort: Size' }).click();
    expect(await entries(page, 'Sort')).toEqual(['Size', 'Expiry', 'Title']);
    await page.keyboard.press('Escape');

    await expect(page.getByRole('link', { name: 'Storage: 120.5 GiB of 500 GiB (24%), see your media' })).toBeVisible();
    await page.getByRole('button', { name: 'Your account (Alice), Storage: 120.5 GiB of 500 GiB (24%)' }).click();
    await expect(page.getByRole('menu', { name: 'Account menu' })).toBeVisible();
    await page.waitForTimeout(600);
    await shot(page, 'my-media-en-topbar-desktop');
    // On a phone, the same menu holds the quota (the sidebar's block is gone with it).
    await page.setViewportSize(PHONE);
    await expect(page.getByRole('menuitem', { name: 'Storage: 120.5 GiB of 500 GiB (24%), see your media' })).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, 'my-media-en-topbar-phone');
    await page.setViewportSize(DESKTOP);
  });

  test('"My media" empty and over the quota, in English', async ({ page, mock }) => {
    await mock({ jellycrowd: jellycrowdMock({ mine: [], member: { myMedia: [] } }) });
    await seedSession(page);
    await page.goto('/my-media');
    await expect(page.getByRole('group', { name: 'You have not requested anything yet: what you request will show here, then in your library as soon as it arrives.' })).toBeVisible();
    await expect(page.getByText('379.5 GiB free · 0 titles', { exact: true })).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, 'my-media-en-empty-desktop');
    await phoneShot(page, 'my-media-en-empty-phone');

    await mock({ jellycrowd: jellycrowdMock({ quota: fx.quota({ UsedBytes: 520 * GiB }) }) });
    await page.reload();
    const red = page.getByRole('region', { name: 'Storage: 520 GiB of 500 GiB (104%)' });
    await expect(red.getByText('Quota full')).toBeVisible();
    await expect(red.getByText('20 GiB over the quota · 5 titles · 2 expire within 30 days', { exact: true })).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, 'my-media-en-quota-over-desktop');
  });
});

test('"Mes médias" on a phone whose navigation bar is drawn over the app (Android edge to edge, a member\'s of 19/10/2026): the confirmation keeps clear of it', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock() });
  await page.setViewportSize(PHONE);
  // The system's bars as the page sees them (env(safe-area-inset-*)): a status bar of 24 px, three buttons of 48 px.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: 24, bottom: 48 } } as never);
  await openMyMedia(page);
  await page.getByRole('button', { name: 'Demander la suppression · Dune : Deuxième partie' }).click();
  const confirm = page.getByRole('dialog', { name: 'Demander la suppression' });
  const button = confirm.getByRole('button', { name: 'Demander la suppression' });
  await expect(button).toBeVisible();
  await page.waitForTimeout(350);
  const box = (await button.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(PHONE.height - 48);
  await shot(page, 'my-media-fr-confirm-phone-bars');
});

test('light theme: the confirmation over a navigation bar keeps clear of it too', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock(), displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await page.setViewportSize(PHONE);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: 24, bottom: 48 } } as never);
  await openMyMedia(page);
  await page.getByRole('button', { name: 'Demander la suppression · Dune : Deuxième partie' }).click();
  const button = page.getByRole('dialog', { name: 'Demander la suppression' }).getByRole('button', { name: 'Demander la suppression' });
  await expect(button).toBeVisible();
  await page.waitForTimeout(350);
  const box = (await button.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(PHONE.height - 48);
  await shot(page, 'my-media-fr-confirm-phone-bars-light');
});

test(`"Mes médias" with ${brand.name}’s server (11/12/2026): « Garder mes films » and « Garder mes séries », a few weeks up to the general time, the expiry dates read again`, async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await openMyMedia(page);
  await page.getByRole('button', { name: /^Réglages : / }).click();
  const films = page.getByRole('button', { name: 'Garder mes films : 30 jours' });
  await expect(films).toBeVisible();
  await expect(page.getByRole('button', { name: 'Garder mes séries : 45 jours' })).toBeVisible();
  await expect(page.getByText(/Après ce temps, un média te quitte/)).toBeVisible();
  const lists = () => rec.lokview.filter((c) => c === 'GET /Quota/MyMedia').length;
  const before = lists();
  await films.click();
  expect(await entries(page, 'Garder mes films')).toEqual(['1 semaine', '2 semaines', '3 semaines', '30 jours']);
  await expect(page.getByRole('menu', { name: 'Garder mes films' }).getByRole('menuitemradio', { name: '30 jours' })).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(400);
  await shot(page, 'my-media-fr-keep-menu');
  await page.getByRole('menu', { name: 'Garder mes films' }).getByRole('menuitemradio', { name: '2 semaines' }).click();
  await expect(page.getByText('Tes films sont gardés 2 semaines.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Garder mes films : 2 semaines' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Garder mes séries : 45 jours' })).toBeVisible();
  expect(rec.keep.posts).toEqual([{ Days: 14, Kind: 'movie' }]);
  await expect.poll(lists, { message: 'the expiry dates read again' }).toBeGreaterThan(before);
  // The series their own: 45 days at most, no 2 or 3 months.
  await page.getByRole('button', { name: 'Garder mes séries : 45 jours' }).click();
  expect(await entries(page, 'Garder mes séries')).toEqual(['1 semaine', '2 semaines', '3 semaines', '30 jours', '45 jours']);
  await page.getByRole('menu', { name: 'Garder mes séries' }).getByRole('menuitemradio', { name: '3 semaines' }).click();
  await expect(page.getByText('Tes séries sont gardées 3 semaines.')).toBeVisible();
  // The general time again: sent as null.
  await page.getByRole('button', { name: 'Garder mes films : 2 semaines' }).click();
  await page.getByRole('menu', { name: 'Garder mes films' }).getByRole('menuitemradio', { name: '30 jours' }).click();
  await expect(page.getByRole('button', { name: 'Garder mes films : 30 jours' })).toBeVisible();
  expect(rec.keep.posts).toEqual([{ Days: 14, Kind: 'movie' }, { Days: 21, Kind: 'tv' }, { Days: null, Kind: 'movie' }]);
  await expect(page.getByRole('button', { name: /^Réglages : Films 30 jours, séries 3 semaines/ })).toBeVisible();
  await phoneShot(page, 'my-media-fr-keep-phone');
});

test('"Mes médias" with JellyCrowd: no « Garder mes médias »', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock() });
  await openMyMedia(page);
  await expect(page.getByRole('button', { name: /^Garder mes (films|séries)/ })).toHaveCount(0);
});

test('"Mes médias", « Garder mes médias », light theme', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock(), displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await openMyMedia(page);
  await page.getByRole('button', { name: /^Réglages : / }).click();
  await page.getByRole('button', { name: 'Garder mes séries : 45 jours' }).click();
  await expect(page.getByRole('menu', { name: 'Garder mes séries' })).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'my-media-fr-keep-menu-light');
  await page.keyboard.press('Escape');
  await phoneShot(page, 'my-media-fr-keep-light-phone');
});
