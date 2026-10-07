// The JellyCrowd catalogue and requests, against the mocked plugin (e2e/jellycrowd-mocks.ts,
// bodies shaped as its C# models: e2e/jellycrowd-fixtures.ts), under the site's CSP:
// browsing, a title's page, the request dialog (a film, seasons, every kind of answer),
// the requests in « Mes médias » (« Mes demandes » joined it on 22/10/2026), the catalogue in Recherche, a catalogue
// hidden or out of order.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { ACCESS_TOKEN } from './fixtures';
import { catalogueCalls, shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import { accepted, jellycrowdMock, refused } from './jellycrowd-mocks';
import { displayPreferencesMock } from './display-preferences-mocks';
import { parseAuthorization, seedSession, type Recorded } from './mocks';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const jcCalls = (rec: Recorded, path: string) => rec.crowd.filter((c) => c.url.pathname === `/JellyCrowd${path}`);
const dialog = (page: Page, title: string) => page.getByRole('dialog', { name: `Demander « ${title} »` });

test('catalogue: rows, card states, a genre page by page', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Découvrir' }).click();
  await expect(page).toHaveURL(/\/discover$/);

  await expect(page.getByRole('heading', { name: 'Découvrir' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tendances de la semaine' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Les plus demandés' })).toBeVisible();
  // No seed, no recommendation: the row is left out.
  await expect(page.getByRole('heading', { name: 'Pour toi' })).toHaveCount(0);

  // Each card: in the library, requested by Alice (and how far), or requestable.
  const trending = page.getByRole('region', { name: 'Tendances de la semaine' });
  await expect(trending.getByRole('link', { name: 'Dune : Deuxième partie, 2024 · Film, Disponible' })).toBeVisible();
  await expect(trending.getByRole('link', { name: 'Anatomie d’une chute, 2023 · Film, Demandé · en attente' })).toBeVisible();
  await expect(trending.getByRole('link', { name: 'Le Comte de Monte-Cristo, 2024 · Film, À demander' })).toBeVisible();
  await expect(trending.getByRole('link', { name: 'The Bear, 2022 · Série, Disponible' })).toBeVisible();

  // The catalogue is asked in the reader's language and region, with the session's token.
  const call = jcCalls(rec, '/Catalog/Trending')[0]!;
  expect(call.url.searchParams.get('language')).toBe('fr-FR');
  expect(call.url.searchParams.get('region')).toBe('FR');
  expect(parseAuthorization(call.authorization).Token).toBe(ACCESS_TOKEN);

  await shot(page, 'catalog');
  await page.setViewportSize(PHONE);
  await page.getByRole('heading', { name: 'Tendances de la semaine' }).scrollIntoViewIfNeeded();
  await shot(page, 'catalog-phone');
  await page.setViewportSize(DESKTOP);

  // The whole catalogue is in Recherche now: films first, all genres, 20 a page as the end comes near; a short page is the last.
  await page.getByRole('link', { name: 'Parcourir tout le catalogue' }).first().click();
  await expect(page).toHaveURL(/\/search\?mode=catalog$/);
  const grid = page.getByRole('list', { name: 'Tout le catalogue', exact: true });
  await expect(grid.getByRole('listitem').first()).toBeVisible();
  // Scrolled to the end, page after page, until the short one.
  await expect(async () => {
    await grid.getByRole('listitem').last().scrollIntoViewIfNeeded();
    await expect(grid.getByRole('listitem')).toHaveCount(45, { timeout: 1000 });
  }).toPass();
  await expect(page.getByRole('button', { name: 'Afficher la suite' })).toHaveCount(0);
  // The grid's pages (Découvrir's own rows ask Discover too: by platform, by rating, by genre).
  const grid1 = (c: { url: URL }) => c.url.searchParams.get('sortBy') === 'popularity' && !c.url.searchParams.has('watchProviders') && !c.url.searchParams.has('genres');
  expect(jcCalls(rec, '/Catalog/Discover').filter(grid1).map((c) => c.url.searchParams.get('page'))).toEqual(['1', '2', '3']);

  await page.getByRole('group', { name: 'Genres', exact: true }).getByRole('checkbox', { name: 'Drame' }).click();
  await expect(page).toHaveURL(/genre=18/);
  const filtered = page.getByRole('list', { name: 'Catalogue filtré' });
  await expect(filtered.getByRole('link', { name: /^Drame n°1,/ })).toBeVisible();
  expect(jcCalls(rec, '/Catalog/Discover').at(-1)!.url.searchParams.get('genres')).toBe('18');

  // Another type: its own genres (the chosen ones go, as in catalog.js).
  await page.getByRole('radio', { name: 'Séries' }).click();
  await expect(page).toHaveURL(/type=tv/);
  await expect(page).not.toHaveURL(/genre=/);
  await expect(page.getByRole('checkbox', { name: 'Animation' })).toBeVisible();
  await expect(grid.getByRole('link', { name: /^Série n°1, .* · Série, À demander, note TMDB/ })).toBeVisible();

  // The catalogue's own search, kept in the address.
  await page.getByLabel('Rechercher un film ou une série à demander').fill('monte');
  await expect(page).toHaveURL(/q=monte/);
  await expect(page.getByRole('heading', { name: 'Résultats pour « monte »' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Le Comte de Monte-Cristo/ })).toBeVisible();
});

test('catalogue: a title in the library, "Regarder" opens its page', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/discover/movie/693134');
  await expect(page.getByRole('heading', { name: 'Dune : Deuxième partie' })).toBeVisible();
  await expect(page.getByText('Aventure · Drame')).toBeVisible();
  // The runtime, in the header's line (and again in « Informations »).
  await expect(page.getByText('2 h 58 min').first()).toBeVisible();
  // In the library: no request.
  await expect(page.getByRole('button', { name: /Demander$/ })).toHaveCount(0);
  await shot(page, 'title-available');
  await page.setViewportSize(PHONE);
  await shot(page, 'title-available-phone');
  await page.setViewportSize(DESKTOP);

  await page.getByRole('link', { name: 'Regarder' }).click();
  await expect(page).toHaveURL(/\/item\/movie-dune$/);
  await expect(page.getByRole('button', { name: 'Reprendre à 1:02:13' })).toBeVisible();

  // A series in the library: "Regarder", and its other seasons stay requestable.
  await page.goto('/discover/tv/136315');
  await expect(page.getByRole('heading', { name: 'The Bear' })).toBeVisible();
  await expect(page.getByText('3 saisons')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Regarder' })).toHaveAttribute('href', '/item/series-bear');
  await page.getByRole('button', { name: 'Demander des saisons' }).click();
  const d = dialog(page, 'The Bear');
  await expect(d).toBeVisible();
  await expect(d.getByRole('button', { name: 'Demander la série entière' })).toHaveCount(0);
  // Season 3, unnamed by the source, is already asked for (not denied).
  await expect(d.getByText('Saison 3', { exact: true })).toBeVisible();
  await expect(d.getByRole('status', { name: 'Demander la saison 3 : Déjà demandé' })).toBeVisible();
  await expect(d.getByRole('button', { name: 'Demander la saison 1' })).toBeEnabled();
});

test('request a film: the dialog, the quota, the answer', async ({ page, mock }) => {
  const jc = jellycrowdMock({ respond: (body) => ({ status: 200, body: accepted(body, 'Approved') }) });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover');
  await page.getByRole('region', { name: 'Tendances de la semaine' }).getByRole('link', { name: /^Le Comte de Monte-Cristo/ }).click();
  await expect(page).toHaveURL(/\/discover\/movie\/1084736$/);
  await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();
  await expect(page.getByText('Victime d’un complot')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Informations' }).getByRole('listitem', { name: 'Réalisation : Matthieu Delaporte' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dans le même genre' })).toBeVisible();
  await shot(page, 'title-requestable');
  await page.setViewportSize(PHONE);
  await shot(page, 'title-requestable-phone');
  await page.setViewportSize(DESKTOP);

  await page.getByRole('button', { name: /Demander$/ }).click();
  const d = dialog(page, 'Le Comte de Monte-Cristo');
  await expect(d.getByText('120,5 Gio sur 500 Gio')).toBeVisible();
  await expect(d.getByText(/une demande compte dans ton quota pour une estimation haute de sa taille/)).toBeVisible();
  await d.getByRole('button', { name: 'Demander ce film' }).click();
  await expect(d.getByText('C’est demandé et approuvé : le téléchargement va commencer.', { exact: false })).toBeVisible();
  await expect(d.getByText('Demandé', { exact: true })).toBeVisible();
  expect(jc.created).toEqual([{
    TmdbId: 1084736, MediaType: 'movie', Title: 'Le Comte de Monte-Cristo', PosterPath: '/poster-1084736.jpg',
    ReleaseDate: '2024-06-28', DesiredAt: null, Season: null, Episode: null,
  }]);

  // Closed: the page knows it is requested now.
  await d.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(d).toHaveCount(0);
  await expect(page.getByText('Approuvée', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Demander$/ })).toHaveCount(0);
});

test('request seasons: a whole season, a season still airing episode by episode', async ({ page, mock }) => {
  const jc = jellycrowdMock();
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/tv/126308');
  await expect(page.getByRole('heading', { name: 'Shōgun' })).toBeVisible();
  await page.getByRole('button', { name: /Demander$/ }).click();
  const d = dialog(page, 'Shōgun');
  await expect(d.getByRole('button', { name: 'Demander la série entière' })).toBeVisible();
  await expect(d.getByText('Saison 1', { exact: true })).toBeVisible();
  await expect(d.getByText('Saison 2', { exact: true })).toBeVisible();
  // The specials are not offered.
  await expect(d.getByText('Épisodes spéciaux')).toHaveCount(0);
  await expect(d.getByText('120,5 Gio sur 500 Gio')).toBeVisible();
  await d.getByRole('button', { name: 'Épisodes · Saison 2' }).click();
  await expect(d.getByText('É3 · Épisode 3')).toBeVisible();
  await shot(page, 'request-dialog');
  await page.setViewportSize(PHONE);
  await shot(page, 'request-dialog-phone');
  await page.setViewportSize(DESKTOP);

  // Season 1, all aired: one request for the season.
  await d.getByRole('button', { name: 'Demander la saison 1' }).click();
  await expect(d.getByRole('status', { name: 'Demander la saison 1 : Demandé' })).toBeVisible();
  // The answer names the season (15/11/2026: season 2 asked for by the button under season 1's episodes).
  await expect(d.getByText(/^Saison 1 : C’est demandé : la demande attend l’accord d’un administrateur/)).toBeVisible();
  expect(jc.created).toEqual([expect.objectContaining({ TmdbId: 126308, MediaType: 'tv', Title: 'Shōgun', Season: 1, Episode: null })]);

  // Season 2, still airing: one request per episode, each on its air date.
  await d.getByRole('button', { name: 'Demander la saison 2' }).click();
  await expect(d.getByText(/Saison 2 : 3 épisodes demandés/)).toBeVisible();
  const episodes = jc.created.slice(1);
  expect(episodes.map((b) => [b.Season, b.Episode])).toEqual([[2, 1], [2, 2], [2, 3]]);
  const airDates = fx.episodes(126308, 2).map((e) => e.AirDate);
  expect(episodes.map((b) => b.ReleaseDate)).toEqual(airDates);
  await expect(d.getByRole('status', { name: /É3 · Épisode 3 : Demandé$/ })).toBeVisible();
});

test('request refusals: larger than the whole quota (422), already there (409), too many (429)', async ({ page, mock }) => {
  const jc = jellycrowdMock({
    respond: (body) => {
      if (body.TmdbId === fx.simpsons.TmdbId && body.Season == null) return refused(422, 'This request is larger than your whole disk quota.');
      if (body.TmdbId === fx.gladiator2.TmdbId) return refused(409, 'You already have this title, or it is already on its way.');
      if (body.TmdbId === fx.simpsons.TmdbId && body.Season === 1) return refused(429);
      return refused(403, 'Requests are disabled for your account.');
    },
  });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/tv/456');
  await page.getByRole('button', { name: /Demander$/ }).click();
  const d = dialog(page, 'Les Simpson');
  await d.getByRole('button', { name: 'Demander la série entière' }).click();
  await expect(d.getByRole('alert')).toContainText('Cette demande dépasse à elle seule tout ton quota de stockage : elle ne pourrait jamais être téléchargée.');
  // A refusal leaves the button: the member can ask for less.
  await expect(d.getByRole('button', { name: 'Demander la série entière' })).toBeEnabled();
  await shot(page, 'request-422');

  await d.getByRole('button', { name: 'Demander la saison 1' }).click();
  await expect(d.getByRole('alert')).toContainText('Trop de demandes en peu de temps : patiente une minute, puis réessaie.');
  await d.getByRole('button', { name: 'Demander la saison 3' }).click();
  await expect(d.getByRole('alert')).toContainText('Les demandes sont désactivées pour ton compte.');

  await page.goto('/discover/movie/558449');
  await page.getByRole('button', { name: /Demander$/ }).click();
  const g = dialog(page, 'Gladiator II');
  await g.getByRole('button', { name: 'Demander ce film' }).click();
  await expect(g.getByText('Tu as déjà ce titre, ou il est déjà en route.')).toBeVisible();
  await expect(g.getByText('Déjà demandé', { exact: true })).toBeVisible();
  // Its saga, under the page.
  await g.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(page.getByRole('region', { name: 'La saga' }).getByRole('link', { name: /^Gladiator, 2000/ })).toBeVisible();
});

test('held for quota: requested, on hold until space frees up; a full quota disables "Demander"', async ({ page, mock }) => {
  const jc = jellycrowdMock({ respond: (body) => ({ status: 200, body: accepted(body, 'Pending', true) }) });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  await page.getByRole('button', { name: /Demander$/ }).click();
  const d = dialog(page, 'Le Comte de Monte-Cristo');
  await d.getByRole('button', { name: 'Demander ce film' }).click();
  await expect(d.getByText(/tu as atteint ton quota de stockage : la demande est mise en attente et repartira toute seule dès que de la place se libère/)).toBeVisible();
  await expect(d.getByText('En attente (quota)', { exact: true })).toBeVisible();
  await shot(page, 'request-held');
  await d.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(page.getByText('En attente (quota)', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Voir dans Mes médias' }).click();
  await expect(page).toHaveURL(/\/my-media$/);
  const row = page.getByRole('list', { name: 'Tes demandes pas encore arrivées' }).getByRole('listitem', { name: 'Le Comte de Monte-Cristo (2024)' });
  await expect(row.getByText('En attente (quota)', { exact: true })).toBeVisible();
  await expect(row.getByText(/la demande repart toute seule dès que tu libères de l’espace/)).toBeVisible();

  // Full: used reaches the quota. "Demander" is offered disabled, with the reason.
  jc.quota = fx.quota({ UsedBytes: 500 * 1024 ** 3 });
  await page.goto('/discover/tv/126308');
  await expect(page.getByRole('heading', { name: 'Shōgun' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Demander$/ })).toBeDisabled();
  await expect(page.getByText('Ton quota de stockage est plein : libère de l’espace avant de demander autre chose.')).toBeVisible();
});

test('« Mes médias », « En cours »: every status on its way, a season as one card, live downloads, sorted; the denied folded', async ({ page, mock }) => {
  const { mine, statuses } = fx.everyStatus();
  const jc = jellycrowdMock({ mine, statuses });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/');
  // « Mes demandes » joined « Mes médias » (22/10/2026).
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  await expect(nav.getByRole('link', { name: 'Mes demandes' })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Mes médias' }).click();
  await expect(page).toHaveURL(/\/my-media$/);
  await expect(page.getByRole('heading', { name: 'Mes médias' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pas encore arrivées' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dans ta bibliothèque' })).toBeVisible();
  // (The sidebar shows the same figures at its bottom.)
  await expect(page.getByRole('main').getByText('120,5 Gio', { exact: true })).toBeVisible();

  const list = page.getByRole('list', { name: 'Tes demandes pas encore arrivées' });
  const names = () => list.getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  // Pending, approved, downloading, scheduled; the server's order within each. Available or being deleted: the library's.
  await expect.poll(names).toEqual([
    'Joker (2019)', 'The Batman (2022)',
    'Matrix (1999)', 'Toy Story (1995)', 'Shang-Chi (2021)',
    'Interstellar (2014)', expect.stringMatching(/^Arcane \(\d{4}\) · Saison 2$/),
    'Zootopie 2 (' + new Date(Date.now() + 40 * 86_400_000).getUTCFullYear() + ')',
  ]);
  const row = (name: string | RegExp) => list.getByRole('listitem', { name });
  await expect(row('Joker (2019)').getByText('En attente (quota)')).toBeVisible();
  await expect(row('The Batman (2022)').getByText('En attente', { exact: true })).toBeVisible();
  // An error sending it for 2 hours: "Bloqué"; for one minute: not yet.
  await expect(row('Matrix (1999)').getByText('Bloqué', { exact: true })).toBeVisible();
  await expect(row('Matrix (1999)').getByText('Introuvable pour l’instant', { exact: true })).toBeVisible();
  await expect(row('Toy Story (1995)').getByText('Bloqué', { exact: true })).toHaveCount(0);
  await expect(row('Shang-Chi (2021)').getByText('Approuvée')).toBeVisible();
  await expect(row('Interstellar (2014)').getByText('Téléchargement 42 % · 4,2 Go · reste 00:12:00')).toBeVisible();
  const arcane = row(/^Arcane/);
  await expect(arcane.getByText('2/4 épisodes disponibles')).toBeVisible();
  await expect(arcane.getByText('2/4', { exact: true })).toBeVisible();
  await expect(arcane.getByText(/^Prochain épisode le /)).toBeVisible();
  await expect(arcane.getByText('Import en cours 100 %', { exact: false })).toBeVisible();
  // Partly there: « Regarder » at hand.
  await expect(arcane.getByRole('link', { name: /^Regarder · Arcane/ })).toBeVisible();
  await expect(row(/^Zootopie 2/).getByText(/^Planifié pour le /)).toBeVisible();
  await expect(row(/^Zootopie 2/).getByText(/^Pas encore sorti · /)).toBeVisible();
  // The denied, folded beneath.
  const fold = page.getByRole('button', { name: '1 demande refusée' });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('list', { name: 'Tes demandes refusées' })).toHaveCount(0);
  await fold.click();
  const refused = page.getByRole('list', { name: 'Tes demandes refusées' }).getByRole('listitem', { name: 'La Guerre des étoiles (1977)' });
  await expect(refused.getByText('Refusée')).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'requests');
  await page.setViewportSize(PHONE);
  await shot(page, 'requests-phone');
  await page.setViewportSize(DESKTOP);

  // The downloads move on by themselves.
  jc.statuses = statuses.map((s) => (s.State === 'downloading' ? { ...s, Percent: 80, TimeLeft: '00:03:00' } : s));
  await expect(row('Interstellar (2014)').getByText('Téléchargement 80 % · 4,2 Go · reste 00:03:00')).toBeVisible({ timeout: 8000 });

  // A card's actions in its corner (a « … » until 01/11/2026); its page by its poster and its title.
  const cancel = row('Shang-Chi (2021)').getByRole('button', { name: 'Annuler la demande · Shang-Chi (2021)' });
  await cancel.hover();
  await expect(row('Shang-Chi (2021)').getByRole('tooltip')).toHaveText('Annuler la demande');
  await shot(page, 'requests-actions');
  await page.mouse.move(0, 0);
});

test(`Recherche: the catalogue under the server results, titles not on ${brand.name} yet`, async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/search?mode=library&q=dune');
  const films = page.getByRole('region', { name: 'Films' });
  await expect(films.getByRole('link', { name: /^Dune : Deuxième partie/ })).toBeVisible();
  const section = page.getByRole('region', { name: `Pas encore sur ${brand.name} - à demander` });
  await expect(section.getByRole('link', { name: 'Dune, 1984 · Film, À demander' })).toBeVisible();
  // Already in the library: above, not here.
  await expect(section.getByRole('link', { name: /^Dune : Deuxième partie/ })).toHaveCount(0);
  const [server, catalog] = await Promise.all([films.boundingBox(), section.boundingBox()]);
  expect(server!.y).toBeLessThan(catalog!.y);
  await shot(page, 'search-section');
  await page.setViewportSize(PHONE);
  await section.scrollIntoViewIfNeeded();
  await shot(page, 'search-section-phone');
  await page.setViewportSize(DESKTOP);

  await section.getByRole('link', { name: /^Dune, 1984/ }).click();
  await expect(page).toHaveURL(/\/discover\/movie\/841$/);
});

test('catalogue hidden from the member: no entry point anywhere', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ Hidden: true }), visibility: fx.visibilitySettings({ Visible: false }) }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect.poll(() => jcCalls(rec, '/Settings/Visibility').length).toBeGreaterThan(0);
  await expect(page.getByRole('link', { name: 'Découvrir' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Mes médias' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ton compte (Alice)' }).click();
  await expect(page.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  // "Réglages" has no "Notifications" row: they are the catalogue's (ui/prefs/SettingsScreen.tsx).
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Notifications' })).toHaveCount(0);

  await page.goto('/search?mode=library&q=dune');
  await expect(page.getByRole('region', { name: 'Films' })).toBeVisible();
  await expect(page.getByRole('region', { name: `Pas encore sur ${brand.name} - à demander` })).toHaveCount(0);
  await page.goto('/discover');
  await expect(page.getByText('Le catalogue des demandes n’est pas ouvert à ton compte.')).toBeVisible();
  expect(catalogueCalls(rec, /^\/JellyCrowd\/(Catalog|Requests|Quota)/)).toEqual([]);
});

test('child account: the catalogue without search, what the server gives', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ visibility: fx.visibilitySettings({ IsChild: true }) }) });
  await seedSession(page);
  // No JellyCrowd row for a child (decided on 01/10/2026): Découvrir leads to Recherche's catalogue.
  await page.goto('/discover');
  await expect(page).toHaveURL(/\/search\?mode=catalog$/);
  await expect(page.getByRole('list', { name: 'Tout le catalogue', exact: true }).getByRole('listitem').first()).toBeVisible();
  expect(jcCalls(rec, '/Catalog/Trending')).toEqual([]);
  // An old Découvrir search goes to Recherche's catalogue mode, where a child's words search ViewLok.
  await page.goto('/discover?q=dune');
  await expect(page).toHaveURL(/\/search\?mode=catalog&q=dune$/);
  await expect(page.getByLabel('Rechercher un film ou une série à demander')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Films' })).toBeVisible();
  await page.goto('/search?q=dune');
  await expect(page.getByRole('region', { name: 'Films' })).toBeVisible();
  // The server answers nothing to a child's search: no section (one search per visit).
  await expect.poll(() => jcCalls(rec, '/Catalog/Search').length).toBe(2);
  await expect(page.getByRole('region', { name: `Pas encore sur ${brand.name} - à demander` })).toHaveCount(0);
});

test('JellyCrowd out of order: the app works, the catalogue says so', async ({ page, mock }) => {
  const jc = jellycrowdMock({ down: 'absent' });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await page.getByRole('link', { name: 'Découvrir' }).click();
  await expect(page.getByText(`Le catalogue des demandes ne répond pas pour le moment. Le reste de ${brand.name} fonctionne`)).toBeVisible();
  await shot(page, 'catalog-unavailable');

  await page.getByRole('link', { name: 'Recherche' }).click();
  await page.getByLabel('Rechercher un film, une série, un épisode').fill('dune');
  await expect(page.getByRole('region', { name: 'Films' }).getByRole('link', { name: /^Dune : Deuxième partie/ })).toBeVisible();
  await expect(page.getByText('Le catalogue des demandes ne répond pas : impossible d’y chercher pour l’instant.')).toBeVisible();

  // Back, but TMDB is down: the catalogue says why, and comes back on "Réessayer".
  jc.down = 'tmdb';
  await page.goto('/discover');
  await expect(page.getByText(/la base de films \(TMDB\) ne répond pas/).first()).toBeVisible();
  jc.down = undefined;
  await page.getByRole('button', { name: 'Réessayer' }).first().click();
  await expect(page.getByRole('heading', { name: 'Tendances de la semaine' })).toBeVisible();
});

// A documentary (15/11/2026, « La vente secrète des juifs de Roumanie »: asked with « Demander ce film », as if it went to
// Films): its page says « Documentaire », its dialog « Demander ce documentaire » and the library it arrives in.
const DOC_ID = 1815462;
const documentary = () => ({ ...fx.details('movie', 1084736)!, TmdbId: DOC_ID, Title: 'La vente secrète des juifs de Roumanie', OriginalTitle: undefined,
  Genres: ['Documentaire', 'Histoire'], CollectionId: undefined, Shelf: 'documentary' as const });
const withDocumentary = (extra: Parameters<typeof jellycrowdMock>[0] = {}) => jellycrowdMock({
  details: (mediaType, tmdbId) => (mediaType === 'movie' && tmdbId === DOC_ID ? documentary() : fx.details(mediaType, tmdbId)), ...extra,
});

test('a documentary: « Documentaire » on its page, « Demander ce documentaire » and « Il arrivera dans Documentaires »', async ({ page, mock }) => {
  const jc = withDocumentary({ respond: (body) => ({ status: 200, body: accepted(body, 'Approved') }) });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto(`/discover/movie/${DOC_ID}`);
  await expect(page.getByRole('heading', { name: 'La vente secrète des juifs de Roumanie' })).toBeVisible();
  await expect(page.getByText('Documentaire', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: /Demander$/ }).click();
  const d = dialog(page, 'La vente secrète des juifs de Roumanie');
  await expect(d.getByText('Il arrivera dans Documentaires.')).toBeVisible();
  await shot(page, 'request-documentary-dark');
  await d.getByRole('button', { name: 'Demander ce documentaire' }).click();
  await expect(d.getByText('C’est demandé et approuvé : le téléchargement va commencer.', { exact: false })).toBeVisible();
  expect(jc.created).toEqual([expect.objectContaining({ TmdbId: DOC_ID, MediaType: 'movie', Season: null })]);
});

for (const [look, size, theme] of [['light-phone', PHONE, 'light'], ['light', DESKTOP, 'light'], ['dark-phone', PHONE, 'dark']] as const) {
  test(`a documentary's page and dialog, ${look}`, async ({ page, mock }) => {
    await page.setViewportSize(size);
    await mock({ jellycrowd: withDocumentary(), ...(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {}) });
    await seedSession(page);
    await page.goto(`/discover/movie/${DOC_ID}`);
    await expect(page.getByRole('heading', { name: 'La vente secrète des juifs de Roumanie' })).toBeVisible();
    await shot(page, `title-documentary-${look}`);
    await page.getByRole('button', { name: /Demander$/ }).click();
    await expect(dialog(page, 'La vente secrète des juifs de Roumanie').getByText('Il arrivera dans Documentaires.')).toBeVisible();
    await shot(page, `request-documentary-${look}`);
  });
}
