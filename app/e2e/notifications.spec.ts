// Réglages › Notifications and the bell: an account that has an e-mail is written to unless "Par e-mail" is off, « Sorties
// de ce que j'aime » on unless turned off (10/11/2026), what is saved; a release of a liked title in the bell, which opens
// its page. In the dark theme and the light one, on a computer and a phone.

import { expect } from '@playwright/test';
import { displayPreferencesMock } from './display-preferences-mocks';
import { shot, test } from './harness';
import { jellycrowdMock } from './jellycrowd-mocks';
import * as mx from './jellycrowd-member-fixtures';
import { seedSession } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

test('the Notifications screen: "Par e-mail" turns e-mail off, the releases of what the member likes, saved', async ({ page, mock }) => {
  const jc = jellycrowdMock({ member: { prefs: { ...mx.prefs(), ByEmail: true, AccountEmail: 'alice@friends.test' } } });
  await page.setViewportSize(DESKTOP);
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/settings/notifications');
  const byEmail = page.getByRole('switch', { name: 'Par e-mail' });
  await expect(byEmail).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('switch', { name: 'M’envoyer des notifications' })).toHaveAttribute('aria-checked', 'true');
  // « Sorties de ce que j'aime » (10/11/2026): on unless turned off, by e-mail and ntfy when ticked; off silences that line too.
  const liked = page.getByRole('switch', { name: 'Me prévenir des sorties de ce que j’aime' });
  const likedNotify = page.getByRole('switch', { name: 'la suite d’un titre que j’aime sort, ou sa date est annoncée' });
  await expect(liked).toHaveAttribute('aria-checked', 'true');
  await expect(likedNotify).toHaveAttribute('aria-checked', 'false');
  await shot(page, 'notifications-screen-dark');
  await byEmail.click();
  await expect(byEmail).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('textbox', { name: 'Sujet ntfy' }).fill('alice-films');
  await likedNotify.click();
  await expect(likedNotify).toHaveAttribute('aria-checked', 'true');
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await shot(page, 'notifications-by-email-off-dark-phone');
  await liked.scrollIntoViewIfNeeded();
  await expect(page.getByText('Vaut pour l’e-mail et ntfy. La cloche affiche tout, sauf les sorties de ce que tu aimes si tu les coupes.')).toBeVisible();
  await shot(page, 'notifications-liked-dark-phone');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Enregistré.')).toBeVisible();
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/Notifications/Mine/Prefs',
    body: { ByEmail: false, NtfyTopic: 'alice-films', LikedReleases: true, NotifyLikedReleases: true } });
  await liked.click();
  await expect(likedNotify).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Enregistré.')).toBeVisible();
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/Notifications/Mine/Prefs', body: { LikedReleases: false } });
});

test('the Notifications screen in the light theme', async ({ page, mock }) => {
  const jc = jellycrowdMock({ member: { prefs: { ...mx.prefs(), ByEmail: true, AccountEmail: 'alice@friends.test' } } });
  await page.setViewportSize(DESKTOP);
  await mock({ jellycrowd: jc, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page);
  await page.goto('/settings/notifications');
  await expect(page.getByRole('switch', { name: 'Par e-mail' })).toBeVisible();
  await shot(page, 'notifications-screen-light');
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await shot(page, 'notifications-screen-light-phone');
  await page.getByRole('switch', { name: 'Me prévenir des sorties de ce que j’aime' }).scrollIntoViewIfNeeded();
  await shot(page, 'notifications-liked-light-phone');
});

test('the bell: a release of a liked title, with the heart, opens its page where « Demander » is (dark desktop, light phone)', async ({ page, mock }) => {
  const notifications = {
    Unread: 1,
    Items: [{ Id: 'n1', UserId: 'me', Event: 'LikedRelease', Title: 'Severance', Message: 'La saison 3 de « Severance », une série que tu aimes, sortira le 16 janvier 2027.',
      RefId: 'tv:95396', CreatedAt: new Date(Date.now() - 60_000).toISOString(), Read: false }],
  };
  await page.setViewportSize(DESKTOP);
  await mock({ jellycrowd: jellycrowdMock({ member: { notifications } }) });
  await seedSession(page);
  await page.goto('/settings/notifications');
  await page.getByRole('button', { name: /^Notifications/ }).first().click();
  const link = page.getByRole('link', { name: 'Voir « Severance »' });
  await expect(link).toBeVisible();
  await shot(page, 'bell-liked-release-dark');
  await link.click();
  await expect(page).toHaveURL(/\/discover\/tv\/95396$/);
});

test('the bell: a release of a liked title, light theme, phone', async ({ page, mock }) => {
  const notifications = {
    Unread: 1,
    Items: [{ Id: 'n1', UserId: 'me', Event: 'LikedRelease', Title: 'Dune : Le Messie', Message: '« Dune : Le Messie », un nouveau film de « Dune - Saga » que tu aimes, est sorti aujourd’hui. Tu peux le demander depuis sa fiche.',
      RefId: 'movie:1170608', CreatedAt: new Date(Date.now() - 60_000).toISOString(), Read: false }],
  };
  await page.setViewportSize(PHONE);
  await mock({ jellycrowd: jellycrowdMock({ member: { notifications } }), displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page);
  await page.goto('/settings/notifications');
  await page.getByRole('button', { name: /^Notifications/ }).first().click();
  await expect(page.getByRole('link', { name: 'Voir « Dune : Le Messie »' })).toBeVisible();
  await shot(page, 'bell-liked-release-light-phone');
});
