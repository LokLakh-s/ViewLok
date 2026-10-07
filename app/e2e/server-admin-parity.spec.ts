// jellyfin-web's last dashboard pages in ViewLok (21/10/2026, docs/PARITE-TABLEAU-DE-BORD.md): Lecture (Transcodage,
// Reprise, Streaming, Trickplay), Réseau and Sauvegardes (tabs of Serveur Jellyfin), Extensions and their
// repositories, against Jellyfin 12.1's routes (mocked in e2e/serverAdmin.ts).

import { expect, type Page } from '@playwright/test';
import servers from '../src/bricks/servers.json';
import { shot, test } from './harness';
import { displayPreferencesMock } from './display-preferences-mocks';
import { JELLYFIN, seedSession, type Recorded } from './mocks';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const calls = (rec: Recorded, method: string, path: string | RegExp) =>
  rec.server.filter((c) => c.method === method && (typeof path === 'string' ? c.path === path : path.test(c.path)));
const saved = (page: Page) => expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');

test('Lecture › Transcodage: the hardware\'s own fields; only what changed saved over the "encoding" part read again', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/playback');
  await expect(page.getByRole('heading', { name: 'Lecture', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Lecture : pages' }).getByRole('link')).toHaveText(['Transcodage', 'Reprise', 'Streaming', 'Trickplay']);
  // No acceleration: no decoders; FFmpeg's path shown, not editable.
  await expect(page.getByRole('group', { name: 'Décoder par le matériel' })).toHaveCount(0);
  await expect(page.getByText('/usr/lib/jellyfin-ffmpeg/ffmpeg')).toBeVisible();
  await page.getByRole('button', { name: 'Accélération matérielle : Aucune' }).click();
  await page.getByRole('radio', { name: 'Nvidia NVENC' }).click();
  // NVENC's decoders only, and its own switch.
  const decoders = page.getByRole('group', { name: 'Décoder par le matériel' });
  await expect(decoders.getByRole('checkbox')).toHaveText(['H264', 'HEVC', 'MPEG2', 'MPEG4', 'VC1', 'VP8', 'VP9', 'AV1'].map((n) => new RegExp(`${n}$`)));
  await expect(page.getByRole('checkbox', { name: 'Décodeur NVDEC amélioré' })).toBeVisible();
  await decoders.getByRole('checkbox', { name: 'HEVC' }).click();
  await page.getByRole('textbox', { name: 'CRF de l’encodage H.264' }).fill('60');
  await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'CRF de l’encodage H.264' }).fill('21');
  await shot(page, 'admin-playback-transcoding');
  rec.serverState.named.encoding = { ...rec.serverState.named.encoding, SubtitleExtractionTimeoutMinutes: 45 };
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await saved(page);
  const body = calls(rec, 'POST', '/System/Configuration/encoding').at(-1)!.body as Record<string, unknown>;
  expect(body).toMatchObject({ HardwareAccelerationType: 'nvenc', HardwareDecodingCodecs: ['h264', 'vc1', 'hevc'], H264Crf: 21, SubtitleExtractionTimeoutMinutes: 45,
    EncoderAppPathDisplay: '/usr/lib/jellyfin-ffmpeg/ffmpeg', AllowOnDemandMetadataBasedKeyframeExtractionForExtensions: ['mkv'] });
});

test('Lecture › Reprise, Streaming (Mbit/s shown, bit/s kept) and Trickplay (a list of widths)', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  rec.serverState.config = { ...rec.serverState.config, MinResumePct: 5, MaxResumePct: 90, MinResumeDurationSeconds: 300, MinAudiobookResume: 5, MaxAudiobookResume: 5, RemoteClientBitrateLimit: 0 };
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/playback/resume');
  await page.getByRole('textbox', { name: 'Pourcentage maximal pour reprendre' }).fill('95');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await saved(page);
  expect(calls(rec, 'POST', '/System/Configuration').at(-1)!.body).toMatchObject({ MaxResumePct: 95, MinResumePct: 5 });

  await page.getByRole('navigation', { name: 'Lecture : pages' }).getByRole('link', { name: 'Streaming' }).click();
  const limit = page.getByRole('textbox', { name: 'Débit maximal par lecture (Mbit/s)' });
  await expect(limit).toHaveValue('');
  await limit.fill('12,5');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await saved(page);
  expect(calls(rec, 'POST', '/System/Configuration').at(-1)!.body).toMatchObject({ RemoteClientBitrateLimit: 12_500_000, MaxResumePct: 95 });

  await page.getByRole('navigation', { name: 'Lecture : pages' }).getByRole('link', { name: 'Trickplay' }).click();
  const widths = page.getByRole('textbox', { name: 'Largeurs (px)' });
  await expect(widths).toHaveValue('320');
  await widths.fill('320, 640');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
  await saved(page);
  expect(calls(rec, 'POST', '/System/Configuration').at(-1)!.body).toMatchObject({ TrickplayOptions: { Interval: 10000, WidthResolutions: [320, 640] } });
  await shot(page, 'admin-playback-trickplay');
});

test('Serveur Jellyfin › Réseau: lists by commas, the filter\'s type; fields the page does not show kept', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/general');
  await expect(page.getByRole('navigation', { name: 'Serveur Jellyfin : pages' }).getByRole('link')).toHaveText(['Général', 'Réseau', 'Sauvegardes']);
  await page.getByRole('navigation', { name: 'Serveur Jellyfin : pages' }).getByRole('link', { name: 'Réseau' }).click();
  await expect(page).toHaveURL(/\/admin\/networking$/);
  await expect(page.getByText(/Une erreur ici peut couper l’accès au serveur/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Mandataires connus' })).toHaveValue('10.0.0.1');
  await page.getByRole('textbox', { name: 'Filtre d’adresses distantes' }).fill('10.0.0.0/8, 203.0.113.7');
  await page.getByRole('button', { name: 'Type de filtre : Liste blanche : seules ces adresses' }).click();
  await page.getByRole('radio', { name: 'Liste noire : toutes sauf ces adresses' }).click();
  await shot(page, 'admin-networking');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await saved(page);
  expect(calls(rec, 'POST', '/System/Configuration/network').at(-1)!.body).toMatchObject({
    RemoteIPFilter: ['10.0.0.0/8', '203.0.113.7'], IsRemoteIPFilterBlacklist: true, KnownProxies: ['10.0.0.1'], VirtualInterfaceNames: ['veth'], IgnoreVirtualInterfaces: true,
  });
});

test('Extensions: installed by default, an update offered, filters; a plugin\'s page: update, disable, settings in jellyfin-web, uninstall', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/plugins');
  await expect(page.getByRole('heading', { name: 'Extensions', exact: true })).toBeVisible();
  const list = page.getByRole('list', { name: 'Extensions' });
  await expect(list.getByRole('link')).toHaveText([/Open Subtitles/, /Reports/, /TMDb/]);
  await expect(page.getByText('Une mise à jour est disponible.')).toBeVisible();
  await expect(list.getByRole('link', { name: 'Open Subtitles' })).toContainText('Mettre à jour en 25.0.0.0');
  await expect(list.getByRole('link', { name: 'Reports' })).toContainText('Désactivée');
  await page.getByRole('radio', { name: 'Disponibles' }).click();
  await expect(list.getByRole('link')).toHaveText([/Ani-Sync/]);
  await page.getByRole('radio', { name: 'Toutes', exact: true }).click();
  await page.getByRole('radio', { name: 'Sous-titres' }).click();
  await expect(list.getByRole('link')).toHaveText([/Open Subtitles/]);
  await shot(page, 'admin-plugins');

  await list.getByRole('link', { name: 'Open Subtitles' }).click();
  await expect(page).toHaveURL(/\/admin\/plugins\/4b9ed42f566346bb8f9e7d9c4a2f1a01$/);
  await expect(page.getByRole('heading', { name: 'Open Subtitles', exact: true })).toBeVisible();
  await expect(page.getByText('Plus rapide.')).toBeVisible();
  // Its settings: jellyfin-web's page of the plugin, in a new tab (no network here: the address it opens is kept).
  await page.evaluate(() => { window.open = ((u: string) => { (window as unknown as { lvOpened: string }).lvOpened = String(u); return null; }) as typeof window.open; });
  await page.getByRole('button', { name: 'Réglages de Open Subtitles (dans jellyfin-web, nouvel onglet)' }).click();
  expect(await page.evaluate(() => (window as unknown as { lvOpened: string }).lvOpened)).toBe(`${servers.jellyfinWeb || `${JELLYFIN}/web/`}#/configurationpage?name=OpenSubtitles`);
  await page.getByRole('button', { name: 'Mettre à jour en 25.0.0.0' }).click();
  await expect(page.getByText('Installation lancée.')).toBeVisible();
  await expect(page.getByText(/Le serveur devra redémarrer/)).toBeVisible();
  const install = calls(rec, 'POST', /^\/Packages\/Installed\//).at(-1)!;
  expect([install.path, install.query.get('assemblyGuid'), install.query.get('version'), install.query.get('repositoryUrl')])
    .toEqual(['/Packages/Installed/Open%20Subtitles', '4b9ed42f566346bb8f9e7d9c4a2f1a01', '25.0.0.0', 'https://repo.jellyfin.org/files/plugin/manifest.json']);
  await shot(page, 'admin-plugin');

  await page.goto('/admin/plugins/2fe79c3407624c8b8c7a5e1b6f0dd123');
  await page.getByRole('checkbox', { name: 'Activer l’extension' }).click();
  await expect(page.getByText('Extension activée.')).toBeVisible();
  expect(calls(rec, 'POST', /\/Enable$/).map((c) => c.path)).toEqual(['/Plugins/2fe79c3407624c8b8c7a5e1b6f0dd123/19.0.0.0/Enable']);
  await page.getByRole('button', { name: 'Désinstaller' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Désinstaller' }).click();
  await expect(page.getByText(/Désinstallation programmée/)).toBeVisible();
  expect(calls(rec, 'DELETE', /^\/Plugins\//).map((c) => c.path)).toEqual(['/Plugins/2fe79c3407624c8b8c7a5e1b6f0dd123/19.0.0.0']);
});

test('Extensions: one from another repository installed after the warning; the repositories added and removed', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/plugins/9a1b2c3d4e5f60718293a4b5c6d7e8f9');
  await page.getByRole('button', { name: 'Installer', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Installer une extension tierce ?' });
  await expect(warning).toContainText('Elle ne vient pas du dépôt de Jellyfin');
  await warning.getByRole('button', { name: 'Installer' }).click();
  await expect(page.getByText('Installation lancée.')).toBeVisible();
  expect(calls(rec, 'POST', /^\/Packages\/Installed\//).at(-1)!.query.get('repositoryUrl')).toBe('https://example.org/manifest.json');

  await page.goto('/admin/plugins/repositories');
  await expect(page.getByRole('navigation', { name: 'Extensions : pages' }).getByRole('link')).toHaveText(['Extensions', 'Dépôts']);
  await page.getByRole('button', { name: 'Ajouter un dépôt' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouveau dépôt' });
  await dialog.getByRole('textbox', { name: 'Nom du dépôt' }).fill('Anime');
  await dialog.getByRole('textbox', { name: 'Adresse du dépôt' }).fill('https://example.org/manifest.json');
  await dialog.getByRole('button', { name: 'Ajouter un dépôt' }).click();
  await expect(page.getByText('Anime ajouté.')).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Anime' })).toBeVisible();
  await shot(page, 'admin-plugin-repositories');
  await page.getByRole('button', { name: 'Retirer le dépôt Jellyfin Stable' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer le dépôt' }).click();
  await expect(page.getByText('Jellyfin Stable retiré.')).toBeVisible();
  expect(calls(rec, 'POST', '/Repositories').map((c) => (c.body as { Name: string }[]).map((r) => r.Name))).toEqual([['Jellyfin Stable', 'Anime'], ['Anime']]);
});

test('Sauvegardes: created after the running tasks\' warning; restored after typing the word, the server waited for', async ({ page, mock }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/backups');
  const backups = page.getByRole('listitem').filter({ hasText: 'jellyfin-backup-' });
  await expect(backups).toHaveCount(1);
  await expect(backups.first()).toContainText('Sous-titres');
  await page.getByRole('button', { name: 'Créer une sauvegarde' }).click();
  const form = page.getByRole('dialog', { name: 'Créer une sauvegarde' });
  await expect(form.getByRole('checkbox', { name: 'Base de données (toujours)' })).toBeChecked();
  await form.getByRole('checkbox', { name: 'Métadonnées' }).click();
  await form.getByRole('button', { name: 'Créer' }).click();
  const tasks = page.getByRole('dialog', { name: 'Des tâches sont en cours' });
  await expect(tasks).toContainText('Analyser la médiathèque');
  await tasks.getByRole('button', { name: 'Créer' }).click();
  await expect(page.getByText('Sauvegarde créée.')).toBeVisible();
  expect(calls(rec, 'POST', '/Backup/Create').map((c) => c.body)).toEqual([{ Database: true, Metadata: true, Subtitles: false, Trickplay: false }]);
  await expect(backups).toHaveCount(2);
  await shot(page, 'admin-backups');

  await page.getByRole('button', { name: /^Restaurer la sauvegarde du / }).first().click();
  const confirm = page.getByRole('dialog', { name: 'Restaurer' });
  await expect(confirm).toContainText('Le serveur sera inutilisable pendant la restauration');
  await expect(confirm.getByRole('button', { name: 'Restaurer' })).toBeDisabled();
  await confirm.getByRole('textbox', { name: 'Confirmation' }).fill('RESTAURER');
  await confirm.getByRole('button', { name: 'Restaurer' }).click();
  await expect(page.getByText(/Restauration en cours/)).toBeVisible();
  await expect(page.getByText('Restauration terminée : le serveur est revenu.')).toBeVisible({ timeout: 40_000 });
  expect(calls(rec, 'POST', '/Backup/Restore').map((c) => c.body)).toEqual([{ ArchiveFileName: '/config/data/backups/jellyfin-backup-20261021040000.zip' }]);
});

// To look at: the new pages in the light theme, and on a phone.
test('the new pages, light theme and phone', async ({ page, mock }) => {
  test.setTimeout(90_000);
  await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page, { isAdmin: true });
  for (const [path, name] of [['/admin/playback', 'transcoding'], ['/admin/plugins', 'plugins'], ['/admin/plugins/4b9ed42f566346bb8f9e7d9c4a2f1a01', 'plugin'], ['/admin/backups', 'backups']] as const) {
    await page.setViewportSize(DESKTOP);
    await page.goto(path);
    await page.waitForTimeout(1200);
    await shot(page, `admin-${name}-light`);
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(500);
    await shot(page, `admin-${name}-light-phone`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path}: no sideways scroll`).toBeLessThanOrEqual(PHONE.width);
  }
});
