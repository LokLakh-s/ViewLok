// « Mauvais média » (12/11/2026; gateway: requests/bad-media.ts): from a movie's page, an episode's (its pack's other
// episodes offered) or the player's « Réglages »; refused when ViewLok did not download it or another just did; not
// there without ViewLok's word. Réglages › Médias signalés: the member's, one undone after a yes. Modération ›
// Signalements: everyone's at its head, ongoing first, the torrent said. Every screen dark and light, computer and phone.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { displayPreferencesMock } from './display-preferences-mocks';
import { badMediaMock, type BadMediaMock } from './bad-media-mocks';
import { seedSession, type MockOptions } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const report = (o: Record<string, unknown>) => ({
  MediaType: 'movie', Others: [], ByMe: false, Owner: false, CanUndo: true, Status: 'searching', ReportedAt: '2026-11-12T09:00:00.000Z', ...o,
});
const mine = () => [
  report({ Id: 12, Title: 'Dune : Deuxième partie', TmdbId: 693134, PosterPath: '/dune2.jpg', Reason: 'language', Note: 'C’est en russe, sans sous-titres.', ReportedBy: 'Toi', ByMe: true }),
  report({ Id: 11, Title: 'Severance', MediaType: 'tv', TmdbId: 95396, Season: 1, Episode: 3, SeriesItemId: 'series-severance', PosterPath: '/severance.jpg',
    Others: [{ Season: 1, Episode: 4 }], Reason: 'wrong_title', ReportedBy: 'Bob', Owner: true, Status: 'replaced', ReplacedAt: '2026-11-12T11:30:00.000Z' }),
  report({ Id: 10, Title: 'Mad Max: Fury Road', TmdbId: 76341, Reason: 'quality', ReportedBy: 'Toi', ByMe: true, Status: 'cancelled', CanUndo: false, CancelledBy: 'Alice',
    ReportedAt: '2026-11-10T20:00:00.000Z' }),
];
const admin = () => [
  { ...mine()[0], ReportedBy: 'Chloé', ByMe: false, Torrent: 'Dune.Part.Two.2024.RUSSIAN.1080p.WEB.x264', Pending: true },
  { ...mine()[1], Torrent: 'Severance.S01.MULTi.1080p.WEB.x264-NoTag' },
  { ...mine()[2], ReportedBy: 'Bob', Torrent: 'Mad.Max.Fury.Road.2015.CAM.x264' },
];
const checks = () => ({
  'movie-dune': { Reportable: true, Others: [] },
  'movie-madmax': { Reportable: true, Others: [] },
  'ep-s1e3': { Reportable: true, Others: [{ Season: 1, Episode: 1 }, { Season: 1, Episode: 2 }] },
});

const light = { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) };
const options = (bad: BadMediaMock, extra: Partial<MockOptions> = {}, flag = true): MockOptions => ({
  jellycrowd: jellycrowdMock({ visibility: fx.visibilitySettings((flag ? { BadMedia: true } : {}) as never) }), badMedia: bad,
  // An administrator's Settings/Visibility is the admin mock's.
  jellycrowdAdmin: flag ? { visibility: { BadMedia: true } } : undefined, ...extra,
});

async function openDialog(page: Page, itemId: string, title: string, menuTitle: string) {
  await page.goto(`/item/${itemId}`);
  await page.getByRole('button', { name: `Plus d’actions pour « ${menuTitle} »` }).click();
  await page.getByRole('menu', { name: menuTitle }).getByRole('menuitem', { name: 'Mauvais média' }).click();
  const dialog = page.getByRole('dialog', { name: `Mauvais média : ${title}` });
  await expect(dialog.getByRole('button', { name: 'Retirer et en chercher un autre' })).toBeVisible();
  return dialog;
}

test('a movie from its page: a reason, a word, removed; the page leaves for home and says so', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const bad = badMediaMock({ checks: checks() });
  await mock(options(bad));
  await seedSession(page);
  const dialog = await openDialog(page, 'movie-dune', 'Dune : Deuxième partie', 'Dune : Deuxième partie');
  await expect(dialog.getByRole('radio', { name: 'Pas le bon film ou épisode' })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('switch')).toHaveCount(0);
  await dialog.getByRole('radio', { name: 'Mauvaise langue' }).click();
  await dialog.getByRole('textbox', { name: 'Un mot (facultatif)' }).fill('C’est en russe, sans sous-titres.');
  await shot(page, 'bad-media-dialog-dark');
  await dialog.getByRole('button', { name: 'Retirer et en chercher un autre' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(`C’est retiré. ${brand.name} en cherche un autre ; tu peux annuler dans Réglages › Médias signalés.`)).toBeVisible();
  expect(bad.calls).toEqual(['POST /BadMedia movie-dune language false C’est en russe, sans sous-titres.']);
});

test('an episode of a pack: its other episodes offered, taken when asked; the page leaves for its series', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const bad = badMediaMock({ checks: checks() });
  await mock(options(bad));
  await seedSession(page);
  const dialog = await openDialog(page, 'ep-s1e3', 'Severance · S1E3', 'En perspective');
  const others = dialog.getByRole('switch', { name: 'Retirer aussi les 2 autres épisodes de ce torrent (S1E1, S1E2)' });
  await expect(others).toHaveAttribute('aria-checked', 'false');
  await others.click();
  await expect(others).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'bad-media-pack-dark');
  await dialog.getByRole('button', { name: 'Retirer et en chercher un autre' }).click();
  await expect(page).toHaveURL(/\/item\/series-severance$/);
  expect(bad.calls).toEqual(['POST /BadMedia ep-s1e3 wrong_title true']);
});

test(`refused: not downloaded by ${brand.name}, or another just did it; without ${brand.name}'s word, no entry at all`, async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock(options(badMediaMock({ checks: {} })));
  await seedSession(page);
  await page.goto('/item/movie-dune');
  await page.getByRole('button', { name: 'Plus d’actions pour « Dune : Deuxième partie »' }).click();
  await page.getByRole('menu', { name: 'Dune : Deuxième partie' }).getByRole('menuitem', { name: 'Mauvais média' }).click();
  const dialog = page.getByRole('dialog', { name: 'Mauvais média : Dune : Deuxième partie' });
  await expect(dialog.getByText(`Ce fichier n’a pas été téléchargé par ${brand.name} : il ne peut pas être retiré d’ici. Passe par « Signaler un problème ».`)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Retirer et en chercher un autre' })).toHaveCount(0);

  const bad = badMediaMock({ checks: checks(), refuse: { status: 409, message: 'already' } });
  await mock(options(bad));
  const again = await openDialog(page, 'movie-dune', 'Dune : Deuxième partie', 'Dune : Deuxième partie');
  await again.getByRole('button', { name: 'Retirer et en chercher un autre' }).click();
  await expect(again.getByText('Quelqu’un vient de le signaler : il est déjà retiré.')).toBeVisible();
  await expect(page).toHaveURL(/\/item\/movie-dune$/);

  await mock(options(badMediaMock({ checks: checks() }), {}, false));
  await page.goto('/item/movie-dune');
  await page.getByRole('button', { name: 'Plus d’actions pour « Dune : Deuxième partie »' }).click();
  await expect(page.getByRole('menu', { name: 'Dune : Deuxième partie' }).getByRole('menuitem', { name: 'Signaler un problème' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Mauvais média' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto('/settings');
  await expect(page.getByRole('link', { name: /Médias signalés/ })).toHaveCount(0);
});

test('from the player\'s « Réglages »: paused, reported, the player leaves', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const bad = badMediaMock({ checks: checks() });
  await mock(options(bad));
  await seedSession(page);
  await page.goto('/player/movie-madmax');
  const player = page.getByRole('region', { name: 'Lecteur vidéo' });
  await expect(player.getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();
  await page.mouse.move(700, 450);
  await player.getByRole('button', { name: 'Réglages' }).click();
  await page.locator('#lv-menu').getByRole('menuitem', { name: 'Mauvais média' }).click();
  const dialog = page.getByRole('dialog', { name: 'Mauvais média : Mad Max: Fury Road' });
  await expect(dialog.getByRole('button', { name: 'Retirer et en chercher un autre' })).toBeVisible();
  await expect.poll(() => page.locator('video').last().evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  // Its keys are its own: Space on its choices never plays the video behind.
  await dialog.getByRole('radio', { name: 'Fichier abîmé (coupé, illisible)' }).click();
  await expect(dialog.getByRole('radio', { name: 'Fichier abîmé (coupé, illisible)' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  expect(await page.locator('video').last().evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await shot(page, 'bad-media-player-dark');
  await dialog.getByRole('button', { name: 'Retirer et en chercher un autre' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(bad.calls).toEqual(['POST /BadMedia movie-madmax broken false']);
});

test('Réglages › Médias signalés: the member\'s, where each stands; one undone after a yes', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const bad = badMediaMock({ mine: mine() });
  await mock(options(bad));
  await seedSession(page);
  await page.goto('/settings');
  await page.getByRole('link', { name: /Médias signalés/ }).click();
  await expect(page).toHaveURL(/\/settings\/bad-media$/);
  await expect(page.getByText('Un autre est cherché')).toBeVisible();
  await expect(page.getByText('Remplacé le 12 novembre 2026')).toBeVisible();
  await expect(page.getByText('Annulé par Alice')).toBeVisible();
  await expect(page.getByText('Signalé par Bob le 12 novembre 2026')).toBeVisible();
  await expect(page.getByText('Pas le bon film ou épisode · avec S1E4')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Annuler le signalement de/ })).toHaveCount(2);
  await shot(page, 'bad-media-mine-dark');
  await page.getByRole('button', { name: 'Annuler le signalement de Dune : Deuxième partie' }).click();
  const ask = page.getByRole('dialog', { name: 'Annuler le signalement ?' });
  await expect(ask).toContainText(`« Dune : Deuxième partie » n’était pas mauvais ? Son torrent pourra de nouveau être pris, et ${brand.name} le reprend tout de suite.`);
  await ask.getByRole('button', { name: 'Oui, annuler le signalement' }).click();
  await expect(page.getByText('Signalement annulé.')).toBeVisible();
  await expect(page.getByText('Annulé par Toi')).toBeVisible();
  expect(bad.calls).toEqual(['POST /BadMedia/12/Undo']);

  await mock(options(badMediaMock()));
  await page.reload();
  await expect(page.getByText('Aucun média signalé. Si un film ou un épisode n’est pas le bon, ouvre son menu « … » et choisis « Mauvais média ».')).toBeVisible();
});

test('Modération › Signalements: everyone\'s bad media at its head, ongoing first, the torrent and a deletion to come said', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock(options(badMediaMock({ admin: admin() }), { admin: true }));
  await seedSession(page);
  await page.goto('/admin/moderation');
  await expect(page.getByRole('heading', { name: 'Médias signalés' })).toBeVisible();
  const filter = page.getByRole('radiogroup', { name: 'Médias signalés à montrer' });
  await expect(filter.getByRole('radio', { name: 'En cours (1)' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Torrent banni : Dune.Part.Two.2024.RUSSIAN.1080p.WEB.x264')).toBeVisible();
  await expect(page.getByText('Fichier pas encore supprimé : nouvel essai dans 5 minutes.')).toBeVisible();
  await expect(page.getByText('Signalé par Chloé le 12 novembre 2026')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Problèmes signalés' })).toBeVisible();
  await shot(page, 'bad-media-admin-dark');
  await filter.getByRole('radio', { name: 'Tous (3)' }).click();
  await expect(page.getByText('Torrent banni : Mad.Max.Fury.Road.2015.CAM.x264')).toBeVisible();
});

// The other looks: light on a computer and on a phone, dark on a phone; each screen.
for (const [look, size, theme] of [['light', DESKTOP, 'light'], ['light-phone', PHONE, 'light'], ['dark-phone', PHONE, 'dark']] as const) {
  test(`the screens, ${look}`, async ({ page, mock }) => {
    await page.setViewportSize(size);
    const extra = theme === 'light' ? light : {};
    await mock(options(badMediaMock({ checks: checks(), mine: mine(), admin: admin() }), { ...extra, admin: true }));
    await seedSession(page);
    const dialog = await openDialog(page, 'ep-s1e3', 'Severance · S1E3', 'En perspective');
    await dialog.getByRole('radio', { name: 'Mauvaise langue' }).click();
    await shot(page, `bad-media-pack-${look}`);
    await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
    await page.goto('/settings/bad-media');
    await expect(page.getByText('Un autre est cherché')).toBeVisible();
    await shot(page, `bad-media-mine-${look}`);
    await page.goto('/admin/moderation');
    await expect(page.getByText('Torrent banni : Dune.Part.Two.2024.RUSSIAN.1080p.WEB.x264')).toBeVisible();
    await shot(page, `bad-media-admin-${look}`);
  });
}
