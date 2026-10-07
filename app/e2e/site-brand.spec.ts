// The site's own brand (docs/VERSION-PUBLIQUE.md, decision 22): set by its administrator in Administration › Serveur ›
// Marque (« Ton site »), what each picture must be said beside it and checked before it is sent, then borne by the app:
// its name in the tab and the texts, its logo and drawn name, its colour the members' theme until they pick one.

import { expect, type Locator, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { displayPreferencesMock } from './display-preferences-mocks';
import { shot, test } from './harness';
import { seedSession } from './mocks';
import { png, siteBrandMock } from './site-brand-mocks';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const ORANGE = '#ff7a59';

async function choose(page: Page, row: Locator, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser');
  await row.getByRole('button', { name: /^(Choisir|Remplacer)… · / }).click();
  await (await chooser).setFiles({ name, mimeType: 'image/png', buffer });
}

test('Marque › Ton site: the name and the colour saved, each picture checked before it is sent, the preview; back to the brand', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const site = siteBrandMock({ Editable: true });
  await mock({ admin: true, siteBrand: site });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/branding');
  const card = page.getByRole('group', { name: 'Ton site' });
  await expect(card).toBeVisible();
  await expect(page.getByText('Ton site comme le voient tes membres, puis la page de connexion de Jellyfin et ses applis.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Jellyfin', exact: true })).toBeVisible();

  // The name and the colour.
  const name = card.getByRole('textbox', { name: 'Nom' });
  await expect(card.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await name.fill('Ciné <b>');
  await expect(card.getByText('Ni < ni >, ni caractère invisible.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await name.fill('Ciné Dupont');
  await expect(card.getByText('11 / 24')).toBeVisible();
  await card.getByRole('radio', { name: `Couleur ${ORANGE}` }).click();
  await card.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(card.getByText('Nom et couleur enregistrés.')).toBeVisible();
  expect(site.calls).toEqual([`set {"Name":"Ciné Dupont","Accent":"${ORANGE}"}`]);
  await expect(page).toHaveTitle('Ciné Dupont');
  await expect(page.getByRole('link', { name: 'Ciné Dupont, retour à l’accueil' })).toBeVisible();

  // The logo: what it must be, said; a picture that does not fit refused before it is sent.
  const pictures = page.getByRole('group', { name: 'Images' });
  const logo = pictures.getByRole('group', { name: 'Logo', exact: true });
  await expect(logo.getByText('PNG ou WebP carré, 512 × 512 au moins, fond transparent, 1 Mo au plus.')).toBeVisible();
  await expect(logo.getByText('Aucune')).toBeVisible();
  await choose(page, logo, 'petit.png', png(256, 256, ORANGE));
  await expect(logo.getByText('Trop petite : 512 × 512 au moins.')).toBeVisible();
  await choose(page, logo, 'large.png', png(600, 400, ORANGE));
  await expect(logo.getByText('Elle doit être carrée.')).toBeVisible();
  expect(site.calls).toHaveLength(1);
  await choose(page, logo, 'logo.png', png(512, 512, ORANGE));
  await expect(logo.getByText('Image enregistrée.')).toBeVisible();
  await expect(logo.getByText('512 × 512', { exact: true })).toBeVisible();
  await expect(logo.getByRole('button', { name: 'Remplacer… · Logo' })).toBeVisible();
  // The drawn name: at most 6 times as wide as high.
  const wordmark = pictures.getByRole('group', { name: 'Nom dessiné', exact: true });
  await choose(page, wordmark, 'trop-large.png', png(1000, 120, ORANGE));
  await expect(wordmark.getByText('Elle doit être de 1 à 6 fois plus large que haute.')).toBeVisible();
  await choose(page, wordmark, 'nom.png', png(600, 120, ORANGE));
  await expect(wordmark.getByText('Image enregistrée.')).toBeVisible();
  expect(site.calls.slice(1)).toEqual(['picture Logo', 'picture Wordmark']);
  // The tab bears the logo; the sidebar the drawn name.
  await expect.poll(() => page.evaluate(() => document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href ?? '')).toMatch(/\/lokview-api\/Brand\/Picture\/Logo\?v=[0-9a-f]{12}$/);
  await expect(page.getByRole('link', { name: 'Ciné Dupont, retour à l’accueil' }).locator('img[src*="/Brand/Picture/Wordmark"]')).toBeVisible();
  await shot(page, 'admin-site-brand');

  // The preview: dark or light, a computer or a phone.
  const preview = page.getByRole('group', { name: 'Aperçu' });
  await expect(preview.getByRole('img', { name: 'Aperçu · Ordi' })).toBeVisible();
  await preview.getByRole('radio', { name: 'Clair' }).click();
  await preview.getByRole('radio', { name: 'Téléphone' }).click();
  await expect(preview.getByRole('img', { name: 'Aperçu · Téléphone' })).toBeVisible();
  await preview.scrollIntoViewIfNeeded();
  await shot(page, 'admin-site-brand-preview');

  // Back to the brand, after a yes: the name, the colour and every picture removed.
  await page.getByRole('button', { name: `Revenir à ${brand.name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: `Revenir à ${brand.name}` }).click();
  await expect(page.getByText(`Ton site porte de nouveau ${brand.name}.`)).toBeVisible();
  expect(site.calls.slice(3)).toEqual(['set {"Name":null,"Accent":null}', 'remove Logo', 'remove Wordmark']);
  expect(site.view).toEqual({ Editable: true, Pictures: {} });
  await expect(page).toHaveTitle(brand.name);
  await expect(card.getByRole('textbox', { name: 'Nom' })).toHaveValue('');
});

test('a brand its administrator cannot set: no « Ton site », Jellyfin\'s part as before', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/branding');
  await expect(page.getByText(`L’apparence de la page de connexion de Jellyfin et de ses applis (jellyfin-web, applis TV). ${brand.name} a la sienne.`)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Avertissement de connexion' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Ton site' })).toHaveCount(0);
  await expect(page).toHaveTitle(brand.name);
});

test('a member: the site\'s name and colour from the start, its name in Réglages with the software it runs', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ siteBrand: siteBrandMock({ Editable: true, Name: 'Ciné Dupont', Accent: ORANGE }, { Logo: png(512, 512, ORANGE) }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page).toHaveTitle('Ciné Dupont');
  await expect(page.getByRole('link', { name: 'Ciné Dupont, retour à l’accueil' })).toBeVisible();
  // The colour: the theme until the member picks one.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lokview.siteBrand') ?? '')).toContain(ORANGE);
  await page.goto('/settings');
  await expect(page.getByText(/^Ciné Dupont \d+\.\d+\.\d+$/)).toBeVisible();
  const powered = page.getByRole('link', { name: `${brand.name} : son code et sa licence (nouvel onglet)` });
  if (brand.project) {
    await expect(powered).toHaveAttribute('href', brand.project.url);
    await expect(powered).toHaveText(`Avec ${brand.name}, logiciel libre sous licence ${brand.project.licence}`);
  } else {
    await expect(powered).toHaveCount(0);
  }
  await shot(page, 'site-brand-settings');
});

// The screen in both themes, on a computer and a phone (the brand's rules: every screen seen light and dark).
for (const theme of ['dark', 'light'] as const) {
  test(`Marque › Ton site, a ${theme} theme, a computer and a phone`, async ({ page, mock }) => {
    await mock({
      admin: true,
      siteBrand: siteBrandMock({ Editable: true, Name: 'Ciné Dupont', Accent: ORANGE }, { Logo: png(512, 512, ORANGE), Wordmark: png(600, 120, ORANGE) }),
      ...(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {}),
    });
    await seedSession(page, { isAdmin: true });
    for (const [device, size] of [['desktop', DESKTOP], ['phone', PHONE]] as const) {
      await page.setViewportSize(size);
      await page.goto('/admin/branding');
      await expect(page.getByRole('group', { name: 'Ton site' })).toBeVisible();
      await expect(page.getByRole('group', { name: 'Logo', exact: true }).getByText('512 × 512', { exact: true })).toBeVisible();
      await shot(page, `admin-site-brand-${theme}-${device}`);
    }
  });
}
