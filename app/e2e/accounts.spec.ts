// "Utilisateurs" manages the Jellyfin accounts as jellyfin-web's dashboard does (asked 10/10/2026): the list as a
// table or tiles, "Ajouter un utilisateur", and an account's page (Profil, Accès, Contrôle parental, Mot de passe),
// against Jellyfin 12.1's routes (mocked in e2e/jellycrowdAdmin.ts, accountRoute).

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import { providerSignsIn } from './installed';
import { MEMBERS } from './jellycrowdAdmin';
import { LIBRARIES } from './jellycrowd-settings-fixtures';
import { seedSession, type Recorded } from './mocks';
import { say } from './texts';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const posts = (rec: Recorded, path: string | RegExp) =>
  rec.accounts.filter((c) => c.method === 'POST' && (typeof path === 'string' ? c.path === path : path.test(c.path)));

async function openUsers(page: Page) {
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Utilisateurs', exact: true })).toBeVisible();
}

test('the accounts as a table, then as tiles (kept on this device); a search', async ({ page, mock }) => {
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await openUsers(page);
  const table = page.getByRole('table', { name: 'Utilisateurs' });
  await expect(table.getByRole('columnheader')).toContainText(['Utilisateur', 'Stockage', 'Dernière activité', 'Quota (Gio)', 'Demandes / période']);
  const chloe = table.getByRole('row', { name: 'Chloé' });
  await expect(chloe).toContainText('Désactivé');
  await expect(chloe.getByRole('link', { name: 'Gérer le compte de Chloé' })).toBeVisible();
  await expect(table.getByRole('row', { name: 'Bob' })).toContainText('120,4 Gio / 200,0 Gio');
  await expect(table.getByRole('row', { name: 'Djamel' })).toContainText('Jamais');
  await shot(page, 'admin-users-details');

  await page.getByRole('textbox', { name: 'Rechercher un utilisateur' }).fill('CHLOE');
  await expect(table.getByRole('row')).toHaveCount(2);
  await page.getByRole('textbox', { name: 'Rechercher un utilisateur' }).fill('zz');
  await expect(page.getByText('Aucun utilisateur ne correspond.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Rechercher un utilisateur' }).fill('');

  await page.getByRole('radio', { name: 'Mosaïque' }).click();
  const tiles = page.getByRole('list', { name: 'Utilisateurs' });
  await expect(tiles.getByRole('listitem')).toHaveCount(5);
  await expect(tiles.getByRole('listitem', { name: 'Emma' })).toContainText('Dernière activité');
  await shot(page, 'admin-users-mosaic');
  await page.setViewportSize(PHONE);
  await shot(page, 'admin-users-mosaic-phone');
  await page.setViewportSize(DESKTOP);
  await page.reload();
  await expect(page.getByRole('list', { name: 'Utilisateurs' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Mosaïque' })).toHaveAttribute('aria-checked', 'true');
});

test('sorted by a column (asked 19/10/2026): a click, then the other way; kept on this device; the mosaic in the same order', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await openUsers(page);
  const table = page.getByRole('table', { name: 'Utilisateurs' });
  const names = () => table.locator('[role=row][aria-label]').evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label')));
  await expect.poll(names).toEqual(['Alice', 'Bob', 'Chloé', 'Djamel', 'Emma']);
  await expect(table.getByRole('columnheader', { name: /Utilisateur/ })).toHaveAttribute('aria-sort', 'ascending');
  const activity = table.getByRole('button', { name: 'Trier par Dernière activité' });
  await activity.click();
  await expect.poll(names).toEqual(['Alice', 'Emma', 'Bob', 'Chloé', 'Djamel']);
  await expect(table.getByRole('columnheader', { name: /Dernière activité/ })).toHaveAttribute('aria-sort', 'descending');
  await activity.click();
  await expect.poll(names, { message: 'never seen: last either way' }).toEqual(['Chloé', 'Bob', 'Emma', 'Alice', 'Djamel']);
  await shot(page, 'admin-users-sorted');
  await page.reload();
  await expect.poll(names).toEqual(['Chloé', 'Bob', 'Emma', 'Alice', 'Djamel']);

  await page.getByRole('radio', { name: 'Mosaïque' }).click();
  const tiles = () => page.getByRole('list', { name: 'Utilisateurs' }).getByRole('listitem').evaluateAll((items) => items.map((i) => i.getAttribute('aria-label')));
  await expect.poll(tiles).toEqual(['Chloé', 'Bob', 'Emma', 'Alice', 'Djamel']);
  await page.getByRole('button', { name: 'Inverser l’ordre' }).click();
  await expect.poll(tiles).toEqual(['Alice', 'Emma', 'Bob', 'Chloé', 'Djamel']);
  await page.getByRole('button', { name: /^Trier par : / }).click();
  await page.getByRole('radio', { name: 'Utilisateur' }).click();
  await expect.poll(tiles).toEqual(['Alice', 'Bob', 'Chloé', 'Djamel', 'Emma']);
  await shot(page, 'admin-users-mosaic-sorted');
});

test('"Ajouter un utilisateur": its errors, then the account with some libraries; without a password, a random one when the members sign in elsewhere, else asked for', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await openUsers(page);
  await page.getByRole('button', { name: 'Ajouter un utilisateur' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter un utilisateur' });
  await dialog.getByRole('button', { name: 'Créer le compte' }).click();
  await expect(dialog.getByText('Donne-lui un nom.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nom' }).fill('Zoé');
  await dialog.getByRole('textbox', { name: 'Mot de passe', exact: true }).fill('secret-1');
  await dialog.getByRole('textbox', { name: 'Confirmer le mot de passe' }).fill('secret-2');
  await dialog.getByRole('checkbox', { name: 'Accès à toutes les bibliothèques' }).click();
  await dialog.getByRole('button', { name: 'Créer le compte' }).click();
  await expect(dialog.getByText('Les mots de passe ne correspondent pas.')).toBeVisible();
  await expect(dialog.getByText('Choisis au moins une bibliothèque.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Confirmer le mot de passe' }).fill('secret-1');
  await dialog.getByRole('checkbox', { name: 'Films' }).click();
  await shot(page, 'admin-users-new');
  await dialog.getByRole('button', { name: 'Créer le compte' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Compte « Zoé » créé.' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Utilisateurs' }).getByRole('row', { name: 'Zoé' })).toBeVisible();
  expect(posts(rec, '/Users/New')[0]!.body).toEqual({ Name: 'Zoé', Password: 'secret-1' });
  const policy = posts(rec, /\/Policy$/)[0]!.body as Record<string, unknown>;
  expect([policy.EnableAllFolders, policy.EnabledFolders, policy.EnableRemoteAccess]).toEqual([false, [LIBRARIES[0]!.ItemId], true]);

  // A taken name: Jellyfin's refusal, said.
  await page.getByRole('button', { name: 'Ajouter un utilisateur' }).click();
  await dialog.getByRole('textbox', { name: 'Nom' }).fill('bob');
  if (!providerSignsIn) {
    await dialog.getByRole('button', { name: 'Créer le compte' }).click();
    await expect(dialog.getByText('Donne-lui un mot de passe.')).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Mot de passe', exact: true }).fill('secret-3');
    await dialog.getByRole('textbox', { name: 'Confirmer le mot de passe' }).fill('secret-3');
  }
  await dialog.getByRole('button', { name: 'Créer le compte' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nom' }).fill('Yann');
  await dialog.getByRole('button', { name: 'Créer le compte' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Compte « Yann » créé.' })).toBeVisible();
  const yann = posts(rec, '/Users/New').at(-1)!.body as { Password: string };
  if (providerSignsIn) expect(yann.Password.length).toBeGreaterThan(20);
  else expect(yann.Password).toBe('secret-3');
});

test('an account\'s page: profile, libraries, parental control saved onto the policy as read again; name, password; deletion', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await openUsers(page);
  await page.getByRole('link', { name: 'Gérer le compte de Bob' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/users/${MEMBERS.bob}$`));
  await expect(page.getByRole('heading', { name: 'Bob', exact: true })).toBeVisible();

  await page.getByRole('checkbox', { name: 'Autoriser l’accès au serveur à distance' }).click();
  await page.getByRole('textbox', { name: 'Débit maximal à distance (Mbit/s)' }).fill('8');
  await page.getByRole('textbox', { name: 'Nom' }).fill('Robert');
  await expect(page.getByText(say('settings.accounts.editor.hints.IsAdministrator'))).toHaveCount(providerSignsIn ? 1 : 0);
  await shot(page, 'admin-account-profile');

  await page.getByRole('tab', { name: 'Accès' }).click();
  await page.getByRole('checkbox', { name: 'Accès à toutes les bibliothèques' }).click();
  await page.getByRole('checkbox', { name: 'Séries' }).click();
  await page.getByRole('checkbox', { name: 'Accès depuis tous les appareils' }).click();
  await page.getByRole('checkbox', { name: `Pixel 8 · ${brand.name}` }).click();
  await shot(page, 'admin-account-access');

  await page.getByRole('tab', { name: 'Contrôle parental' }).click();
  await page.getByRole('button', { name: /^Classification maximale autorisée :/ }).click();
  await page.getByRole('radio', { name: 'FR-12' }).click();
  await page.getByRole('checkbox', { name: 'Films' }).click();
  await page.getByRole('textbox', { name: 'Bloquer les éléments qui ont ces étiquettes' }).fill('horreur, gore');
  await page.getByRole('button', { name: 'Ajouter un horaire' }).click();
  await page.getByRole('button', { name: /^Jour 1 :/ }).click();
  await page.getByRole('radio', { name: 'En semaine' }).click();
  await shot(page, 'admin-account-parental');

  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('region', { name: /enregistrement/i }).getByRole('status')).toContainText('Compte enregistré.');
  const policy = posts(rec, `/Users/${MEMBERS.bob}/Policy`).at(-1)!.body as Record<string, unknown>;
  expect(policy).toMatchObject({
    EnableRemoteAccess: false, RemoteClientBitrateLimit: 8_000_000, EnableAllFolders: false, EnabledFolders: [LIBRARIES[1]!.ItemId],
    EnableAllDevices: false, EnabledDevices: ['dev-pixel'], MaxParentalRating: 12, BlockUnratedItems: ['Movie'], BlockedTags: ['horreur', 'gore'],
    AccessSchedules: [{ DayOfWeek: 'Weekday', StartHour: 8, EndHour: 22 }],
    // Not on the page: as Jellyfin had it.
    EnableUserPreferenceAccess: true, AuthenticationProviderId: 'Jellyfin.Server.Implementations.Users.DefaultAuthenticationProvider',
  });
  const renamed = posts(rec, '/Users').at(-1)!;
  expect([renamed.query.get('userId'), (renamed.body as { Name: string }).Name]).toEqual([MEMBERS.bob, 'Robert']);
  await expect(page.getByRole('heading', { name: 'Robert', exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Mot de passe' }).click();
  await page.getByRole('textbox', { name: 'Nouveau mot de passe' }).fill('abc');
  await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click();
  await expect(page.getByText('Les mots de passe ne correspondent pas.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Confirmer le mot de passe' }).fill('abc');
  await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Mot de passe enregistré.' })).toBeVisible();
  expect(posts(rec, '/Users/Password').at(-1)!.body).toEqual({ CurrentPw: '', NewPw: 'abc', ResetPassword: false });
  // Kept for the identity provider's sign-in: only where there is one.
  if (providerSignsIn) {
    await page.getByRole('button', { name: say('settings.accounts.editor.password.lock') }).click();
    await page.getByRole('dialog', { name: say('settings.accounts.editor.password.lockTitle') }).getByRole('button', { name: 'Remplacer' }).click();
    await expect(page.getByRole('status').filter({ hasText: say('settings.accounts.editor.password.locked') })).toBeVisible();
    expect(((posts(rec, '/Users/Password').at(-1)!.body as { NewPw: string }).NewPw).length).toBeGreaterThan(20);
  } else await expect(page.getByRole('button', { name: say('settings.accounts.editor.password.lock') })).toHaveCount(0);
  await shot(page, 'admin-account-password');

  await page.getByRole('tab', { name: 'Profil' }).click();
  await page.getByRole('button', { name: 'Supprimer le compte' }).click();
  const confirm = page.getByRole('dialog', { name: 'Supprimer le compte' });
  await expect(confirm).toContainText('Son historique, ses favoris et sa progression sont perdus.');
  await confirm.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole('table', { name: 'Utilisateurs' }).getByRole('row', { name: 'Robert' })).toHaveCount(0);
  expect(rec.accounts.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([`/Users/${MEMBERS.bob}`]);
});

test('deleting from the list: "…", then a confirmation', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await openUsers(page);
  await page.getByRole('button', { name: 'Actions pour Emma' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer le compte' }).click();
  await page.getByRole('dialog', { name: 'Supprimer le compte' }).getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Compte « Emma » supprimé.' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Utilisateurs' }).getByRole('row', { name: 'Emma' })).toHaveCount(0);
  expect(rec.accounts.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([`/Users/${MEMBERS.emma}`]);
});

test('an administrator\'s own password: changed from "Réglages", where the current one is asked', async ({ page, mock }) => {
  test.skip(providerSignsIn, 'a brick signs the members in');
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await openUsers(page);
  await page.getByRole('link', { name: 'Gérer le compte de Alice' }).click();
  await page.getByRole('tab', { name: 'Mot de passe' }).click();
  await expect(page.getByRole('textbox', { name: 'Nouveau mot de passe' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Changer mon mot de passe' }).click();
  await expect(page).toHaveURL(/\/settings\/password$/);
  await expect(page.getByRole('textbox', { name: 'Mot de passe actuel' })).toBeVisible();
});
