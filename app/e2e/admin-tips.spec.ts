// The administrator's tips (ui/admin/AdminTip.tsx): one a visit above the administration's pages, never again once dealt
// with, all turned off at once; none for a member, nor outside the administration. Light and dark, wide and phone.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession, type MockOptions } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const band = (page: Page) => page.getByRole('region', { name: 'Astuce' });
/** The tips on, Radarr and Sonarr not connected. */
const withTips = (o: MockOptions = {}): MockOptions => ({ admin: true, jellycrowdSettings: { own: { AdminTipsEnabled: true } }, ...o });

for (const [look, size, theme] of [['light', DESKTOP, 'light'], ['dark', DESKTOP, 'dark'], ['light-phone', PHONE, 'light'], ['dark-phone', PHONE, 'dark']] as const) {
  test(`a tip at the top of the administration, ${look}`, async ({ page, mock }) => {
    await page.setViewportSize(size);
    const rec = await mock(withTips(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {}));
    Object.assign(rec.settings.state.config, { DownloadBackend: 'none' });
    await seedSession(page, { isAdmin: true });
    await page.goto('/admin/users');
    await expect(band(page)).toContainText('Branche Radarr et Sonarr');
    await shot(page, `admin-tip-${look}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
  });
}

test('closed, it never comes back', async ({ page, mock }) => {
  const rec = await mock(withTips());
  Object.assign(rec.settings.state.config, { DownloadBackend: 'none' });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/users');
  await expect(band(page)).toContainText('Branche Radarr et Sonarr');
  await band(page).getByRole('button', { name: 'Fermer l’astuce' }).click();
  await expect(band(page)).toHaveCount(0);
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Utilisateurs' }).first()).toBeVisible();
  await expect(band(page).getByText('Branche Radarr et Sonarr')).toHaveCount(0);
});

test('its button opens the setting, the tip dealt with', async ({ page, mock }) => {
  const rec = await mock(withTips());
  Object.assign(rec.settings.state.config, { DownloadBackend: 'none' });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/users');
  await band(page).getByRole('button', { name: 'Voir le réglage' }).click();
  await expect(page).toHaveURL(/\/admin\/settings\/download$/);
  await expect(band(page)).toHaveCount(0);
});

test('« Ne plus en afficher » turns them all off, the setting too', async ({ page, mock }) => {
  const rec = await mock(withTips());
  Object.assign(rec.settings.state.config, { DownloadBackend: 'none' });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/users');
  await band(page).getByRole('button', { name: 'Ne plus en afficher' }).click();
  await expect(band(page)).toHaveCount(0);
  await expect(page.getByText(`Astuces coupées. Tu peux les remettre dans Réglages de ${brand.name} › Général.`)).toBeVisible();
  expect(rec.settings.state.opsPosts).toEqual([[{ kind: 'set', key: 'AdminTipsEnabled', from: true, to: false }]]);
});

test('none outside the administration', async ({ page, mock }) => {
  const rec = await mock(withTips());
  Object.assign(rec.settings.state.config, { DownloadBackend: 'none' });
  await seedSession(page, { isAdmin: true });
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
  await expect(band(page)).toHaveCount(0);
});
