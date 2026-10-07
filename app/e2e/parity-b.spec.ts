// What ViewLok 0.5.0 lacked against JellyCrowd 1.5.0.0 in "Mes demandes" (« En cours » of « Mes médias » since 22/10/2026), the quota, the
// navigation and the admin lists (docs/inventaire-jellycrowd/, row ids in each
// title), against the mocked plugin: bodies shaped like its C# DTOs (Models/QuotaInfo.cs,
// RequestRecord.cs, BrandingDto.cs, DrawerLink.cs, MediaOwnershipDto.cs,
// ModeratedReviewDto.cs, PollViewDto.cs, VisibilitySettingDto.cs; e2e/jellycrowd-fixtures.ts,
// e2e/jellycrowd-parity-fixtures.ts, e2e/jellycrowdAdmin.ts). The behaviour mirrored is
// JellyCrowd's own pages' (Web/requests.js, header.js, catalog.js, admin.js). (Its guide gave way to ViewLok's own,
// 21/10/2026: e2e/guide.spec.ts.)
// Screenshots: e2e/screenshots/parity-b-{fr,en}-*.png, on a computer and on a phone.

import { expect, type Locator, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { catalogueCalls, shot, test } from './harness';
import { brickMenu } from './installed';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import { accepted, jellycrowdMock } from './jellycrowd-mocks';
import * as px from './jellycrowd-parity-fixtures';
import { seedSession, type Recorded } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const GiB = 1024 ** 3;
const DAY = 86_400_000;

const nav = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
const linkNames = (scope: Locator) => scope.getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent));
const quotaCalls = (rec: Recorded) => rec.crowd.filter((c) => c.url.pathname === '/JellyCrowd/Quota/Me').length;
const MEMBER_LINKS = ['Accueil', 'Recherche', 'Découvrir', ...brickMenu, 'Films', 'Séries', 'Documentaires', 'Mes médias', 'À voir', 'Calendrier', 'Mon activité', 'Réglages'];

/** A menu's entries by name, once it is open. */
async function menuNames(menu: Locator) {
  await expect(menu.locator('[role^=menuitem]').first()).toBeVisible();
  return menu.locator('[role^=menuitem]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
}

/** "14 mars 2026" as the page writes it (Paris time; a TMDB day is that day). */
const longDate = (d: Date, timeZone: string, locale = 'fr-FR') => d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone });

/** The same screen on a computer and on a phone (the layout switches in place). */
async function shots(page: Page, name: string) {
  await page.mouse.move(DESKTOP.width - 2, 2);
  await page.waitForTimeout(350);
  await shot(page, `${name}-desktop`);
  await page.setViewportSize(PHONE);
  await page.mouse.move(PHONE.width - 2, 2);
  await page.waitForTimeout(350);
  await shot(page, `${name}-phone`);
  await page.setViewportSize(DESKTOP);
  await page.waitForTimeout(100);
}

// ---- the requests, « En cours » of « Mes médias » since 22/10/2026 (Web/requests.js: renderRow, renderQuota)

test('« En cours »: the server\'s reason under « Bloqué », a scheduled request\'s release and next attempt, the quota on the same page [A-106, A-107, A-102]', async ({ page, mock }) => {
  const { mine, statuses } = fx.everyStatus();
  await mock({ jellycrowd: jellycrowdMock({ mine, statuses }) });
  await seedSession(page);
  await page.goto('/my-media');
  const list = page.getByRole('list', { name: 'Tes demandes pas encore arrivées' });
  const row = (name: string | RegExp) => list.getByRole('listitem', { name });

  // Blocked for two hours: the reason DispatchError gives; a fresh error (one minute) is not "Bloqué" yet, nor its reason.
  const matrix = row('Matrix (1999)');
  await expect(matrix.getByText('Bloqué', { exact: true })).toBeVisible();
  await expect(matrix.getByText('Raison donnée par le serveur : Radarr: movie not found', { exact: true })).toBeVisible();
  await expect(row('Toy Story (1995)').getByText(/^Raison donnée/)).toHaveCount(0);

  // Scheduled 40 days ahead: the pill, then "Sortie : … · Prochaine tentative : …".
  const zootopia = mine.find((r) => r.TmdbId === 13)!;
  const release = longDate(new Date(`${zootopia.ReleaseDate}T00:00:00Z`), 'UTC');
  const next = longDate(new Date(zootopia.DesiredAt!), 'Europe/Paris');
  const zoo = row(/^Zootopie 2/);
  await expect(zoo.getByText(/^Planifié pour le /)).toBeVisible();
  await expect(zoo.getByText(`Sortie : ${release} · Prochaine tentative : ${next}`, { exact: true })).toBeVisible();
  // Not on any other row (a season's row says its next episode instead).
  await expect(list.getByText(/^Sortie : /)).toHaveCount(1);
  await expect(row(/^Arcane/).getByText(/^Prochain épisode le /)).toBeVisible();
  await shots(page, 'parity-b-fr-requests');
  await zoo.scrollIntoViewIfNeeded();
  await shots(page, 'parity-b-fr-requests-scheduled');

  // The quota is on the page, above (where « Mes demandes » led to it).
  const card = page.getByRole('region', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %)' });
  await expect(card.getByRole('meter')).toHaveAttribute('aria-valuenow', '24');
  await expect(page.getByRole('list', { name: 'Tes médias' })).toBeVisible();
});

// ---- the shared quota after a request, after a cancellation (Web/catalog.js submitRequest; Web/requests.js refreshQuota)

test('a request asks the navigation\'s quota again: an admin sees what it now reserves [A-88]', async ({ page, mock }) => {
  const jc = jellycrowdMock({
    respond: (body) => {
      // The server pre-charges the quota (QuotaService: the reservation of a request in flight).
      jc.quota = fx.quota({ ReservedBytes: 30 * GiB });
      return { status: 200, body: accepted(body, 'Approved') };
    },
  });
  const rec = await mock({ admin: true, jellycrowd: jc });
  await seedSession(page, { isAdmin: true });
  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %), voir tes médias' })).toBeVisible();
  await page.getByRole('button', { name: /Demander$/ }).click();
  const dialog = page.getByRole('dialog', { name: /Le Comte de Monte-Cristo/ });
  await expect(dialog.getByText('120,5 Gio sur 500 Gio')).toBeVisible();
  const before = quotaCalls(rec);
  await dialog.getByRole('button', { name: 'Demander ce film' }).click();
  await expect(dialog.getByText('C’est demandé et approuvé', { exact: false })).toBeVisible();
  // The sidebar's block, without a reload: the reservation, an upper bound.
  await expect(page.getByRole('link', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %), jusqu’à 30 Gio réservés par les demandes en cours (estimation haute), voir tes médias' }))
    .toBeVisible({ timeout: 4000 });
  expect(quotaCalls(rec)).toBeGreaterThan(before);
});

test('a cancellation asks the navigation\'s quota again: the reservation goes [A-117]', async ({ page, mock }) => {
  const jc = jellycrowdMock({ quota: fx.quota({ ReservedBytes: 30 * GiB }) });
  // RequestsController.Cancel: the request goes, and with it what it reserved.
  jc.member.answer = (path) => {
    if (path.endsWith('/Cancel')) jc.quota = fx.quota();
    return undefined;
  };
  const rec = await mock({ admin: true, jellycrowd: jc });
  await seedSession(page, { isAdmin: true });
  await page.goto('/my-media');
  // The sidebar's block and the page's card.
  const reserved = page.getByRole('link', { name: /jusqu’à 30 Gio réservés/ });
  const card = page.getByRole('main').getByText('Réservé : jusqu’à 30 Gio', { exact: true });
  await expect(reserved).toHaveCount(1);
  await expect(card).toBeVisible();
  const list = page.getByRole('list', { name: 'Tes demandes pas encore arrivées' });
  await list.getByRole('button', { name: 'Annuler la demande · Anatomie d’une chute (2023)' }).click();
  const before = quotaCalls(rec);
  await page.getByRole('dialog', { name: 'Annuler la demande' }).getByRole('button', { name: 'Annuler la demande' }).click();
  await expect(page.getByText('Demande annulée.')).toBeVisible();
  // Both without the reservation, at once (the page polls every 5 s, the sidebar never on its own).
  await expect(reserved).toHaveCount(0, { timeout: 4000 });
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %), voir tes médias' })).toHaveCount(1);
  expect(quotaCalls(rec)).toBeGreaterThan(before);
});

// ---- the reserved footprint on an admin's own gauge (Api/QuotaController.cs Me; Web/header.js refreshQuota)

test('an administrator\'s own gauge shows what requests in flight reserve, as an upper bound; a member never does [A-101, C22]', async ({ page, mock }) => {
  await mock({ admin: true, jellycrowd: jellycrowdMock({ quota: fx.quota({ ReservedBytes: 30 * GiB }) }) });
  await seedSession(page, { isAdmin: true });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  const block = page.getByRole('link', { name: /^Stockage : 120,5 Gio sur 500 Gio \(24 %\), jusqu’à 30 Gio réservés/ });
  await expect(block.getByText('+ jusqu’à 30 Gio réservés', { exact: true })).toBeVisible();
  await expect(block.getByRole('meter')).toHaveAccessibleName('Stockage utilisé : 24 %, et jusqu’à 30 Gio réservés par les demandes en cours');
  // 30 of 500 Gio: 6 % after the used part.
  expect(await block.getByTestId('quota-reserved').evaluate((e) => (e as HTMLElement).style.width)).toBe('6%');

  // "Mes médias": the same, and what it stands for.
  await page.goto('/my-media');
  const card = page.getByRole('region', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %)' });
  await expect(card.getByText('Réservé : jusqu’à 30 Gio', { exact: true })).toBeVisible();
  await expect(card.getByTestId('quota-reserved')).toBeVisible();
  await shots(page, 'parity-b-fr-reserved-my-media');

  // A phone: the account menu's quota.
  await page.setViewportSize(PHONE);
  await page.getByRole('button', { name: /^Ton compte \(Alice\)/ }).click();
  const menu = page.getByRole('menu', { name: 'Menu du compte' });
  await expect(menu.getByText('+ jusqu’à 30 Gio réservés', { exact: true })).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, 'parity-b-fr-reserved-menu-phone');
  await page.keyboard.press('Escape');
  await page.setViewportSize(DESKTOP);
});

test('a member\'s gauges never mention a reservation (the server gives them 0) [A-101]', async ({ page, mock }) => {
  // Api/QuotaController.cs Me: ReservedBytes = 0 for a non-administrator.
  await mock({ jellycrowd: jellycrowdMock({ quota: fx.quota({ ReservedBytes: 0 }) }) });
  await seedSession(page);
  await page.goto('/my-media');
  await expect(page.getByRole('region', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %)' })).toBeVisible();
  await expect(page.getByText(/réservés?/)).toHaveCount(0);
  await expect(page.getByTestId('quota-reserved')).toHaveCount(0);
});

// ---- no tier said to a member (the adaptive quota is gone, 09/12/2026)

test('an older server\'s adaptive tier is never shown: neither "Mes médias", the sidebar nor the menu [H8]', async ({ page, mock }) => {
  const jc = jellycrowdMock({ quota: fx.quota({ AdaptiveEnabled: true, Tier: 'ceiling', InProbation: true, ProbationEndsUtc: fx.instant(Date.now() + 4.5 * DAY) } as never) });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/my-media');
  await expect(page.getByRole('region', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %)' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %), voir tes médias', exact: true })).toBeVisible();
  await expect(page.getByText(/(Stockage bonus|Stockage réduit|Bonus en sursis)/)).toHaveCount(0);
  await expect(page.locator('[data-testid^="quota-tier-"]')).toHaveCount(0);
});

// ---- the admin's links of the navigation (Api/SettingsController.cs GetBranding; Web/header.js applyDrawerLinks)

const BRANDED = px.branding({
  Enabled: true,
  DrawerLinks: [
    px.drawerLink(),
    px.drawerLink({ Name: 'Statut du serveur', Url: 'https://status.example.org', Icon: 'dns', NewTab: false }),
    // jellyfin-web's own pages and anything but http(s) are left out.
    px.drawerLink({ Name: 'Accueil Jellyfin', Url: '#/home', Icon: 'home' }),
    px.drawerLink({ Name: 'Piège', Url: 'javascript:alert(1)' }),
  ],
});

test('the admin\'s links: after the member\'s entries in the sidebar and in "Plus", http(s) only, a new tab when asked [H21]', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ branding: BRANDED }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect.poll(() => linkNames(nav(page))).toEqual([...MEMBER_LINKS, 'Wiki (nouvel onglet)', 'Statut du serveur']);
  const wiki = nav(page).getByRole('link', { name: 'Wiki (nouvel onglet)' });
  await expect(wiki).toHaveAttribute('href', 'https://wiki.example.org/');
  await expect(wiki).toHaveAttribute('target', '_blank');
  await expect(wiki).toHaveAttribute('rel', 'noopener noreferrer');
  const status = nav(page).getByRole('link', { name: 'Statut du serveur' });
  await expect(status).toHaveAttribute('href', 'https://status.example.org/');
  await expect(status).not.toHaveAttribute('target', /.*/);
  expect(rec.crowd.filter((c) => c.url.pathname === '/JellyCrowd/Settings/Branding')).toHaveLength(1);
  await page.mouse.move(DESKTOP.width - 2, 2);
  await page.waitForTimeout(300);
  await shot(page, 'parity-b-fr-links-desktop');

  // A phone: in "Plus", after the member's pages, before the account.
  await page.setViewportSize(PHONE);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const more = page.getByRole('menu', { name: 'Menu' });
  const names = await menuNames(more);
  expect(names.slice(names.indexOf('Mon activité'), names.indexOf('Mon activité') + 4)).toEqual(['Mon activité', 'Réglages', 'Wiki (nouvel onglet)', 'Statut du serveur']);
  await expect(more.getByRole('menuitem', { name: 'Wiki (nouvel onglet)' })).toHaveAttribute('href', 'https://wiki.example.org/');
  await page.waitForTimeout(300);
  await shot(page, 'parity-b-fr-links-phone');
  // Asked once for the session, whatever the layout.
  expect(rec.crowd.filter((c) => c.url.pathname === '/JellyCrowd/Settings/Branding')).toHaveLength(1);
});

test(`the admin's links: shown whatever jellyfin-web's theme switch says (not ${brand.name}'s since 02/10/2026) [H21]`, async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ branding: { ...BRANDED, Enabled: false } }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect.poll(() => rec.crowd.filter((c) => c.url.pathname === '/JellyCrowd/Settings/Branding').length).toBe(1);
  await expect(nav(page).getByRole('link', { name: /^Wiki/ })).toBeVisible();
});

test('the admin\'s links: JellyCrowd absent (404), the navigation as it was, no error [H21]', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ down: 'absent', branding: BRANDED }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(nav(page).getByRole('link', { name: /^Wiki/ })).toHaveCount(0);
});

test('the admin\'s links: site-wide as in jellyfin-web, even with the catalogue hidden from the member [H21]', async ({ page, mock }) => {
  // Settings/Branding is anonymous, and JellyCrowd adds the links whatever the plugin's visibility (Web/header.js: "branding is site-wide").
  const rec = await mock({ jellycrowd: jellycrowdMock({ branding: BRANDED, language: fx.languageSettings({ Hidden: true }), visibility: fx.visibilitySettings({ Visible: false }) }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect.poll(() => linkNames(nav(page))).toEqual(['Accueil', 'Recherche', 'J’aime', 'Films', 'Séries', 'Documentaires', 'Réglages', 'Wiki (nouvel onglet)', 'Statut du serveur']);
  // Nothing else of JellyCrowd is asked.
  expect(catalogueCalls(rec, /^\/JellyCrowd\/(Notifications|Polls|Quota|Catalog)/)).toEqual([]);
});

// ---- the admin lists (Web/admin.js requestRow, ownershipRow, moderationRow, tmdbLink; jellyCrowdRefreshPolls)

test('admin lists: posters in the requests, a poster and a TMDB link in "Médias", a TMDB link on each review [C2, C9, C5]', async ({ page, mock }) => {
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests');
  const dune = page.getByRole('listitem', { name: 'Dune : Deuxième partie (2024)' });
  await expect(dune.locator('img[src="https://image.tmdb.org/t/p/w92/dune2.jpg"]')).toHaveCount(1);
  // No TMDB poster: the type's icon, as before.
  const oppenheimer = page.getByRole('listitem', { name: 'Oppenheimer (2023)' });
  await expect(oppenheimer).toBeVisible();
  await expect(oppenheimer.locator('img')).toHaveCount(0);
  await shots(page, 'parity-b-fr-admin-requests');

  await page.goto('/admin/media');
  const severance = page.getByRole('group', { name: 'Severance', exact: true });
  await expect(severance.locator('img[src="https://image.tmdb.org/t/p/w92/severance.jpg"]')).toHaveCount(1);
  const link = severance.getByRole('link', { name: 'Severance sur TMDB (nouvel onglet)' });
  await expect(link).toHaveAttribute('href', 'https://www.themoviedb.org/tv/95396');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.getByRole('group', { name: 'Intouchables' }).getByRole('link', { name: 'Intouchables sur TMDB (nouvel onglet)' }))
    .toHaveAttribute('href', 'https://www.themoviedb.org/movie/77338');
  await shots(page, 'parity-b-fr-admin-ownership');

  await page.goto('/admin/moderation');
  await page.getByRole('tab', { name: 'Avis' }).click();
  await expect(page.getByRole('group', { name: 'Dune : Deuxième partie (Film)' }).getByRole('link', { name: 'Dune : Deuxième partie (Film) sur TMDB (nouvel onglet)' }))
    .toHaveAttribute('href', 'https://www.themoviedb.org/movie/693134');
  await expect(page.getByRole('group', { name: 'Severance (Série)' }).getByRole('link', { name: /sur TMDB/ })).toHaveAttribute('href', 'https://www.themoviedb.org/tv/95396');
  // An old review whose title was not kept: still its TMDB page (Film #536869).
  await expect(page.getByRole('group', { name: 'Film #536869' }).getByRole('link', { name: 'Film #536869 sur TMDB (nouvel onglet)' }))
    .toHaveAttribute('href', 'https://www.themoviedb.org/movie/536869');
  await shots(page, 'parity-b-fr-admin-reviews');
});

test('admin: a poll published, the navigation asks the polls at once, not within the minute [C6]', async ({ page, mock }) => {
  const jc = jellycrowdMock({ member: { polls: [] } });
  const rec = await mock({ admin: true, jellycrowd: jc });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/polls');
  await expect(page.getByRole('group', { name: 'Quelle soirée ciné en octobre ?' })).toBeVisible();
  await expect.poll(() => rec.crowd.filter((c) => c.url.pathname === '/JellyCrowd/Polls/Mine').length).toBeGreaterThan(0);
  const asked = () => rec.crowd.filter((c) => c.url.pathname === '/JellyCrowd/Polls/Mine').length;
  const before = asked();

  await page.getByRole('button', { name: 'Nouveau sondage' }).click();
  await page.getByRole('textbox', { name: 'Question' }).fill('Quel film pour la soirée de samedi ?');
  await page.getByRole('textbox', { name: 'Réponse 1' }).fill('Dune : Deuxième partie');
  await page.getByRole('textbox', { name: 'Réponse 2' }).fill('Le Comte de Monte-Cristo');
  // What Polls/Mine answers from now on (Models/PollViewDto.cs): the new poll, owed an answer.
  jc.member.polls = [mx.openPoll()];
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByRole('status')).toContainText('Sondage publié');
  // Asked again right away: the counter of the announcement's button, and the poll put in front once.
  await expect.poll(asked, { timeout: 4000 }).toBeGreaterThan(before);
  await expect(page.getByRole('dialog', { name: 'Sondage' }).getByText('Quel film pour la soirée de samedi ?')).toBeVisible({ timeout: 4000 });
  await page.getByRole('dialog', { name: 'Sondage' }).getByRole('button', { name: 'Plus tard' }).last().click();
  await expect(page.getByRole('button', { name: /^Annonce et sondages/ })).toHaveAccessibleName(/1 sondage attend ta réponse$/);
});

// ---- the announcement after a save (Web/header.js openAnnouncementEditor: refreshAnnouncement) - zone C, "À vérifier 2"

test('admin: after saving the announcement, the navigation\'s announcement follows without a reload', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/');
  const button = page.getByRole('button', { name: /^Annonce et sondages/ });
  await button.click();
  const panel = page.getByRole('dialog', { name: 'Annonce' });
  await expect(panel.getByText('Maintenance du serveur samedi à 22 h.')).toBeVisible();
  await expect(panel.getByText('Annonce · Attention')).toBeVisible();
  const visibilityCalls = () => rec.jellycrowd.filter((c) => c.path === '/JellyCrowd/Settings/Visibility').length;
  const before = visibilityCalls();

  await panel.getByRole('button', { name: 'Modifier l’annonce' }).click();
  await panel.getByRole('textbox', { name: 'Texte de l’annonce' }).fill('Nouveaux films ce week-end !');
  await panel.getByRole('radio', { name: 'Rouge (alerte)' }).click();
  await panel.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(panel.getByRole('status')).toContainText('Annonce enregistrée.');
  // Settings/Visibility asked again, then the panel and the bar say the new one, at its new level - not
  // "new" for the administrator who wrote it.
  expect(visibilityCalls()).toBeGreaterThan(before);
  await expect(panel.getByText('Nouveaux films ce week-end !')).toBeVisible();
  await expect(panel.getByText('Annonce · Alerte')).toBeVisible();
  await expect(panel.getByText('Maintenance du serveur samedi à 22 h.')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(button).toHaveAccessibleName('Annonce et sondages');

  // Cleared: an administrator keeps the button, to write the next one.
  await button.click();
  await panel.getByRole('button', { name: 'Modifier l’annonce' }).click();
  await panel.getByRole('button', { name: 'Effacer', exact: true }).click();
  await page.getByRole('dialog', { name: 'Effacer l’annonce' }).getByRole('button', { name: 'Effacer', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('Annonce effacée.');
  await expect(panel.getByText('Aucune annonce en ce moment.')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Rédiger une annonce' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button).toBeVisible();
});

// ---- in English, and the screenshots in both languages

test.describe('in English', () => {
  test.use({ locale: 'en-US' });

  test('"My media" with the requests on their way, the quota, the links and the admin lists read in English', async ({ page, mock }) => {
    const { mine, statuses } = fx.everyStatus();
    const jc = jellycrowdMock({
      mine, statuses, branding: BRANDED,
      quota: fx.quota({ ReservedBytes: 30 * GiB }),
    });
    await mock({ admin: true, jellycrowd: jc });
    await seedSession(page, { isAdmin: true });

    await page.goto('/my-media');
    await expect(page.getByRole('heading', { name: 'Not here yet' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'In your library' })).toBeVisible();
    const list = page.getByRole('list', { name: 'Your requests not here yet' });
    await expect(list.getByRole('listitem', { name: 'Matrix (1999)' }).getByText('Reason given by the server: Radarr: movie not found', { exact: true })).toBeVisible();
    const zootopia = mine.find((r) => r.TmdbId === 13)!;
    const release = longDate(new Date(`${zootopia.ReleaseDate}T00:00:00Z`), 'UTC', 'en-US');
    const next = longDate(new Date(zootopia.DesiredAt!), 'Europe/Paris', 'en-US');
    await expect(list.getByText(`Release: ${release} · Next attempt: ${next}`, { exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByText('Reserved: up to 30 GiB', { exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Wiki (new tab)' })).toBeVisible();
    await shots(page, 'parity-b-en-requests');

    await page.goto('/my-media');
    const card = page.getByRole('region', { name: 'Storage: 120.5 GiB of 500 GiB (24%)' });
    await expect(card.getByText('Reserved: up to 30 GiB', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Storage: 120\.5 GiB of 500 GiB \(24%\), up to 30 GiB reserved by requests in flight \(upper estimate\)/ }))
      .toBeVisible();
    await shots(page, 'parity-b-en-quota');

    await page.setViewportSize(PHONE);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.getByRole('menu', { name: 'Menu' }).getByRole('menuitem', { name: 'Wiki (new tab)' })).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, 'parity-b-en-links-phone');
    await page.keyboard.press('Escape');
    await page.setViewportSize(DESKTOP);

    await page.goto('/admin/requests?view=ownership'); // the former view opens "Médias"
    await expect(page.getByRole('group', { name: 'Severance', exact: true }).getByRole('link', { name: 'Severance on TMDB (new tab)' })).toHaveAttribute('href', 'https://www.themoviedb.org/tv/95396');
    await shots(page, 'parity-b-en-admin-ownership');
  });
});
