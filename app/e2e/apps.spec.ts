// "Réglages › Appli PC et téléphone" (the page "Applis" of 05/10/2026, moved into the settings on 18/10/2026, as
// a music app's): ViewLok to install - the desktop app for the visitor's system first, each with its version and its download,
// as the server says they are released (a brick's own: its tests); inside the desktop app, which one runs - then « Rechercher les mises à jour » and the version. Against the mocked servers.

import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { brand } from '../src/brand';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession } from './mocks';
import { shot, test } from './harness';
import { brickGivesApps } from './installed';

const VERSION = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/** The site's version online (/version.txt, written by scripts/deploy-web.sh). */
const siteOnline = (page: Page, version: string) =>
  page.route('**/version.txt', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: `${version}\n` }));

/** A release (gateway: releases.ts), its files' numbers their own. */
const RELEASE = 'https://github.com/someone/app/releases/download/v1.2.0';
const APPS = {
  Windows: { Version: '1.0.1', Url: `${RELEASE}/app-setup-1.0.1.exe` },
  Mac: { Version: '1.0.1', Url: `${RELEASE}/app-mac-1.0.1.dmg` },
  Linux: { Version: '1.0.1', Url: `${RELEASE}/app-1.0.1.AppImage` },
  Android: { Version: '1.2.0', Url: `${RELEASE}/app-1.2.0.apk` },
};

test('from Réglages: the apps released, this computer\'s system first, each with its version, its download and this site\'s address to give', async ({ page, mock }) => {
  test.skip(brickGivesApps, 'a brick gives the apps');
  await page.setViewportSize(DESKTOP);
  await mock({ apps: APPS });
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Réglages', exact: true }).click();
  await page.getByRole('group', { name: 'Applis' }).getByRole('link', { name: 'Appli PC et téléphone' }).click();
  await expect(page).toHaveURL(/\/settings\/apps$/);
  const desktop = page.getByRole('group', { name: 'Sur ordinateur' });
  const mobile = page.getByRole('group', { name: 'Sur téléphone et tablette' });
  // The tests' browser says Windows (Playwright's "Desktop Chrome").
  await expect(desktop.getByRole('heading', { level: 3 })).toHaveText(['Windows', 'macOS', 'Linux', 'Steam Deck et Steam Machine']);
  await expect(desktop.getByRole('listitem').first()).toContainText('Ton appareil');
  await expect(desktop.getByRole('listitem').first()).toContainText('version 1.0.1');
  for (const [part, system, url] of [[desktop, 'Windows', APPS.Windows.Url], [desktop, 'macOS', APPS.Mac.Url], [desktop, 'Linux', APPS.Linux.Url],
    [desktop, 'Steam Deck et Steam Machine', APPS.Linux.Url], [mobile, 'Android', APPS.Android.Url]] as const) {
    await expect(part.getByRole('link', { name: `Télécharger ${brand.name} pour ${system}`, exact: true })).toHaveAttribute('href', url);
  }
  await expect(mobile.getByRole('listitem').first()).toContainText('version 1.2.0');
  // The apps ask for their server: this site's address, the last step.
  const { origin } = new URL(page.url());
  const steps = desktop.getByRole('list', { name: `Installer ${brand.name} sur Windows` }).getByRole('listitem');
  await expect(steps).toHaveCount(3);
  await expect(steps.last()).toContainText(`donne l’adresse de ce site : ${origin}`);
  await expect(mobile.getByText(/pas d’appli pour l’instant/)).toBeVisible();
  await expect(page.getByText(`${brand.name} ${VERSION}`, { exact: true }).filter({ visible: true })).toBeVisible();
  await shot(page, 'apps');
});

test('nothing released, or the server cannot tell: said, no button that leads nowhere', async ({ page, mock }) => {
  test.skip(brickGivesApps, 'a brick gives the apps');
  await mock();
  await seedSession(page);
  await page.goto('/settings/apps');
  await expect(page.getByText('Pas de téléchargement pour le moment.')).toHaveCount(5);
  await expect(page.getByRole('link', { name: /^Télécharger/ })).toHaveCount(0);
});

// To look at: the cards in both themes, on a computer and a phone (asked 21/10/2026: the whole width, logos in colour).
for (const theme of ['dark', 'light'] as const) {
  test(`the page, ${theme} theme, computer and phone`, async ({ page, mock }) => {
    await page.setViewportSize(DESKTOP);
    await mock(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {});
    await seedSession(page);
    await page.goto('/settings/apps');
    await expect(page.getByRole('group', { name: 'Sur ordinateur' }).getByRole('heading', { level: 3 }).first()).toBeVisible();
    await page.waitForTimeout(800);
    await shot(page, `apps-${theme}`);
    await page.getByRole('group', { name: 'Mises à jour' }).scrollIntoViewIfNeeded();
    await shot(page, `apps-${theme}-bottom`);
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(300);
    await page.getByRole('heading', { name: 'Appli PC et téléphone', exact: true }).scrollIntoViewIfNeeded();
    await shot(page, `apps-${theme}-phone`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no sideways scroll').toBeLessThanOrEqual(PHONE.width);
  });
}

test('the old address /apps leads there', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/apps');
  await expect(page).toHaveURL(/\/settings\/apps$/);
  await expect(page.getByRole('heading', { name: 'Appli PC et téléphone', exact: true })).toBeVisible();
});

test('« Rechercher les mises à jour » in a browser: up to date, then a newer site to reload into (dark and light, computer and phone)', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock();
  await seedSession(page);
  await siteOnline(page, VERSION);
  await page.goto('/settings/apps');
  const updates = page.getByRole('group', { name: 'Mises à jour' });
  await updates.getByRole('button', { name: 'Rechercher les mises à jour' }).click();
  await expect(updates.getByText(`${brand.name} est à jour (${VERSION}).`)).toBeVisible();
  await expect(updates.getByRole('button', { name: 'Recharger' })).toHaveCount(0);

  await page.unroute('**/version.txt');
  await siteOnline(page, '99.0.0');
  await updates.getByRole('button', { name: 'Rechercher les mises à jour' }).click();
  await expect(updates.getByText(`Une nouvelle version de ${brand.name} est en ligne : 99.0.0.`)).toBeVisible();
  await expect(updates.getByRole('button', { name: 'Recharger' })).toBeVisible();
  await updates.scrollIntoViewIfNeeded();
  await shot(page, 'apps-updates-dark');
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await updates.scrollIntoViewIfNeeded();
  await shot(page, 'apps-updates-dark-phone');
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no sideways scroll').toBeLessThanOrEqual(PHONE.width);
  // « Recharger »: the page reloads into the new version.
  const reloaded = page.waitForEvent('framenavigated');
  await updates.getByRole('button', { name: 'Recharger' }).click();
  await reloaded;
});

test('« Rechercher les mises à jour » in the light theme', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page);
  await siteOnline(page, VERSION);
  await page.goto('/settings/apps');
  const updates = page.getByRole('group', { name: 'Mises à jour' });
  await updates.getByRole('button', { name: 'Rechercher les mises à jour' }).click();
  await expect(updates.getByText(`${brand.name} est à jour (${VERSION}).`)).toBeVisible();
  await updates.scrollIntoViewIfNeeded();
  await shot(page, 'apps-updates-light');
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(300);
  await updates.scrollIntoViewIfNeeded();
  await shot(page, 'apps-updates-light-phone');
});

test('inside the desktop app: which one runs; an old one cannot be asked, a new one looks and offers its update', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await siteOnline(page, VERSION);
  // A desktop app older than 0.40.0: no checkUpdates in its bridge.
  await page.addInitScript(() => { Object.defineProperty(window, 'lokviewDesktop', { value: Object.freeze({ platform: 'win32', version: '0.33.0' }) }); });
  await page.goto('/settings/apps');
  await expect(page.getByText(`Tu utilises l’appli PC ${brand.name} 0.33.0.`)).toBeVisible();
  const updates = page.getByRole('group', { name: 'Mises à jour' });
  await updates.getByRole('button', { name: 'Rechercher les mises à jour' }).click();
  await expect(updates.getByText(`${brand.name} est à jour (${VERSION}).`)).toBeVisible();
  await expect(updates.getByText('Appli PC 0.33.0 : elle se met à jour toute seule ; ce bouton la cherchera à partir de la 0.40.0.')).toBeVisible();
});

test('a desktop app that can be asked: an update available, « Installer » installs it', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await siteOnline(page, VERSION);
  await page.addInitScript(() => {
    const w = window as unknown as { lvInstalled: number };
    w.lvInstalled = 0;
    Object.defineProperty(window, 'lokviewDesktop', { value: Object.freeze({
      platform: 'linux', version: '0.40.0', onUpdateReady: () => {}, installUpdate: () => { w.lvInstalled++; },
      checkUpdates: async () => ({ state: 'ready', version: '0.41.0', manual: false }),
    }) });
  });
  await page.goto('/settings/apps');
  const updates = page.getByRole('group', { name: 'Mises à jour' });
  await updates.getByRole('button', { name: 'Rechercher les mises à jour' }).click();
  await expect(updates.getByText('Une mise à jour de l’appli PC est disponible (0.41.0).')).toBeVisible();
  await updates.getByRole('button', { name: 'Installer' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { lvInstalled: number }).lvInstalled)).toBe(1);
});
