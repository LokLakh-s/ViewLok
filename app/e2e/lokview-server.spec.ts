// ViewLok's server answers JellyCrowd's API (app/src/lib/serverRoute.ts): every JellyCrowd call goes to /lokview-api/,
// never to the Jellyfin server, the member's language is declared, and the settings are read and saved through ViewLok's
// Admin/Settings - operations only, the settings that stay JellyCrowd's left out.

import { expect } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { CONFIG_PATH, LIBRARIES } from './jellycrowd-settings-fixtures';
import { seedSession, type Recorded } from './mocks';

const crowdOnJellyfin = (rec: Recorded) => rec.jellyfin.filter((c) => c.url.pathname.startsWith('/JellyCrowd/')).map((c) => `${c.method} ${c.url.pathname}`);

test(`a member: the catalogue from ${brand.name}'s server, nothing from JellyCrowd on Jellyfin; the language declared`, async ({ page, mock }) => {
  const rec = await mock({});
  await seedSession(page);
  await page.goto('/discover');
  await expect.poll(() => rec.lokview.some((c) => c.startsWith('GET /Catalog/'))).toBe(true);
  await expect.poll(() => rec.languages).toEqual([{ Language: 'fr' }]);
  expect(crowdOnJellyfin(rec)).toEqual([]);
});

test('an administrator: settings from Admin/Settings, saved as operations; JellyCrowd\'s own settings not shown', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/settings/general');
  const writes = page.getByRole('textbox', { name: /^Limite d’appels : écritures/ });
  await expect(writes).toHaveValue('120');
  await expect(page.getByRole('checkbox', { name: 'Détecter les génériques de fin (Skip Outro)' })).toHaveCount(0);
  await writes.fill('60');
  await page.getByRole('region', { name: 'Enregistrement des réglages' }).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré');
  expect(rec.settings.state.opsPosts).toEqual([[{ kind: 'set', key: 'RateLimitPerMinute', from: 120, to: 60 }]]);
  expect(rec.settings.calls.some((c) => c.path === CONFIG_PATH)).toBe(false);
  expect(crowdOnJellyfin(rec)).toEqual([]);
});

test(`an administrator: the Enfants root folders, ${brand.name}'s own, in Téléchargement; saved as an operation`, async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/settings/download');
  const radarrKids = page.getByRole('button', { name: 'Dossier racine Enfants (Radarr) : Aucun : le dossier habituel' });
  await expect(radarrKids).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dossier racine Enfants (Sonarr) : Aucun : le dossier habituel' })).toBeVisible();
  await page.getByRole('button', { name: 'Connecter Radarr' }).click();
  await expect(page.getByText('Connecté : 2 dossier(s), 2 profil(s).')).toBeVisible();
  await radarrKids.click();
  await page.getByRole('radio', { name: '/data/films-4k' }).click();
  await page.getByRole('region', { name: 'Enregistrement des réglages' }).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré');
  expect(rec.settings.state.opsPosts).toEqual([[{ kind: 'set', key: 'RadarrChildRootFolderPath', from: '', to: '/data/films-4k' }]]);
  await expect(page.getByRole('button', { name: 'Dossier racine Enfants (Radarr) : /data/films-4k' })).toBeVisible();
});

test(`an administrator: "Médias sans propriétaire", ${brand.name}'s own, in Requêtes et quotas`, async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/settings/requests');
  const card = page.getByRole('group', { name: 'Médias sans propriétaire' });
  await expect(card.getByText('Aucune bibliothèque cochée : rien n’est supprimé.')).toBeVisible();
  await expect(card.getByRole('button', { name: /Voir ce qui serait supprimé/ })).toBeDisabled();
  await card.getByRole('checkbox', { name: 'Films' }).click();
  await card.getByRole('checkbox', { name: 'Séries' }).click();
  await expect(card.getByText('Actif dans 2 bibliothèques.')).toBeVisible();
  await card.getByRole('button', { name: /Enregistrer les bibliothèques/ }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Bibliothèques enregistrées.');
  expect(rec.settings.state.opsPosts).toEqual([[{ kind: 'set', key: 'UnownedCleanupLibraryIds', from: [], to: [LIBRARIES[0]!.ItemId, LIBRARIES[1]!.ItemId] }]]);
  // What the deletion task would delete now, from the saved setting.
  await card.getByRole('button', { name: /Voir ce qui serait supprimé/ }).click();
  const preview = card.getByRole('region', { name: 'Ce qui serait supprimé maintenant' });
  await expect(preview.getByText('40 titres examinés · 2 à supprimer · 2 sans raison connue (garde-fou au-delà de 4)')).toBeVisible();
  await expect(preview.getByText(/^\[Films\] Matrix · /)).toBeVisible();
  await expect(preview.getByText(/^\[Séries\] Dead City - saison 3 · /)).toBeVisible();
  await expect(preview.getByText('[Films] Nouveau : ajouté il y a moins de 24 h')).toBeVisible();
  await shot(page, 'admin-unowned');
  expect(rec.lokview).toContain('GET /Maintenance/Unowned');
});

test(`an administrator: the members' downloads, ${brand.name}'s own, in Requêtes et quotas: a number a day and a speed, saved as operations`, async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/settings/requests');
  const perDay = page.getByRole('textbox', { name: /^Téléchargements par membre et par jour/ });
  await expect(perDay).toHaveValue('10');
  const speed = page.getByRole('textbox', { name: /^Vitesse de téléchargement d’un membre \(Mo\/s\)/ });
  await expect(speed).toHaveValue('10');
  await expect(page.getByText(`Le bouton « Télécharger » de ${brand.name} et celui des applis Jellyfin`, { exact: false })).toBeVisible();
  await perDay.scrollIntoViewIfNeeded();
  await shot(page, 'admin-downloads');
  await perDay.fill('5');
  await speed.fill('0');
  await page.getByRole('region', { name: 'Enregistrement des réglages' }).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré');
  expect(rec.settings.state.opsPosts).toEqual([[
    { kind: 'set', key: 'DownloadsPerDay', from: 10, to: 5 },
    { kind: 'set', key: 'DownloadSpeedMBps', from: 10, to: 0 },
  ]]);
});

test(`an administrator: JellyCrowd's "webhook" and "script" backends are not offered by ${brand.name}'s server`, async ({ page, mock }) => {
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/admin/settings/download');
  await page.getByRole('button', { name: /^Envoi des demandes approuvées : / }).click();
  await expect(page.getByRole('radio')).toHaveText([/Aucun/, /Radarr \/ Sonarr \(Servarr\)/]);
});

test('Reprendre and À suivre: a title removed leaves both rows, "Annuler" puts it back', async ({ page, mock }) => {
  const rec = await mock({});
  await seedSession(page);
  await page.goto('/');
  const resume = page.getByRole('region', { name: 'Reprendre' });
  const nextUp = page.getByRole('region', { name: 'À suivre' });
  await expect(resume.getByRole('link', { name: /^Severance/ })).toBeVisible();
  await expect(nextUp.getByRole('link', { name: /^Severance/ })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  // On a computer, a card's "…" is among its buttons under the mouse (02/10/2026).
  await resume.getByRole('link', { name: /^Severance/ }).hover({ position: { x: 6, y: 6 } });
  await resume.getByRole('button', { name: 'Plus d’actions pour « Severance »' }).click();
  await expect(page.getByRole('menuitem', { name: 'Retirer de « Reprendre » et « À suivre »' })).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, 'continue-menu-fr-desktop');
  await page.getByRole('menuitem', { name: 'Retirer de « Reprendre » et « À suivre »' }).click();
  await expect(resume.getByRole('link', { name: /^Severance/ })).toHaveCount(0);
  await expect(nextUp.getByRole('link', { name: /^Severance/ })).toHaveCount(0, { timeout: 2000 });
  await expect(resume.getByRole('link', { name: /^Dune/ })).toBeVisible();
  expect(rec.continueHidden.map((h) => h.SeriesId)).toEqual(['series-severance']);
  const status = page.getByRole('status');
  await expect(status).toContainText('« Severance » retiré. Il revient dès que tu le relances.');
  await page.waitForTimeout(500);
  await shot(page, 'continue-removed-fr-desktop');
  await status.getByRole('button', { name: 'Annuler' }).click();
  await expect(resume.getByRole('link', { name: /^Severance/ })).toBeVisible();
  expect(rec.continueHidden).toEqual([]);
  expect(rec.lokview).toContain('POST /ContinueWatching/Unhide/ep-s1e3');
});

test('a title removed earlier stays out of the rows', async ({ page, mock }) => {
  const rec = await mock({});
  rec.continueHidden.push({ ItemId: 'movie-dune', SeriesId: null, Title: 'Dune : Deuxième partie', HiddenAtUtc: '2026-10-01T08:00:00Z' });
  await seedSession(page);
  await page.goto('/');
  const resume = page.getByRole('region', { name: 'Reprendre' });
  await expect(resume.getByRole('link', { name: /^Severance/ })).toBeVisible();
  await expect(resume.getByRole('link', { name: /^Dune/ })).toHaveCount(0);
});

test('the player: the credits from the merged media segments; JellyCrowd\'s Playback/Outro never asked', async ({ page, mock }) => {
  const rec = await mock({});
  await seedSession(page);
  // The clip lasts 12 s; the episode's segments put the credits from 9 s to its end, and the
  // episode runs 55 min: something remains after them, "Passer au bonus" (JellyCrowd's plan).
  await page.goto('/player/ep-s1e3?startTicks=80000000');
  const player = page.getByRole('region', { name: 'Lecteur vidéo' });
  await expect.poll(async () => {
    const play = player.getByRole('button', { name: 'Lecture', exact: true });
    if (await page.evaluate(() => { const v = document.querySelector('video'); return !!v && v.paused && v.readyState >= 2; }) && await play.count() > 1) await play.first().click();
    return page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);
  }, { timeout: 15_000 }).toBeGreaterThan(9.2);
  await expect(player.getByRole('button', { name: 'Passer au bonus' })).toBeVisible({ timeout: 5000 });
  expect(rec.lokview.some((c) => c.includes('/Playback/Outro'))).toBe(false);
  expect(crowdOnJellyfin(rec)).toEqual([]);
});

test('Visionnage: in the account menu; the version, the subtitles, and the titles to put back', async ({ page, mock }) => {
  const rec = await mock({});
  rec.continueHidden.push({ ItemId: 'movie-dune', SeriesId: null, Title: 'Dune : Deuxième partie', HiddenAtUtc: '2026-10-01T08:00:00Z' });
  await seedSession(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  // "Réglages" (the sidebar's), then its "Visionnage" row (ui/prefs/SettingsScreen.tsx).
  await page.getByRole('link', { name: 'Réglages', exact: true }).click();
  await page.getByRole('group', { name: 'Lecture' }).getByRole('link', { name: 'Visionnage' }).click();
  await expect(page).toHaveURL(/\/settings\/viewing$/);
  const version = page.getByRole('radiogroup', { name: 'Version préférée' });
  await expect(version.getByRole('radio')).toHaveText(['Pas de préférence', 'VO - version originale', 'VF - version française', 'VOSTFR - VO sous-titrée en français']);
  await expect(version.getByRole('radio', { name: 'Pas de préférence' })).toHaveAttribute('aria-checked', 'true');
  await version.getByRole('radio', { name: 'VOSTFR - VO sous-titrée en français' }).click();
  await page.getByRole('combobox', { name: 'Ajouter une langue…' }).selectOption('en');
  await page.getByRole('combobox', { name: 'Ajouter une langue…' }).selectOption('fr');
  await page.getByRole('button', { name: 'Retirer anglais' }).click();
  await page.getByRole('combobox', { name: 'Ajouter une langue…' }).selectOption('en');
  await shot(page, 'viewing-fr-desktop');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Enregistré.' })).toBeVisible();
  expect(rec.viewing.posts).toEqual([{ LanguagePreference: 'subtitled', SubtitleLanguages: ['fr', 'en'] }]);
  const removed = page.getByRole('group', { name: 'Retirés de « Reprendre » et « À suivre »' });
  await removed.getByRole('button', { name: 'Remettre « Dune : Deuxième partie »' }).click();
  await expect(removed).toContainText('Rien n’a été retiré.');
  expect(rec.continueHidden).toEqual([]);
});

test('Mes médias (« Mes demandes » before 22/10/2026): the next season switch in its settings, when the administrator offers it', async ({ page, mock }) => {
  const rec = await mock({});
  await seedSession(page);
  await page.goto('/my-media');
  // Opened on demand (26/10/2026).
  await page.getByRole('button', { name: /^Réglages : / }).click();
  const toggle = page.getByRole('region', { name: 'Réglages' }).getByRole('switch', { name: 'Demander automatiquement la saison suivante' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText('Quand il te reste 2 épisodes ou moins dans une saison', { exact: false })).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(rec.viewing.autoSeasonPosts).toEqual(['true']);
});
