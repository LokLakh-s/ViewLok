// ViewLok's settings in the administration (Utilisateurs, Journaux, Réglages), against a configuration shaped like
// JellyCrowd's PluginConfiguration.cs v1.5.0.0 (e2e/jellycrowd-settings-fixtures.ts) behind ViewLok's Admin/Settings
// (e2e/jellycrowd-settings-mocks.ts: the settings that stay JellyCrowd's left out). Every save is checked against the
// configuration the "server" had right before: only the fields changed on screen differ, every other one (secrets
// included) stays as it was. Screenshots: e2e/screenshots/admin-settings-*.png.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import { MEMBERS } from './jellycrowdAdmin';
import { SECRETS } from './jellycrowd-settings-fixtures';
import { seedSession, type Recorded } from './mocks';

const GIB = 1024 ** 3;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const hex = (seed: string) => seed.repeat(32).slice(0, 32);

/** The keys whose values differ between two configurations (JSON equality). */
function changedKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
}

/** The last save: the configuration after it, against what the server had. */
function lastPost(rec: Recorded) {
  const post = rec.settings.state.posts.at(-1);
  expect(post, 'a configuration POST').toBeTruthy();
  return post!;
}

/** A save keeps every other setting, secrets as they were. */
function expectWholeBody(post: { before: Record<string, unknown>; body: Record<string, unknown> }, except: string[] = []) {
  expect(Object.keys(post.body).sort()).toEqual(Object.keys(post.before).sort());
  for (const [key, value] of Object.entries(SECRETS)) if (!except.includes(key)) expect(post.body[key], key).toBe(value);
}

/** No secret anywhere in the page, nor in an address ViewLok called. */
async function expectNoSecret(page: Page, rec: Recorded) {
  const html = await page.content();
  for (const secret of Object.values(SECRETS)) expect(html.includes(secret), `${secret} in the page`).toBe(false);
  for (const call of rec.jellyfin) for (const secret of Object.values(SECRETS)) expect(call.url.href.includes(secret), `${secret} in ${call.url.pathname}`).toBe(false);
}

const bar = (page: Page) => page.getByRole('region', { name: 'Enregistrement des réglages' });
const save = (page: Page) => bar(page).getByRole('button', { name: 'Enregistrer' });

async function open(page: Page, path: string, rec?: Recorded) {
  await seedSession(page, { isAdmin: true });
  await page.goto(path);
  if (rec) await expect.poll(() => rec.settings.calls.some((c) => c.path.startsWith('/JellyCrowd/'))).toBe(true);
}

test('the sections and the settings’ tabs, in JellyCrowd’s order', async ({ page, mock }) => {
  await mock({ admin: true });
  await open(page, '/admin/settings');
  await expect(page).toHaveURL(/\/admin\/settings\/general$/);
  const sections = page.getByRole('navigation', { name: 'Sections de l’administration' });
  for (const name of ['Utilisateurs', 'Journaux', `Réglages de ${brand.name}`]) await expect(sections.getByRole('link', { name, exact: true })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Parties des réglages' }).getByRole('link');
  await expect(tabs).toHaveText(['Général', 'Requêtes et quotas', 'Notifications', 'Téléchargement', 'Menu et intros', 'Diagnostics']);
  const nav = page.getByRole('navigation', { name: 'Parties des réglages' });
  await expect(nav.getByRole('link', { name: 'Général' })).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', { name: 'Notifications' }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/notifications$/);
  await expect(page.getByRole('heading', { name: 'Discord' })).toBeVisible();
});

test('Général: loads, saves only its fields; the emergency switches save at once (config mode asked first)', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await open(page, '/admin/settings/general', rec);
  await expect(page.getByRole('button', { name: 'Langue des notifications : Français' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Limite d’appels : écritures/ })).toHaveValue('120');
  await expect(page.getByRole('checkbox', { name: 'Activer les notes et les avis' })).toHaveAttribute('aria-checked', 'true');
  // The settings that stay JellyCrowd's (its segments) are not ViewLok's.
  await expect(page.getByRole('checkbox', { name: 'Détecter les génériques de fin (Skip Outro)' })).toHaveCount(0);
  await expect(save(page)).toBeDisabled();
  await expect(bar(page)).toContainText('Aucune modification.');

  await page.getByRole('textbox', { name: /^Limite d’appels : écritures/ }).fill('60');
  await page.getByRole('button', { name: 'Langue des notifications : Français' }).click();
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(bar(page)).toContainText('2 modifications non enregistrées');
  // An invalid value blocks the save, with its reason under the field.
  await page.getByRole('textbox', { name: /^Limite d’appels : lectures/ }).fill('-5');
  await expect(page.getByText('Un nombre entier positif ou nul est attendu.')).toBeVisible();
  await expect(save(page)).toBeDisabled();
  await page.getByRole('textbox', { name: /^Limite d’appels : lectures/ }).fill('600');
  await save(page).click();
  await expect(bar(page)).toContainText('Enregistré.');
  const post = lastPost(rec);
  expect(changedKeys(post.before, post.body)).toEqual(['Language', 'RateLimitPerMinute']);
  expect(post.body).toMatchObject({ Language: 'en', RateLimitPerMinute: 60 });
  expectWholeBody(post);
  const call = rec.settings.calls.filter((c) => c.method === 'POST').at(-1)!;
  expect(call.contentType).toBe('application/json');
  expect(call.authorization).toMatch(/^MediaBrowser .*Token="/);
  // Only the operations go to ViewLok's server.
  expect(call.path).toBe('/JellyCrowd/Admin/Settings');
  await expect(save(page)).toBeDisabled();

  // Config mode: asked, then saved alone.
  const card = page.getByRole('group', { name: 'Interrupteur de secours' });
  await card.getByRole('button', { name: 'Activer : Mode configuration' }).click();
  const dialog = page.getByRole('dialog', { name: 'Masquer le catalogue et les demandes aux membres ?' });
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  expect(rec.settings.state.posts).toHaveLength(1);
  await card.getByRole('button', { name: 'Activer : Mode configuration' }).click();
  await dialog.getByRole('button', { name: 'Masquer aux membres' }).click();
  await expect(bar(page)).toContainText('Mode configuration activé');
  const hide = lastPost(rec);
  expect(changedKeys(hide.before, hide.body)).toEqual(['HiddenFromUsers']);
  expect(hide.body.HiddenFromUsers).toBe(true);
  await expect(card.getByRole('button', { name: 'Désactiver : Mode configuration' })).toBeVisible();
  // jellyfin-web's theme switch is not ViewLok's (02/10/2026).
  await expect(card.getByRole('button', { name: /Thème de jellyfin-web/ })).toHaveCount(0);
  await expectNoSecret(page, rec);
});

test('a change made elsewhere is kept; the same setting changed elsewhere is refused, then reloaded', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await open(page, '/admin/settings/general', rec);
  await expect(page.getByRole('textbox', { name: /^Limite d’appels : écritures/ })).toHaveValue('120');
  // Someone else saves another setting meanwhile (the server applies the operations on its settings as they are).
  rec.settings.state.elsewhere = (c) => { c.CommentsEnabled = false; c.TmdbApiKey = 'rotated-elsewhere-key'; };
  await page.getByRole('textbox', { name: /^Limite d’appels : écritures/ }).fill('60');
  await save(page).click();
  await expect(bar(page)).toContainText('Enregistré.');
  let post = lastPost(rec);
  expect(changedKeys(post.before, post.body)).toEqual(['RateLimitPerMinute']);
  expect(post.body.CommentsEnabled).toBe(false);
  expect(post.body.TmdbApiKey).toBe('rotated-elsewhere-key');
  // The form now shows the other change too.
  await expect(page.getByRole('checkbox', { name: 'Activer les notes et les avis' })).toHaveAttribute('aria-checked', 'false');

  // Now the same setting: refused, nothing posted, the page reloads with the other value.
  rec.settings.state.elsewhere = (c) => { c.RateLimitPerMinute = 99; };
  await page.getByRole('textbox', { name: /^Limite d’appels : écritures/ }).fill('30');
  await save(page).click();
  await expect(bar(page)).toContainText('Modifié ailleurs entre-temps : Limite d’appels : écritures par minute et par membre. Rien n’a été enregistré');
  expect(rec.settings.state.posts).toHaveLength(1);
  await expect(page.getByRole('textbox', { name: /^Limite d’appels : écritures/ })).toHaveValue('99');
  post = lastPost(rec);
  expect(post.body.RateLimitPerMinute).toBe(60);
});

test('Requêtes et quotas: one box at least; the quotas and the adaptive quota are gone from it (09/12/2026)', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await open(page, '/admin/settings/requests', rec);
  // The quotas live in Utilisateurs › Stockage now (e2e/storage.spec.ts); the adaptive quota is gone.
  await expect(page.getByRole('textbox', { name: 'Quota par défaut d’un membre (Gio)' })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Quota adaptatif (récompenser les membres actifs)' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Genres acceptés d’office (facultatif)' })).toHaveValue('Animation, Documentary');
  // Unticking the last media type is refused.
  await page.getByRole('checkbox', { name: 'Proposer les films' }).click();
  await page.getByRole('checkbox', { name: 'Proposer les séries' }).click();
  await expect(page.getByRole('checkbox', { name: 'Proposer les séries' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Au moins une case doit rester cochée.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Proposer les films' }).click();
  await page.getByRole('textbox', { name: 'Demandes par période, au plus' }).fill('4');
  await page.getByRole('button', { name: 'Période : Semaine' }).click();
  await page.getByRole('radio', { name: 'Mois (30 jours)' }).click();
  await page.getByRole('textbox', { name: 'Genres acceptés d’office (facultatif)' }).fill('Animation, Family');
  await shot(page, 'admin-settings-fr-desktop-requests');
  await save(page).click();
  await expect(bar(page)).toContainText('Enregistré.');
  const post = lastPost(rec);
  expect(changedKeys(post.before, post.body)).toEqual(['AutoApproveGenres', 'MaxRequestsPerPeriod', 'RequestPeriod']);
  expect(post.body).toMatchObject({
    AutoApproveGenres: ['Animation', 'Family'], MaxRequestsPerPeriod: 4, RequestPeriod: 'Month',
  });
  expectWholeBody(post);
});

test('Notifications: secrets masked, replaced or cleared, the others sent back unchanged; the tests', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await open(page, '/admin/settings/notifications', rec);
  const telegram = page.getByRole('group', { name: 'Jeton du bot Telegram' });
  await expect(telegram).toContainText('Défini, masqué');
  await expect(page.getByRole('group', { name: 'Jeton Gotify' })).toContainText('Non défini');
  await expectNoSecret(page, rec);
  await shot(page, 'admin-settings-fr-desktop-notifications');

  // The tests use the saved configuration: their result, the server's detail with its secrets masked.
  const tests = page.getByRole('group', { name: 'Tester' });
  await tests.getByRole('button', { name: 'Tester Discord' }).click();
  await expect(tests.getByText('Discord : envoyé.')).toBeVisible();
  await tests.getByRole('button', { name: 'Tester Telegram' }).click();
  await expect(tests.getByText(/^Telegram : échec\./)).toContainText('api.telegram.org/bot•••/sendMessage');
  await tests.getByRole('button', { name: 'Tester Gotify' }).click();
  await expect(tests.getByText(/^Gotify : échec\./)).toContainText('The gotify channel is not configured.');
  await expectNoSecret(page, rec);
  const testCalls = rec.settings.calls.filter((c) => c.path.startsWith('/JellyCrowd/Notifications/Test/')).map((c) => `${c.method} ${c.path}`);
  expect(testCalls).toEqual(['POST /JellyCrowd/Notifications/Test/discord', 'POST /JellyCrowd/Notifications/Test/telegram', 'POST /JellyCrowd/Notifications/Test/gotify']);

  // Replace one secret, clear another, set an unset one; plus a check box and a colour.
  await telegram.getByRole('button', { name: 'Remplacer : Jeton du bot Telegram' }).click();
  await page.getByLabel('Nouvelle valeur : Jeton du bot Telegram').fill('987654321:NewTelegramTokenFromTheAdmin00000');
  await page.getByRole('group', { name: 'URL du webhook Discord' }).getByRole('button', { name: 'Effacer : URL du webhook Discord' }).click();
  await expect(page.getByText('Sera effacé à l’enregistrement.')).toBeVisible();
  await page.getByRole('group', { name: 'Jeton Gotify' }).getByRole('button', { name: 'Remplacer : Jeton Gotify' }).click();
  await page.getByLabel('Nouvelle valeur : Jeton Gotify').fill('gotify-new-token');
  // A replacement left empty changes nothing.
  await page.getByRole('group', { name: 'Mot de passe SMTP' }).getByRole('button', { name: 'Remplacer : Mot de passe SMTP' }).click();
  await page.getByRole('checkbox', { name: 'Prévenir à chaque demande refusée' }).click();
  await page.getByRole('textbox', { name: 'Couleur : demande créée' }).fill('#22C55E');
  await expect(tests.getByText('Tes modifications ne sont pas encore enregistrées')).toBeVisible();
  await save(page).click();
  await expect(bar(page)).toContainText('Enregistré.');
  const post = lastPost(rec);
  expect(changedKeys(post.before, post.body)).toEqual(['DiscordColorCreated', 'DiscordNotifyDenied', 'DiscordWebhookUrl', 'GotifyToken', 'TelegramBotToken']);
  expect(post.body).toMatchObject({
    TelegramBotToken: '987654321:NewTelegramTokenFromTheAdmin00000', DiscordWebhookUrl: '', GotifyToken: 'gotify-new-token',
    DiscordNotifyDenied: false, DiscordColorCreated: '#22C55E', SmtpPassword: SECRETS.SmtpPassword,
  });
  expectWholeBody(post, ['TelegramBotToken', 'DiscordWebhookUrl']);
  // After the save, the secrets are masked again, the new ones too.
  await expect(page.getByRole('group', { name: 'Jeton du bot Telegram' })).toContainText('Défini, masqué');
  await expect(page.getByRole('group', { name: 'URL du webhook Discord' })).toContainText('Non défini');
  expect((await page.content()).includes('NewTelegramTokenFromTheAdmin')).toBe(false);
  await expectNoSecret(page, rec);
});

test('Téléchargement: the backend’s blocks, "Connecter Radarr" with the saved key, profiles, the test', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await open(page, '/admin/settings/download', rec);
  await expect(page.getByRole('button', { name: 'Envoi des demandes approuvées : Radarr / Sonarr (Servarr)' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Radarr (films)' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Script local' })).toHaveCount(0);
  // Saved values stay selectable before connecting.
  await expect(page.getByRole('button', { name: 'Profil de qualité Radarr : Identifiant enregistré : 4' })).toBeVisible();
  await page.getByRole('button', { name: 'Connecter Radarr' }).click();
  await expect(page.getByText('Connecté : 2 dossier(s), 2 profil(s).')).toBeVisible();
  const connect = rec.settings.calls.find((c) => c.path === '/JellyCrowd/Download/Servarr/Resources')!;
  // The saved key stays on the server.
  expect(connect.body).toEqual({ Service: 'radarr', Url: 'http://radarr:7878', Saved: true });
  await page.getByRole('button', { name: 'Profil de qualité Radarr : K.tv' }).click();
  await page.getByRole('radio', { name: 'HD-1080p' }).click();
  await page.getByRole('button', { name: 'Dossier racine Radarr : /data/films' }).click();
  await page.getByRole('radio', { name: '/data/films-4k' }).click();
  // A wrong key typed: the error, masked.
  await page.getByRole('group', { name: 'Clé d’API Sonarr' }).getByRole('button', { name: 'Remplacer : Clé d’API Sonarr' }).click();
  await page.getByLabel('Nouvelle valeur : Clé d’API Sonarr').fill('typo-sonarr-key');
  await page.getByRole('button', { name: 'Connecter Sonarr' }).click();
  await expect(page.getByText('Échec : Sonarr answered 401 (Unauthorized).')).toBeVisible();
  await page.getByRole('group', { name: 'Clé d’API Sonarr' }).getByRole('button', { name: 'Garder l’actuel : Clé d’API Sonarr' }).click();
  await shot(page, 'admin-settings-fr-desktop-download');
  await save(page).click();
  await expect(bar(page)).toContainText('Enregistré.');
  const post = lastPost(rec);
  expect(changedKeys(post.before, post.body)).toEqual(['RadarrQualityProfileId', 'RadarrRootFolderPath']);
  expect(post.body).toMatchObject({ RadarrQualityProfileId: 6, RadarrRootFolderPath: '/data/films-4k' });
  expectWholeBody(post);
  // The backend's test.
  await page.getByRole('button', { name: 'Tester l’envoi' }).click();
  await expect(page.getByText('L’envoi répond.')).toBeVisible();
  await expectNoSecret(page, rec);
});

test('Menu et intros: a link added to the menu, the guide\'s link; only those saved; jellyfin-web\'s theme not offered', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await open(page, '/admin/settings/appearance', rec);
  await expect(page.getByRole('heading', { name: 'Menu du compte' })).toBeVisible();
  // Only what ViewLok uses (02/10/2026): no theme switch, picture, colour, font or CSS of jellyfin-web.
  for (const name of ['Activer le thème de jellyfin-web', 'Couleur d’accent', 'Masquer le menu latéral de Jellyfin aux membres']) {
    await expect(page.getByRole('checkbox', { name })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name })).toHaveCount(0);
  }
  await expect(page.getByRole('button', { name: /^Importer une image/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Police/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ajouter un lien' }).click();
  await page.getByRole('textbox', { name: 'Lien 2 : Libellé' }).fill('Wiki');
  await page.getByRole('textbox', { name: 'Lien 2 : Adresse (https://…)' }).fill('https://wiki.example');
  const guide = page.getByRole('checkbox', { name: 'Proposer le guide aux membres (menu du compte, Réglages, accueil)' });
  const guideWas = (await guide.getAttribute('aria-checked')) === 'true';
  await guide.click();
  await save(page).click();
  await expect(bar(page)).toContainText('Enregistré.');
  const post = lastPost(rec);
  expect(changedKeys(post.before, post.body)).toEqual(['BrandingDrawerLinks', 'GuideLinkEnabled']);
  expect(post.body.GuideLinkEnabled).toBe(!guideWas);
  expect(post.body.BrandingDrawerLinks).toEqual([
    { Name: brand.name, Url: 'https://video.example', Icon: 'tv', NewTab: true },
    { Name: 'Wiki', Url: 'https://wiki.example', Icon: '', NewTab: false },
  ]);
  expectWholeBody(post);
});

// Asked 29/12/2026: the intros' videos sent from here, kept by the server (gateway: intros/), played before a film.
test('Menu et intros: a video sent, checked first; turned off, moved, removed after a question; each change at once', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await open(page, '/admin/settings/appearance', rec);
  const card = page.getByRole('group', { name: /^Vidéos \(\d+ sur 10\)$/ });
  await expect(card).toHaveAccessibleName('Vidéos (0 sur 10)');
  await expect(card.getByText('Aucune vidéo pour l’instant.')).toBeVisible();
  // The folder's name and "web only" of JellyCrowd are gone: the videos are sent here, and play in every app.
  await expect(page.getByRole('textbox', { name: /dossier/i })).toHaveCount(0);
  const send = async (name: string, mimeType: string, buffer: Buffer) => {
    const chooser = page.waitForEvent('filechooser');
    await card.getByRole('button', { name: 'Envoyer une vidéo' }).click();
    await (await chooser).setFiles({ name, mimeType, buffer });
  };

  // Not a video: refused before anything is sent.
  await send('film.mkv', 'video/x-matroska', Buffer.from('not a video'));
  await expect(card.getByRole('alert')).toHaveText('Ce fichier n’est pas une vidéo MP4 ou WebM.');
  const clip = readFileSync(join(__dirname, 'media', 'clip.mp4'));
  await send('Noël 2026.mp4', 'video/mp4', clip);
  await expect(card.getByRole('status')).toHaveText('« Noël 2026.mp4 » est envoyée.');
  await send('logo.mp4', 'video/mp4', clip);
  await expect.poll(() => rec.settings.state.introsSent).toEqual(['Noël 2026.mp4', 'logo.mp4']);
  const posts = rec.settings.calls.filter((c) => c.method === 'POST' && c.path === '/JellyCrowd/Intros');
  expect(posts.map((c) => c.contentType)).toEqual(['video/mp4', 'video/mp4']);
  expect(posts.map((c) => c.body)).toEqual([`${clip.length} bytes`, `${clip.length} bytes`]);
  const list = card.getByRole('listitem');
  await expect(list).toHaveCount(2);
  await expect(card).toHaveAccessibleName('Vidéos (2 sur 10)');
  const noel = list.filter({ hasText: 'Noël 2026.mp4' });
  // Its length, read by this browser before it was sent, and its size as the app writes it.
  const kio = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(clip.length / 1024);
  await expect(noel).toContainText(new RegExp(`0:1[12] · ${kio}\\sKio`));
  await expect(noel).toContainText('Allumée');
  await shot(page, 'admin-settings-intros');

  await card.getByRole('button', { name: 'Éteindre : Noël 2026.mp4' }).click();
  await expect(noel).toContainText('Éteinte');
  await card.getByRole('button', { name: 'Monter « logo.mp4 »' }).click();
  await expect(list.first()).toContainText('logo');
  expect(rec.settings.calls.filter((c) => c.method === 'POST' && /^\/JellyCrowd\/Intros\/intro-\d$/.test(c.path)).map((c) => [c.path, c.body]))
    .toEqual([['/JellyCrowd/Intros/intro-1', { Enabled: false }], ['/JellyCrowd/Intros/intro-2', { Move: 'up' }]]);

  await card.getByRole('button', { name: 'Supprimer : Noël 2026.mp4' }).click();
  await page.getByRole('dialog', { name: 'Supprimer cette intro ?' }).getByRole('button', { name: 'Supprimer' }).click();
  await expect(card.getByRole('status')).toHaveText('« Noël 2026.mp4 » est supprimée.');
  await expect(list).toHaveCount(1);
  await expect(list.first()).toContainText('logo');
  // Nothing of this goes through "Enregistrer".
  await expect(save(page)).toBeDisabled();
  expect(rec.settings.state.posts).toEqual([]);
});

test('Utilisateurs: per member, the bulk edit, cutting access is asked; only the members changed are written', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await open(page, '/admin/users', rec);
  // A row per member in the table ("Détails", the default view), a column per setting.
  const row = (name: string) => page.getByRole('table', { name: 'Utilisateurs' }).getByRole('row', { name, exact: true });
  const bob = row('Bob');
  await expect(bob.getByRole('checkbox', { name: 'Accord d’office : Bob' })).toHaveAttribute('aria-checked', 'true');
  await expect(row('Emma').getByRole('textbox', { name: 'Quota (Gio) : Emma' })).toHaveValue('300');
  await expect(row('Djamel').getByRole('textbox', { name: 'Quota (Gio) : Djamel' })).toHaveValue('0');
  await expect(row('Chloé').getByRole('textbox', { name: 'Demandes par période : Chloé' })).toHaveValue('3');
  await expect(bob).toContainText('120,4 Gio / 200,0 Gio');
  // Bulk: Bob and Chloé never get JellyCrowd.
  await page.getByRole('checkbox', { name: 'Sélectionner Bob' }).click();
  await page.getByRole('checkbox', { name: 'Sélectionner Chloé' }).click();
  await page.getByRole('button', { name: 'Réglage : Quota (Gio)' }).click();
  await page.getByRole('radio', { name: 'Accès au catalogue et aux demandes' }).click();
  await page.getByRole('radiogroup', { name: 'Valeur' }).getByRole('radio', { name: 'Jamais' }).click();
  await page.getByRole('button', { name: 'Appliquer à la sélection' }).click();
  await expect(bar(page)).toContainText('Appliqué à 2 membres : pense à enregistrer.');
  await row('Emma').getByRole('textbox', { name: 'Quota (Gio) : Emma' }).fill('');
  await shot(page, 'admin-settings-fr-desktop-users');
  await save(page).click();
  const dialog = page.getByRole('dialog', { name: 'Couper le catalogue et les demandes à certains membres ?' });
  await expect(dialog).toContainText('2 membres n’auront plus accès au catalogue ni aux demandes : Bob, Chloé.');
  await dialog.getByRole('button', { name: 'Couper l’accès' }).click();
  await expect(bar(page)).toContainText('Enregistré.');
  const post = lastPost(rec);
  expect(changedKeys(post.before, post.body)).toEqual(['QuotaOverrides']);
  expect(post.body.QuotaOverrides).toEqual([
    { UserId: MEMBERS.bob, AutoApprove: true, PluginAccess: false },
    { UserId: MEMBERS.chloe, MaxRequestsPerPeriod: 3, PluginAccess: false },
    { UserId: MEMBERS.djamel, QuotaBytes: 0 },
  ]);
  expectWholeBody(post);
});

test('Groupes: settings, members (one group each), libraries; "Appliquer l’accès" asks, saves first, then says the result', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await open(page, '/admin/users/groups', rec);
  const famille = page.getByRole('group', { name: 'Famille', exact: true });
  const amis = page.getByRole('group', { name: 'Amis', exact: true });
  await expect(famille.getByRole('checkbox', { name: 'Mode enfant' })).toHaveAttribute('aria-checked', 'true');
  await expect(famille.getByRole('radiogroup', { name: 'Âge maximal : Famille' }).getByRole('radio', { name: '12+' })).toHaveAttribute('aria-checked', 'true');
  await expect(amis.getByRole('textbox', { name: 'Quota (Gio) : Amis' })).toHaveValue('250');
  await expect(amis.getByRole('group', { name: 'Bibliothèques : Amis' }).getByRole('checkbox', { name: 'Films' })).toHaveAttribute('aria-checked', 'true');
  // Chloé joins "Amis": she leaves "Famille".
  await amis.getByRole('group', { name: 'Membres : Amis' }).getByRole('checkbox', { name: 'Chloé' }).click();
  await expect(famille.getByRole('group', { name: 'Membres : Famille' }).getByRole('checkbox', { name: 'Chloé' })).toHaveAttribute('aria-checked', 'false');
  await amis.getByRole('group', { name: 'Bibliothèques : Amis' }).getByRole('checkbox', { name: 'Animés' }).click();
  await shot(page, 'admin-settings-fr-desktop-groups');
  // Apply: asked; "Annuler" calls nothing.
  await amis.getByRole('button', { name: 'Appliquer l’accès aux bibliothèques : Amis' }).click();
  const dialog = page.getByRole('dialog', { name: 'Appliquer l’accès aux bibliothèques ?' });
  await expect(dialog).toContainText('exactement celles cochées (2)');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  expect(rec.settings.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  await amis.getByRole('button', { name: 'Appliquer l’accès aux bibliothèques : Amis' }).click();
  await dialog.getByRole('button', { name: 'Appliquer' }).click();
  await expect(amis.getByText('Accès appliqué à 3 membre(s) sur 3 : 2 bibliothèque(s).')).toBeVisible();
  const posts = rec.settings.calls.filter((c) => c.method === 'POST').map((c) => c.path);
  expect(posts).toEqual(['/JellyCrowd/Admin/Settings', `/JellyCrowd/Groups/${hex('92')}/ApplyLibraryAccess`]);
  const post = lastPost(rec);
  expect(changedKeys(post.before, post.body)).toEqual(['UserGroups']);
  const groups = post.body.UserGroups as { Id: string; Members: string[]; LibraryIds: string[]; ChildMaxAge?: number }[];
  expect(groups[0]).toMatchObject({ Name: 'Famille', Members: [], ChildMode: true, ChildMaxAge: 12, CanRequest: false });
  expect(groups[1]).toMatchObject({ Name: 'Amis', Members: [MEMBERS.bob, MEMBERS.djamel, MEMBERS.chloe], LibraryIds: [hex('f1'), hex('f3')], QuotaBytes: 250 * GIB });
  expectWholeBody(post);

  // A new group, then deleting one (asked; saved with "Enregistrer").
  await page.getByRole('button', { name: 'Nouveau groupe' }).click();
  await page.getByRole('textbox', { name: 'Nom du groupe : Groupe sans nom' }).fill('Ados');
  await famille.getByRole('button', { name: 'Supprimer le groupe : Famille' }).click();
  await page.getByRole('dialog', { name: 'Supprimer le groupe ?' }).getByRole('button', { name: 'Supprimer' }).click();
  await save(page).click();
  await expect(bar(page)).toContainText('Enregistré.');
  const second = lastPost(rec);
  expect((second.body.UserGroups as { Name: string }[]).map((g) => g.Name)).toEqual(['Amis', 'Ados']);
  expect(changedKeys(second.before, second.body)).toEqual(['UserGroups']);
});

test('Journaux and Diagnostics: filters, the masked details, the backup', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await open(page, '/admin/logs', rec);
  const list = page.getByRole('list', { name: 'Journaux' });
  await expect(list.getByRole('listitem')).toHaveCount(6);
  await page.getByRole('textbox', { name: 'Rechercher dans le journal' }).pressSequentially('dune', { delay: 40 });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Bob requested Dune');
  expect(rec.settings.calls.some((c) => c.path === '/JellyCrowd/Logs' && c.query.get('term') === 'dune' && c.query.get('limit') === '200')).toBe(true);
  // One search for the typing (250 ms after the last key), not one per key.
  expect(rec.settings.calls.filter((c) => c.path === '/JellyCrowd/Logs' && /^d/.test(c.query.get('term') ?? '')).map((c) => c.query.get('term'))).toEqual(['dune']);
  await page.getByRole('textbox', { name: 'Rechercher dans le journal' }).fill('');
  await page.getByRole('button', { name: 'Niveau : Tous les niveaux' }).click();
  await page.getByRole('radio', { name: 'Erreur' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Sonarr: no release found');
  await page.getByRole('button', { name: /^Membre :/ }).click();
  await expect(page.getByRole('radio', { name: 'Chloé' })).toBeVisible();
  await page.keyboard.press('Escape');
  await shot(page, 'admin-settings-fr-desktop-logs');

  await page.goto('/admin/settings/diagnostics');
  const checks = page.getByRole('list', { name: 'Diagnostics' });
  await expect(checks.getByRole('listitem')).toHaveCount(6);
  await expect(checks.getByRole('listitem', { name: 'Indexers : Attention' })).toContainText('apikey=•••');
  await expectNoSecret(page, rec);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Télécharger la sauvegarde' }).click();
  expect((await download).suggestedFilename()).toBe('jellycrowd-backup.json');
  await expect(page.getByText('Sauvegarde téléchargée (jellycrowd-backup.json).')).toBeVisible();
  await page.getByRole('button', { name: 'Relancer les tests' }).click();
  await expect.poll(() => rec.settings.calls.filter((c) => c.path === '/JellyCrowd/Diagnostics').length).toBe(2);
  await shot(page, 'admin-settings-fr-desktop-diagnostics');
  await page.getByRole('link', { name: 'Ouvrir Médias' }).click();
  await expect(page).toHaveURL(/\/admin\/media$/);
});

test('a member is refused every settings page, without a call', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  for (const path of ['/admin/settings/general', '/admin/users', '/admin/users/groups', '/admin/logs']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Réservé aux administrateurs' })).toBeVisible();
  }
  expect(rec.settings.calls).toEqual([]);
});

test('the server’s own 403 shows the refusal page', async ({ page, mock }) => {
  const rec = await mock({ admin: true, jellycrowdSettings: { forbid: true } });
  await open(page, '/admin/settings/general');
  await expect(page.getByRole('heading', { name: 'Réservé aux administrateurs' })).toBeVisible();
  expect(rec.settings.calls.some((c) => c.path === '/JellyCrowd/Admin/Settings')).toBe(true);
});

test(`${brand.name}'s server unavailable: each page says so and offers to try again`, async ({ page, mock }) => {
  await mock({ admin: true, jellycrowdSettings: { status: 404 } });
  await open(page, '/admin/settings/requests');
  await expect(page.getByRole('alert')).toContainText(`Le serveur de ${brand.name} ne répond pas`);
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();
  await page.goto('/admin/logs');
  await expect(page.getByRole('alert')).toContainText(`Le serveur de ${brand.name} ne répond pas`);
  await page.goto('/admin/users');
  await expect(page.getByRole('alert')).toContainText(`Le serveur de ${brand.name} ne répond pas`);
});

for (const lang of ['fr', 'en'] as const) {
  test.describe(`screenshots (${lang})`, () => {
    test.use({ locale: lang === 'fr' ? 'fr-FR' : 'en-US' });
    for (const [device, viewport] of [['desktop', DESKTOP], ['phone', PHONE]] as const) {
      test(`settings pages, ${device}`, async ({ page, mock }) => {
        await page.setViewportSize(viewport);
        const rec = await mock({ admin: true });
        await seedSession(page, { isAdmin: true });
        const pages: [string, string, string][] = [
          ['general', '/admin/settings/general', lang === 'fr' ? 'Interrupteur de secours' : 'Emergency switch'],
          ['notifications', '/admin/settings/notifications', 'Discord'],
          ['download', '/admin/settings/download', lang === 'fr' ? 'Radarr (films)' : 'Radarr (movies)'],
          ['appearance', '/admin/settings/appearance', lang === 'fr' ? 'Menu du compte' : 'Account menu'],
          ['diagnostics', '/admin/settings/diagnostics', lang === 'fr' ? 'Sauvegarde' : 'Backup'],
          ['users', '/admin/users', lang === 'fr' ? 'Modifier la sélection' : 'Edit the selection'],
          ['groups', '/admin/users/groups', lang === 'fr' ? 'Bibliothèques' : 'Libraries'],
          ['logs', '/admin/logs', 'Plugin configuration saved'],
        ];
        for (const [name, path, marker] of pages) {
          await page.goto(path);
          await expect(page.getByText(marker, { exact: true }).first()).toBeVisible();
          await shot(page, `admin-settings-${lang}-${device}-${name}`);
        }
        await expectNoSecret(page, rec);
      });
    }
  });
}
