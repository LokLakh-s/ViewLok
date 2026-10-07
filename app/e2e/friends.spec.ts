// Friends (decided 20/10/2026; lib/friends.ts, gateway/src/social/friends.ts mocked in e2e/mocks.ts), with ViewLok's
// server: Réglages › Amis (a code typed, one's own refused, a link with a code, what they see, a friend removed, a
// new code), a title's « Aimé par… · Vu par… » and « Recommander », the home's « Tes amis regardent », the bell's
// friend notices, a friend's name on a review. Screenshots: e2e/screenshots/friends-*.png.

import { expect, type Page } from '@playwright/test';
import { shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession } from './mocks';

const PHONE = { width: 390, height: 844 };
/** The names of a list's entries (their own labels: an avatar's initial is in their text). */
const names = (page: Page, list: string) => page.getByRole('list', { name: list }).getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const DESKTOP = { width: 1440, height: 900 };

async function openFriends(page: Page, path = '/settings/friends') {
  await seedSession(page);
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Amis', exact: true })).toBeVisible();
}

test('Réglages › Amis: the code, a friend typed (one\'s own and an unknown refused), what they see, one removed, a new code', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Amis' }).click();
  await expect(page).toHaveURL(/\/settings\/friends$/);
  await expect(page.getByText('K7M2Q-X9PAB')).toBeVisible();
  await expect.poll(() => names(page, 'Mes amis')).toEqual(['Chloé']);
  await shot(page, 'friends-page');

  const code = page.getByRole('textbox', { name: 'Code de ton ami' });
  // The button's name holds its icon's glyph: found within its card.
  const add = page.getByRole('group', { name: 'Ajouter un ami' }).getByRole('button');
  await code.fill('k7m2q x9pab');
  await add.click();
  await expect(page.getByRole('alert')).toContainText('C’est ton propre code');
  await code.fill('AAAAA-BBBBB');
  await add.click();
  await expect(page.getByRole('alert')).toContainText('Code inconnu');
  await code.fill('bobby-code2');
  await add.click();
  await expect(page.getByRole('status')).toContainText('Toi et Bob, vous êtes amis.');
  await expect.poll(() => names(page, 'Mes amis')).toEqual(['Bob', 'Chloé']);
  expect(rec.friends.added).toEqual(['K7M2QX9PAB', 'AAAAABBBBB', 'BOBBYCODE2']);

  // What friends see: nothing by default, each switch sent as it is turned.
  const watched = page.getByRole('switch', { name: 'Ce que je regarde' });
  await expect(watched).toHaveAttribute('aria-checked', 'false');
  await watched.click();
  await expect(watched).toHaveAttribute('aria-checked', 'true');
  expect(rec.friends.sharingPosts).toEqual([{ Watched: true }]);

  // A friend removed after a yes; a new code after a yes.
  await page.getByRole('button', { name: 'Retirer Chloé de mes amis' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer' }).click();
  await expect(page.getByRole('status')).toContainText('Chloé n’est plus ton ami.');
  expect(rec.friends.removed).toEqual(['u-chloe']);
  await page.getByRole('group', { name: 'Mon code' }).getByRole('button', { name: /Nouveau code$/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nouveau code' }).click();
  await expect(page.getByText('NEWCO-DE234')).toBeVisible();
  await page.setViewportSize(PHONE);
  await shot(page, 'friends-page-phone');
  await page.setViewportSize(DESKTOP);
});

test('a friend\'s link (?code=): friends at once, the code gone from the address', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await openFriends(page, '/settings/friends?code=BOBBY-CODE2');
  await expect(page.getByRole('status')).toContainText('Toi et Bob, vous êtes amis.');
  await expect(page).toHaveURL(/\/settings\/friends$/);
  expect(rec.friends.added).toEqual(['BOBBYCODE2']);
});

test('a title: « Aimé par Chloé · Vu par Chloé », « Recommander » to a friend once a day; the catalogue\'s page too', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/item/movie-dune');
  await expect(page.getByRole('note', { name: 'Aimé par Chloé · Vu par Chloé' })).toBeVisible();
  await page.getByRole('button', { name: 'Recommander « Dune : Deuxième partie » à un ami' }).click();
  const dialog = page.getByRole('dialog', { name: 'Recommander « Dune : Deuxième partie »' });
  await expect(dialog.getByRole('listitem', { name: 'Chloé' })).toBeVisible();
  await shot(page, 'friends-recommend');
  await dialog.getByRole('button', { name: 'Envoyer à Chloé' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Envoyé');
  expect(rec.friends.recommended.map((r) => [r.to, (r.body as { TmdbId: number; ItemId: string }).TmdbId, (r.body as { ItemId: string }).ItemId]))
    .toEqual([['u-chloe', 693134, 'movie-dune']]);
  await dialog.getByRole('button', { name: 'Fermer' }).click();

  // The catalogue's page: the same, sent twice the same day says so.
  await page.goto('/discover/movie/693134');
  await expect(page.getByRole('note', { name: 'Aimé par Chloé · Vu par Chloé' })).toBeVisible();
  await page.getByRole('button', { name: 'Recommander « Dune : Deuxième partie » à un ami' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Envoyer à Chloé' }).click();
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Déjà envoyé aujourd’hui');
});

test('the home\'s « Tes amis regardent »: the poster, who watched it', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/');
  const row = page.getByRole('region', { name: 'Tes amis regardent' });
  await expect(row).toContainText('Vu par Chloé');
  await expect(row.getByRole('link', { name: /Dune/ })).toHaveAttribute('href', '/item/movie-dune');
  await row.scrollIntoViewIfNeeded();
  await shot(page, 'friends-home-row');
});

test('the bell: a new friend opens Amis, a title recommended opens the title; a friend\'s review bears their name', async ({ page, mock }) => {
  const notifications = {
    Unread: 2,
    Items: [
      { Id: 'n1', UserId: 'me', Event: 'Recommendation', Title: 'Dune : Deuxième partie', Message: 'Chloé te recommande « Dune : Deuxième partie ».', RefId: 'movie:693134',
        CreatedAt: fx.instant(Date.now() - 60_000), Read: false },
      { Id: 'n2', UserId: 'me', Event: 'Friend', Title: 'Bob', Message: 'Bob t’a ajouté à ses amis : vous êtes amis.', RefId: 'u-bob',
        CreatedAt: fx.instant(Date.now() - 120_000), Read: false },
    ],
  };
  const reviews = { 'movie:693134': { Average: 8, Count: 1, Reviews: [{ Id: 'r1', Rating: 8, Text: 'Grandiose.', CreatedAt: fx.instant(Date.now() - 86_400_000), UserName: 'Chloé', Mine: false, Friend: true }] } };
  await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ CommentsEnabled: true }), member: { notifications, reviews } }) });
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: /^Notifications/ }).first().click();
  await page.getByRole('link', { name: 'Voir mes amis : Bob' }).click();
  await expect(page).toHaveURL(/\/settings\/friends$/);
  await page.getByRole('button', { name: /^Notifications/ }).first().click();
  await page.getByRole('link', { name: 'Voir « Dune : Deuxième partie »' }).click();
  await expect(page).toHaveURL(/\/discover\/movie\/693134$/);
  await expect(page.getByText('Grandiose.')).toBeVisible();
  await expect(page.getByText('Ami', { exact: true })).toBeVisible();
});

test('Amis, light theme, desktop and phone', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock(), displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await openFriends(page);
  await expect(page.getByText('K7M2Q-X9PAB')).toBeVisible();
  await shot(page, 'friends-page-light');
  await page.setViewportSize(PHONE);
  await shot(page, 'friends-page-light-phone');
});
