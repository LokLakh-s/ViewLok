// Utilisateurs › Stockage (09/12/2026): the storage guard, the members, the settings saved; light and dark, wide and
// phone. The members' card may be a brick's: only what both show is read here.

import { expect } from '@playwright/test';
import { shot, test } from './harness';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

for (const [look, size, theme] of [['light', DESKTOP, 'light'], ['dark', DESKTOP, 'dark'], ['light-phone', PHONE, 'light'], ['dark-phone', PHONE, 'dark']] as const) {
  test(`Utilisateurs › Stockage, ${look}`, async ({ page, mock }) => {
    await page.setViewportSize(size);
    const rec = await mock({ admin: true, ...(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {}) });
    await seedSession(page, { isAdmin: true });
    await page.goto('/admin/users/storage');
    await expect(page.getByRole('group', { name: 'Place sur le disque' })).toContainText('650,0 Gio libres sur 1,3 Tio');
    await expect(page.getByText('Quota à lui')).toBeVisible();
    await shot(page, `storage-${look}`);
    // The whole page in one picture (its cards scroll inside the app): a viewport as tall as all of them.
    await page.setViewportSize({ width: size.width, height: size.width < 600 ? 6000 : 3200 });
    await expect(page.getByRole('textbox', { name: 'Part du disque à garder libre (%)' })).toHaveValue('10');
    await expect(page.getByRole('textbox', { name: 'Fin de l’appartenance d’une série (jours)' })).toHaveValue('45');
    await expect(page.getByRole('textbox', { name: /^Prévenir le propriétaire avant la fin/ })).toHaveValue('7');
    await expect(page.getByRole('textbox', { name: 'Quota par défaut d’un membre (Gio)' })).toHaveValue('200');
    await shot(page, `storage-${look}-full`);
    await page.setViewportSize(size);
    if (look !== 'light') return;
    await page.getByRole('textbox', { name: 'Part du disque à garder libre (%)' }).fill('15');
    await page.getByRole('textbox', { name: 'Quota par défaut d’un membre (Gio)' }).fill('250,5');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect.poll(() => rec.settings.state.opsPosts.length).toBe(1);
    expect(rec.settings.state.config).toMatchObject({ StorageGuardFreePercent: 15, DefaultUserQuotaBytes: Math.round(250.5 * 1024 ** 3) });
  });
}
