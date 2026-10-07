// ViewLok's navigation in a music app's layout (ui/nav/): the sidebar on a computer (entries per
// member, the libraries, the quota, the account, the bell and the announcement, its width
// dragged and kept), the phone's header row and tab bar with its ≡ panel, the layout
// kept steady near its line, menus that stay open across it, signing out from the
// new places, and the player without any of it. Screenshots: e2e/screenshots/nav-*.png, in
// French and in English, on a computer (1440 × 900) and on phones (390 × 844, 360 × 780).

import { expect, type Locator, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { catalogueCalls, rgb, shot, test } from './harness';
import { brickMenu, providerSignsIn } from './installed';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession, type Recorded } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const SMALL = { width: 360, height: 780 };

const nav = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
const linkNames = (scope: Locator) => scope.getByRole('link').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent));
/** A menu's entries by name, once it is open. */
async function menuNames(menu: Locator) {
  await expect(menu.locator('[role^=menuitem]').first()).toBeVisible();
  return menu.locator('[role^=menuitem]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
}
const sidebarBox = async (page: Page) => (await page.getByRole('separator', { name: 'Largeur de la barre latérale' }).boundingBox())!;

/** The administrator's « Donner mon avis » and « Soutenir » (without them: a brick's links, else none). */
const LINKS = { FeedbackLinkUrl: 'https://forms.example/avis', SupportLinkUrl: 'https://dons.example' };
/** Alice's children in the account's menu (e2e/kids-mocks.ts: Léa). */
const CHILDREN = ['Profil de Léa', 'Mes enfants'];
/** The ways to sign out: the identity provider's session too, when a brick signs in. */
const SIGN_OUTS = [`Se déconnecter de ${brand.name}`, ...(providerSignsIn ? ['Se déconnecter partout'] : [])];
const MEMBER_LINKS = ['Accueil', 'Recherche', 'Découvrir', ...brickMenu, 'Films', 'Séries', 'Documentaires', 'Mes médias', 'À voir', 'Calendrier', 'Mon activité', 'Réglages'];

async function home(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
}

// ---- the sidebar's entries, per member

test('sidebar: a member\'s entries in order, the libraries (video only), the current one marked, the quota and the account at the bottom', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await home(page);
  await expect.poll(() => linkNames(nav(page))).toEqual(MEMBER_LINKS);
  await expect(nav(page).getByRole('link', { name: 'Accueil' })).toHaveAttribute('aria-current', 'page');
  await expect(nav(page).getByRole('link', { name: 'Musique' })).toHaveCount(0);
  await expect(nav(page).getByRole('link', { name: 'Administration' })).toHaveCount(0);
  await expect(page.getByText('Bibliothèques', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: `${brand.name}, retour à l’accueil` })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %), voir tes médias' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ton compte (Alice), Stockage : 120,5 Gio sur 500 Gio (24 %)' })).toBeVisible();
  // No phone bars on a computer.
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toHaveCount(0);

  // A library: its page, its entry marked; the page uses the room the sidebar leaves.
  await nav(page).getByRole('link', { name: 'Séries' }).click();
  await expect(page).toHaveURL(/\/library\/lib-series$/);
  await expect(page.getByRole('heading', { name: 'Séries', exact: true })).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Séries' })).toHaveAttribute('aria-current', 'page');
  await expect(nav(page).getByRole('link', { name: 'Accueil' })).not.toHaveAttribute('aria-current', 'page');
  const main = (await page.getByRole('main').boundingBox())!;
  expect(main.x).toBeGreaterThanOrEqual((await sidebarBox(page)).x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Keyboard: the focus ring on the entries, as everywhere.
  await page.getByRole('link', { name: `${brand.name}, retour à l’accueil` }).focus();
  await page.keyboard.press('Tab');
  await expect(nav(page).getByRole('link', { name: 'Accueil' })).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).boxShadow)).toContain(rgb(brand.theme.accent));
});

for (const theme of ['dark', 'light'] as const) {
  test(`sidebar: a short window scrolls its entries, the wordmark stays at the top, a hairline under it (asked 22/10/2026, ${theme})`, async ({ page, mock }) => {
    await mock({ admin: true, jellycrowd: jellycrowdMock(), displayPreferences: displayPreferencesMock({ theme: { preset: theme } }) });
    await seedSession(page, { isAdmin: true });
    await page.setViewportSize({ width: 1440, height: 560 });
    await page.goto('/');
    // The account's theme read, the screens drawn again.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(300);
    const home = page.getByRole('link', { name: `${brand.name}, retour à l’accueil` });
    await expect(home).toBeInViewport({ ratio: 1 });
    // Polled: the screens may be drawn once more.
    const y = async () => (await home.boundingBox())?.y ?? -1;
    await expect.poll(y).toBeGreaterThanOrEqual(0);
    const top = await y();
    // The last entries, down the sidebar's own scroll.
    await nav(page).getByRole('link', { name: 'Administration' }).scrollIntoViewIfNeeded();
    await expect(nav(page).getByRole('link', { name: 'Accueil' })).not.toBeInViewport();
    await expect(home).toBeInViewport({ ratio: 1 });
    await expect.poll(y).toBe(top);
    await page.waitForTimeout(250);
    await shot(page, `nav-sidebar-scrolled-${theme}`);
    await home.click();
    await expect(page).toHaveURL(/\/$/);
  });
}

test('sidebar: an administrator gets "Administration" last', async ({ page, mock }) => {
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await home(page);
  await expect.poll(() => linkNames(nav(page))).toEqual([...MEMBER_LINKS, 'Administration']);
  await nav(page).getByRole('link', { name: 'Administration' }).click();
  // The server's dashboard first (asked 19/10/2026).
  await expect(page).toHaveURL(/\/admin\/server$/);
  await expect(nav(page).getByRole('link', { name: 'Administration' })).toHaveAttribute('aria-current', 'page');
});

test('sidebar: the catalogue hidden from the member, nothing of it, nothing asked', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ Hidden: true, ...LINKS }), visibility: fx.visibilitySettings({ Visible: false }) }) });
  await seedSession(page);
  await home(page);
  await expect.poll(() => catalogueCalls(rec, /\/Settings\/Visibility$/).length).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await expect.poll(() => linkNames(nav(page))).toEqual(['Accueil', 'Recherche', 'J’aime', 'Films', 'Séries', 'Documentaires', 'Réglages']);
  await expect(page.getByRole('link', { name: /^Stockage/ })).toHaveCount(0);
  await expect(page.locator('[data-quota-ring]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Notifications/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ton compte (Alice)', exact: true }).click();
  // Polled, here and below: the children come after the rest of the menu.
  await expect.poll(() => menuNames(page.getByRole('menu', { name: 'Menu du compte' }))).toEqual(['Changer ma photo', ...CHILDREN, 'Donner mon avis (nouvel onglet)', 'Soutenir (nouvel onglet)', ...SIGN_OUTS]);
  await page.keyboard.press('Escape');
  // A phone: two tabs, and the ≡ panel with the libraries and the account only.
  await page.setViewportSize(PHONE);
  await expect.poll(() => linkNames(nav(page))).toEqual(['Accueil', 'Recherche']);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect.poll(() => menuNames(page.getByRole('menu', { name: 'Menu' }))).toEqual(['J’aime', 'Films', 'Séries', 'Documentaires', 'Réglages', 'Changer ma photo', ...CHILDREN, 'Donner mon avis (nouvel onglet)', 'Soutenir (nouvel onglet)',
    ...SIGN_OUTS]);
  expect(catalogueCalls(rec, /^\/JellyCrowd\/(Notifications|Polls|Quota|Catalog)/)).toEqual([]);
});

test('sidebar: a child account has no Découvrir (no JellyCrowd row is for it, decided on 01/10/2026); the rest stays', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ visibility: fx.visibilitySettings({ IsChild: true }) }) });
  await seedSession(page);
  await home(page);
  await expect.poll(() => linkNames(nav(page))).toEqual(MEMBER_LINKS.filter((name) => name !== 'Découvrir' && !brickMenu.includes(name)));
  // Nor "Signaler un problème", in the account menu nor in a card's "…": its parents file reports (decided 03/10/2026).
  await page.getByRole('button', { name: /^Ton compte \(Alice\)/ }).click();
  const account = page.getByRole('menu', { name: 'Menu du compte' });
  await expect(account.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true })).toBeVisible();
  expect(await menuNames(account)).not.toContain('Signaler un problème');
  await page.keyboard.press('Escape');
  await page.goto('/library/lib-films');
  await page.getByRole('link', { name: /^Mad Max: Fury Road/ }).first().hover({ position: { x: 6, y: 6 } });
  await page.getByRole('button', { name: 'Plus d’actions pour « Mad Max: Fury Road »' }).click();
  const menu = page.getByRole('menu', { name: 'Mad Max: Fury Road' });
  await expect(menu.getByRole('menuitem', { name: 'Informations du média' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Signaler un problème' })).toHaveCount(0);
});

test('sidebar: pressing the current section goes back to its first page', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/discover');
  await expect(page.getByRole('heading', { name: 'Tendances de la semaine' })).toBeVisible();
  await page.goto('/discover/movie/693134');
  await expect(nav(page).getByRole('link', { name: 'Découvrir' })).toHaveAttribute('aria-current', 'page');
  await nav(page).getByRole('link', { name: 'Découvrir' }).click();
  await expect(page).toHaveURL(/\/discover$/);
  await expect(page.getByRole('heading', { name: 'Tendances de la semaine' })).toBeVisible();
});

// ---- the sidebar's width

test('sidebar: dragged wider, kept after a reload; the arrows and the limits', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await home(page);
  const handle = page.getByRole('separator', { name: 'Largeur de la barre latérale' });
  await expect(handle).toHaveAttribute('aria-valuenow', '232');
  const box = await sidebarBox(page);
  const x = box.x + box.width / 2;
  const y = box.y + 300;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y, { steps: 4 });
  await page.mouse.move(x + 100, y, { steps: 4 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute('aria-valuenow', '332');
  expect(await page.evaluate(() => localStorage.getItem('lokview.sidebarWidth'))).toBe('332');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect(handle).toHaveAttribute('aria-valuenow', '332');
  expect(Math.round((await page.getByRole('main').boundingBox())!.x)).toBe(332);
  await shot(page, 'nav-fr-wide-sidebar-desktop');

  // The keyboard: 16 points an arrow, Home and End for the limits.
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(handle).toHaveAttribute('aria-valuenow', '316');
  await page.keyboard.press('Home');
  await expect(handle).toHaveAttribute('aria-valuenow', '190');
  await page.keyboard.press('End');
  await expect(handle).toHaveAttribute('aria-valuenow', '403');
  // Dragged far past the edge: the narrowest sidebar.
  const now = await sidebarBox(page);
  await page.mouse.move(now.x + now.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(20, y, { steps: 6 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute('aria-valuenow', '190');
  expect(await page.evaluate(() => localStorage.getItem('lokview.sidebarWidth'))).toBe('190');
});

test('sidebar: a width kept that makes no sense (or blocked storage) falls back to the default', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.addInitScript(() => localStorage.setItem('lokview.sidebarWidth', 'wide'));
  await home(page);
  await expect(page.getByRole('separator', { name: 'Largeur de la barre latérale' })).toHaveAttribute('aria-valuenow', '232');
});

// ---- the phone: header row, tab bar, the ≡ panel (« Plus » before 26/10/2026)

test('phone: the header row (title, bell, avatar with its ring), the tab bar, the ≡ panel and its entries', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings(LINKS), member: { notifications: mx.notifications() } }) });
  await seedSession(page);
  await page.setViewportSize(PHONE);
  await home(page);
  const tabs = nav(page);
  await expect.poll(() => linkNames(tabs)).toEqual(['Accueil', 'Recherche', 'Mes médias', 'Découvrir']);
  await expect(tabs.getByRole('link', { name: 'Accueil' })).toHaveAttribute('aria-current', 'page');
  const more = tabs.getByRole('button', { name: 'Menu', exact: true });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  // The header: no way back at home, the bell and the avatar (with the quota's ring) in sight.
  await expect(page.getByRole('button', { name: 'Retour', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Notifications, 2 non lues/ })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Ton compte (Alice), Stockage : 120,5 Gio sur 500 Gio (24 %)' })).toBeInViewport({ ratio: 1 });
  await expect(page.locator('[data-quota-ring]')).toHaveAttribute('data-quota-ring', 'accent');

  await more.click();
  const sheet = page.getByRole('menu', { name: 'Menu' });
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => menuNames(sheet)).toEqual([
    ...brickMenu, 'Films', 'Séries', 'Documentaires', 'À voir', 'Calendrier', 'Mon activité', 'Réglages',
    'Stockage : 120,5 Gio sur 500 Gio (24 %), voir tes médias', 'Changer ma photo', ...CHILDREN, 'Donner mon avis (nouvel onglet)', 'Soutenir (nouvel onglet)', 'Signaler un problème',
    ...SIGN_OUTS,
  ]);
  // The first entry has the focus; Escape closes, the focus goes back to ≡.
  await expect(sheet.getByRole('menuitem', { name: brickMenu[0] ?? 'Films' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(more).toBeFocused();

  // A page from the sheet (in the app, not a new page load): its title in the header, a way back.
  await page.evaluate(() => { (window as { lvStayed?: boolean }).lvStayed = true; });
  await more.click();
  await sheet.getByRole('menuitem', { name: 'À voir' }).click();
  await expect(page).toHaveURL(/\/watchlist$/);
  expect(await page.evaluate(() => (window as { lvStayed?: boolean }).lvStayed)).toBe(true);
  await expect(page.getByRole('banner').getByRole('heading', { name: 'À voir' })).toBeVisible();
  // Said once: the page leaves its own title to the header.
  await expect(page.getByRole('heading', { name: 'À voir' })).toHaveCount(1);
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(sheet.getByRole('menuitem', { name: 'À voir' })).toHaveAttribute('aria-current', 'page');
  await sheet.getByRole('menuitem', { name: 'Séries' }).click();
  await expect(page).toHaveURL(/\/library\/lib-series$/);
  await expect(page.getByRole('banner').getByRole('heading', { name: 'Séries' })).toBeVisible();
  await page.getByRole('button', { name: 'Retour', exact: true }).click();
  await expect(page).toHaveURL(/\/watchlist$/);
  expect(await page.evaluate(() => (window as { lvStayed?: boolean }).lvStayed)).toBe(true);

  // A tab: its page, marked, without a way back (« Mes médias » a tab since 26/10/2026).
  await tabs.getByRole('link', { name: 'Mes médias' }).click();
  await expect(page).toHaveURL(/\/my-media$/);
  await expect(tabs.getByRole('link', { name: 'Mes médias' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Retour', exact: true })).toHaveCount(0);
  await tabs.getByRole('link', { name: 'Recherche' }).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(tabs.getByRole('link', { name: 'Recherche' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('banner').getByRole('heading', { name: 'Recherche' })).toBeVisible();
});

test('phone: an administrator\'s ≡ panel ends its pages with "Administration"; everything fits at 360 points', async ({ page, mock }) => {
  await mock({ admin: true, jellycrowd: jellycrowdMock({ member: { notifications: mx.notifications() } }) });
  await seedSession(page, { isAdmin: true });
  await page.setViewportSize(SMALL);
  await home(page);
  for (const name of [/^Annonce et sondages/, /^Notifications/, /^Ton compte \(Alice\)/]) {
    await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }
  for (const name of ['Accueil', 'Recherche', 'Mes médias', 'Découvrir']) await expect(nav(page).getByRole('link', { name })).toBeInViewport({ ratio: 1 });
  await expect(nav(page).getByRole('button', { name: 'Menu', exact: true })).toBeInViewport({ ratio: 1 });
  await nav(page).getByRole('button', { name: 'Menu', exact: true }).click();
  const names = await menuNames(page.getByRole('menu', { name: 'Menu' }));
  expect(names.slice(0, 8 + brickMenu.length)).toEqual([...brickMenu, 'Films', 'Séries', 'Documentaires', 'À voir', 'Calendrier', 'Mon activité', 'Réglages', 'Administration']);
  await page.getByRole('menu', { name: 'Menu' }).getByRole('menuitem', { name: 'Administration' }).click();
  // On a phone, the administration opens on its menu (ui/admin/AdminMenu.tsx).
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('navigation', { name: 'Sections de l’administration' }).getByRole('link', { name: 'Demandes' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('heading', { name: 'Administration' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// ---- one layout or the other, steadily

test('layout: the sidebar from 800 points with a mouse, kept down to 752 (no flicker), and the screen keeps its state', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/library/lib-films?sort=year');
  await expect(page.getByRole('button', { name: 'Trier par : Date de sortie, les plus récents d’abord' })).toBeVisible();
  await expect(page.getByText('9 titres')).toBeVisible();
  const loads = () => rec.jellyfin.filter((c) => c.url.pathname === '/Items' || c.url.pathname === '/Items/lib-films').length;
  const before = loads();
  const sidebar = page.getByRole('separator', { name: 'Largeur de la barre latérale' });
  const more = page.getByRole('button', { name: 'Menu', exact: true });
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(sidebar).toBeVisible();
  // Just under the line: still the sidebar.
  await page.setViewportSize({ width: 770, height: 800 });
  await page.waitForTimeout(150);
  await expect(sidebar).toBeVisible();
  await expect(more).toHaveCount(0);
  // Well under it: the tabs; back up a little: still the tabs.
  await page.setViewportSize({ width: 740, height: 800 });
  await expect(more).toBeVisible();
  await page.setViewportSize({ width: 790, height: 800 });
  await page.waitForTimeout(150);
  await expect(more).toBeVisible();
  await expect(sidebar).toHaveCount(0);
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(sidebar).toBeVisible();
  // The screen was never reloaded: same address, same order, no new library load.
  await expect(page).toHaveURL(/sort=year/);
  await expect(page.getByRole('button', { name: 'Trier par : Date de sortie, les plus récents d’abord' })).toBeVisible();
  expect(loads()).toBe(before);
});

test('layout: a menu open in one layout is still open in the other', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await home(page);
  await page.getByRole('button', { name: /^Ton compte \(Alice\)/ }).click();
  const menu = page.getByRole('menu', { name: 'Menu du compte' });
  await expect(menu.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true })).toBeVisible();
  // Beside the sidebar, not over it.
  expect((await menu.boundingBox())!.x).toBeGreaterThanOrEqual(232);
  await page.setViewportSize(PHONE);
  await expect(menu.getByRole('menuitem', { name: 'Stockage : 120,5 Gio sur 500 Gio (24 %), voir tes médias' })).toBeVisible();
  await page.setViewportSize(DESKTOP);
  await expect(menu.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});

// ---- the bell and the announcement, from both layouts

test('bell and announcement: from the sidebar (beside it), and from the phone\'s header (the whole screen)', async ({ page, mock }) => {
  const jc = jellycrowdMock({
    visibility: fx.visibilitySettings({ AnnouncementText: '**Soirée ciné** samedi', AnnouncementLevel: 'green' }),
    member: { notifications: mx.notifications() },
  });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await home(page);
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName('Notifications, 2 non lues');
  await bell.click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel.getByText('« Le Comte de Monte-Cristo » est désormais disponible dans la bibliothèque.')).toBeVisible();
  await expect.poll(() => jc.member.posts.map((x) => x.path)).toContain('/Notifications/Mine/Read');
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(232);
  expect(box.y + box.height).toBeGreaterThan(DESKTOP.height - 40);
  await page.waitForTimeout(200);
  await shot(page, 'nav-fr-bell-desktop');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  const announcement = page.getByRole('button', { name: /^Annonce et sondages/ });
  await expect(announcement).toHaveAccessibleName('Annonce et sondages, nouvelle annonce');
  await announcement.click();
  await expect(page.getByRole('dialog', { name: 'Annonce' }).getByText('Soirée ciné', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.setViewportSize(PHONE);
  await expect(announcement).toHaveAccessibleName('Annonce et sondages');
  await bell.click();
  await expect(panel.getByText('La Guerre des étoiles', { exact: true })).toBeVisible();
  // On a phone, the whole screen (asked 11/10/2026; the Android app does the same), with its close button.
  const phoneBox = (await panel.boundingBox())!;
  expect(phoneBox.y).toBe(0);
  expect(phoneBox.height).toBeGreaterThan(PHONE.height - 2);
  await expect(panel.getByRole('button', { name: 'Fermer' })).toBeVisible();
  await shot(page, 'nav-fr-bell-phone');
  // Open across a switch of layout, too.
  await page.setViewportSize(DESKTOP);
  await expect(panel.getByText('La Guerre des étoiles', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize(PHONE);
  await announcement.click();
  const phoneAnnouncement = page.getByRole('dialog', { name: 'Annonce' });
  await expect(phoneAnnouncement.getByText('Soirée ciné', { exact: true })).toBeInViewport();
  await shot(page, 'nav-fr-announcement-phone');
  await phoneAnnouncement.getByRole('button', { name: 'Fermer' }).click();
  await expect(phoneAnnouncement).toHaveCount(0);
});

// ---- signing out from the new places

test(`sign out of ${brand.name} from the phone's avatar menu`, async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.setViewportSize(PHONE);
  await home(page);
  await page.getByRole('button', { name: /^Ton compte \(Alice\)/ }).click();
  await page.getByRole('menu', { name: 'Menu du compte' }).getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  expect(rec.jellyfin.find((c) => c.url.pathname === '/Sessions/Logout')?.method).toBe('POST');
  expect(await page.evaluate(() => localStorage.getItem('lokview.session'))).toBeNull();
});

// ---- the player: full screen, no navigation

test('the player: full screen, without the sidebar or the tabs (opened from a page, or straight from its address)', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/item/movie-madmax');
  await page.getByRole('button', { name: 'Lecture' }).click();
  await expect(page).toHaveURL(/\/player\/movie-madmax$/);
  const playerRegion = page.getByRole('region', { name: 'Lecteur vidéo' });
  await expect(playerRegion).toBeVisible();
  // Whatever stays mounted under it is covered: the window's left edge and bottom are the player's.
  const covered = (x: number, y: number) => page.evaluate(([px, py]) => {
    const el = document.elementFromPoint(px!, py!);
    return !!el?.closest('[aria-label="Lecteur vidéo"]') && !el.closest('[role=navigation]');
  }, [x, y]);
  expect(await covered(100, 450)).toBe(true);
  await page.setViewportSize(PHONE);
  expect(await covered(195, PHONE.height - 20)).toBe(true);
  expect(await covered(195, 20)).toBe(true);

  await page.goto('/player/movie-madmax');
  await expect(playerRegion).toBeVisible();
  await expect(nav(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Ton compte/ })).toHaveCount(0);
  await page.setViewportSize(DESKTOP);
  await expect(nav(page)).toHaveCount(0);
  await expect(page.getByRole('separator', { name: 'Largeur de la barre latérale' })).toHaveCount(0);
});

// ---- screenshots, in French and in English

const VIEWS = { desktop: DESKTOP, phone: PHONE, '360': SMALL } as const;

/** The same screen at each size (the layout switches in place). */
async function shots(page: Page, name: string, sizes: (keyof typeof VIEWS)[] = ['desktop', 'phone', '360']) {
  for (const size of sizes) {
    await page.setViewportSize(VIEWS[size]);
    // The mouse out of the way: no entry lit under it.
    await page.mouse.move(VIEWS[size].width - 2, 2);
    await page.waitForTimeout(350);
    await shot(page, `${name}-${size}`);
  }
  await page.setViewportSize(DESKTOP);
}

for (const lang of ['fr', 'en'] as const) {
  test.describe(`screenshots (${lang})`, () => {
    test.use({ locale: lang === 'fr' ? 'fr-FR' : 'en-US' });

    test(`the navigation on every size, ${lang}`, async ({ page, mock }) => {
      // About fifteen seconds alone, many screenshots: more room when the whole suite runs at once.
      test.setTimeout(60_000);
      const t = (fr: string, en: string) => (lang === 'fr' ? fr : en);
      await mock({ admin: true, jellycrowd: jellycrowdMock({ member: { notifications: mx.notifications() } }) });
      await seedSession(page, { isAdmin: true });
      await page.goto('/');
      await expect(page.getByRole('heading', { name: t('Reprendre', 'Continue watching') })).toBeVisible();
      await expect(page.getByRole('link', { name: t('Administration', 'Administration') })).toBeVisible();
      await expect(page.locator('[data-quota-ring]')).toBeVisible();
      await page.waitForTimeout(500);
      await shots(page, `nav-${lang}-home`);

      await page.goto('/library/lib-films');
      await expect(page.getByRole('heading', { name: t('Films', 'Films') }).first()).toBeVisible();
      await shots(page, `nav-${lang}-library`);

      await page.goto('/my-media');
      await expect(page.getByRole('list', { name: t('Tes médias', 'Your media') })).toBeVisible();
      await page.waitForTimeout(400);
      await shots(page, `nav-${lang}-my-media`);

      await page.goto('/admin/requests');
      await expect(page.getByRole('heading', { name: t('Demandes', 'Requests'), exact: true })).toBeVisible();
      await shots(page, `nav-${lang}-admin`);

      // The account menu: beside the sidebar, then a sheet on the phones.
      await page.goto('/');
      await expect(page.getByRole('heading', { name: t('Reprendre', 'Continue watching') })).toBeVisible();
      await page.getByRole('button', { name: new RegExp(`^${t('Ton compte', 'Your account')}`) }).click();
      await expect(page.getByRole('menu', { name: t('Menu du compte', 'Account menu') })).toBeVisible();
      await page.waitForTimeout(300);
      await shots(page, `nav-${lang}-account-menu`);
      await page.keyboard.press('Escape');

      // The ≡ panel, on the phones only.
      await page.setViewportSize(PHONE);
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await expect(page.getByRole('menu', { name: 'Menu' })).toBeVisible();
      await shots(page, `nav-${lang}-more`, ['phone', '360']);
    });
  });
}

test('sidebar: the libraries fold under their heading, kept on the device (asked 19/10/2026)', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await home(page);
  const heading = nav(page).getByRole('button', { name: 'Bibliothèques' });
  await expect(heading).toHaveAttribute('aria-expanded', 'true');
  await expect(nav(page).getByRole('link', { name: 'Films' })).toBeVisible();
  await heading.click();
  await expect(heading).toHaveAttribute('aria-expanded', 'false');
  await expect(nav(page).getByRole('link', { name: 'Films' })).toHaveCount(0);
  await shot(page, 'nav-libraries-folded');
  await page.reload();
  await expect(nav(page).getByRole('button', { name: 'Bibliothèques' })).toHaveAttribute('aria-expanded', 'false');
  await expect(nav(page).getByRole('link', { name: 'Films' })).toHaveCount(0);
  await nav(page).getByRole('button', { name: 'Bibliothèques' }).click();
  await expect(nav(page).getByRole('link', { name: 'Films' })).toBeVisible();
});

test('light theme: the libraries folded, and the back arrow over a title\'s picture (19/10/2026)', async ({ page, mock }) => {
  await mock({ displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page);
  await home(page);
  await nav(page).getByRole('button', { name: 'Bibliothèques' }).click();
  await expect(nav(page).getByRole('link', { name: 'Films' })).toHaveCount(0);
  await page.mouse.move(900, 500);
  await shot(page, 'nav-libraries-folded-light');
  await page.goto('/item/movie-dune');
  await expect(page.getByRole('button', { name: 'Retour', exact: true })).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'title-back-wide-light');
  await page.getByRole('button', { name: 'Retour', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test(`jellyfin-web's addresses (/web/#/…, sent to / by nginx) open ${brand.name}'s page of the same thing`, async ({ page, mock }) => {
  await mock({});
  await seedSession(page);
  await page.goto('/#/search?query=dune');
  await expect(page).toHaveURL(/\/search\?mode=library&q=dune$/);
  // The router is there too, not only the address.
  await expect(page.getByRole('radiogroup', { name: 'Où chercher' }).getByRole('radio', { name: `Sur ${brand.name}` })).toHaveAttribute('aria-checked', 'true');
  await page.goto('/#/mypreferencesmenu');
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: 'Réglages' }).first()).toBeVisible();
  await page.goto('/#/home');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
});
