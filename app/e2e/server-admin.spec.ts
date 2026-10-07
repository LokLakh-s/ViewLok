// The server's administration, jellyfin-web's dashboard in ViewLok (asked 10/10/2026: "je ne veux plus avoir à
// utiliser jellyfin-web"; docs/PARITE-TABLEAU-DE-BORD.md): the side menu in groups, the dashboard, Général, Marque,
// Appareils, Activité, Clés d'API, Journaux du serveur and Tâches planifiées, against Jellyfin 12.1's routes
// (mocked in e2e/serverAdmin.ts).

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { displayPreferencesMock } from './display-preferences-mocks';
import { shot, test } from './harness';
import { seedSession, type Recorded } from './mocks';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const calls = (rec: Recorded, method: string, path: string | RegExp) =>
  rec.server.filter((c) => c.method === method && (typeof path === 'string' ? c.path === path : path.test(c.path)));

async function open(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
}

test('the menu: groups beside the page on a computer; on a phone, the first page, each page linking back', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/requests', 'Demandes');
  const menu = page.getByRole('navigation', { name: 'Sections de l’administration' });
  // Regrouped on 20/10/2026 (lib/adminMenu.ts) in four groups; Lecture and Extensions added on 21/10/2026.
  for (const group of ['Au quotidien', 'Membres', 'Suivi', 'Réglages']) await expect(menu.getByRole('list', { name: group })).toBeVisible();
  await expect(menu.getByRole('list', { name: 'Au quotidien' }).getByRole('link')).toContainText(['Tableau de bord', 'Demandes', 'Médias', 'Modération', 'Sondages']);
  await expect(menu.getByRole('list', { name: 'Membres' }).getByRole('link')).toContainText(['Utilisateurs', 'Appareils', 'Statistiques']);
  await expect(menu.getByRole('list', { name: 'Suivi' }).getByRole('link')).toContainText(['Journaux', 'Tâches planifiées']);
  await expect(menu.getByRole('list', { name: 'Réglages' }).getByRole('link')).toContainText([`Réglages de ${brand.name}`, 'Serveur Jellyfin', 'Marque', 'Bibliothèques', 'Lecture', 'Extensions', 'Clés d’API']);
  await expect(menu.getByRole('link', { name: 'Demandes' })).toHaveAttribute('aria-current', 'page');
  await menu.getByRole('link', { name: 'Tâches planifiées' }).click();
  await expect(page.getByRole('heading', { name: 'Tâches planifiées', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Tâches planifiées' })).toHaveAttribute('aria-current', 'page');
  await shot(page, 'admin-server-menu');

  await page.setViewportSize(PHONE);
  await page.goto('/admin');
  await expect(page.getByRole('navigation', { name: 'Sections de l’administration' }).getByRole('link', { name: 'Clés d’API' })).toBeVisible();
  await shot(page, 'admin-server-menu-phone');
  await page.getByRole('link', { name: 'Clés d’API' }).click();
  await expect(page.getByRole('heading', { name: 'Clés d’API', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sections de l’administration' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Administration', exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin$/);
});

test('the dashboard: the server, its titles, running tasks, sessions with their controls, activity and alerts, paths', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/server', 'Tableau de bord');
  const server = page.getByRole('region', { name: 'Serveur' });
  await expect(server).toContainText('Le salon');
  await expect(server).toContainText('12.1.0');
  await expect(page.getByRole('region', { name: 'Titres' })).toContainText('1 243');
  await expect(page.getByRole('region', { name: 'Tâches en cours' }).getByRole('progressbar', { name: 'Analyser la médiathèque' })).toHaveAttribute('aria-valuenow', '42');
  const sessions = page.getByRole('region', { name: 'Appareils actifs' });
  const tv = sessions.getByRole('group', { name: /^Salon/ });
  await expect(tv).toContainText('Lost');
  await expect(tv).toContainText('1×01 · Pilote');
  await expect(tv).toContainText('Transcodage');
  await expect(sessions.getByRole('group', { name: /Pixel 8/ })).toHaveCount(0); // inactive for 15 minutes
  await expect(page.getByRole('region', { name: 'Alertes' })).toContainText('a échoué');
  await expect(page.getByRole('region', { name: 'Activité' })).toContainText('Bob lit Lost sur Salon');
  await expect(page.getByRole('region', { name: 'Chemins' })).toContainText('850,0 Gio utilisés sur 950,0 Gio (89 %)');
  await shot(page, 'admin-server-dashboard');

  await tv.getByRole('button', { name: /^Comment Salon/ }).click();
  const info = page.getByRole('dialog', { name: 'Transcodage' });
  await expect(info).toContainText('8.2 Mbps TS H264 AAC 1920×1080');
  await expect(info).toContainText('Le codec vidéo n’est pas pris en charge');
  await expect(info).toContainText('Accélération matérielle : nvenc');
  await info.getByRole('button', { name: 'Fermer' }).click();
  await tv.getByRole('button', { name: /^Envoyer un message à Salon/ }).click();
  const message = page.getByRole('dialog', { name: /^Message pour Salon/ });
  await message.getByRole('textbox', { name: 'Texte du message' }).fill('On coupe à minuit !');
  await message.getByRole('button', { name: 'Envoyer' }).click();
  await expect(message).toHaveCount(0);
  expect(calls(rec, 'POST', '/Sessions/sess-tv/Message').map((c) => c.body)).toEqual([{ Header: '', Text: 'On coupe à minuit !', TimeoutMs: 5000 }]);
  await tv.getByRole('button', { name: /^Mettre en pause sur Salon/ }).click();
  await expect.poll(() => calls(rec, 'POST', '/Sessions/sess-tv/Playing/PlayPause').length).toBe(1);

  await server.getByRole('button', { name: 'Scanner toutes les bibliothèques' }).click();
  await expect(server).toContainText('Le scan de toutes les bibliothèques a commencé');
  expect(calls(rec, 'POST', '/Library/Refresh')).toHaveLength(1);
  await server.getByRole('button', { name: 'Redémarrer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Redémarrer' }).click();
  await expect(server).toContainText('Le serveur a redémarré.', { timeout: 20_000 });
  expect(calls(rec, 'POST', '/System/Restart')).toHaveLength(1);

  await page.setViewportSize(PHONE);
  await shot(page, 'admin-server-dashboard-phone');
});

test('Général: only what changed is saved, over the configuration read again; a path picked in the server\'s folders', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/general', 'Serveur Jellyfin');
  await expect(page.getByRole('textbox', { name: 'Nom du serveur' })).toHaveValue('Le salon');
  await expect(page.getByRole('button', { name: 'Langue d’affichage préférée : Français' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Tâches de scan de bibliothèque en parallèle' })).toHaveValue('');
  await shot(page, 'admin-server-general');

  await page.getByRole('textbox', { name: 'Tâches de scan de bibliothèque en parallèle' }).fill('2,5');
  await expect(page.getByRole('alert').first()).toContainText('Ce n’est pas une valeur possible ici.');
  await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Tâches de scan de bibliothèque en parallèle' }).fill('2');
  await page.getByRole('textbox', { name: 'Nom du serveur' }).fill('La cabane');
  await page.getByRole('checkbox', { name: 'Activer la connexion rapide sur ce serveur' }).click();

  await page.getByRole('button', { name: 'Parcourir : Chemin du cache' }).click();
  const browser = page.getByRole('dialog', { name: 'Chemin du cache' });
  await expect(browser.getByRole('list', { name: 'Contenu du dossier' })).toContainText('films');
  await browser.getByRole('button', { name: 'cache' }).click();
  await expect(browser.getByRole('textbox', { name: 'Chemin' })).toHaveValue('/media/cache');
  await browser.getByRole('button', { name: 'Choisir ce chemin' }).click();
  await expect(page.getByRole('textbox', { name: 'Chemin du cache' })).toHaveValue('/media/cache');
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('4 modifications');

  // Meanwhile, someone else changes another setting: it must survive the save.
  rec.serverState.config = { ...rec.serverState.config, LogFileRetentionDays: 9 };
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  const saved = calls(rec, 'POST', '/System/Configuration').map((c) => c.body as Record<string, unknown>);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ ServerName: 'La cabane', QuickConnectAvailable: false, LibraryScanFanoutConcurrency: 2, CachePath: '/media/cache', LogFileRetentionDays: 9,
    MetadataPath: '/config/metadata', PluginRepositories: [{ Name: 'Jellyfin Stable', Url: 'https://repo.jellyfin.org/files/plugin/manifest.json', Enabled: true }] });
});

test('Marque: the disclaimer and the splash screen switch saved with the rest kept; the custom image deleted', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/branding', 'Marque');
  await expect(page.getByRole('textbox', { name: 'Avertissement de connexion' })).toHaveValue('Serveur privé.');
  await page.getByRole('textbox', { name: 'Avertissement de connexion' }).fill('Réservé aux amis.');
  await page.getByRole('checkbox', { name: 'Afficher l’image de l’écran de démarrage' }).click();
  await shot(page, 'admin-server-branding');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  expect(calls(rec, 'POST', '/System/Configuration/branding').map((c) => c.body)).toEqual([
    { LoginDisclaimer: 'Réservé aux amis.', CustomCss: '', SplashscreenEnabled: true, SplashscreenLocation: '/config/splash.png' },
  ]);
  await page.getByRole('button', { name: 'Supprimer l’image personnalisée' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer l’image personnalisée' }).click();
  await expect(page.getByText('Image personnalisée supprimée.')).toBeVisible();
  expect(calls(rec, 'DELETE', '/Branding/Splashscreen')).toHaveLength(1);
});

test(`the dashboard with ${brand.name}’s server (20/10/2026): the members over their quota first, ${brand.name}’s tasks and « Lancer »`, async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/server', 'Tableau de bord');
  const over = page.getByRole('alert').filter({ hasText: 'au-dessus' });
  await expect(over).toContainText('1 membre au-dessus de son quota : Chloé.');
  const tasks = page.getByRole('region', { name: `Tâches de ${brand.name}` });
  await expect(tasks.getByRole('listitem')).toHaveText([/^Demandes en attente de sortie/, /^Suppressions/, /^Genres des séries/, /^Vérification des chaînes de TV/]);
  await expect(tasks.getByRole('listitem', { name: 'Suppressions' })).toContainText('Dernier passage il y a 12 min · prochain dans 3 min');
  const genres = tasks.getByRole('listitem', { name: 'Genres des séries' });
  await expect(genres).toContainText('Dernier passage en échec : OMDb: 401');
  await expect(tasks.getByRole('listitem', { name: 'Vérification des chaînes de TV' })).toContainText('Pas encore passée depuis le démarrage');
  await shot(page, 'admin-server-dashboard-lokview');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-server-dashboard-lokview-phone');
  await page.setViewportSize(DESKTOP);

  await genres.getByRole('button', { name: 'Lancer : Genres des séries' }).click();
  await expect(tasks).toContainText('« Genres des séries » lancée.');
  await tasks.scrollIntoViewIfNeeded();
  await shot(page, 'admin-server-dashboard-lokview-tasks');
  await expect(genres).toContainText('En cours…');
  await expect(genres.getByRole('button', { name: 'Lancer : Genres des séries' })).toBeDisabled();
  expect(rec.lokviewTasks.runs).toEqual(['genres']);

  // The alert leads to those members in Utilisateurs.
  await over.getByRole('link', { name: 'Voir dans Utilisateurs' }).click();
  await expect(page).toHaveURL(/\/admin\/users\?over=1$/);
  await expect(page.getByRole('table', { name: 'Utilisateurs' }).getByRole('row')).toHaveCount(2);
});

test(`the dashboard with ${brand.name}’s server, light theme`, async ({ page, mock }) => {
  await page.setViewportSize(PHONE);
  await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/server', 'Tableau de bord');
  await expect(page.getByRole('alert').filter({ hasText: 'au-dessus' })).toBeVisible();
  await shot(page, 'admin-server-dashboard-lokview-light-phone');
  const tasks = page.getByRole('region', { name: `Tâches de ${brand.name}` });
  await tasks.scrollIntoViewIfNeeded();
  await shot(page, 'admin-server-dashboard-lokview-tasks-light-phone');
});

test('Appareils: renamed, deleted, all deleted but this one; Activité: its views and filters', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/devices', 'Appareils');
  const table = page.getByRole('table', { name: 'Appareils' });
  await expect(table.getByRole('row')).toHaveCount(5);
  await expect(table.getByRole('row', { name: 'Firefox' })).toContainText('Cet appareil');
  await expect(table.getByRole('row', { name: 'Firefox' }).getByRole('button', { name: 'Supprimer Firefox' })).toBeDisabled();
  await shot(page, 'admin-server-devices');

  await table.getByRole('button', { name: 'Renommer Salon' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Nom d’affichage' }).fill('Télé du salon');
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(table.getByRole('row', { name: 'Télé du salon' })).toBeVisible();
  expect(calls(rec, 'POST', '/Devices/Options').map((c) => [c.query.get('id'), c.body])).toEqual([['dev-tv', { DeviceId: 'dev-tv', CustomName: 'Télé du salon' }]]);

  await page.getByRole('textbox', { name: 'Chercher un appareil, une appli, un membre' }).fill('pixel');
  await expect(table.getByRole('row')).toHaveCount(2);
  await page.getByRole('textbox', { name: 'Chercher un appareil, une appli, un membre' }).fill('');
  await page.getByRole('button', { name: 'Supprimer tous les appareils' }).click();
  await expect(page.getByRole('dialog')).toContainText('Supprimer les 3 appareils, sauf celui-ci ?');
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer tous les appareils' }).click();
  await expect(page.getByText('Appareils supprimés, sauf celui-ci.')).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(2);
  expect(calls(rec, 'DELETE', '/Devices').map((c) => c.query.get('id')).sort()).toEqual(['dev-phone', 'dev-tv', 'dev-web']);

  // Jellyfin's activity: a tab of Journaux since 20/10/2026.
  await page.getByRole('navigation', { name: 'Sections de l’administration' }).getByRole('link', { name: 'Journaux' }).click();
  await page.getByRole('navigation', { name: 'Journaux : pages' }).getByRole('link', { name: 'Activité de Jellyfin' }).click();
  await expect(page.getByRole('navigation', { name: 'Sections de l’administration' }).getByRole('link', { name: 'Journaux' })).toHaveAttribute('aria-current', 'page');
  const log = page.getByRole('table', { name: 'Activité' });
  await expect(log.getByRole('row')).toHaveCount(5);
  await expect(log.getByRole('row', { name: 'Bob lit Lost sur Salon' })).toContainText('Bob');
  await expect(log.getByRole('row', { name: 'Bob lit Lost sur Salon' }).getByRole('link', { name: /Ouvrir le média/ })).toHaveAttribute('href', '/item/e0e0');
  await shot(page, 'admin-server-activity');
  await page.getByRole('radio', { name: 'Système' }).click();
  await expect(page).toHaveURL(/view=system/);
  await expect(log.getByRole('row')).toHaveCount(3);
  await page.getByRole('button', { name: 'Niveau : Tous les niveaux' }).click();
  await page.getByRole('radio', { name: 'Erreur' }).click();
  await expect(log.getByRole('row')).toHaveCount(2);
  const last = calls(rec, 'GET', '/System/ActivityLog/Entries').at(-1)!;
  expect([last.query.get('hasUserId'), last.query.get('severity'), last.query.get('sortBy'), last.query.get('sortOrder')]).toEqual(['false', 'Error', 'DateCreated', 'Descending']);
});

test('Appareils (20/10/2026): the app at a glance, tabs by app, a member, the inactive ones deleted after a yes', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/devices', 'Appareils');
  const table = page.getByRole('table', { name: 'Appareils' });
  const tabs = page.getByRole('radiogroup', { name: 'Appareils à afficher' });
  await expect(tabs.getByRole('radio')).toHaveText(['Tous 4', `${brand.name} 2`, 'Applis Jellyfin 1', 'Navigateurs 1', 'Inactifs 30 j 1']);
  await expect(table.getByRole('row', { name: 'Chrome Windows' })).toContainText('Inactif');
  await tabs.getByRole('radio', { name: `${brand.name} 2` }).click();
  await expect(page).toHaveURL(/app=lokview/);
  await expect(table.getByRole('row')).toHaveCount(3);
  await tabs.getByRole('radio', { name: 'Tous 4' }).click();
  await page.getByRole('button', { name: /^Filtrer par membre/ }).click();
  await page.getByRole('radio', { name: 'Chloé', exact: true }).click();
  await expect(page).toHaveURL(/member=/);
  await expect(table.getByRole('row')).toHaveCount(3);
  await shot(page, 'admin-server-devices-filtered');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-server-devices-phone');
  await page.setViewportSize(DESKTOP);

  // Not used for 30 days, never this one: listed in the question; "Annuler" deletes nothing.
  await page.getByRole('button', { name: 'Supprimer l’inactif…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Supprimer l’appareil que personne n’a utilisé depuis 30 jours ?');
  await expect(dialog).toContainText('Chrome Windows · Jellyfin Web · Chloé');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  expect(calls(rec, 'DELETE', '/Devices')).toHaveLength(0);
  await page.getByRole('button', { name: 'Supprimer l’inactif…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.getByText('1 appareil inactif supprimé.')).toBeVisible();
  expect(calls(rec, 'DELETE', '/Devices').map((c) => c.query.get('id'))).toEqual(['dev-web']);
  await expect(page.getByRole('button', { name: 'Supprimer l’inactif…' })).toHaveCount(0);
});

test('Appareils, light theme', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/devices', 'Appareils');
  await expect(page.getByRole('table', { name: 'Appareils' }).getByRole('row', { name: 'Chrome Windows' })).toContainText('Inactif');
  await shot(page, 'admin-server-devices-light');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-server-devices-light-phone');
});

test('Clés d’API: one created for an app, one revoked', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/keys', 'Clés d’API');
  const table = page.getByRole('table', { name: 'Clés d’API' });
  await expect(table.getByRole('row')).toHaveCount(3);
  await page.getByRole('button', { name: 'Nouvelle clé d’API' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelle clé d’API' });
  await dialog.getByRole('textbox', { name: 'Nom de l’appli' }).fill('Radarr');
  await dialog.getByRole('button', { name: 'Créer' }).click();
  await expect(table.getByRole('row', { name: 'Radarr' })).toBeVisible();
  expect(calls(rec, 'POST', '/Auth/Keys').map((c) => c.query.get('app'))).toEqual(['Radarr']);
  await shot(page, 'admin-server-keys');
  await table.getByRole('button', { name: 'Révoquer la clé de Sonarr' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Révoquer la clé' }).click();
  await expect(table.getByRole('row', { name: 'Sonarr' })).toHaveCount(0);
  expect(calls(rec, 'DELETE', /^\/Auth\/Keys\//).map((c) => c.path)).toEqual(['/Auth/Keys/a1b2c3d4e5f60718293a4b5c6d7e8f90']);
});

test('Journaux du serveur: the slow answers warning saved; a log file read', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/server-logs', 'Journaux');
  await expect(page.getByRole('navigation', { name: 'Journaux : pages' }).getByRole('link', { name: 'Fichiers du serveur' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('list', { name: 'Fichiers de journal' }).getByRole('link')).toContainText(['log_20261010.log', 'log_20261009.log']);
  await page.getByRole('textbox', { name: 'Délai d’une réponse lente (ms)' }).fill('800');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Enregistré.')).toBeVisible();
  expect(calls(rec, 'POST', '/System/Configuration').map((c) => (c.body as Record<string, unknown>).SlowResponseThresholdMs)).toEqual([800]);
  await shot(page, 'admin-server-logs');
  await page.getByRole('link', { name: 'log_20261010.log' }).click();
  await expect(page.getByRole('heading', { name: 'log_20261010.log' })).toBeVisible();
  await expect(page.getByText(/Slow HTTP Response from log_20261010\.log/)).toBeVisible();
  await page.getByRole('button', { name: 'Suivre' }).click();
  await expect(page.getByRole('button', { name: 'Ne plus suivre' })).toBeVisible();
  await shot(page, 'admin-server-log-file');
});

test('Tâches planifiées: by category, started and stopped; a task\'s triggers added and removed', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/tasks', 'Tâches planifiées');
  await expect(page.getByRole('region', { name: 'Maintenance' })).toContainText('Nettoyer les journaux');
  const library = page.getByRole('region', { name: 'Médiathèque' });
  await expect(library.getByRole('progressbar', { name: 'Analyser la médiathèque' })).toBeVisible();
  await expect(library).toContainText('(échec)');
  await shot(page, 'admin-server-tasks');
  await page.getByRole('button', { name: 'Lancer « Nettoyer les journaux »' }).click();
  await expect(page.getByRole('button', { name: 'Arrêter « Nettoyer les journaux »' })).toBeVisible();
  await page.getByRole('button', { name: 'Arrêter « Analyser la médiathèque »' }).click();
  await expect.poll(() => calls(rec, 'DELETE', '/ScheduledTasks/Running/scan').length).toBe(1);
  expect(calls(rec, 'POST', '/ScheduledTasks/Running/logs')).toHaveLength(1);

  await page.getByRole('link', { name: 'Extraire les images des chapitres' }).click();
  await expect(page.getByRole('heading', { name: 'Extraire les images des chapitres' })).toBeVisible();
  await expect(page.getByText('ffmpeg exited with code 1')).toBeVisible();
  const triggers = page.getByRole('region', { name: 'Déclencheurs' });
  await expect(triggers).toContainText('Tous les jours à 02:00');
  await expect(triggers).toContainText('Durée maximale : 4 heures');
  await page.getByRole('button', { name: 'Ajouter un déclencheur' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter un déclencheur' });
  await dialog.getByRole('button', { name: 'Type de déclencheur : Tous les jours' }).click();
  await dialog.getByRole('radio', { name: 'Toutes les semaines' }).click();
  await dialog.getByRole('button', { name: 'Jour : dimanche' }).click();
  await dialog.getByRole('radio', { name: 'samedi' }).click();
  await dialog.getByRole('textbox', { name: 'Durée maximale (heures)' }).fill('1');
  await dialog.getByRole('button', { name: 'Ajouter' }).click();
  await expect(triggers).toContainText('Le samedi à 03:00');
  await shot(page, 'admin-server-task');
  await triggers.getByRole('button', { name: 'Supprimer le déclencheur « Tous les jours à 02:00 »' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(triggers).not.toContainText('Tous les jours à 02:00');
  expect(calls(rec, 'POST', '/ScheduledTasks/chapters/Triggers').map((c) => c.body)).toEqual([
    [{ Type: 'DailyTrigger', TimeOfDayTicks: 72_000_000_000, MaxRuntimeTicks: 144_000_000_000 }, { Type: 'WeeklyTrigger', TimeOfDayTicks: 108_000_000_000, DayOfWeek: 'Saturday', MaxRuntimeTicks: 36_000_000_000 }],
    [{ Type: 'WeeklyTrigger', TimeOfDayTicks: 108_000_000_000, DayOfWeek: 'Saturday', MaxRuntimeTicks: 36_000_000_000 }],
  ]);
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-server-task-phone');
});
