// Child accounts with ViewLok's server (docs/COMPTES-ENFANTS.md, decided 02/10/2026): a parent's
// account menu (their child's profile, "Mes enfants"), the switch to the child's profile behind a
// 4-digit code and the way back, "Mes enfants" (wishes requested for the child, requests, quota, the
// code), "Demander pour …" on a title, what the child sees, and the administrator's section.

import { expect, type Page } from '@playwright/test';
import { shot, test } from './harness';
import { CHILD_TOKEN, kidsMock, LEA } from './kids-mocks';
import { seedSession } from './mocks';

const accountMenu = async (page: Page, name = 'Alice') => {
  await page.getByRole('button', { name: new RegExp(`^Ton compte \\(${name}\\)`) }).click();
  return page.getByRole('menu', { name: 'Menu du compte' });
};
// The session stored on the device (null while the page reloads after a switch).
const storedToken = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('lokview.session') ?? '{}') as { accessToken?: string }).accessToken).catch(() => null);

test('a parent: their child\'s profile and "Mes enfants" in the account menu', async ({ page, mock }) => {
  const rec = await mock({});
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const menu = await accountMenu(page);
  await expect(menu.getByRole('menuitem', { name: 'Profil de Léa' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Mes enfants' })).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'kids-account-menu-fr-desktop');
  expect(rec.kids.calls.map((c) => `${c.method} ${c.path}`)).toContain('GET /kids/me');
});

test('switching to Léa: a code chosen first, then her profile; back to Alice with the code, a wrong one refused', async ({ page, mock }) => {
  const rec = await mock({});
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await (await accountMenu(page)).getByRole('menuitem', { name: 'Profil de Léa' }).click();
  const create = page.getByRole('dialog', { name: 'Choisis ton code parent' });
  await expect(create).toBeVisible();
  await create.getByRole('textbox', { name: 'Code parent (4 chiffres)' }).fill('12a4');
  await expect(create.getByRole('textbox', { name: 'Code parent (4 chiffres)' })).toHaveValue('124');
  await create.getByRole('textbox', { name: 'Code parent (4 chiffres)' }).fill('1234');
  await create.getByRole('textbox', { name: 'Le même code, encore une fois' }).fill('1243');
  await create.getByRole('button', { name: 'Enregistrer le code et passer au profil' }).click();
  await expect(create.getByText('Les deux codes ne sont pas les mêmes.')).toBeVisible();
  await create.getByRole('textbox', { name: 'Le même code, encore une fois' }).fill('1234');
  await shot(page, 'kids-pin-create-fr-desktop');
  await create.getByRole('button', { name: 'Enregistrer le code et passer au profil' }).click();

  // Léa's session, from the home.
  await expect.poll(() => storedToken(page)).toBe(CHILD_TOKEN);
  await expect(page).toHaveURL(/\/$/);
  expect(rec.kids.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`)).toEqual(['PUT /kids/pin', `POST /kids/${LEA.Id}/session`]);
  expect(rec.kids.calls.find((c) => c.path === '/kids/pin')!.body).toEqual({ Pin: '1234' });

  const childMenu = await accountMenu(page, 'Léa');
  await expect(childMenu.getByRole('menuitem', { name: 'Mes enfants' })).toHaveCount(0);
  await childMenu.getByRole('menuitem', { name: 'Revenir au profil de Alice' }).click();
  const back = page.getByRole('dialog', { name: 'Revenir au profil de Alice' });
  await back.getByRole('textbox', { name: 'Code parent (4 chiffres)' }).fill('9999');
  await back.getByRole('button', { name: 'Revenir' }).click();
  await expect(back.getByText('Ce n’est pas le bon code.')).toBeVisible();
  await shot(page, 'kids-return-wrong-fr-desktop');
  await back.getByRole('textbox', { name: 'Code parent (4 chiffres)' }).fill('1234');
  await back.getByRole('button', { name: 'Revenir' }).click();
  await expect.poll(() => storedToken(page)).toBe('jf-token-e2e');
  await expect(page.getByRole('button', { name: /^Ton compte \(Alice\)/ })).toBeVisible();
});

test('Léa\'s profile: nothing to request, her star is a wish for her parents', async ({ page, mock }) => {
  await mock({ kids: kidsMock({ pin: '1234' }) });
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await (await accountMenu(page)).getByRole('menuitem', { name: 'Profil de Léa' }).click();
  await page.getByRole('dialog', { name: 'Passer au profil de Léa' }).getByRole('button', { name: 'Passer au profil' }).click();
  await expect.poll(() => storedToken(page)).toBe(CHILD_TOKEN);
  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();
  await expect(page.getByText('Ajoute-le à ta liste (☆) : tes parents la voient et peuvent le demander pour toi.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Demander$/ })).toHaveCount(0);
  await shot(page, 'kids-child-title-fr-desktop');
});

test('"Mes enfants": a film requested for Léa at once, a series opened on its page set for her; her requests, quota; the code changed', async ({ page, mock }) => {
  const rec = await mock({ kids: kidsMock({ pin: '1234' }) });
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await (await accountMenu(page)).getByRole('menuitem', { name: 'Mes enfants' }).click();
  await expect(page).toHaveURL(/\/kids$/);
  const lea = page.getByRole('group', { name: 'Léa' });
  await expect(lea.getByText('10 ans et plus')).toBeVisible();
  await expect(lea.getByText('Stockage : 12 Gio sur 100 Gio')).toBeVisible();
  const wishes = lea.getByRole('list', { name: 'Envies de Léa' });
  await expect(wishes.getByRole('listitem')).toHaveCount(3);
  await expect(wishes.getByRole('listitem').filter({ hasText: 'Gladiator' }).getByText('Approuvée')).toBeVisible();
  await shot(page, 'kids-page-fr-desktop');

  await wishes.getByRole('button', { name: 'Demander « Le Comte de Monte-Cristo » pour Léa' }).click();
  await expect(wishes.getByRole('listitem').filter({ hasText: 'Le Comte de Monte-Cristo' }).getByText('Approuvée')).toBeVisible();
  const forChild = rec.kids.calls.find((c) => c.path === '/Requests/ForChild')!;
  expect(forChild.body).toMatchObject({ ChildId: LEA.Id, TmdbId: 1084736, MediaType: 'movie', Season: null });
  await expect(lea.getByRole('list', { name: 'Demandes de Léa' }).getByRole('listitem')).toHaveCount(2);

  // The code: the current one first.
  const pin = page.getByRole('group', { name: 'Code parent' });
  await pin.getByRole('button', { name: 'Changer le code' }).click();
  const change = page.getByRole('dialog', { name: 'Changer ton code parent' });
  await change.getByRole('textbox', { name: 'Code actuel' }).fill('0000');
  await change.getByRole('textbox', { name: 'Nouveau code (4 chiffres)' }).fill('5678');
  await change.getByRole('textbox', { name: 'Le même code, encore une fois' }).fill('5678');
  await change.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(change.getByText('Ce n’est pas le bon code.')).toBeVisible();
  await change.getByRole('textbox', { name: 'Code actuel' }).fill('1234');
  await change.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(pin.getByText('Code parent enregistré.')).toBeVisible();
  expect(rec.kids.pin).toBe('5678');

  // A series: its page, the dialog open, Léa chosen.
  await wishes.getByRole('link', { name: 'Choisir les saisons de « Arcane » pour Léa' }).click();
  await expect(page).toHaveURL(/\/discover\/tv\/94605\?for=child-lea$/);
  const dialog = page.getByRole('dialog', { name: 'Demander « Arcane »' });
  await expect(dialog.getByRole('combobox', { name: 'Pour' })).toHaveValue(LEA.Id);
  await expect(dialog.getByText('La demande est celle de Léa, sur son quota.')).toBeVisible();
  await shot(page, 'kids-request-for-series-fr-desktop');
});

test('a title for a parent: "Demander pour Léa" in its menu opens the request set for her', async ({ page, mock }) => {
  const rec = await mock({});
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/discover/movie/1084736');
  await page.getByRole('button', { name: 'Plus d’actions pour « Le Comte de Monte-Cristo »' }).click();
  await page.getByRole('menuitem', { name: 'Demander pour Léa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Demander « Le Comte de Monte-Cristo »' });
  await expect(dialog.getByRole('combobox', { name: 'Pour' })).toHaveValue(LEA.Id);
  await dialog.getByRole('button', { name: 'Demander ce film' }).click();
  await expect.poll(() => rec.kids.calls.some((c) => c.path === '/Requests/ForChild')).toBe(true);
  expect(rec.kids.calls.find((c) => c.path === '/Requests/ForChild')!.body).toMatchObject({ ChildId: LEA.Id, TmdbId: 1084736 });
});

test('the administrator\'s "Comptes enfants": the library, a new child, its age changed, deleted (its name typed); a parent\'s code cleared', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin/kids');
  await expect(page.getByRole('heading', { name: 'Comptes enfants', exact: true }).first()).toBeVisible();
  const leaCard = page.getByRole('group', { name: 'Léa' });
  await expect(leaCard.getByText('Parents : Alice')).toBeVisible();
  await expect(leaCard.getByText('Quota : 500,0 Gio (par défaut)')).toBeVisible();
  await shot(page, 'kids-admin-fr-desktop');

  await page.getByRole('button', { name: 'Ajouter un compte enfant' }).click();
  const editor = page.getByRole('group', { name: 'Nouveau compte enfant' });
  await editor.getByRole('textbox', { name: 'Nom' }).fill('Zoé');
  await editor.getByRole('button', { name: 'Créer' }).click();
  await expect(editor.getByText('Choisis au moins un parent.')).toBeVisible();
  await editor.getByRole('button', { name: /^Ajouter un parent…/ }).click();
  await editor.getByRole('radio', { name: 'Bob' }).click();
  await editor.getByRole('radio', { name: '12 ans et plus' }).click();
  await editor.getByRole('button', { name: 'Créer' }).click();
  await expect(page.getByRole('group', { name: 'Zoé' })).toBeVisible();
  expect(rec.kids.calls.find((c) => c.method === 'POST' && c.path === '/kids/admin/children')!.body).toEqual({ Name: 'Zoé', ParentIds: ['user-bob'], MaxAge: 12, ProviderUsername: null });

  await page.getByRole('group', { name: 'Zoé' }).getByRole('button', { name: 'Modifier Zoé' }).click();
  const edit = page.getByRole('group', { name: 'Modifier Zoé' });
  await edit.getByRole('radio', { name: 'Tout public' }).click();
  await edit.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('group', { name: 'Zoé' }).getByText('Tout public')).toBeVisible();

  await page.getByRole('group', { name: 'Zoé' }).getByRole('button', { name: 'Supprimer le compte de Zoé' }).click();
  const confirmDelete = page.getByRole('dialog', { name: 'Supprimer le compte de Zoé' });
  await expect(confirmDelete.getByRole('button', { name: 'Supprimer' })).toBeDisabled();
  await confirmDelete.getByRole('textbox', { name: 'Nom du compte' }).fill('Zoé');
  await confirmDelete.getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByRole('group', { name: 'Zoé' })).toHaveCount(0);

  const pins = page.getByRole('group', { name: 'Codes parents' });
  await pins.getByRole('button', { name: 'Effacer le code de Alice' }).click();
  await page.getByRole('dialog', { name: 'Effacer le code de Alice' }).getByRole('button', { name: 'Effacer le code' }).click();
  await expect(pins.getByText('Pas de code')).toHaveCount(2);
  expect(rec.kids.calls.map((c) => `${c.method} ${c.path}`)).toContain('DELETE /kids/admin/pins/user-alice');
});

