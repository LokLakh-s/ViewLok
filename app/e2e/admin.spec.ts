// The administration area (JellyCrowd's admin features) in the built app, JellyCrowd's
// API mocked with bodies shaped like its C# DTOs (e2e/jellycrowdAdmin.ts). Screenshots:
// e2e/screenshots/admin-*.png (desktop, and phone width where the layout changes).

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { displayPreferencesMock } from './display-preferences-mocks';
import { shot, test } from './harness';
import { MEMBERS, isAdminRoute } from './jellycrowdAdmin';
import { seedSession } from './mocks';
import { say } from './texts';

const hex = (seed: string) => seed.repeat(32).slice(0, 32);
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** The last action's result, at the bottom of the window. */
const notice = (page: Page) => page.getByRole('status');

test('a member gets no "Administration", and /admin refuses them without asking JellyCrowd', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0);

  await page.goto('/admin/requests');
  await expect(page.getByRole('heading', { name: 'Réservé aux administrateurs' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0);
  // No admin call (the catalogue's own calls, Settings/Language and Visibility, are not admin).
  expect(rec.jellycrowd.filter((c) => isAdminRoute(c.method, c.path.replace('/JellyCrowd/', '')))).toEqual([]);
  await shot(page, 'admin-refusal');
  await page.getByRole('button', { name: 'Retour à l’accueil' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('an admin gets "Administration", confirmed by JellyCrowd', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/');
  const entry = page.getByRole('link', { name: 'Administration' });
  await expect(entry).toBeVisible();
  // The entry shows before JellyCrowd's answer arrives (it is optimistic): wait for the call.
  await expect.poll(() => rec.jellycrowd.map((c) => `${c.method} ${c.path}`)).toContain('GET /JellyCrowd/Settings/Visibility');

  // The server's dashboard first (asked 19/10/2026).
  await entry.click();
  await expect(page).toHaveURL(/\/admin\/server$/);
  await expect(page.getByRole('heading', { name: 'Tableau de bord', exact: true })).toBeVisible();
  // The menu regrouped on 20/10/2026 (lib/adminMenu.ts): Quotas went into Utilisateurs.
  for (const section of ['Demandes', 'Modération', 'Sondages', 'Statistiques', 'Médias', 'Utilisateurs']) {
    await expect(page.getByRole('navigation', { name: 'Sections de l’administration' }).getByRole('link', { name: section })).toBeVisible();
  }
  // The announcement is edited from its popup (AnnouncementEditor.tsx), not from a section.
  await expect(page.getByRole('navigation', { name: 'Sections de l’administration' }).getByRole('link', { name: 'Annonce' })).toHaveCount(0);
});

test('JellyCrowd says "not an admin", or refuses with 403: the refusal page', async ({ page, mock }) => {
  await mock({ admin: true, jellycrowdAdmin: { visibilityIsAdmin: false } });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Réservé aux administrateurs' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0);
});

test('the API’s own 403 shows the refusal page', async ({ page, mock }) => {
  const rec = await mock({ admin: true, jellycrowdAdmin: { forbidAdmin: true } });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests');
  await expect(page.getByRole('heading', { name: 'Réservé aux administrateurs' })).toBeVisible();
  expect(rec.jellycrowd.some((c) => c.path === '/JellyCrowd/Requests')).toBe(true);
});

test('JellyCrowd missing (404): the area says so and offers to try again', async ({ page, mock }) => {
  await mock({ admin: true, jellycrowdAdmin: { status: 404 } });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests');
  await expect(page.getByRole('alert')).toContainText(`Le serveur de ${brand.name} ne répond pas`);
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  // The entry stays: the area itself explains what is wrong.
  await expect(page.getByRole('link', { name: 'Administration' })).toBeVisible();
});

/** The requests' rows (role list "Demandes"), by their titles. */
const rowTitles = (page: Page) => page.getByRole('list', { name: 'Demandes' }).getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const row = (page: Page, title: string) => page.getByRole('list', { name: 'Demandes' }).getByRole('listitem', { name: title, exact: true });
/** A row's "⋯", then one of its entries. */
async function rowMenu(page: Page, title: string, entry: string | RegExp) {
  const opener = row(page, title).getByRole('button', { name: `Plus d’actions : ${title}` });
  await opener.click();
  await page.getByRole('menu').getByRole('menuitem', { name: entry }).click();
  // The menu closing gives its button the focus back: typed before that, a field's text would be lost.
  if (entry === 'Modifier') await expect(opener).toBeFocused();
}

// « Donner un torrent » (28/10/2026): a show request's season taken out of a torrent the administrator names.
for (const theme of ['dark', 'light'] as const) {
  test(`a torrent given for a show request (${theme}): why not under the field, then the season sent; a phone too`, async ({ page, mock }) => {
    const rec = await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: theme } }) });
    await seedSession(page, { isAdmin: true });
    await page.setViewportSize(DESKTOP);
    await page.goto('/admin/requests?status=approved');
    await expect(row(page, 'The Bear (2022) · S3')).toBeVisible();
    await rowMenu(page, 'The Bear (2022) · S3', 'Donner un torrent');
    const field = page.getByRole('textbox', { name: 'Lien ou hash du torrent' });
    await field.fill('https://www.tracker.example/torrent/1');
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByText('Il manque à ce torrent les épisodes 9, 10 de la saison 3 : rien n’a été envoyé.')).toBeVisible();
    await shot(page, `admin-torrent-${theme}-desktop`);
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(200);
    await shot(page, `admin-torrent-${theme}-phone`);
    await field.fill('https://www.tracker.example/torrent/379783');
    await field.press('Enter');
    await expect(notice(page)).toContainText('Saison 3 envoyée à Sonarr : 10 fichiers, 3,1 Go.');
    await expect(field).toHaveCount(0);
    expect(rec.jellycrowd.filter((c) => c.path.endsWith('/Torrent')).map((c) => c.body)).toEqual([
      { Source: 'https://www.tracker.example/torrent/1' }, { Source: 'https://www.tracker.example/torrent/379783' },
    ]);
  });
}

// « Téléchargements » (29/10/2026): the site's torrents, a tab of Demandes; one step at a plain qBittorrent, a menu per line.
for (const theme of ['dark', 'light'] as const) {
  test(`${brand.name}'s downloads at the torrent client (${theme}): the tab, the download, retry and delete through Sonarr; a phone too`, async ({ page, mock }) => {
    const rec = await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: theme } }) });
    await seedSession(page, { isAdmin: true });
    await page.setViewportSize(DESKTOP);
    await page.goto('/admin/requests');
    await page.getByRole('tab', { name: 'Téléchargements' }).or(page.getByRole('link', { name: 'Téléchargements' })).first().click();
    await expect(page).toHaveURL(/\/admin\/requests\/torrents$/);
    const list = page.getByRole('list', { name: 'Téléchargements' });
    await expect(list.getByRole('listitem')).toHaveCount(4);
    // Under way first: the download, then the queued, then the stuck and the failed.
    expect(await list.getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual([
      'The Bear · S03E01-E10', 'Dune: Part Two', 'Dark Hole · S01E01-E12', 'Monster.S04.FRENCH.720p.HDTV',
    ]);
    const bear = list.getByRole('listitem', { name: 'The Bear · S03E01-E10' });
    await expect(bear.getByLabel(/^Téléchargement : 62 % · .+\/s · 12 sources · encore 22 min$/)).toBeVisible();
    // No copy step, no file count at a plain qBittorrent.
    await expect(list.getByText(say('admin.torrents.local'))).toHaveCount(0);
    await expect(list.getByText(/\b0 fichier/)).toHaveCount(0);
    await expect(list.getByText(say('admin.torrents.state.stalled'))).toBeVisible();
    await expect(list.getByRole('listitem', { name: 'Monster.S04.FRENCH.720p.HDTV' }).getByText(say('admin.torrents.state.error'))).toBeVisible();
    await shot(page, `admin-torrents-${theme}-desktop`);
    await list.getByRole('button', { name: 'Actions pour Monster.S04.FRENCH.720p.HDTV' }).click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Relancer depuis le début' }).click();
    await expect(notice(page)).toContainText('C’est reparti.');
    await list.getByRole('button', { name: 'Actions pour Dark Hole · S01E01-E12' }).click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Supprimer' }).click();
    await expect(page.getByText('Sonarr le retire, ses fichiers aussi, et cherche une autre version.')).toBeVisible();
    await page.getByRole('button', { name: 'Supprimer', exact: true }).last().click();
    await expect(notice(page)).toContainText('Supprimé : Sonarr cherche une autre version.');
    await expect(list.getByRole('listitem')).toHaveCount(3);
    expect(rec.jellycrowd.filter((c) => c.path.includes('/Torrents/')).map((c) => c.path.replace(/.*\/Torrents\//, ''))).toEqual([`${'4'.repeat(40)}/Start`, `${'3'.repeat(40)}/Delete`]);
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(200);
    await shot(page, `admin-torrents-${theme}-phone`);
  });
}

// A client telling the copy to the storage apart (a brick's): two steps, the files counted, the client's error said.
test(`${brand.name}'s downloads at a client that copies the files to the storage: the two steps, the files, the error`, async ({ page, mock }) => {
  await mock({ admin: true, jellycrowdAdmin: { torrentCopy: true } });
  await seedSession(page, { isAdmin: true });
  await page.setViewportSize(DESKTOP);
  await page.goto('/admin/requests/torrents');
  const list = page.getByRole('list', { name: 'Téléchargements' });
  const bear = list.getByRole('listitem', { name: 'The Bear · S03E01-E10' });
  await expect(bear.getByLabel(/^Téléchargement : 100 %$/)).toBeVisible();
  await expect(bear.getByLabel(/^Copie vers le stockage : 62 % · .+\/s · encore 22 min$/)).toBeVisible();
  await expect(bear.getByText(/10 fichiers sur 28/)).toBeVisible();
  await expect(list.getByRole('listitem', { name: 'Dune: Part Two' }).getByLabel(/^Copie vers le stockage : 0 %$/)).toBeVisible();
  await expect(list.getByText('⚠ No peer after 30 minutes')).toBeVisible();
  await shot(page, 'admin-torrents-copy-dark-desktop');
});

test('requests in rows: what waits first, badges, approve, deny after a confirmation, tabs and filters', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests');

  // No tab in the address: "À traiter" (20/10/2026), its count in its label; newest first.
  const tabs = page.getByRole('radiogroup', { name: 'Filtrer par statut' });
  await expect(tabs.getByRole('radio', { name: 'À traiter 3' })).toHaveAttribute('aria-checked', 'true');
  for (const name of ['En cours 2', 'Disponibles 1', 'Refusées 1', 'Toutes']) await expect(tabs.getByRole('radio', { name })).toBeVisible();
  await expect.poll(() => rowTitles(page)).toEqual(['Dune : Deuxième partie (2024)', 'Oppenheimer (2023)', 'Severance (2022) · S2']);
  const dune = row(page, 'Dune : Deuxième partie (2024)');
  await expect(dune).toContainText('Bob · 30/09/2026');
  await expect(dune).toContainText('Date souhaitée : 30/09/2026');
  await expect(dune).toContainText('En attente');
  await expect(row(page, 'Oppenheimer (2023)')).toContainText('En attente (quota)');
  await shot(page, 'admin-requests');

  // ✓: approved, the row leaves "À traiter".
  await dune.getByRole('button', { name: 'Approuver : Dune : Deuxième partie (2024)' }).click();
  await expect(notice(page)).toContainText('« Dune : Deuxième partie (2024) » approuvé.');
  await expect.poll(() => rowTitles(page)).toEqual(['Oppenheimer (2023)', 'Severance (2022) · S2']);
  expect(rec.jellycrowd.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([`/JellyCrowd/Requests/${hex('11')}/Approve`]);

  // ✕ asks first; "Annuler" sends nothing.
  const severance = row(page, 'Severance (2022) · S2');
  await severance.getByRole('button', { name: 'Refuser : Severance (2022) · S2' }).click();
  const dialog = page.getByRole('dialog', { name: 'Refuser la demande' });
  await expect(dialog).toContainText('Refuser « Severance (2022) · S2 », demandé par Emma ?');
  await shot(page, 'admin-requests-deny');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toHaveCount(0);
  expect(rec.jellycrowd.some((c) => c.path.endsWith('/Deny'))).toBe(false);
  await severance.getByRole('button', { name: 'Refuser : Severance (2022) · S2' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Refuser', exact: true }).click();
  await expect(notice(page)).toContainText('« Severance (2022) · S2 » refusé.');
  const deny = rec.jellycrowd.filter((c) => c.path.endsWith('/Deny'));
  expect(deny.map((c) => [c.method, c.path, c.body])).toEqual([['POST', `/JellyCrowd/Requests/${hex('44')}/Deny`, undefined]]);

  // "En cours": the download's progress, a failed dispatch; Dune now there, its search can be retried.
  await tabs.getByRole('radio', { name: 'En cours 3' }).click();
  await expect(page).toHaveURL(/status=approved/);
  await expect.poll(() => rowTitles(page)).toEqual(['Dune : Deuxième partie (2024)', 'The Bear (2022) · S3', 'Arcane (2021)']);
  const bear = row(page, 'The Bear (2022) · S3');
  await expect(bear).toContainText('Téléchargement 42 %');
  await expect(bear).toContainText('⚠ Échec d’envoi');
  await expect(bear).toContainText('Sonarr: no release found for S03E05');
  await expect(row(page, 'Arcane (2021)')).toContainText('En file d’attente');
  await expect(row(page, 'Dune : Deuxième partie (2024)')).toContainText('Approuvée');
  await rowMenu(page, 'Dune : Deuxième partie (2024)', 'Relancer la recherche');
  await expect(notice(page)).toContainText('Recherche relancée pour « Dune : Deuxième partie (2024) ».');

  // The tabs, kept in the address.
  await tabs.getByRole('radio', { name: 'Refusées 2' }).click();
  await expect(page).toHaveURL(/status=denied/);
  await expect.poll(() => rowTitles(page)).toEqual(['Severance (2022) · S2', 'Cats (2019)']);
  await tabs.getByRole('radio', { name: 'Toutes' }).click();
  await page.getByRole('button', { name: /^Filtrer par membre/ }).click();
  await page.getByRole('radio', { name: 'Bob', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`member=${MEMBERS.bob}`));
  await expect.poll(() => rowTitles(page)).toEqual(['Dune : Deuxième partie (2024)', 'Arcane (2021)', 'Intouchables (2011)']);

  // The search: a title or a member's name, accents or not.
  await page.getByRole('button', { name: /^Filtrer par membre/ }).click();
  await page.getByRole('radio', { name: 'Tous les membres' }).click();
  const search = page.getByRole('textbox', { name: 'Chercher un titre ou un membre' });
  await search.fill('arc');
  await expect.poll(() => rowTitles(page)).toEqual(['Arcane (2021)']);
  await search.fill('chloe');
  await expect.poll(() => rowTitles(page)).toEqual(['Oppenheimer (2023)', 'Cats (2019)']);
  await search.fill('zzz');
  await expect(page.getByText('Aucune demande ne correspond.')).toBeVisible();
  await search.fill('');

  await page.setViewportSize(PHONE);
  await shot(page, 'admin-requests-phone');
  await page.setViewportSize(DESKTOP);
});

test('requests: approving the last one waiting leaves "À traiter" empty, not another tab', async ({ page, mock }) => {
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests');
  for (const title of ['Dune : Deuxième partie (2024)', 'Oppenheimer (2023)', 'Severance (2022) · S2']) {
    await row(page, title).getByRole('button', { name: `Approuver : ${title}` }).click();
    await expect(row(page, title)).toHaveCount(0);
  }
  await expect(page.getByRole('radio', { name: 'À traiter 0' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Rien à traiter : aucune demande n’attend ta décision.')).toBeVisible();
});

test('requests: rows ticked, then approved, refused or removed together', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests');
  const bar = page.getByRole('region', { name: 'Demandes sélectionnées' });
  await expect(bar).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Sélectionner Dune : Deuxième partie (2024)' }).click();
  await page.getByRole('checkbox', { name: 'Sélectionner Severance (2022) · S2' }).click();
  await expect(bar).toContainText('2 sélectionnées');
  await shot(page, 'admin-requests-selection');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-requests-selection-phone');
  await page.setViewportSize(DESKTOP);
  await bar.getByRole('button', { name: 'Approuver les 2' }).click();
  await expect(notice(page)).toContainText('2 demandes approuvées.');
  await expect(bar).toHaveCount(0);
  expect(rec.jellycrowd.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
    `/JellyCrowd/Requests/${hex('11')}/Approve`, `/JellyCrowd/Requests/${hex('44')}/Approve`,
  ]);
  await expect.poll(() => rowTitles(page)).toEqual(['Oppenheimer (2023)']);

  // Refused together, after a confirmation.
  await page.getByRole('checkbox', { name: 'Sélectionner Oppenheimer (2023)' }).click();
  await bar.getByRole('button', { name: 'Refuser…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Refuser la demande' });
  await expect(dialog).toContainText('Refuser la demande choisie ?');
  await dialog.getByRole('button', { name: 'Refuser', exact: true }).click();
  await expect(notice(page)).toContainText('1 demande refusée.');
  expect(rec.jellycrowd.filter((c) => c.path.endsWith('/Deny')).map((c) => c.path)).toEqual([`/JellyCrowd/Requests/${hex('22')}/Deny`]);

  // Removed together: the records only, after a confirmation.
  await page.getByRole('radio', { name: 'Toutes' }).click();
  await page.getByRole('checkbox', { name: 'Sélectionner Cats (2019)' }).click();
  await page.getByRole('checkbox', { name: 'Sélectionner Arcane (2021)' }).click();
  await bar.getByRole('button', { name: 'Retirer…' }).click();
  const remove = page.getByRole('dialog', { name: 'Retirer la requête' });
  await expect(remove).toContainText('Retirer les requêtes de ces 2 titres ? Seules les requêtes sont effacées : les fichiers restent.');
  await remove.getByRole('button', { name: 'Retirer la requête' }).click();
  await expect(notice(page)).toContainText('2 titres retirés des demandes.');
  await expect(row(page, 'Cats (2019)')).toHaveCount(0);
  await expect(row(page, 'Arcane (2021)')).toHaveCount(0);
  expect(rec.jellycrowd.filter((c) => /\/Requests\/[0-9a-f]{32}\/Delete$/.test(c.path)).map((c) => c.path).sort()).toEqual([
    `/JellyCrowd/Requests/${hex('66')}/Delete`, `/JellyCrowd/Requests/${hex('77')}/Delete`,
  ].sort());
});

test('requests, light theme: the rows, a download under way, rows ticked', async ({ page, mock }) => {
  await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests?status=all');
  await expect(row(page, 'The Bear (2022) · S3')).toContainText('Téléchargement 42 %');
  await page.getByRole('checkbox', { name: 'Sélectionner Dune : Deuxième partie (2024)' }).click();
  await page.getByRole('checkbox', { name: 'Sélectionner Cats (2019)' }).click();
  await expect(page.getByRole('region', { name: 'Demandes sélectionnées' })).toContainText('2 sélectionnées');
  await shot(page, 'admin-requests-light');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-requests-light-phone');
});

test('retry all asks first, then says how many were retried', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests');
  await page.getByRole('button', { name: 'Plus d’actions sur les demandes' }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Tout relancer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Relancer les requêtes bloquées' });
  await expect(dialog).toBeVisible();
  expect(rec.jellycrowd.some((c) => c.path.endsWith('/RetryAll'))).toBe(false);
  await dialog.getByRole('button', { name: 'Tout relancer' }).click();
  await expect(notice(page)).toContainText('2/2 requête(s) relancée(s).');
  expect(rec.jellycrowd.filter((c) => c.path === '/JellyCrowd/Requests/RetryAll').map((c) => c.method)).toEqual(['POST']);
});

test('requests: edit the status and the desired date (Requests/{id}/Edit)', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests?status=all');
  const edits = () => rec.jellycrowd.filter((c) => c.path.endsWith('/Edit'));

  // A season request without a desired date: approved, for the 15th of October.
  const severance = row(page, 'Severance (2022) · S2');
  await rowMenu(page, 'Severance (2022) · S2', 'Modifier');
  const status = severance.getByRole('radiogroup', { name: 'Statut' });
  await expect(status.getByRole('radio', { name: 'En attente' })).toHaveAttribute('aria-checked', 'true');
  const save = severance.getByRole('button', { name: 'Enregistrer' });
  const day = severance.getByRole('textbox', { name: 'Date souhaitée' });
  await expect(day).toHaveValue('');
  await expect(save).toBeDisabled();
  // Not a real day: said in the row, nothing sent.
  await day.fill('31/02/2026');
  await save.click();
  await expect(severance.getByRole('alert')).toContainText('Date illisible : écris-la JJ/MM/AAAA.');
  expect(edits()).toEqual([]);
  await status.getByRole('radio', { name: 'Approuvée' }).click();
  await day.fill('15/10/2026');
  await expect(severance.getByRole('alert')).toHaveCount(0);
  await shot(page, 'admin-requests-edit');
  await save.click();
  await expect(notice(page)).toContainText('« Severance (2022) · S2 » modifié.');
  await expect(severance.getByRole('textbox')).toHaveCount(0);
  await expect(severance).toContainText('Approuvée');
  await expect(severance).toContainText('Date souhaitée : 15/10/2026');
  // Models/AdminEditRequestDto.cs: the status by number and the season kept (Web/admin.js
  // adminEdit), the day as a date field gives it.
  expect(edits().map((c) => [c.method, c.path, c.body])).toEqual([
    ['POST', `/JellyCrowd/Requests/${hex('44')}/Edit`, { Status: 1, Season: 2, Episode: null, DesiredAt: '2026-10-15' }],
  ]);

  // The status alone: the desired date goes back as the server wrote it, time included.
  const dune = row(page, 'Dune : Deuxième partie (2024)');
  await dune.getByRole('button', { name: 'Plus d’actions : Dune : Deuxième partie (2024)' }).click();
  await expect(page.getByRole('menu').getByRole('menuitem', { name: 'Supprimer le média' })).toHaveCount(0);
  await page.getByRole('menu').getByRole('menuitem', { name: 'Modifier' }).click();
  await expect(dune.getByRole('textbox', { name: 'Date souhaitée' })).toHaveValue('30/09/2026');
  await dune.getByRole('radiogroup', { name: 'Statut' }).getByRole('radio', { name: 'Approuvée' }).click();
  await dune.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(notice(page)).toContainText('« Dune : Deuxième partie (2024) » modifié.');
  await expect(dune).toContainText('Approuvée');
  expect(edits()[1]?.body).toEqual({ Status: 1, Season: null, Episode: null, DesiredAt: '2026-09-30T18:12:00.0000000Z' });

  // An emptied field clears the date. (« Disponible » picks the library's film: the test after this one.)
  await rowMenu(page, 'Dune : Deuxième partie (2024)', 'Modifier');
  await dune.getByRole('textbox', { name: 'Date souhaitée' }).fill('');
  await dune.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dune).not.toContainText('Date souhaitée');
  expect(edits()[2]?.body).toEqual({ Status: 1, Season: null, Episode: null, DesiredAt: null });
  // "Annuler" sends nothing.
  const arcane = row(page, 'Arcane (2021)');
  await rowMenu(page, 'Arcane (2021)', 'Modifier');
  await arcane.getByRole('radiogroup', { name: 'Statut' }).getByRole('radio', { name: 'Refusée' }).click();
  await arcane.getByRole('button', { name: 'Annuler' }).click();
  await expect(arcane).toContainText('Approuvée');
  expect(edits()).toHaveLength(3);
});

// « Relier à un film » (01/11/2026): « Disponible » by hand told no one and went back to « Approuvée »; with ViewLok's
// server, the library's title that answers the request is picked, and the server makes it available (requests/link.ts).
for (const theme of ['dark', 'light'] as const) {
  test(`requests (${theme}): « Disponible » links the library's film that answers it (Requests/{id}/Link)`, async ({ page, mock }) => {
    const rec = await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: theme } }) });
    await seedSession(page, { isAdmin: true });
    const links: { path: string; body: unknown }[] = [];
    await page.route('**/lokview-api/Requests/*/Link', async (route) => {
      const req = route.request();
      links.push({ path: new URL(req.url()).pathname, body: req.postDataJSON() });
      return route.fulfill({ json: { Id: /Requests\/([^/]+)\/Link/.exec(req.url())![1], Status: 'Available' } });
    });
    await page.setViewportSize(DESKTOP);
    await page.goto('/admin/requests?status=all');
    const dune = row(page, 'Dune : Deuxième partie (2024)');
    await rowMenu(page, 'Dune : Deuxième partie (2024)', 'Modifier');
    await dune.getByRole('radiogroup', { name: 'Statut' }).getByRole('radio', { name: 'Disponible' }).click();
    // The date gives way to the search, the request's title in it; nothing goes until a title is picked.
    await expect(dune.getByRole('textbox', { name: 'Date souhaitée' })).toHaveCount(0);
    const field = dune.getByRole('textbox', { name: 'Le film de la bibliothèque qui y répond' });
    await expect(field).toHaveValue(/^Dune/);
    const save = dune.getByRole('button', { name: 'Relier et rendre disponible' });
    await expect(save).toBeDisabled();
    const results = dune.getByRole('radiogroup', { name: 'Titres trouvés' });
    await expect(results.getByRole('radio').first()).toBeVisible();
    // Another name: what the library has under it.
    await field.fill('zzz introuvable');
    await expect(dune.getByText('Aucun titre de ce nom dans la bibliothèque.')).toBeVisible();
    await field.fill('Dune');
    const pick = results.getByRole('radio', { name: /^Dune/ }).first();
    await pick.click();
    await expect(pick).toHaveAttribute('aria-checked', 'true');
    await expect(save).toBeEnabled();
    await page.waitForTimeout(200);
    await shot(page, `admin-requests-link-${theme}`);
    await page.setViewportSize(PHONE);
    await dune.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot(page, `admin-requests-link-${theme}-phone`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
    await page.setViewportSize(DESKTOP);
    expect(rec.jellycrowd.filter((c) => c.path.endsWith('/Edit'))).toEqual([]);

    await save.click();
    await expect(notice(page)).toContainText('« Dune : Deuxième partie (2024) » est disponible : les membres sont prévenus.');
    expect(links).toHaveLength(1);
    expect(links[0]!.path).toMatch(/^\/lokview-api\/Requests\/[0-9a-f]+\/Link$/);
    expect(links[0]!.body).toEqual({ ItemId: expect.any(String) });
  });
}

test('requests: "Supprimer le média" asks yes or no, then flags the files for the retention period', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests?status=available');
  const flags = () => rec.jellycrowd.filter((c) => c.path.endsWith('/DeleteMedia'));
  const title = 'Intouchables (2011)';
  const line = row(page, title);

  await rowMenu(page, title, 'Supprimer le média');
  const dialog = page.getByRole('dialog', { name: 'Supprimer le média' });
  await expect(dialog).toContainText('Supprimer ce média et ses fichiers ? Il est supprimé après la période de rétention (annulable jusque-là), et le backend de téléchargement est purgé.');
  await expect(dialog).toContainText('« Intouchables (2011) », demandé par Bob.');
  // Yes or no (16/10/2026: typing the title was too much): nothing to type.
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await shot(page, 'admin-requests-delete-media');
  // "Non" sends nothing.
  await dialog.getByRole('button', { name: 'Non', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(flags()).toEqual([]);

  // "Oui, supprimer": the call.
  await rowMenu(page, title, 'Supprimer le média');
  await dialog.getByRole('button', { name: 'Oui, supprimer' }).click();
  await expect(notice(page)).toContainText(`Suppression de « ${title} » programmée : ses fichiers seront effacés après la période de rétention.`);
  await expect(line).toContainText('Suppression en attente');
  expect(flags().map((c) => [c.method, c.path, c.body])).toEqual([['POST', `/JellyCrowd/Requests/${hex('55')}/DeleteMedia`, undefined]]);
  // Neither the library's own deletion nor the request's removal.
  expect(rec.jellycrowd.some((c) => c.path.startsWith('/JellyCrowd/Maintenance/Media/') || c.path.endsWith('/Delete'))).toBe(false);
  // Flagged: no second time.
  await line.getByRole('button', { name: `Plus d’actions : ${title}` }).click();
  await expect(page.getByRole('menu').getByRole('menuitem', { name: 'Supprimer le média' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-requests-deletion-pending-phone');
  await page.setViewportSize(DESKTOP);
});

test('requests: "Retirer la requête" asks first, then the request leaves the list', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests?status=all');
  const removals = () => rec.jellycrowd.filter((c) => /^\/JellyCrowd\/Requests\/[0-9a-f]{32}\/Delete$/.test(c.path));
  await rowMenu(page, 'Cats (2019)', 'Retirer la requête');
  const dialog = page.getByRole('dialog', { name: 'Retirer la requête' });
  await expect(dialog).toContainText('Retirer la requête « Cats (2019) » de Chloé ? Seule la requête est effacée : les fichiers déjà là restent sur le serveur');
  await shot(page, 'admin-requests-remove');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toHaveCount(0);
  expect(removals()).toEqual([]);

  await rowMenu(page, 'Cats (2019)', 'Retirer la requête');
  await dialog.getByRole('button', { name: 'Retirer la requête' }).click();
  await expect(notice(page)).toContainText('Requête « Cats (2019) » retirée.');
  await expect(row(page, 'Cats (2019)')).toHaveCount(0);
  await expect(page.getByText('6 demandes')).toBeVisible();
  expect(removals().map((c) => [c.method, c.path, c.body])).toEqual([['POST', `/JellyCrowd/Requests/${hex('66')}/Delete`, undefined]]);
});

test('one Settings/Visibility call per session, shared by the catalogue and admin entries', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/');
  // The top bar's two readers: "Découvrir" (the catalogue's access) and "Administration".
  await expect(page.getByRole('link', { name: 'Découvrir' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administration' })).toBeVisible();
  const visibility = () => rec.jellycrowd.filter((c) => c.method === 'GET' && c.path === '/JellyCrowd/Settings/Visibility');
  expect(visibility()).toHaveLength(1);

  // The admin area and the catalogue read the same answer.
  await page.getByRole('link', { name: 'Administration' }).click();
  await expect(page.getByRole('heading', { name: 'Tableau de bord', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Découvrir' }).click();
  await expect(page.getByRole('heading', { name: 'Découvrir' })).toBeVisible();
  expect(visibility()).toHaveLength(1);
});

test('médias: the library with its owners, a show on one line; several media given to several members, one taken away silently', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/requests?view=assign'); // the former views open "Médias" (16/10/2026)
  await expect(page).toHaveURL(/\/admin\/media$/);
  const severance = page.getByRole('group', { name: 'Severance', exact: true });
  await expect(severance.getByRole('listitem', { name: 'Chloé, série entière, depuis le 01/08/2026' })).toBeVisible();
  await expect(severance.getByRole('listitem', { name: /^Emma, ép\. 1, 2/ })).toBeVisible();
  // Its seasons, unfolded on demand.
  await severance.getByRole('button', { name: 'Voir la saison' }).click();
  const seasons = severance.getByRole('list', { name: 'Saisons de Severance' });
  await expect(seasons.getByRole('group', { name: 'Severance - Saison 1' })).toContainText('22,7 Gio');
  await shot(page, 'admin-media-seasons');
  await severance.getByRole('button', { name: 'Masquer les saisons' }).click();
  await expect(seasons).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Le Fabuleux Destin d’Amélie Poulain' })).toContainText('Aucun propriétaire');
  await expect(page.getByRole('radio', { name: 'Sans propriétaire (2)' })).toBeVisible();

  // A member's name lists what they own; a mode, the orphans.
  const filter = page.getByRole('textbox', { name: 'Filtrer par titre ou membre…' });
  await filter.fill('bob');
  await expect(page.getByRole('group', { name: /./ }).filter({ has: page.getByRole('checkbox') })).toHaveCount(1);
  await filter.fill('');
  await page.getByRole('radio', { name: 'Sans propriétaire (2)' }).click();
  await expect(page).toHaveURL(/orphans=1/);
  await page.getByRole('checkbox', { name: 'Sélectionner les 2 médias affichés' }).click();

  const bar = page.getByRole('region', { name: 'Donner, retirer ou supprimer la sélection' });
  await expect(bar).toContainText('2 sélectionnés');
  await expect(bar.getByRole('button', { name: 'Donner' })).toBeDisabled();
  await expect(bar.getByRole('button', { name: 'Supprimer' })).toBeEnabled();
  await bar.getByRole('checkbox', { name: 'Chloé' }).click();
  await bar.getByRole('checkbox', { name: 'Djamel' }).click();
  await shot(page, 'admin-ownership-selection');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-ownership-selection-phone');
  await page.setViewportSize(DESKTOP);
  await bar.getByRole('button', { name: 'Donner' }).click();
  const dialog = page.getByRole('dialog', { name: 'Donner 2 médias à Chloé, Djamel ?' });
  await expect(dialog).toContainText('le média compte dans le quota');
  await dialog.getByRole('button', { name: 'Donner' }).click();
  await expect(notice(page)).toContainText('4 donnés');
  const give = rec.jellycrowd.find((c) => c.path === '/JellyCrowd/Ownership/Give');
  expect(give?.body).toEqual({ UserIds: [MEMBERS.chloe, MEMBERS.djamel], Media: [
    { MediaType: 'tv', TmdbId: 1399, Title: 'Game of Thrones', PosterPath: null, Season: null }, // a show's line: the whole show
    { MediaType: 'movie', TmdbId: 194, Title: 'Le Fabuleux Destin d’Amélie Poulain', PosterPath: null, Season: null },
  ] });
  await expect(bar).toHaveCount(0); // the selection is cleared
  await expect(page.getByRole('radio', { name: 'Sans propriétaire (0)' })).toBeVisible();

  // An owner's ×: that one media from that one member, after a question; silent, the files stay.
  await page.getByRole('radio', { name: 'Tous (4)' }).click();
  await page.getByRole('group', { name: 'Intouchables' }).getByRole('button', { name: 'Retirer « Intouchables » à Bob' }).click();
  const take = page.getByRole('dialog', { name: 'Retirer « Intouchables » à Bob ?' });
  await expect(take).toContainText('Quota libéré, aucune notification. Les fichiers restent.');
  await take.getByRole('button', { name: 'Retirer' }).click();
  await expect(notice(page)).toContainText('1 retiré');
  expect(rec.jellycrowd.find((c) => c.path === '/JellyCrowd/Ownership/Remove')?.body).toEqual({ UserIds: [MEMBERS.bob], Media: [
    { MediaType: 'movie', TmdbId: 77338, Title: 'Intouchables', PosterPath: null, Season: null },
  ] });
  await expect(page.getByRole('group', { name: 'Intouchables' })).toContainText('Aucun propriétaire');
});

test('moderation: hide a review, resolve a report with a note, delete after a confirmation', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/moderation');

  // Open reports first, oldest first.
  await expect(page.getByRole('radio', { name: 'Ouverts (2)' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => page.getByRole('group').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Général (sans titre)', 'The Bear · S2E1']);
  await expect(page.getByRole('group', { name: 'Général (sans titre)' })).toContainText('Compte / accès · Emma');
  // Filed from the episode's page (JellyCrowd 1.11): named with its season and episode, a link to that page.
  const bear = page.getByRole('group', { name: 'The Bear · S2E1' });
  await expect(bear.getByRole('link', { name: 'Ouvrir la page de « The Bear · S2E1 »' })).toHaveAttribute('href', '/item/ep-bear-s2e1');
  await shot(page, 'admin-moderation');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-moderation-phone');
  await page.setViewportSize(DESKTOP);
  await bear.getByRole('textbox', { name: 'Note au membre pour « The Bear · S2E1 »' }).fill('Sous-titres resynchronisés.');
  await bear.getByRole('button', { name: 'Résoudre : The Bear · S2E1' }).click();
  await expect(notice(page)).toContainText('Signalement résolu : Djamel en est prévenu.');
  await expect(page.getByRole('radio', { name: 'Ouverts (1)' })).toBeVisible();
  const resolve = rec.jellycrowd.find((c) => c.path.endsWith('/Resolve'));
  expect([resolve?.path, resolve?.body]).toEqual([`/JellyCrowd/Reports/${hex('f1')}/Resolve`, { Response: 'Sous-titres resynchronisés.' }]);
  await page.getByRole('radio', { name: 'Traités (2)' }).click();
  await expect(page.getByRole('group', { name: 'The Bear · S2E1' })).toContainText('↳ Sous-titres resynchronisés.');

  // Reviews: hide one.
  await page.getByRole('tab', { name: 'Avis' }).click();
  const review = page.getByRole('group', { name: 'Severance (Série)' });
  await review.getByRole('button', { name: 'Masquer : Severance (Série), Chloé' }).click();
  await expect(notice(page)).toContainText('Avis masqué.');
  await expect(review).toContainText('Masquée');
  await expect(review.getByRole('button', { name: /^Afficher/ })).toBeVisible();
  expect(rec.jellycrowd.filter((c) => c.path.startsWith('/JellyCrowd/Comments/') && c.method === 'POST').map((c) => c.path))
    .toEqual([`/JellyCrowd/Comments/${hex('c2')}/Hide`]);
  await expect(page.getByRole('group', { name: 'Film #536869' })).toContainText('Masquée');
  await shot(page, 'admin-moderation-reviews');

  // Deleting a review asks first.
  await page.getByRole('group', { name: 'Dune : Deuxième partie (Film)' }).getByRole('button', { name: /^Supprimer/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer l’avis' });
  await expect(dialog).toContainText('Supprimer l’avis de Bob sur « Dune : Deuxième partie (Film) » ?');
  await dialog.getByRole('button', { name: 'Supprimer' }).click();
  await expect(notice(page)).toContainText('Avis supprimé.');
  await expect(page.getByRole('group', { name: 'Dune : Deuxième partie (Film)' })).toHaveCount(0);
});


test('moderation, light theme: a report filed from an episode\'s page opens it', async ({ page, mock }) => {
  await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/moderation');
  const link = page.getByRole('group', { name: 'The Bear · S2E1' }).getByRole('link', { name: 'Ouvrir la page de « The Bear · S2E1 »' });
  await expect(link).toBeVisible();
  await shot(page, 'admin-moderation-light');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-moderation-light-phone');
  await link.click();
  await expect(page).toHaveURL(/\/item\/ep-bear-s2e1$/);
  await expect(page.getByRole('heading', { name: 'Bœuf' })).toBeVisible();
});
test('polls: results, create one, then close it', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/polls');
  const october = page.getByRole('group', { name: 'Quelle soirée ciné en octobre ?' });
  await expect(october).toContainText('Amis');
  await expect(october).toContainText('3 votants');
  await expect(october).toContainText('Votants : Bob, Chloé');
  await expect(october).toContainText('N’ont pas répondu : Djamel');
  // Votes cast: no editing any more.
  await expect(october.getByRole('button', { name: /^Modifier/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Nouveau sondage' }).click();
  await page.getByRole('textbox', { name: 'Question' }).fill('Quel jour pour la soirée ?');
  await page.getByRole('textbox', { name: 'Réponse 1' }).fill('Vendredi');
  await page.getByRole('textbox', { name: 'Réponse 2' }).fill('Samedi');
  await page.getByRole('button', { name: 'Ajouter une réponse' }).click();
  await page.getByRole('textbox', { name: 'Réponse 3' }).fill('Dimanche');
  await page.getByRole('checkbox', { name: 'Famille' }).click();
  // The browser's own day-and-time picker (20/10/2026: it was typed).
  await page.getByLabel('Date de clôture (facultative)').fill('2026-12-31T20:00');
  await shot(page, 'admin-polls-editor');
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(notice(page)).toContainText('Sondage publié');
  const create = rec.jellycrowd.find((c) => c.method === 'POST' && c.path === '/JellyCrowd/Polls');
  // Models/PollDto.cs; the deadline typed in Paris time, sent in UTC.
  expect(create?.body).toEqual({
    Question: 'Quel jour pour la soirée ?', Options: ['Vendredi', 'Samedi', 'Dimanche'], MultiChoice: false, ShowResults: true,
    ClosesAt: '2026-12-31T19:00:00.000Z', GroupIds: [hex('91')],
  });

  const poll = page.getByRole('group', { name: 'Quel jour pour la soirée ?' });
  await expect(poll).toContainText('Famille');
  await expect(poll).toContainText('Se clôt le 31/12/2026 20:00');
  await poll.getByRole('button', { name: 'Clore : Quel jour pour la soirée ?' }).click();
  await expect(notice(page)).toContainText('« Quel jour pour la soirée ? » est clos.');
  await expect(poll).toContainText('Sondage clos');
  await expect(poll.getByRole('button', { name: /^Rouvrir/ })).toBeVisible();
  expect(rec.jellycrowd.filter((c) => c.path.endsWith('/Close')).length).toBe(1);
  await shot(page, 'admin-polls');
});

test('Stockage in Utilisateurs (the Quotas page went there, 20/10/2026): used, reserved, the quota; over it, only those', async ({ page, mock }) => {
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  // The former address: Utilisateurs, the most storage first; a member without a request last.
  await page.goto('/admin/quotas');
  await expect(page).toHaveURL(/\/admin\/users$/);
  const table = page.getByRole('table', { name: 'Utilisateurs' });
  const names = () => table.getByRole('row').evaluateAll((rows) => rows.slice(1).map((r) => r.getAttribute('aria-label')));
  await expect.poll(names).toEqual(['Chloé', 'Bob', 'Djamel', 'Emma', 'Alice']);
  await expect(table.getByRole('columnheader', { name: 'Trier par Stockage' })).toHaveAttribute('aria-sort', 'descending');
  const bob = table.getByRole('row', { name: 'Bob' });
  await expect(bob).toContainText('120,4 Gio / 200,0 Gio');
  await expect(bob).toContainText('+ jusqu’à 30,0 Gio réservés');
  await expect(bob.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
  await expect(bob.getByRole('progressbar')).toHaveAttribute('aria-label', /^Bob\s:\s120,4\sGio utilisés et jusqu’à 30,0\sGio réservés, sur 200,0\sGio$/);
  await expect(table.getByRole('row', { name: 'Chloé' })).toContainText('Quota dépassé');
  await expect(table.getByRole('row', { name: 'Djamel' })).toContainText('64,2 Gio · illimité');
  await expect(table.getByRole('row', { name: 'Djamel' }).getByRole('progressbar')).toHaveCount(0);
  // No adaptive tier any more (09/12/2026): nothing beside the figures.
  await expect(table.getByRole('row', { name: 'Emma' })).not.toContainText('Stockage bonus');
  await expect(table.getByRole('row', { name: 'Alice' })).toContainText('Aucune demande');
  await expect(page.getByText('Quota par défaut : 200,0 Gio (Utilisateurs › Stockage).')).toBeVisible();
  await expect(page.getByText(/Le réservé est une estimation haute/)).toBeVisible();
  await shot(page, 'admin-users-storage');

  // "Au-dessus du quota": only those, kept in the address (the dashboard's alert leads there).
  const over = page.getByRole('checkbox', { name: 'Au-dessus du quota (1)' });
  await over.click();
  await expect(page).toHaveURL(/over=1/);
  await expect.poll(names).toEqual(['Chloé']);
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-users-storage-phone');
  await page.setViewportSize(DESKTOP);
  await over.click();
  await expect(page).not.toHaveURL(/over=1/);
  await expect.poll(names).toHaveLength(5);
});

test('Stockage, light theme', async ({ page, mock }) => {
  await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/quotas');
  await expect(page.getByRole('table', { name: 'Utilisateurs' }).getByRole('row', { name: 'Chloé' })).toContainText('Quota dépassé');
  await page.getByRole('table', { name: 'Utilisateurs' }).scrollIntoViewIfNeeded();
  await shot(page, 'admin-users-storage-light');
  await page.setViewportSize(PHONE);
  await page.getByRole('table', { name: 'Utilisateurs' }).scrollIntoViewIfNeeded();
  await shot(page, 'admin-users-storage-light-phone');
});

test('statistics: overview, now playing, a member’s page, periods', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/stats');
  await expect(page.getByRole('group', { name: 'En cours de lecture' })).toContainText('Severance · S1E5');
  await expect(page.getByRole('group', { name: 'Lectures : 142' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Temps de visionnage : 123 h' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Bibliothèque (films · séries · épis) : 412 · 58 · 2310' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Lectures par jour, du 2026-09-02 au 2026-10-01/ })).toBeVisible();
  await expect(page.getByText('Données enregistrées depuis le 14/03/2026')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Top séries' })).toContainText('Severance');
  expect(rec.jellycrowd.find((c) => c.path === '/JellyCrowd/Stats/Overview')?.query.get('windowDays')).toBe('30');
  await shot(page, 'admin-stats');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-stats-phone');
  await page.setViewportSize(DESKTOP);

  await page.getByRole('radio', { name: '7 j' }).click();
  await expect(page).toHaveURL(/days=7/);
  await expect.poll(() => rec.jellycrowd.filter((c) => c.path === '/JellyCrowd/Stats/Overview').map((c) => c.query.get('windowDays'))).toEqual(['30', '7']);

  await page.getByRole('link', { name: 'Statistiques de Bob' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/stats/${MEMBERS.bob}\\?days=7$`));
  await expect(page.getByRole('heading', { name: 'Statistiques de Bob' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Demandes : 3' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Activité récente' })).toContainText('Dune : Deuxième partie');
  expect(rec.jellycrowd.find((c) => c.path === `/JellyCrowd/Stats/User/${MEMBERS.bob}`)?.query.get('windowDays')).toBe('7');
  await shot(page, 'admin-stats-member');
});

test('médias in lines (20/10/2026): the biggest first, by title or by the last watched; when it was; the weight of the ticks', async ({ page, mock }) => {
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/media');
  const list = page.getByRole('list', { name: 'Médias' });
  const titles = () => list.locator(':scope > [role=listitem]').evaluateAll((els) => els.map((e) => e.querySelector('[role=group]')?.getAttribute('aria-label')));
  await expect.poll(titles).toEqual(['Game of Thrones', 'Severance', 'Le Fabuleux Destin d’Amélie Poulain', 'Intouchables']);
  // "Vu": the day itself for a screen reader; "Jamais" for what nobody watched.
  const severance = page.getByRole('group', { name: 'Severance', exact: true });
  await expect(severance.getByLabel(/^Vu pour la dernière fois le 30 sept\. 2026/)).toBeVisible();
  await expect(page.getByRole('group', { name: 'Game of Thrones', exact: true })).toContainText('Jamais');
  await page.getByRole('button', { name: 'Trier par Vu' }).click();
  await expect(page).toHaveURL(/sort=played/);
  await expect.poll(titles).toEqual(['Severance', 'Intouchables', 'Game of Thrones', 'Le Fabuleux Destin d’Amélie Poulain']);
  await page.getByRole('button', { name: 'Trier par Titre' }).click();
  await expect.poll(titles).toEqual(['Game of Thrones', 'Intouchables', 'Le Fabuleux Destin d’Amélie Poulain', 'Severance']);
  await page.getByRole('button', { name: 'Trier par Taille' }).click();
  await expect(page).not.toHaveURL(/sort=/);
  // One library at a time (kept in the address); the tabs count within it.
  await page.getByRole('button', { name: /^Bibliothèque\s?:/ }).click();
  await page.getByRole('radio', { name: 'Séries (2)' }).click();
  await expect(page).toHaveURL(/library=lib-series/);
  await expect.poll(titles).toEqual(['Game of Thrones', 'Severance']);
  await expect(page.getByRole('radio', { name: 'Tous (2)' })).toBeVisible();
  await shot(page, 'admin-media-library');
  await page.getByRole('button', { name: /^Bibliothèque\s?:/ }).click();
  await page.getByRole('radio', { name: 'Toutes les bibliothèques' }).click();
  await expect(page).not.toHaveURL(/library=/);
  // The bar says what the ticks weigh.
  await page.getByRole('checkbox', { name: 'Sélectionner Game of Thrones' }).click();
  await page.getByRole('checkbox', { name: 'Sélectionner Intouchables' }).click();
  await expect(page.getByRole('region', { name: 'Donner, retirer ou supprimer la sélection' })).toContainText('2 sélectionnés · 35,3 Gio');
  // A phone: the order from a menu.
  await page.setViewportSize(PHONE);
  await expect(page.getByRole('button', { name: 'Trier par Taille' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Trier par/ }).click();
  await page.getByRole('radio', { name: 'Dernière lecture' }).click();
  await expect(page).toHaveURL(/sort=played/);
  await expect(page.getByRole('group', { name: 'Intouchables', exact: true })).toContainText('4,1 Gio · vu il y a');
  await shot(page, 'admin-media-sorted-phone');
  await page.setViewportSize(DESKTOP);
});

test('médias: deleting asks yes or no, then the media leaves the list; a show is deleted whole', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/media?orphans=1');
  await expect(page.getByRole('radio', { name: 'Sans propriétaire (2)' })).toHaveAttribute('aria-checked', 'true');
  const title = 'Le Fabuleux Destin d’Amélie Poulain';
  const amelie = page.getByRole('group', { name: title });
  await expect(amelie).toContainText('8,4 Gio');
  const deletes = () => rec.jellycrowd.filter((c) => c.path.startsWith('/JellyCrowd/Maintenance/Media/'));
  await amelie.getByRole('checkbox', { name: `Sélectionner ${title}` }).click();
  const bar = page.getByRole('region', { name: 'Donner, retirer ou supprimer la sélection' });

  // "Non" sends nothing; nothing to type.
  await bar.getByRole('button', { name: 'Supprimer' }).click();
  const dialog = page.getByRole('dialog', { name: `Supprimer « ${title} » ?` });
  await expect(dialog).toContainText('8,4 Gio');
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await shot(page, 'admin-media-confirm');
  await dialog.getByRole('button', { name: 'Non', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(deletes()).toEqual([]);

  // "Oui, supprimer": deleted, gone from the list (read again: it does not come back).
  await bar.getByRole('button', { name: 'Supprimer' }).click();
  await dialog.getByRole('button', { name: 'Oui, supprimer' }).click();
  await expect(notice(page)).toContainText(`« ${title} » a été supprimé`);
  await expect(amelie).toHaveCount(0);

  // A show's line deletes it whole: its show item, not each season.
  const got = page.getByRole('group', { name: 'Game of Thrones' });
  await got.getByRole('checkbox', { name: 'Sélectionner Game of Thrones' }).click();
  await bar.getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('dialog', { name: 'Supprimer « Game of Thrones » ?' }).getByRole('button', { name: 'Oui, supprimer' }).click();
  await expect(got).toHaveCount(0);
  expect(deletes().map((c) => `${c.method} ${c.path}`)).toEqual([
    `POST /JellyCrowd/Maintenance/Media/${hex('e1')}/Delete`, `POST /JellyCrowd/Maintenance/Media/${hex('e4')}/Delete`,
  ]);
  await expect(page.getByRole('radio', { name: 'Sans propriétaire (0)' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Tous (2)' })).toBeVisible();
  await shot(page, 'admin-media');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-media-phone');
  await page.setViewportSize(DESKTOP);
});

test('médias, « Doublons »: each file and who placed it; an episode\'s copy deleted after yes, a movie\'s never', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/media');
  await page.getByRole('radio', { name: 'Doublons (2)' }).click();
  await expect(page).toHaveURL(/view=duplicates/);
  const episode = page.getByRole('group', { name: 'The Leftovers · S1E10 · Le retour du fils prodige' });
  const copy = 'The Leftovers S01E10 1080p AMZN WEB-DL DD 5 1 H 264-playWEB.mkv';
  await expect(episode).toContainText('2 fichiers');
  await expect(episode.getByRole('listitem', { name: copy })).toContainText('3,8 Gio · arrivé le 19/10/2026');
  await expect(episode.getByRole('listitem', { name: copy })).toContainText('copie à part');
  await expect(episode.getByRole('listitem', { name: /^The\.Leftovers\.2014/ })).toContainText('Sonarr');
  await expect(episode.getByRole('button')).toHaveCount(1);
  const movie = page.getByRole('group', { name: 'Là-haut' });
  await expect(movie).toContainText('/media/movies/Up (2009)/Up (2009) - 720p.mkv');
  await expect(movie).toContainText('supprime la copie à la main');
  await expect(movie.getByRole('button')).toHaveCount(0);
  await shot(page, 'admin-media-duplicates');

  // "Non" sends nothing.
  const remove = episode.getByRole('button', { name: `Supprimer le fichier ${copy}` });
  await remove.click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer ce fichier ?' });
  await expect(dialog).toContainText(copy);
  await dialog.getByRole('button', { name: 'Non', exact: true }).click();
  expect(rec.duplicates.deleted).toEqual([]);

  // Refused (the list changed meanwhile, or a scan): said, nothing gone.
  rec.duplicates.deleteFails = 409;
  await remove.click();
  await dialog.getByRole('button', { name: 'Oui, supprimer' }).click();
  await expect(page.getByRole('alert')).toContainText('ne peut pas être supprimé maintenant');
  await expect(episode).toBeVisible();

  // "Oui, supprimer": deleted, the episode leaves the list.
  await remove.click();
  await dialog.getByRole('button', { name: 'Oui, supprimer' }).click();
  await expect(notice(page)).toContainText('Fichier supprimé.');
  await expect(episode).toHaveCount(0);
  expect(rec.duplicates.deleted).toEqual(['dup-copy']);
  await expect(page.getByRole('radio', { name: 'Doublons (1)' })).toHaveAttribute('aria-checked', 'true');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-media-duplicates-phone');
  await page.setViewportSize(DESKTOP);
});

test('médias, « Doublons », light theme', async ({ page, mock }) => {
  await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/media?view=duplicates');
  await expect(page.getByRole('radio', { name: 'Doublons (2)' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: /^Supprimer le fichier/ })).toBeVisible();
  await shot(page, 'admin-media-duplicates-light');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-media-duplicates-light-phone');
});

test('médias, light theme: a show unfolded, a season ticked', async ({ page, mock }) => {
  await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/media');
  const severance = page.getByRole('group', { name: 'Severance', exact: true });
  await severance.getByRole('button', { name: 'Voir la saison' }).click();
  await severance.getByRole('checkbox', { name: 'Sélectionner Severance - Saison 1' }).click();
  await expect(page.getByRole('region', { name: 'Donner, retirer ou supprimer la sélection' })).toContainText('1 sélectionné');
  await shot(page, 'admin-media-light');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-media-light-phone');
});

test(`announcement with an end (${brand.name}'s own, 19/10/2026): its last day picked, sent as the next midnight; not with JellyCrowd's server`, async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/');
  await page.getByRole('button', { name: /^Annonce et sondages/ }).click();
  const panel = page.getByRole('dialog', { name: 'Annonce' });
  await panel.getByRole('button', { name: 'Modifier l’annonce' }).click();
  await expect(panel.getByText('Après ce jour, l’annonce disparaît pour tout le monde.', { exact: false })).toBeVisible();
  await panel.getByLabel('Jusqu’au (inclus, facultatif)').fill('2030-01-15');
  await shot(page, 'admin-announcement-until');
  await panel.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(panel.getByRole('status')).toContainText('Annonce enregistrée.');
  const sent = rec.jellycrowd.find((c) => c.path.endsWith('/Settings/Announcement'))?.body as { EndsAt?: string };
  // The browser is at Paris time (playwright.config.ts): the 15th's end, its next midnight there.
  expect(sent?.EndsAt).toBe('2030-01-15T23:00:00.000Z');
});

test('announcement, edited in its popup: the current one, then a new text sent with its audience', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/');
  await page.getByRole('button', { name: /^Annonce et sondages/ }).click();
  const panel = page.getByRole('dialog', { name: 'Annonce' });
  await expect(panel.getByText('Maintenance du serveur samedi à 22 h.')).toBeVisible();
  await panel.getByRole('button', { name: 'Modifier l’annonce' }).click();
  const text = panel.getByRole('textbox', { name: 'Texte de l’annonce' });
  await expect(text).toHaveValue('Maintenance du serveur samedi à 22 h.');
  await expect(panel.getByRole('radio', { name: 'Jaune (attention)' })).toHaveAttribute('aria-checked', 'true');
  await expect(panel.getByRole('checkbox', { name: 'Amis' })).toHaveAttribute('aria-checked', 'false');
  // While typing, a stray Escape or click beside keeps the panel (and the text).
  await text.fill('Nouveaux films ce week-end !');
  await page.keyboard.press('Escape');
  await page.mouse.click(1200, 80);
  await expect(text).toHaveValue('Nouveaux films ce week-end !');
  await panel.getByRole('radio', { name: 'Vert (info)' }).click();
  await panel.getByRole('checkbox', { name: 'Amis' }).click();
  await shot(page, 'admin-announcement');
  await page.setViewportSize(PHONE);
  await expect(text).toHaveValue('Nouveaux films ce week-end !');
  await shot(page, 'admin-announcement-phone');
  await page.setViewportSize(DESKTOP);
  await panel.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(panel.getByRole('status')).toContainText('Annonce enregistrée.');
  await expect(panel.getByText('Nouveaux films ce week-end !')).toBeVisible();
  await expect(panel.getByText('Annonce · Information')).toBeVisible();
  expect(rec.jellycrowd.find((c) => c.path === '/JellyCrowd/Settings/Announcement')?.body)
    .toEqual({ Text: 'Nouveaux films ce week-end !', Level: 'green', GroupIds: [hex('92')], EndsAt: null });

  // "Annuler": nothing sent.
  await panel.getByRole('button', { name: 'Modifier l’annonce' }).click();
  await expect(panel.getByRole('checkbox', { name: 'Amis' })).toHaveAttribute('aria-checked', 'true');
  await panel.getByRole('textbox', { name: 'Texte de l’annonce' }).fill('Brouillon');
  await panel.getByRole('button', { name: 'Annuler' }).click();
  await expect(panel.getByText('Nouveaux films ce week-end !')).toBeVisible();
  expect(rec.jellycrowd.filter((c) => c.path === '/JellyCrowd/Settings/Announcement')).toHaveLength(1);
});
