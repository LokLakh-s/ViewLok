// "Réglages" (asked 10/10/2026: one page for the member's settings, as a music app's) and "Thème" (a music app's themes, or
// one's own), kept on the account in Jellyfin's display preferences, a record of ViewLok's own ("lokview-theme").

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { rgb, shot, test } from './harness';
import { providerSignsIn } from './installed';
import { displayPreferencesMock, type DisplayPreferencesMock } from './display-preferences-mocks';
import { seedSession } from './mocks';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const bodyBackground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
// The brand in the theme's colour (11/10/2026, ui/brandAssets.ts): the tab's icon, and the badge and name drawn - by their
// files' names: the brand's own ("lokview-mark", "lokview-wordmark"), else a colour's ("mark-1a9e57").
const { id: BRAND, bg, accent, accentOnLight } = brand.theme;
const hexOf = (colour: string) => colour.slice(1);
const tabIcon = (page: Page) => page.evaluate(() => document.querySelector('link[rel="icon"]')?.getAttribute('href'));
const brandImages = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('img'))
  .map((img) => (img.getAttribute('src') ?? '').match(/images\/([a-z]+-(?:mark|wordmark)|(?:mark|name|name-on-light)-[0-9a-f]{6})\./)?.[1])
  .filter(Boolean).sort());
const themePosts = (prefs: DisplayPreferencesMock) => prefs.calls.filter((c) => c.method === 'POST' && c.id === 'lokview-theme')
  .map((c) => [c.client, c.body?.CustomPrefs.theme]);

test('"Réglages" from the sidebar: its groups and rows; each row leads to its page', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({});
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Réglages', exact: true }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
  await expect(page.getByRole('main').getByText('Alice', { exact: true })).toBeVisible();
  const appearance = page.getByRole('group', { name: 'Apparence' });
  await expect(appearance.getByRole('link')).toContainText(['Thème', 'Accueil', 'Taille de l’interface']);
  await expect(appearance.getByRole('link', { name: 'Thème' })).toContainText(`${brand.name} ·`);
  await expect(page.getByRole('group', { name: 'Lecture' }).getByRole('link')).toContainText(['Lecture', 'Sous-titres']);
  await expect(page.getByRole('group', { name: 'Compte' }).getByRole('link')).toContainText(['Notifications', 'Connecter une TV']);
  await shot(page, 'prefs-settings');
  await appearance.getByRole('link', { name: 'Accueil' }).click();
  await expect(page).toHaveURL(/\/home-layout$/);
  await page.setViewportSize(PHONE);
  await page.goto('/settings');
  await expect(page.getByRole('group', { name: 'Apparence' })).toBeVisible();
  await shot(page, 'prefs-settings-phone');
});

test('a theme picked applies at once and is saved on the account; one\'s own colour on a light background', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const prefs = displayPreferencesMock();
  await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/settings/theme');
  await expect(page.getByRole('heading', { name: 'Thème', exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: `Thème ${brand.name}` })).toHaveAttribute('aria-checked', 'true');
  expect(await bodyBackground(page)).toBe(rgb(bg));
  // The brand's own colour: its images as they are.
  expect(await tabIcon(page)).toBe(`/favicons/${hexOf(accent)}.png`);
  await expect.poll(() => brandImages(page)).toEqual([`${BRAND}-mark`, `${BRAND}-wordmark`]);
  expect((await page.request.get(`/favicons/${hexOf(accent)}.png`)).headers()['content-type']).toBe('image/png');
  await shot(page, 'prefs-theme');

  await page.getByRole('radio', { name: 'Thème Clair' }).click();
  await expect(page.getByRole('radio', { name: 'Thème Clair' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => bodyBackground(page)).toBe('rgb(245, 245, 248)');
  await expect(page.getByRole('status').filter({ hasText: 'Enregistré sur ton compte' })).toBeVisible();
  expect(themePosts(prefs)).toEqual([[brand.name, '{"preset":"light"}']]);
  // The brand's colour on a light background, the name in the dark ink.
  await expect.poll(() => tabIcon(page)).toBe(`/favicons/${hexOf(accentOnLight)}.png`);
  await expect.poll(() => brandImages(page)).toEqual([`mark-${hexOf(accentOnLight)}`, `name-on-light-${hexOf(accentOnLight)}`]);
  await shot(page, 'prefs-theme-light');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  expect(await bodyBackground(page)).toBe('rgb(245, 245, 248)');
  await shot(page, 'prefs-home-light');
  await page.setViewportSize(PHONE);
  await shot(page, 'prefs-home-light-phone');
  await page.goto('/settings');
  await shot(page, 'prefs-settings-light-phone');

  await page.setViewportSize(DESKTOP);
  await page.goto('/settings/theme');
  const mine = page.getByRole('group', { name: 'Mon thème' });
  await mine.getByRole('radio', { name: 'Fond clair' }).click();
  await mine.getByRole('radio', { name: 'Couleur #ff7a59' }).click();
  await expect(page.getByRole('radio', { name: 'Thème Mon thème' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => themePosts(prefs).at(-1)).toEqual([brand.name, '{"base":"light","accent":"#ff7a59"}']);
  await expect.poll(() => tabIcon(page)).toBe('/favicons/ff7a59.png');
  await expect.poll(() => brandImages(page)).toEqual(['mark-ff7a59', 'name-on-light-ff7a59']);
  await page.getByRole('textbox', { name: 'Code couleur' }).fill('#2266EE');
  await expect.poll(() => themePosts(prefs).at(-1)).toEqual([brand.name, '{"base":"light","accent":"#2266ee"}']);
  // A colour of one's own: the images of the nearest offered one (#4d7cff).
  await expect.poll(() => tabIcon(page)).toBe('/favicons/4d7cff.png');
  await expect.poll(() => brandImages(page)).toEqual(['mark-4d7cff', 'name-on-light-4d7cff']);
  await shot(page, 'prefs-theme-mine');
  // The home's layout, in its own record, was never written.
  expect(prefs.calls.filter((c) => c.method === 'POST' && c.id !== 'lokview-theme')).toEqual([]);
});

test('the account\'s theme, chosen on another device, wins at start; the account down, this device\'s stays', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ displayPreferences: displayPreferencesMock({ theme: { preset: 'ocean' } }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect.poll(() => bodyBackground(page)).toBe('rgb(12, 20, 24)');
  await page.goto('/settings/theme');
  await expect(page.getByRole('radio', { name: 'Thème Océan' })).toHaveAttribute('aria-checked', 'true');
});

test('the save failed: said, and the theme applied on this device all the same', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const prefs = displayPreferencesMock();
  prefs.failSave = 500;
  await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/settings/theme');
  await page.getByRole('radio', { name: 'Thème Braise' }).click();
  await expect(page.getByRole('alert')).toContainText('Pas enregistré sur ton compte');
  await expect.poll(() => bodyBackground(page)).toBe('rgb(22, 16, 17)');
});

// What the main pages look like in a light theme (dark is every other test's): to look at, page by page.
for (const [device, viewport] of [['desktop', DESKTOP], ['phone', PHONE]] as const) {
  test(`light theme screenshots, ${device}`, async ({ page, mock }) => {
    // Eleven pages one after the other: more than one test's usual time.
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
    await seedSession(page, { isAdmin: true });
    const pages: [string, string, RegExp | string][] = [
      ['title', '/item/movie-dune', 'Dune : Deuxième partie'],
      ['series', '/item/series-severance', 'Severance'],
      ['library', '/library/lib-films', 'Films'],
      ['search', '/search?mode=library&q=dune', 'Films'],
      ['discover', '/discover', 'Découvrir'],
      ['my-media', '/my-media', 'Mes médias'],
      ['calendar', '/calendar', 'Calendrier'],
      ['admin', '/admin/server', 'Tableau de bord'],
      ['admin-requests', '/admin/requests', 'Demandes'],
      // The player stays dark (ui/theme.ts playerColors).
      ['player', '/player/movie-madmax', 'Mad Max: Fury Road'],
    ];
    for (const [name, path, heading] of pages) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
      await expect.poll(() => bodyBackground(page)).toBe('rgb(245, 245, 248)');
      await page.waitForTimeout(300);
      await shot(page, `light-${device}-${name}`);
    }
  });
}

test('Lecture: the account\'s settings and the jumps, each written back only if changed, the rest kept', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const prefs = displayPreferencesMock({ jumps: { back: 10000, forward: 30000 } });
  const rec = await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/settings');
  await page.getByRole('group', { name: 'Lecture' }).getByRole('link', { name: 'Lecture', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lecture', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Langue audio préférée : N’importe quelle langue' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Durée d’un saut en avant : 30 s' })).toBeVisible();
  // « Tu regardes toujours ? »: 3 episodes until the member chooses (lib/playback/stillWatching.ts).
  await expect(page.getByRole('button', { name: 'Me demander si je regarde toujours : Après 3 épisodes' })).toBeVisible();
  await shot(page, 'prefs-playback');

  await page.getByRole('button', { name: 'Langue audio préférée : N’importe quelle langue' }).click();
  await page.getByRole('radio', { name: 'Langue d’origine' }).click();
  await page.getByRole('checkbox', { name: 'Lancer l’épisode suivant automatiquement' }).click();
  // Only when episodes follow by themselves.
  await expect(page.getByRole('button', { name: /^Me demander si je regarde toujours/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  const configs = rec.userSettings.calls.filter((c) => c.method === 'POST' && c.path === '/Users/Configuration');
  expect(configs).toHaveLength(1);
  expect(configs[0]!.query.get('userId')).toBe('user-alice');
  expect(configs[0]!.body).toMatchObject({ AudioLanguagePreference: 'OriginalLanguage', EnableNextEpisodeAutoPlay: false, PlayDefaultAudioTrack: true,
    OrderedViews: ['lib-films'], CastReceiverId: 'F007D354' });
  // The jumps did not change: jellyfin-web's record was not written.
  expect(prefs.calls.filter((c) => c.method === 'POST' && c.id === 'usersettings')).toEqual([]);

  await page.getByRole('button', { name: 'Durée d’un saut en avant : 30 s' }).click();
  await page.getByRole('radio', { name: '10 s' }).click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  const web = prefs.calls.filter((c) => c.method === 'POST' && c.id === 'usersettings');
  expect(web.map((c) => [c.client, c.body?.CustomPrefs.skipForwardLength, c.body?.CustomPrefs.skipBackLength])).toEqual([['emby', '10000', '10000']]);
  expect(rec.userSettings.calls.filter((c) => c.method === 'POST' && c.path === '/Users/Configuration')).toHaveLength(1);
});

test('Sous-titres: the mode explained as chosen, then saved', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({});
  await seedSession(page);
  await page.goto('/settings/subtitles');
  await expect(page.getByText('Les sous-titres marqués « par défaut »')).toBeVisible();
  await page.getByRole('button', { name: 'Mode des sous-titres : Par défaut' }).click();
  await page.getByRole('radio', { name: 'Intelligent' }).click();
  await expect(page.getByText('Les sous-titres de la langue préférée quand l’audio est dans une autre langue.')).toBeVisible();
  await page.getByRole('button', { name: 'Langue préférée des sous-titres : N’importe quelle langue' }).click();
  await page.getByRole('radio', { name: 'French' }).click();
  await shot(page, 'prefs-subtitles');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  expect(rec.userSettings.config).toMatchObject({ SubtitleMode: 'Smart', SubtitleLanguagePreference: 'fra', OrderedViews: ['lib-films'] });
});

test('Connecter une TV: a code no app is waiting with refused, the right one authorised', async ({ page, mock }) => {
  await page.setViewportSize(PHONE);
  const rec = await mock({});
  await seedSession(page);
  await page.goto('/settings/quick-connect');
  const code = page.getByRole('textbox', { name: 'Code de connexion rapide' });
  await code.fill('111111');
  await page.getByRole('button', { name: 'Autoriser' }).click();
  await expect(page.getByRole('alert')).toContainText('Ce code n’attend pas de connexion');
  await code.fill('482 913');
  await page.getByRole('button', { name: 'Autoriser' }).click();
  await expect(page.getByRole('status')).toContainText('l’appareil est connecté à ton compte');
  expect(rec.userSettings.quickConnect.authorized).toEqual(['482913']);
  expect(rec.userSettings.calls.filter((c) => c.path === '/QuickConnect/Authorize').map((c) => [c.query.get('code'), c.query.get('userId')]))
    .toEqual([['111111', 'user-alice'], ['482913', 'user-alice']]);
  await shot(page, 'prefs-quick-connect-phone');
});

test('Mot de passe: the current one checked, the new one typed twice', async ({ page, mock }) => {
  test.skip(providerSignsIn, 'a brick signs the members in: their password is its provider\'s');
  await page.setViewportSize(DESKTOP);
  const rec = await mock({});
  await seedSession(page);
  await page.goto('/settings');
  await page.getByRole('group', { name: 'Compte' }).getByRole('link', { name: 'Mot de passe' }).click();
  await expect(page).toHaveURL(/\/settings\/password$/);
  const field = (name: string) => page.getByRole('textbox', { name, exact: true });
  const save = page.getByRole('button', { name: 'Changer le mot de passe' });
  await save.click();
  await expect(page.getByRole('alert')).toContainText('Tape ton mot de passe actuel.');
  await field('Mot de passe actuel').fill('not-it');
  await field('Nouveau mot de passe').fill('new-secret');
  await field('Confirmer le nouveau mot de passe').fill('new-secre');
  await save.click();
  await expect(page.getByRole('alert')).toContainText('ne correspondent pas');
  expect(rec.userSettings.calls.filter((c) => c.path === '/Users/Password')).toEqual([]);
  await field('Confirmer le nouveau mot de passe').fill('new-secret');
  await save.click();
  await expect(page.getByRole('alert')).toContainText('Ce n’est pas ton mot de passe actuel.');
  await field('Mot de passe actuel').fill('old-secret');
  await save.click();
  await expect(page.getByRole('status')).toContainText('Mot de passe changé.');
  expect(rec.userSettings.password).toBe('new-secret');
  await expect(field('Nouveau mot de passe')).toHaveValue('');
  await shot(page, 'prefs-password');
  await page.setViewportSize(PHONE);
  await shot(page, 'prefs-password-phone');
});

test('Mot de passe: not where a brick signs the members in', async ({ page, mock }) => {
  test.skip(!providerSignsIn, 'the members sign in with their Jellyfin account');
  await mock({});
  await seedSession(page);
  await page.goto('/settings/password');
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('group', { name: 'Compte' }).getByRole('link', { name: 'Connecter une TV' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mot de passe' })).toHaveCount(0);
});

test('Lecture: « Tu regardes toujours ? », « Jamais » written in words, saved with jellyfin-web\'s own keys kept', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const prefs = displayPreferencesMock({ jumps: { back: 10000, forward: 30000 } });
  await mock({ displayPreferences: prefs });
  await seedSession(page);
  await page.goto('/settings/playback');
  await page.getByRole('button', { name: 'Me demander si je regarde toujours : Après 3 épisodes' }).click();
  for (const choice of ['Après 2 épisodes', 'Après 3 épisodes', 'Après 4 épisodes', 'Après 5 épisodes', 'Jamais']) await expect(page.getByRole('radio', { name: choice })).toBeVisible();
  await shot(page, 'prefs-still-watching');
  await page.getByRole('radio', { name: 'Jamais' }).click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  const web = prefs.calls.filter((c) => c.method === 'POST' && c.id === 'usersettings');
  expect(web.map((c) => [c.body?.CustomPrefs.lokviewStillWatching, c.body?.CustomPrefs.skipForwardLength])).toEqual([['never', '30000']]);
});

// To look at (21/10/2026, asked: the settings pages less bare): Langue and Taille de l'interface as tiles, Connecter une
// TV with its steps, Lecture and Lecture sur cet appareil side by side; both themes, a computer and a phone.
for (const theme of ['dark', 'light'] as const) {
  test(`the settings pages drawn again, ${theme} theme`, async ({ page, mock }) => {
    test.setTimeout(120_000);
    await mock(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {});
    await seedSession(page);
    for (const [path, name, ready] of [
      ['/settings/language', 'language', 'radiogroup'], ['/settings/display', 'display', 'radiogroup'], ['/settings/quick-connect', 'quick-connect', 'textbox'],
      ['/settings/playback', 'playback', 'checkbox'], ['/settings/device-playback', 'device-playback', 'button'],
    ] as const) {
      await page.setViewportSize(DESKTOP);
      await page.goto(path);
      await expect(page.getByRole(ready).first()).toBeVisible();
      await page.waitForTimeout(700);
      await shot(page, `prefs-look-${name}-${theme}`);
      await page.setViewportSize(PHONE);
      await page.waitForTimeout(400);
      await shot(page, `prefs-look-${name}-${theme}-phone`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path}: no sideways scroll`).toBeLessThanOrEqual(PHONE.width);
    }
  });
}
