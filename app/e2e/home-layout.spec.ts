// "Personnaliser l'accueil": the home's sections in the member's order, some hidden, kept on
// the account in Jellyfin's display preferences (mocked as Jellyfin 12.1 answers:
// e2e/display-preferences-mocks.ts, after Jellyfin.Api/Controllers/DisplayPreferencesController.cs
// and MediaBrowser.Model/Dto/DisplayPreferencesDto.cs). The default home unchanged; reorder and
// hide, then the home (and a reload); a fresh browser; the JellyCrowd rows turned on, and their
// rules (catalogue hidden, child account); a new library; reset; a save that fails; a home with
// everything hidden. In French and in English, on a computer and on a 360-point phone;
// screenshots in e2e/screenshots/home-layout-*.png.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import type { BaseItem } from '../src/lib/jellyfin/types';
import { displayPreferencesMock, savedLayout, type DisplayPreferencesMock } from './display-preferences-mocks';
import { bear, views } from './fixtures';
import { catalogueCalls, shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { seedSession, type Recorded } from './mocks';

const PHONE = { width: 360, height: 780 };
const DESKTOP = { width: 1440, height: 900 };
const JC = ['watchlist', 'trending', 'popular', 'forYou', 'myRequests', 'releases'];
/** Off until turned on: "J'aime" (15/10/2026), then the JellyCrowd rows. */
const OFF = ['liked', ...JC];
const DEFAULT_ORDER = ['resume', 'nextUp', 'latest:lib-films', 'latest:lib-series', 'latest:lib-docs', 'libraries', 'friends', ...OFF];
const DEFAULT_HOME = ['Reprendre', 'À suivre', 'Ajouts récents dans Films', 'Ajouts récents dans Séries', 'Bibliothèques', 'Tes amis regardent'];
/** « Tes amis regardent » is for a member who sees the catalogue, never a child. */
const HOME_WITHOUT_FRIENDS = DEFAULT_HOME.slice(0, -1);
const ALL_ENTRIES = [
  'Reprendre', 'À suivre', 'Ajouts récents dans Films', 'Ajouts récents dans Séries', 'Ajouts récents dans Documentaires', 'Bibliothèques', 'Tes amis regardent', 'J’aime',
  'À voir', 'Tendances de la semaine', 'Les plus demandés', 'Pour toi', 'Mes demandes pas encore arrivées', 'Sorties de la semaine',
];
const ENTRIES_WITHOUT_FRIENDS = [...ALL_ENTRIES.slice(0, 6), 'J’aime'];
const CUSTOMIZE = 'Personnaliser l’accueil';

/** The rows of the home, by title, in order (once the loading ones have settled). */
async function homeRows(page: Page): Promise<string[]> {
  await expect(page.getByRole('main').getByRole('progressbar')).toHaveCount(0);
  return page.getByRole('main').getByRole('heading').allTextContents();
}

/** The editor's entries, by name, in order. */
const entries = (page: Page, list = 'Sections de l’accueil') =>
  page.getByRole('list', { name: list, exact: true }).getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

const toggle = (page: Page, name: string) => page.getByRole('switch', { name: `Afficher « ${name} » sur l’accueil` });

/** The POSTs to the display preferences, in order. */
const posts = (prefs: DisplayPreferencesMock) => prefs.calls.filter((c) => c.method === 'POST');

const calls = (rec: Recorded, re: RegExp, from = 0) => rec.jellyfin.slice(from).filter((c) => re.test(`${c.url.pathname}${c.url.search}`));

async function phoneShot(page: Page, name: string) {
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(350);
  await shot(page, name);
  await page.setViewportSize(DESKTOP);
  await page.waitForTimeout(150);
}

async function openEditor(page: Page) {
  await page.getByRole('link', { name: CUSTOMIZE }).click();
  await expect(page).toHaveURL(/\/home-layout$/);
  await expect(page.getByRole('heading', { name: CUSTOMIZE })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Sections de l’accueil' }).getByRole('listitem').first()).toBeVisible();
}

const backHome = (page: Page, name = 'Accueil') => page.getByRole('main').getByRole('link', { name, exact: true }).click();

test('the default home is today’s: same rows in the same order, the layout asked once from the account, a discreet way to the editor', async ({ page, mock }) => {
  const prefs = displayPreferencesMock();
  const rec = await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Bibliothèques' })).toBeVisible();
  expect(await homeRows(page)).toEqual(DEFAULT_HOME);
  await expect(page.getByRole('link', { name: /^Dune : Deuxième partie, 2024, Vu à 38 %/ }).first()).toBeVisible();

  // Asked on the account (ViewLok's own id and client, never jellyfin-web's), nothing written; the colour theme has
  // a record of its own (lib/themePrefs.ts).
  expect(prefs.calls.filter((c) => c.id !== 'lokview-theme')).toEqual([{ method: 'GET', id: 'lokview-home', userId: 'user-alice', client: brand.name }]);
  expect(prefs.calls.filter((c) => c.id === 'lokview-theme')).toEqual([{ method: 'GET', id: 'lokview-theme', userId: 'user-alice', client: brand.name }]);
  // The JellyCrowd rows are off: the home asks the catalogue nothing.
  expect(catalogueCalls(rec, /^\/JellyCrowd\/(Catalog|Watchlist|Requests\/Mine)/)).toEqual([]);
  // Every "latest" asked as before (Documentaires is empty: no row).
  expect(calls(rec, /^\/Items\/Latest/).map((c) => c.url.searchParams.get('parentId')).sort()).toEqual(['lib-docs', 'lib-films', 'lib-series']);

  const link = page.getByRole('link', { name: CUSTOMIZE });
  await expect(link).toHaveAttribute('href', '/home-layout');
  await link.scrollIntoViewIfNeeded();
  await shot(page, 'home-layout-fr-home-default-desktop');
});

test('reorder and hide in the editor: saved at once on the account, the home follows, after a reload too', async ({ page, mock }) => {
  const prefs = displayPreferencesMock();
  const rec = await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/');
  await openEditor(page);

  expect(await entries(page)).toEqual(ALL_ENTRIES);
  await expect(toggle(page, 'Reprendre')).toHaveAttribute('aria-checked', 'true');
  await expect(toggle(page, 'Ajouts récents dans Documentaires')).toHaveAttribute('aria-checked', 'true');
  await expect(toggle(page, 'Tendances de la semaine')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('button', { name: 'Monter « Reprendre »' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Descendre « Sorties de la semaine »' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Revenir à l’accueil d’origine' })).toBeDisabled();
  await expect(page.getByText('Les films et épisodes commencés, là où tu les as laissés')).toBeVisible();
  await shot(page, 'home-layout-fr-editor-desktop');
  await phoneShot(page, 'home-layout-fr-editor-phone');

  // "À suivre" first: the focus stays with it (now first, on its "down" button).
  await page.getByRole('button', { name: 'Monter « À suivre »' }).click();
  await expect(page.getByRole('button', { name: 'Descendre « À suivre »' })).toBeFocused();
  await expect(page.getByText('« À suivre » : position 1 sur 14.')).toBeAttached();
  // "Bibliothèques" up four times, with the keyboard: second.
  await page.getByRole('button', { name: 'Monter « Bibliothèques »' }).click();
  for (let i = 0; i < 3; i++) {
    await expect(page.getByRole('button', { name: 'Monter « Bibliothèques »' })).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(page.getByText('« Bibliothèques » : position 2 sur 14.')).toBeAttached();
  // "Ajouts récents dans Séries" hidden.
  await toggle(page, 'Ajouts récents dans Séries').click();
  await expect(toggle(page, 'Ajouts récents dans Séries')).toHaveAttribute('aria-checked', 'false');
  expect(await entries(page)).toEqual(['À suivre', 'Bibliothèques', 'Reprendre', 'Ajouts récents dans Films', 'Ajouts récents dans Séries',
    'Ajouts récents dans Documentaires', ...ALL_ENTRIES.slice(6)]);
  await expect(page.getByRole('button', { name: 'Revenir à l’accueil d’origine' })).toBeEnabled();

  // On the account, at once: the whole layout, as JSON in one string of CustomPrefs.
  const expected = {
    order: ['nextUp', 'libraries', 'resume', 'latest:lib-films', 'latest:lib-series', 'latest:lib-docs', 'friends', ...OFF],
    hidden: ['latest:lib-series', ...OFF],
  };
  await expect.poll(() => savedLayout(prefs)).toEqual(expected);
  const last = posts(prefs).at(-1)!;
  expect(last).toMatchObject({ id: 'lokview-home', userId: 'user-alice', client: brand.name });
  expect(last.body).toEqual({
    Client: brand.name, SortBy: 'SortName', RememberIndexing: false, PrimaryImageHeight: 250, PrimaryImageWidth: 250,
    CustomPrefs: { homeLayout: JSON.stringify({ v: 1, ...expected }) },
    ScrollDirection: 'Horizontal', ShowBackdrop: true, RememberSorting: false, SortOrder: 'Ascending', ShowSidebar: false,
  });
  expect(posts(prefs).length).toBeGreaterThanOrEqual(2);

  // The home follows.
  await backHome(page);
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => homeRows(page)).toEqual(['À suivre', 'Bibliothèques', 'Reprendre', 'Ajouts récents dans Films', 'Tes amis regardent']);

  // A reload: the same home, at once from this device's copy; the hidden row is not asked for.
  const before = rec.jellyfin.length;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Bibliothèques' })).toBeVisible();
  expect(await homeRows(page)).toEqual(['À suivre', 'Bibliothèques', 'Reprendre', 'Ajouts récents dans Films', 'Tes amis regardent']);
  expect(calls(rec, /^\/Items\/Latest\?.*parentId=lib-series/, before)).toEqual([]);
  const copy = JSON.parse((await page.evaluate(() => localStorage.getItem('lokview.homeLayout')))!) as Record<string, unknown>;
  expect(copy).toEqual({ userId: 'user-alice', layout: { v: 1, ...expected }, pending: false });
});

test('a fresh browser: the layout comes from the account before the home is drawn', async ({ page, mock }) => {
  const layout = { order: ['libraries', 'latest:lib-series', 'resume', 'nextUp', 'latest:lib-films', 'latest:lib-docs', ...JC], hidden: ['nextUp', ...JC] };
  const prefs = displayPreferencesMock({ layout });
  const rec = await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Bibliothèques' })).toBeVisible();
  expect(await homeRows(page)).toEqual(['Bibliothèques', 'Tes amis regardent', 'Ajouts récents dans Séries', 'Reprendre', 'Ajouts récents dans Films']);
  // The home waited for the account: the default home (with "À suivre") was never asked for.
  expect(calls(rec, /^\/Shows\/NextUp/)).toEqual([]);
  expect(posts(prefs)).toEqual([]);
  const copy = JSON.parse((await page.evaluate(() => localStorage.getItem('lokview.homeLayout')))!) as Record<string, unknown>;
  expect(copy).toEqual({ userId: 'user-alice', layout: { v: 1, ...layout }, pending: false });
});

test('JellyCrowd rows turned on: the rows of Découvrir, "Mes demandes en cours", "Sorties de la semaine"; an empty one left out', async ({ page, mock }) => {
  const prefs = displayPreferencesMock();
  const rec = await mock({ displayPreferences: prefs, jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/');
  await openEditor(page);
  // The catalogue's rows carry a tag.
  await expect(page.getByRole('listitem', { name: 'Tendances de la semaine' }).getByText('Catalogue', { exact: true })).toBeVisible();
  for (const name of ['À voir', 'Tendances de la semaine', 'Mes demandes pas encore arrivées', 'Sorties de la semaine']) await toggle(page, name).click();
  // "Mes demandes en cours" first (twelve places up).
  for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Monter « Mes demandes pas encore arrivées »' }).click();
  await expect(page.getByRole('button', { name: 'Monter « Mes demandes pas encore arrivées »' })).toBeDisabled();
  await expect.poll(() => savedLayout(prefs)?.order.slice(0, 2)).toEqual(['myRequests', 'resume']);
  await shot(page, 'home-layout-fr-editor-catalogue-desktop');

  await backHome(page);
  await expect(page.getByRole('heading', { name: 'Sorties de la semaine' })).toBeVisible();
  // "À voir" is empty for this member: left out, as in Découvrir.
  expect(await homeRows(page)).toEqual(['Mes demandes pas encore arrivées', ...DEFAULT_HOME, 'Tendances de la semaine', 'Sorties de la semaine']);

  // The rows of Découvrir, with the member's card states.
  const trending = page.getByRole('region', { name: 'Tendances de la semaine' });
  await expect(trending.getByRole('link', { name: /^Le Comte de Monte-Cristo, 2024 · Film, À demander/ })).toBeVisible();
  await expect(trending.getByRole('link', { name: /^Anatomie d’une chute, 2023 · Film, Demandé · en attente/ })).toBeVisible();
  await expect(trending.getByRole('link', { name: /^Dune : Deuxième partie, 2024 · Film, Disponible/ })).toBeVisible();
  // "Mes demandes en cours": what is on its way, as "Mes demandes" says it.
  const mine = page.getByRole('region', { name: 'Mes demandes pas encore arrivées' });
  await expect(mine.getByRole('link', { name: 'Anatomie d’une chute, 2023, En attente' })).toBeVisible();
  await expect(mine.getByRole('link', { name: 'The Bear, Saison 3, Approuvée' })).toBeVisible();
  // "Sorties de la semaine": the calendar's week.
  const releases = page.getByRole('region', { name: 'Sorties de la semaine' });
  await expect(releases.getByRole('link', { name: /^Gladiator II, / })).toBeVisible();
  await expect(releases.getByRole('link', { name: /^Arcane, S3E1 · Bienvenue à Piltover, / })).toBeVisible();
  const week = rec.crowd.find((c) => c.url.pathname === '/JellyCrowd/Catalog/Calendar')!.url.searchParams;
  const from = new Date(`${week.get('from')}T12:00:00`);
  expect(from.getDay()).toBe(1);
  expect(Math.round((Date.parse(`${week.get('to')}T12:00:00`) - from.getTime()) / 86_400_000)).toBe(6);
  // Only what was turned on is asked.
  expect(catalogueCalls(rec, /^\/JellyCrowd\/Catalog\/(Popular|Recommendations)/)).toEqual([]);
  await shot(page, 'home-layout-fr-home-catalogue-desktop');
  await phoneShot(page, 'home-layout-fr-home-catalogue-phone');
  await releases.scrollIntoViewIfNeeded();
  await shot(page, 'home-layout-fr-home-catalogue-bottom-desktop');

  // "Tout voir" leads to the page the row comes from.
  await mine.getByRole('button', { name: 'Tout voir : Mes demandes pas encore arrivées' }).click();
  await expect(page).toHaveURL(/\/my-media$/);
});

test('catalogue hidden from the member: the rows turned on stay off, nothing is asked, the editor does not list them', async ({ page, mock }) => {
  const layout = { order: ['trending', 'myRequests', ...DEFAULT_ORDER.filter((id) => id !== 'trending' && id !== 'myRequests')], hidden: ['liked', 'watchlist', 'popular', 'forYou', 'releases'] };
  const rec = await mock({
    displayPreferences: displayPreferencesMock({ layout }),
    jellycrowd: jellycrowdMock({ visibility: fx.visibilitySettings({ Visible: false }) }),
  });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Bibliothèques' })).toBeVisible();
  expect(await homeRows(page)).toEqual(HOME_WITHOUT_FRIENDS);
  expect(catalogueCalls(rec, /^\/JellyCrowd\/(Catalog|Watchlist|Requests)/)).toEqual([]);
  await openEditor(page);
  expect(await entries(page)).toEqual(ENTRIES_WITHOUT_FRIENDS);
});

test('child account: no JellyCrowd row, even one turned on before; none offered in the editor (decided on 01/10/2026)', async ({ page, mock }) => {
  // The owner's choice: a child account gets no JellyCrowd row, on the home or in Découvrir
  // (ROADMAP.md, « Tranché le 01/10/2026 », 4). Tendances was turned on before.
  const layout = { order: DEFAULT_ORDER, hidden: ['liked', 'watchlist', 'popular', 'forYou', 'myRequests', 'releases'] };
  const rec = await mock({
    displayPreferences: displayPreferencesMock({ layout }),
    jellycrowd: jellycrowdMock({ visibility: fx.visibilitySettings({ IsChild: true }) }),
  });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ajouts récents dans Films' })).toBeVisible();
  expect(await homeRows(page)).toEqual(HOME_WITHOUT_FRIENDS);
  await expect(page.getByRole('heading', { name: 'Tendances de la semaine' })).toHaveCount(0);
  expect(catalogueCalls(rec, /^\/JellyCrowd\/(Catalog|Watchlist|Requests)/)).toEqual([]);
  // The editor offers the rest of the home only.
  await openEditor(page);
  expect(await entries(page)).toEqual(ENTRIES_WITHOUT_FRIENDS);
  // Découvrir is not for a child either: its address leads to Recherche's catalogue.
  await page.goto('/discover');
  await expect(page).toHaveURL(/\/search\?mode=catalog$/);
});

test('a new library: its "Ajouts récents" comes at its default place, a removed one goes', async ({ page, mock }) => {
  // Saved when the member had Films, Séries and Documentaires.
  const layout = { order: ['libraries', 'latest:lib-series', 'resume', 'nextUp', 'latest:lib-films', 'latest:lib-docs', ...JC], hidden: [...JC] };
  const anime: BaseItem = { Id: 'lib-anime', Name: 'Animés', Type: 'CollectionFolder', CollectionType: 'tvshows' };
  await mock({
    displayPreferences: displayPreferencesMock({ layout }),
    // Documentaires gone; Animés new, after Séries in the member's libraries.
    views: [views[0]!, views[1]!, anime, views[3]!],
    latest: { 'lib-anime': [bear] },
  });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ajouts récents dans Animés' })).toBeVisible();
  expect(await homeRows(page)).toEqual(['Bibliothèques', 'Tes amis regardent', 'Ajouts récents dans Séries', 'Ajouts récents dans Animés', 'Reprendre', 'À suivre', 'Ajouts récents dans Films']);
  await openEditor(page);
  // Both unknown to this older layout: at their place in the default order, after "Bibliothèques" ("J'aime" off).
  expect((await entries(page)).slice(0, 8)).toEqual(['Bibliothèques', 'Tes amis regardent', 'J’aime', 'Ajouts récents dans Séries', 'Ajouts récents dans Animés', 'Reprendre', 'À suivre', 'Ajouts récents dans Films']);
  expect(await entries(page)).not.toContain('Ajouts récents dans Documentaires');
});

test('reset: back to the original home, on the account too', async ({ page, mock }) => {
  const layout = { order: ['trending', 'libraries', 'nextUp', 'resume', 'latest:lib-films', 'latest:lib-series', 'latest:lib-docs', 'watchlist', 'popular', 'forYou', 'myRequests', 'releases'],
    hidden: ['resume', 'latest:lib-films', 'watchlist', 'popular', 'forYou', 'myRequests', 'releases'] };
  const prefs = displayPreferencesMock({ layout });
  await mock({ displayPreferences: prefs, jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Tendances de la semaine' })).toBeVisible();
  expect(await homeRows(page)).toEqual(['Tendances de la semaine', 'Bibliothèques', 'Tes amis regardent', 'À suivre', 'Ajouts récents dans Séries']);
  await openEditor(page);
  await page.getByRole('button', { name: 'Revenir à l’accueil d’origine' }).click();
  await expect.poll(() => entries(page)).toEqual(ALL_ENTRIES);
  await expect(toggle(page, 'Reprendre')).toHaveAttribute('aria-checked', 'true');
  await expect(toggle(page, 'Tendances de la semaine')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('button', { name: 'Revenir à l’accueil d’origine' })).toBeDisabled();
  await expect(page.getByText('L’accueil d’origine est rétabli.')).toBeAttached();
  await expect.poll(() => savedLayout(prefs)).toEqual({ order: DEFAULT_ORDER, hidden: OFF });
  await backHome(page);
  await expect.poll(() => homeRows(page)).toEqual(DEFAULT_HOME);
});

test('a save that fails: a discreet word, the layout kept on this device (after a reload too), "Réessayer" sends it', async ({ page, mock }) => {
  const prefs = displayPreferencesMock();
  prefs.failSave = 503;
  await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/');
  await openEditor(page);
  await toggle(page, 'Reprendre').click();
  // (The home stays mounted under the editor: only the note on screen counts.)
  const note = page.getByText('Pas encore enregistré sur ton compte (le serveur n’a pas répondu) : l’accueil reste ainsi sur cet appareil.').filter({ visible: true });
  await expect(note).toBeVisible();
  await expect(toggle(page, 'Reprendre')).toHaveAttribute('aria-checked', 'false');
  expect(savedLayout(prefs)).toBeNull();
  await shot(page, 'home-layout-fr-save-failed-desktop');

  await backHome(page);
  await expect.poll(() => homeRows(page)).toEqual(DEFAULT_HOME.slice(1));
  await expect(note).toBeVisible();

  // A reload: this device's copy wins over the account's (nothing there), and is sent again (and fails again).
  const tries = posts(prefs).length;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Bibliothèques' })).toBeVisible();
  expect(await homeRows(page)).toEqual(DEFAULT_HOME.slice(1));
  await expect.poll(() => posts(prefs).length).toBe(tries + 1);
  await expect(note).toBeVisible();

  // The server is back: "Réessayer".
  prefs.failSave = undefined;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(note).toHaveCount(0);
  expect(savedLayout(prefs)).toEqual({ order: DEFAULT_ORDER, hidden: ['resume', ...OFF] });
  const copy = JSON.parse((await page.evaluate(() => localStorage.getItem('lokview.homeLayout')))!) as { pending: boolean };
  expect(copy.pending).toBe(false);
});

test('everything hidden: a friendly word that leads to the editor', async ({ page, mock }) => {
  const layout = { order: DEFAULT_ORDER, hidden: DEFAULT_ORDER };
  await mock({ displayPreferences: displayPreferencesMock({ layout }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ton accueil est vide' })).toBeVisible();
  await expect(page.getByText('Toutes ses sections sont masquées. Choisis celles à afficher.')).toBeVisible();
  await shot(page, 'home-layout-fr-home-empty-desktop');
  await phoneShot(page, 'home-layout-fr-home-empty-phone');
  await page.getByRole('main').getByRole('link', { name: CUSTOMIZE, exact: true }).click();
  await expect(page).toHaveURL(/\/home-layout$/);
  await expect(toggle(page, 'Reprendre')).toHaveAttribute('aria-checked', 'false');
});

test('signing out forgets the layout on this device', async ({ page, mock }) => {
  const prefs = displayPreferencesMock({ layout: { order: DEFAULT_ORDER, hidden: ['resume', ...JC] } });
  await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lokview.homeLayout'))).not.toBeNull();
  await page.getByRole('button', { name: 'Ton compte (Alice)' }).click();
  await page.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('lokview.homeLayout'))).toBeNull();
});

// ---- in English

test.describe('in English', () => {
  test.use({ locale: 'en-US' });

  test('the editor and the home read in English, on a computer and a phone', async ({ page, mock }) => {
    const prefs = displayPreferencesMock({ layout: {
      order: ['nextUp', 'trending', 'resume', 'latest:lib-films', 'latest:lib-series', 'latest:lib-docs', 'libraries', 'watchlist', 'popular', 'forYou', 'myRequests', 'releases'],
      hidden: ['latest:lib-docs', 'watchlist', 'popular', 'forYou', 'releases'],
    } });
    await mock({ displayPreferences: prefs, jellycrowd: jellycrowdMock() });
    await seedSession(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'My requests not here yet' })).toBeVisible();
    expect(await homeRows(page)).toEqual(['Next up', 'Trending this week', 'Continue watching', 'Recently added in Films', 'Recently added in Séries', 'Libraries', 'Your friends are watching', 'My requests not here yet']);
    await shot(page, 'home-layout-en-home-desktop');
    await phoneShot(page, 'home-layout-en-home-phone');

    await page.getByRole('link', { name: 'Customize Home' }).click();
    await expect(page.getByRole('heading', { name: 'Customize Home' })).toBeVisible();
    expect(await entries(page, 'Home sections')).toEqual(['Next up', 'Trending this week', 'Continue watching', 'Recently added in Films', 'Recently added in Séries',
      'Recently added in Documentaires', 'Libraries', 'Your friends are watching', 'Liked', 'To watch', 'Most requested', 'For you', 'My requests not here yet', 'Out this week']);
    await expect(page.getByRole('switch', { name: 'Show “Recently added in Documentaires” on Home' })).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('button', { name: 'Move “Continue watching” up' }).click();
    await expect(page.getByRole('button', { name: 'Move “Continue watching” up' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Back to the original Home' })).toBeEnabled();
    await shot(page, 'home-layout-en-editor-desktop');
    await phoneShot(page, 'home-layout-en-editor-phone');
  });
});

// ---- on the home itself (the pencil, 26/10/2026)

for (const theme of ['dark', 'light'] as const) {
  test(`the pencil (${theme}): the home in edit mode, a section dragged, one hidden, one added; saved on the account; a phone too`, async ({ page, mock }) => {
    const prefs = displayPreferencesMock({ theme: { preset: theme } });
    await mock({ displayPreferences: prefs });
    await seedSession(page);
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Bibliothèques' })).toBeVisible();
    await page.getByRole('button', { name: 'Modifier l’accueil' }).click();
    await expect(page).toHaveURL(/\/\?edit=1$/);
    const list = 'Sections de l’accueil';
    await expect.poll(() => entries(page, list)).toEqual([
      'Reprendre', 'À suivre', 'Ajouts récents dans Films', 'Ajouts récents dans Séries', 'Ajouts récents dans Documentaires', 'Bibliothèques', 'Tes amis regardent',
    ]);
    await page.waitForTimeout(300);
    await shot(page, `home-edit-${theme}-desktop`);

    // Dragged by its handle two places down.
    const handle = page.getByTestId('home-drag-resume');
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + i * 14);
    await page.mouse.up();
    await expect.poll(() => entries(page, list)).toEqual([
      'À suivre', 'Ajouts récents dans Films', 'Reprendre', 'Ajouts récents dans Séries', 'Ajouts récents dans Documentaires', 'Bibliothèques', 'Tes amis regardent',
    ]);
    await expect.poll(() => posts(prefs).length).toBeGreaterThan(0);
    // Hidden by its eye; added again from « Ajouter une section », at the end.
    await page.getByRole('button', { name: 'Masquer « Bibliothèques »' }).click();
    await expect.poll(() => entries(page, list)).not.toContain('Bibliothèques');
    await page.getByRole('button', { name: 'Ajouter une section' }).click();
    const add = page.getByRole('menu', { name: 'Ajouter une section' });
    await expect(add.getByRole('menuitem', { name: 'Bibliothèques' })).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, `home-edit-${theme}-add-desktop`);
    await add.getByRole('menuitem', { name: 'J’aime' }).click();
    await expect.poll(async () => (await entries(page, list)).at(-1)).toBe('J’aime');
    await page.setViewportSize(PHONE);
    // No pencil in the header while editing.
    await expect(page.getByRole('banner').getByRole('button', { name: 'Modifier l’accueil' })).toHaveCount(0);
    await page.waitForTimeout(350);
    await shot(page, `home-edit-${theme}-phone`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);

    // Done: the home in the new order.
    await page.getByRole('button', { name: 'Terminé' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.setViewportSize(DESKTOP);
    await expect.poll(() => homeRows(page)).toEqual(['À suivre', 'Ajouts récents dans Films', 'Reprendre', 'Ajouts récents dans Séries', 'Tes amis regardent', 'J’aime']);
    // On a phone, the pencil is in the header.
    await page.setViewportSize(PHONE);
    await expect(page.getByRole('banner').getByRole('button', { name: 'Modifier l’accueil' })).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, `home-edit-${theme}-header-phone`);
    // The ≡ panel, from the left.
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.getByRole('menu', { name: 'Menu' })).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, `nav-drawer-${theme}-phone`);
  });
}
