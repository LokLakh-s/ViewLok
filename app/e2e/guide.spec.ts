// The members' guide (21/10/2026, ui/guide/): from the account's menu, Réglages and the home's band; its tabs, only
// those the account has; a section's picture in the member's theme with its marks explained, larger on a press, and
// « Y aller »; « Ensuite » to the next tab; the band closed for good; the guide turned off by the administrator.
// Screenshots: e2e/screenshots/guide-*.png (dark and light, computer and phone).

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { displayPreferencesMock } from './display-preferences-mocks';
import { shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { kidsMock } from './kids-mocks';
import { seedSession, type MockOptions } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** The public app has the guide's texts, not its pictures yet (src/ui/guide/shotImages.ts). */
const PICTURES = existsSync(join(__dirname, '../assets/guide'));

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Parties du guide' });
/** The core's tabs, in order; a brick may add its own among them (private/guide.spec.ts). */
const TABS = ['Bienvenue', 'Regarder', 'Demander', 'Mes médias', 'Réglages', 'Mon compte', 'Questions'];
const coreTabs = async (page: Page) =>
  (await tabs(page).getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).filter((name) => TABS.includes(name ?? ''));
const offered = (o: MockOptions = {}, guide = true): MockOptions => ({
  kids: kidsMock({ children: [], mine: [] }), ...o,
  jellycrowd: jellycrowdMock({ language: fx.languageSettings({ GuideEnabled: guide }) }),
});

test('from the account\'s menu: the tabs the account has, a section\'s picture and marks, larger on a press, « Y aller », « Ensuite »', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock(offered());
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: /^Ton compte \(Alice\)/ }).click();
  await page.getByRole('menu').first().getByRole('menuitem', { name: 'Guide' }).click();
  await expect(page).toHaveURL(/\/guide$/);
  await expect(page.getByRole('heading', { name: 'Guide', exact: true })).toBeVisible();
  await expect.poll(() => coreTabs(page)).toEqual(TABS);
  await expect(tabs(page).getByRole('link', { name: 'Bienvenue' })).toHaveAttribute('aria-current', 'page');
  // « Par où commencer ? »: a tile per other part.
  const tour = page.getByRole('region', { name: 'Par où commencer ?' });
  for (const name of TABS.slice(1)) await expect(tour.getByRole('link', { name })).toBeVisible();
  await expect(tour.getByRole('link', { name: 'Demander' })).toHaveAttribute('href', '/guide/request');
  await expect.poll(() => page.evaluate(() => [...document.images].every((i) => i.complete))).toBe(true);
  await shot(page, 'guide-start');

  // A tab: its sections, each picture in the dark theme with its marks explained.
  await tabs(page).getByRole('link', { name: 'Regarder' }).click();
  await expect(page).toHaveURL(/\/guide\/watch$/);
  const title = page.getByRole('region', { name: 'La fiche d’un titre' });
  if (PICTURES) {
    await expect(title.getByRole('img', { name: 'La fiche d’un titre' })).toBeVisible();
    await expect(title.locator('img')).toHaveAttribute('src', /title-dark\./);
  }
  const legend = title.getByRole('list', { name: 'Ce que montre la capture' }).getByRole('listitem');
  await expect(legend).toHaveCount(7);
  await expect(legend.first()).toContainText('Lire, ou Reprendre là où tu t’es arrêté.');
  // The keyboard's keys, as a list. No download right: nothing about the Android app's downloads.
  await expect(page.getByRole('list', { name: 'Touches du clavier dans le lecteur' }).getByRole('listitem')).toHaveCount(8);
  await expect(page.getByRole('region', { name: 'Sans réseau, sur Android' })).toHaveCount(0);
  await title.scrollIntoViewIfNeeded();
  await shot(page, 'guide-watch');

  // Larger on a press; Escape closes.
  if (PICTURES) {
    await title.getByRole('button', { name: 'Agrandir la capture « La fiche d’un titre »' }).click();
    const big = page.getByRole('dialog', { name: 'La fiche d’un titre' });
    await expect(big.getByRole('img', { name: 'La fiche d’un titre' })).toBeVisible();
    await shot(page, 'guide-zoom');
    await page.keyboard.press('Escape');
    await expect(big).toHaveCount(0);
  }

  // « Ensuite » to the next tab; « Y aller » to the screen.
  await page.getByRole('link', { name: 'Ensuite : Demander' }).click();
  await expect(page).toHaveURL(/\/guide\/request$/);
  await expect(page.getByRole('list', { name: 'Les états d’une demande' }).getByRole('listitem')).toHaveCount(10);
  await page.getByRole('link', { name: 'Y aller : Suivre tes demandes' }).click();
  // « En cours » of « Mes médias » (« Mes demandes » joined it on 22/10/2026).
  await expect(page).toHaveURL(/\/my-media$/);

  // An address naming a tab the account lacks opens the first.
  await page.goto('/guide/live');
  await expect(tabs(page).getByRole('link', { name: 'Bienvenue' })).toHaveAttribute('aria-current', 'page');
});

test('the home\'s band: the guide offered until closed for good, or opened; Réglages leads to it', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock(offered());
  await seedSession(page);
  await page.goto('/');
  const band = page.getByRole('region', { name: `Le guide de ${brand.name}` });
  await expect(band).toContainText('Le guide te montre tout, en images.');
  await shot(page, 'guide-band');
  await band.getByRole('button', { name: 'Ne plus afficher' }).click();
  await expect(band).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect(band).toHaveCount(0);

  // Réglages: the guide first.
  await page.getByRole('link', { name: 'Réglages', exact: true }).click();
  await page.getByRole('link', { name: `Le guide de ${brand.name}` }).click();
  await expect(page).toHaveURL(/\/guide$/);
});

test('opening the guide puts the band away; a phone has its own pictures', async ({ page, mock }) => {
  await page.setViewportSize(PHONE);
  await mock(offered());
  await seedSession(page);
  await page.goto('/');
  const band = page.getByRole('region', { name: `Le guide de ${brand.name}` });
  await band.getByRole('link', { name: 'Ouvrir le guide' }).click();
  await expect(page).toHaveURL(/\/guide$/);
  await expect(page.getByRole('banner').getByRole('heading', { name: 'Guide' })).toBeVisible();
  // The home's section: the phone's picture and legend.
  const home = page.getByRole('region', { name: 'L’accueil et le menu' });
  if (PICTURES) await expect(home.locator('img')).toHaveAttribute('src', /home-phone-dark\./);
  await expect(home.getByRole('list', { name: 'Ce que montre la capture' })).toContainText('≡ : le menu sur le côté, avec tes bibliothèques');
  await shot(page, 'guide-start-phone');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect(band).toHaveCount(0);
});

test('light theme: the light pictures, computer and phone', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock(offered({ displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) }));
  await seedSession(page);
  await page.goto('/guide/settings');
  const overview = page.getByRole('region', { name: 'Vue d’ensemble' });
  await expect(overview).toBeVisible();
  if (PICTURES) await expect(overview.locator('img')).toHaveAttribute('src', /settings-light\./);
  await expect.poll(() => page.evaluate(() => [...document.images].every((i) => i.complete))).toBe(true);
  await shot(page, 'guide-settings-light');
  await page.goto('/guide/faq');
  await expect(page.getByRole('heading', { name: 'Comment je sais que ma demande est prête ?' })).toBeVisible();
  await shot(page, 'guide-faq-light');
  await page.setViewportSize(PHONE);
  await page.goto('/guide/account');
  await expect(page.getByRole('region', { name: 'Le menu de ton compte' })).toBeVisible();
  await shot(page, 'guide-account-light-phone');
});

for (const theme of ['dark', 'light'] as const) {
  test(`allowed to download: watching without the network in the Android app, with its tip (${theme}, computer and phone)`, async ({ page, mock }) => {
    await mock(offered({ canDownload: true, displayPreferences: displayPreferencesMock({ theme: { preset: theme } }) }));
    await seedSession(page);
    for (const [size, name] of [[DESKTOP, ''], [PHONE, '-phone']] as const) {
      await page.setViewportSize(size);
      await page.goto('/guide/watch');
      const offline = page.getByRole('region', { name: 'Sans réseau, sur Android' });
      await expect(offline).toContainText('« Télécharger » garde un film ou un épisode sur ton téléphone');
      await expect(offline).toContainText('« Les 3 prochains épisodes »');
      await offline.scrollIntoViewIfNeeded();
      await shot(page, `guide-offline-${theme}${name}`);
    }
  });
}

test('a child account: nothing to request in the guide', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ ...offered(), jellycrowd: jellycrowdMock({ language: fx.languageSettings({ GuideEnabled: true }), visibility: fx.visibilitySettings({ IsChild: true }) }) });
  await seedSession(page);
  await page.goto('/guide');
  await expect.poll(() => coreTabs(page)).toEqual(TABS.filter((name) => name !== 'Demander'));
});

test('the guide turned off by the administrator: no entry, no band, its address says so', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock(offered({}, false));
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect(page.getByRole('region', { name: `Le guide de ${brand.name}` })).toHaveCount(0);
  await page.getByRole('button', { name: /^Ton compte \(Alice\)/ }).click();
  await expect(page.getByRole('menu').first().getByRole('menuitem', { name: `Se déconnecter de ${brand.name}` })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Guide' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto('/guide');
  await expect(page.getByText('Le guide n’est pas proposé sur ce serveur.')).toBeVisible();
});
