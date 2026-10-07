// Signing in with a Jellyfin account (ui/signIn/): name and password, the accounts shown, Quick Connect, a forgotten
// password, and the servers found first (lib/servers.ts). Not in an app whose brick signs in (installed.ts).

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { APP_VERSION } from '../src/lib/config';
import { inGameMode, SIZES } from './controller';
import { displayPreferencesMock } from './display-preferences-mocks';
import { ACCESS_TOKEN } from './fixtures';
import { shot, test } from './harness';
import { providerSignsIn } from './installed';
import { JELLYFIN, parseAuthorization, seedSession } from './mocks';
import { signInMock } from './sign-in-mocks';

test.skip(providerSignsIn, 'a brick signs the members in');

const USERS = [{ Id: 'user-alice', Name: 'Alice', HasPassword: true }, { Id: 'user-guest', Name: 'Invité', HasPassword: false }];
const name = (page: Page) => page.getByRole('textbox', { name: 'Nom d’utilisateur' });
const password = (page: Page) => page.getByLabel('Mot de passe', { exact: true });
// Its icon is a character of the icons' font, read before the words once the font is there.
const signIn = (page: Page) => page.getByRole('button', { name: /Se connecter$/ });
const isHome = (page: Page) => expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();

test('name and password: a wrong one said, then the page asked first; the session kept', async ({ page, mock }) => {
  const account = signInMock(JELLYFIN);
  await mock({ signIn: account });
  await page.goto('/item/movie-madmax');
  await expect(page).toHaveURL(/\/login$/);
  await shot(page, 'sign-in');

  await signIn(page).click();
  await expect(page.getByRole('alert')).toHaveText('Écris ton nom d’utilisateur.');
  await name(page).fill('Alice');
  await name(page).press('Enter');
  await expect(password(page)).toBeFocused();
  await password(page).fill('nope');
  await password(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Nom d’utilisateur ou mot de passe incorrect.');
  await shot(page, 'sign-in-error');
  await password(page).fill('off');
  await signIn(page).click();
  await expect(page.getByRole('alert')).toContainText('Le serveur refuse ce compte pour le moment');
  // The password shown, then hidden again.
  await password(page).fill('sesame');
  await page.getByRole('button', { name: 'Afficher le mot de passe' }).click();
  await expect(password(page)).toHaveJSProperty('type', 'text');
  await page.getByRole('button', { name: 'Masquer le mot de passe' }).click();
  await expect(password(page)).toHaveJSProperty('type', 'password');
  await signIn(page).click();

  await expect(page.getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();
  await expect(page).toHaveURL(/\/item\/movie-madmax$/);
  expect(account.signIns.map((s) => s.body)).toEqual([{ Username: 'Alice', Pw: 'nope' }, { Username: 'Alice', Pw: 'off' }, { Username: 'Alice', Pw: 'sesame' }]);
  const device = parseAuthorization(account.signIns[0]!.authorization);
  expect(device).toMatchObject({ Client: brand.name, Version: APP_VERSION, Device: 'Chrome (Windows)' });
  expect(device.Token).toBeUndefined();
  const session = JSON.parse((await page.evaluate(() => localStorage.getItem('lokview.session')))!) as Record<string, unknown>;
  expect(session).toMatchObject({ accessToken: ACCESS_TOKEN, user: { name: 'Alice' } });
  expect(session.idToken).toBeUndefined();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();
});

test('the accounts the server shows: one with a password asks for it, one without opens', async ({ page, mock }) => {
  const account = signInMock(JELLYFIN, { users: USERS });
  await mock({ signIn: account });
  await page.goto('/');
  const list = page.getByRole('list', { name: 'Les comptes de ce serveur' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await shot(page, 'sign-in-accounts');
  await list.getByRole('button', { name: 'Alice, avec un mot de passe' }).click();
  await expect(name(page)).toHaveValue('Alice');
  await expect(password(page)).toBeFocused();
  await list.getByRole('button', { name: 'Invité', exact: true }).click();
  await isHome(page);
  expect(account.signIns.map((s) => s.body)).toEqual([{ Username: 'Invité', Pw: '' }]);
});

for (const [theme, viewport] of [['dark', { width: 390, height: 844 }], ['light', { width: 1440, height: 900 }], ['light', { width: 390, height: 844 }]] as const) {
  test(`the sign-in screen, ${theme} theme, ${viewport.width} wide`, async ({ page, mock }) => {
    await page.setViewportSize(viewport);
    if (theme === 'light') await page.addInitScript(() => localStorage.setItem('lokview.theme', JSON.stringify({ preset: 'light' })));
    await mock({ signIn: signInMock(JELLYFIN, { users: USERS }) });
    await page.goto('/');
    await expect(page.getByRole('list', { name: 'Les comptes de ce serveur' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Connexion rapide' })).toBeVisible();
    await shot(page, `sign-in-${theme}-${viewport.width}`);
  });
}

test('Quick Connect: the code, then the home once approved elsewhere; not offered when the server has it off', async ({ page, mock }) => {
  const account = signInMock(JELLYFIN);
  await mock({ signIn: account });
  await page.goto('/');
  await page.getByRole('button', { name: 'Connexion rapide' }).click();
  await expect(page.getByText('482 913')).toBeVisible();
  await expect(page.getByText(/En attente de ta validation/)).toBeVisible();
  await shot(page, 'sign-in-quick-connect');
  await page.getByRole('button', { name: 'Nouveau code' }).click();
  await expect.poll(() => account.quickConnect.asked).toBe(2);
  await expect(page.getByText('482 913')).toBeVisible();
  account.quickConnect.approved = true;
  await isHome(page);
  expect(account.signIns).toHaveLength(1);
  expect(account.signIns[0]).toMatchObject({ path: '/Users/AuthenticateWithQuickConnect', body: { Secret: 'secret-2' } });
});

test('Quick Connect off on the server: not offered', async ({ page, mock }) => {
  await mock({ signIn: signInMock(JELLYFIN, { quickConnect: { enabled: false, approved: false, asked: 0 } }) });
  await page.goto('/');
  await expect(signIn(page)).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('button', { name: 'Connexion rapide' })).toHaveCount(0);
});

test('a forgotten password: the server\'s code becomes the password', async ({ page, mock }) => {
  await mock();
  await page.goto('/');
  await name(page).fill('Alice');
  await page.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
  await expect(name(page)).toHaveValue('Alice');
  await page.getByRole('button', { name: 'Demander un code' }).click();
  await page.getByRole('textbox', { name: 'Code' }).fill('00-00');
  await page.getByRole('button', { name: 'Valider le code' }).click();
  await expect(page.getByRole('alert')).toHaveText('Ce code n’est pas le bon, ou il a expiré.');
  await shot(page, 'sign-in-forgotten');
  await page.getByRole('textbox', { name: 'Code' }).fill('12-34-56-78');
  await page.getByRole('button', { name: 'Valider le code' }).click();
  await expect(page.getByText(/ce code est maintenant ton mot de passe/)).toBeVisible();
  await page.getByRole('button', { name: 'Retour', exact: true }).click();
  await expect(name(page)).toHaveValue('Alice');
});

test('a forgotten password from outside the home network: said', async ({ page, mock }) => {
  await mock({ signIn: signInMock(JELLYFIN, { forgotten: 'InNetworkRequired' }) });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
  await name(page).fill('Alice');
  await page.getByRole('button', { name: 'Demander un code' }).click();
  await expect(page.getByText(/Depuis l’extérieur, le serveur n’en donne pas/)).toBeVisible();
});

test('on a TV: the code first, the password a step away', async ({ page, mock }) => {
  await page.setViewportSize(SIZES.tv);
  await mock({ displayPreferences: displayPreferencesMock() });
  await inGameMode(page);
  await page.goto('/');
  await expect(page.getByText('482 913')).toBeVisible();
  await shot(page, 'sign-in-tv');
  await page.getByRole('button', { name: 'Utiliser un mot de passe' }).click();
  await expect(password(page)).toBeVisible();
});

test('Jellyfin\'s address not known by the app\'s server: asked once, checked, kept; then another server', async ({ page, mock }) => {
  const account = signInMock(JELLYFIN);
  account.server = { ...account.server!, JellyfinUrl: null };
  // Nothing at the usual address (lib/servers.ts, usualJellyfin): never this machine's own Jellyfin.
  await page.route('http://127.0.0.1:8096/**', (route) => route.abort());
  await mock({ signIn: account });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ton serveur Jellyfin' })).toBeVisible();
  const address = page.getByRole('textbox', { name: 'Adresse' });
  await expect(address).toHaveValue('http://127.0.0.1:8096');
  await shot(page, 'sign-in-server');
  await address.fill(`${JELLYFIN}/web/`);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(signIn(page)).toBeVisible();
  await expect(page.getByText(`Serveur : ${new URL(JELLYFIN).host}`)).toBeVisible();
  await page.reload();
  await expect(signIn(page)).toBeVisible();
  await page.getByRole('button', { name: 'Changer de serveur' }).click();
  await expect(page.getByRole('heading', { name: 'Ton serveur Jellyfin' })).toBeVisible();
});

test('in a desktop app that asked for its server: another one asked of the app, whatever this one answers', async ({ page, mock }) => {
  const account = signInMock(JELLYFIN);
  const server = account.server;
  await mock({ signIn: account });
  await page.addInitScript(() => {
    const w = window as unknown as { lvChanges: number };
    w.lvChanges = 0;
    Object.defineProperty(window, 'lokviewDesktop', { value: Object.freeze({ platform: 'linux', version: '1.0.0', changeServer: () => { w.lvChanges++; } }) });
  });
  const changes = () => page.evaluate(() => (window as unknown as { lvChanges: number }).lvChanges);
  await page.goto('/');
  await expect(signIn(page)).toBeVisible();
  await page.getByRole('button', { name: 'Changer de serveur' }).click();
  await expect.poll(changes).toBe(1);
  account.server = null;
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole('alert')).toContainText(`Le serveur ${brand.name} ne répond pas.`);
  await page.getByRole('button', { name: 'Changer de serveur' }).click();
  await expect.poll(changes).toBe(1);
  account.server = server;
});

test('a server that does not answer, then a Jellyfin too old: said, tried again', async ({ page, mock }) => {
  const account = signInMock(JELLYFIN);
  const server = account.server!;
  account.server = null;
  await mock({ signIn: account });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText(`Le serveur ${brand.name} ne répond pas.`);
  account.server = { ...server, JellyfinVersion: '10.10.7' };
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByRole('alert')).toContainText(`Ce serveur a Jellyfin 10.10.7 : ${brand.name} demande Jellyfin 10.11 ou plus récent.`);
  await shot(page, 'sign-in-too-old');
  account.server = server;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(signIn(page)).toBeVisible();
});

test('signed out: the account\'s menu has one way out', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/');
  await isHome(page);
  await page.getByRole('button', { name: /^Ton compte \(Alice\)/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Se déconnecter partout' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true }).click();
  await expect(signIn(page)).toBeVisible();
});
