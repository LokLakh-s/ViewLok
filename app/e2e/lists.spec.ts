// The rest of jellyfin-web's parity for members (asked 20/10/2026): the player's pictures over the position bar and its
// playback stats, the play queue (« Tout lire à partir d'ici », a playlist, a collection), playlists (private, shared
// with friends), collections, and « Sélectionner » on a grid - against the mocked Jellyfin and ViewLok's server
// (e2e/lists-mocks.ts).

import { expect, type Page } from '@playwright/test';
import { shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { listsMock } from './lists-mocks';
import { seedSession } from './mocks';

/** Playlists and collections turned on by the administrator (off by default, 21/10/2026). */
const listsOn = () => jellycrowdMock({ language: fx.languageSettings({ PlaylistsEnabled: true, CollectionsEnabled: true }) });

const player = (page: Page) => page.getByRole('region', { name: 'Lecteur vidéo' });

/** Shows the controls (they hide after 3 s without movement). */
async function wake(page: Page) {
  const box = page.viewportSize()!;
  await page.mouse.move(box.width / 2 + Math.random() * 40, box.height / 2);
}

test('the player: the picture of a moment over the position bar (its tile asked with the member\'s header), the playback stats', async ({ page, mock }) => {
  const lists = listsMock({ trickplay: ['movie-madmax'] });
  const rec = await mock({ lists });
  await seedSession(page);
  await page.goto('/player/movie-madmax');
  await expect(player(page).getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();
  await wake(page);
  const bar = player(page).getByRole('slider', { name: 'Position dans la vidéo' });
  const box = (await bar.boundingBox())!;
  // Over the middle of the bar: frame 6 of the first tile (12 frames, one a second, a 12 s clip).
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const thumb = page.getByTestId('lv-trickplay');
  await expect(thumb).toBeVisible();
  await expect(thumb).toHaveAttribute('data-tile', '0');
  await expect.poll(() => lists.calls.filter((c) => c.startsWith('GET trickplay movie-madmax 0')).length).toBe(1);
  const tileCall = rec.jellyfin.find((c) => c.url.pathname === '/Videos/movie-madmax/Trickplay/320/0.jpg');
  expect(tileCall?.authorization).toContain('Token=');
  await expect.poll(() => thumb.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('blob:');
  await shot(page, 'player-trickplay');

  // « Statistiques de lecture » in "Réglages": a panel, then gone with its cross.
  await wake(page);
  await player(page).getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('menuitemcheckbox', { name: /Statistiques de lecture/ }).click();
  const stats = page.getByTestId('lv-stats');
  await expect(stats).toBeVisible();
  await expect(stats.getByText('Lecture directe')).toBeVisible();
  await expect(stats.getByText('Fichier d’origine')).toBeVisible();
  await expect(stats.getByText(/^H264/)).toBeVisible();
  await shot(page, 'player-stats');
  await stats.getByRole('button', { name: 'Fermer les statistiques' }).click();
  await expect(stats).toHaveCount(0);
});

test('playlists: theirs and a friend\'s (never one made public elsewhere); a new one; one played from its page, « À suivre »', async ({ page, mock }) => {
  const lists = listsMock();
  await mock({ lists, jellycrowd: listsOn() });
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Listes de lecture' }).first().click();
  await expect(page).toHaveURL(/\/playlists$/);
  await expect(page.getByRole('heading', { name: 'Mes listes' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Films du dimanche/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Partagées avec toi' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Les séries de Chloé, Liste de Chloé/ })).toBeVisible();
  await expect(page.getByText('Liste publique')).toHaveCount(0);
  await shot(page, 'playlists');

  // A new one, empty, opened.
  await page.getByRole('button', { name: 'Nouvelle liste' }).click();
  await page.getByLabel('Nom de la liste').fill('  Soirée   pizza ');
  await page.getByRole('button', { name: 'Créer la liste' }).click();
  await expect(page).toHaveURL(/\/playlist\/pl-new-3$/);
  expect(lists.calls).toContain('POST /Playlists Soirée pizza ');
  await expect(page.getByText('Cette liste est vide')).toBeVisible();

  // Their own: « Lire » plays it in order, the next one waiting at the end.
  await page.goto('/playlist/pl-sunday');
  await expect(page.getByText('2 vidéos')).toBeVisible();
  await shot(page, 'playlist');
  await page.getByRole('button', { name: 'Lire', exact: true }).click();
  await expect(page).toHaveURL(/\/player\/movie-madmax\?queue=[0-9a-z]+&at=0$/);
  await expect(player(page).getByRole('heading', { name: 'Mad Max: Fury Road' })).toBeVisible();
  await wake(page);
  await expect(player(page).getByRole('button', { name: 'Vidéo suivante' })).toBeVisible();
  await player(page).getByRole('button', { name: 'Vidéo suivante' }).click();
  await expect(page).toHaveURL(/\/player\/movie-amelie\?queue=[0-9a-z]+&at=1$/);
  await expect(player(page).getByRole('heading', { name: /Amélie Poulain/ })).toBeVisible();
});

test('a playlist\'s owner moves, removes, renames, shares with a friend; a friend\'s is only played', async ({ page, mock }) => {
  const lists = listsMock();
  await mock({ lists, jellycrowd: listsOn() });
  await seedSession(page);
  await page.goto('/playlist/pl-sunday');
  await page.getByRole('button', { name: 'Plus d’actions pour « Le Fabuleux Destin d’Amélie Poulain »' }).click();
  await page.getByRole('menuitem', { name: 'Tout en haut' }).click();
  await expect.poll(() => lists.calls).toContain('MOVE pl-sunday e2 0');
  await expect(page.getByRole('listitem').first()).toContainText('Amélie');
  await page.getByRole('button', { name: 'Plus d’actions pour « Mad Max: Fury Road »' }).click();
  await page.getByRole('menuitem', { name: 'Retirer de la liste' }).click();
  await expect.poll(() => lists.calls).toContain('REMOVE pl-sunday e1');
  await expect(page.getByText('1 vidéo')).toBeVisible();

  await page.getByRole('button', { name: /Plus d’actions pour « Films du dimanche »/ }).click();
  await page.getByRole('menuitem', { name: 'Renommer' }).click();
  await page.getByLabel('Nom de la liste').fill('Films du samedi');
  await page.getByRole('button', { name: 'Renommer', exact: true }).click();
  await expect.poll(() => lists.calls).toContain('RENAME pl-sunday Films du samedi');

  await page.getByRole('button', { name: 'Partager' }).click();
  const share = page.getByRole('dialog', { name: /Partager/ });
  await share.getByRole('switch', { name: 'Partager avec Chloé' }).click();
  await expect.poll(() => lists.calls).toContain('SHARE pl-sunday u-chloe');
  await expect(share.getByRole('switch', { name: 'Ne plus partager avec Chloé' })).toBeChecked();
  await shot(page, 'playlist-share');
  await share.getByRole('button', { name: 'Fermer' }).click();

  // A friend's: no "…" on its lines, no share, no rename; played from a line.
  await page.goto('/playlist/pl-chloe');
  await expect(page.getByText('Liste de Chloé')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Partager' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Plus d’actions pour/ })).toHaveCount(0);
  await page.getByRole('button', { name: /Tout lire à partir d’ici · Dune/ }).click();
  await expect(page).toHaveURL(/\/player\/movie-dune\?queue=[0-9a-z]+&at=0$/);
});

test('« Ajouter à une liste » from a title\'s "…"; the collections a film is in, and a collection\'s page', async ({ page, mock }) => {
  const lists = listsMock();
  await mock({ lists, jellycrowd: listsOn() });
  await seedSession(page);
  await page.goto('/item/movie-dune');
  await page.getByRole('button', { name: /Plus d’actions pour « Dune/ }).click();
  await page.getByRole('menuitem', { name: 'Ajouter à une liste' }).click();
  const add = page.getByRole('dialog', { name: /Ajouter « Dune/ });
  await expect(add.getByRole('button', { name: 'Ajouter à « Films du dimanche »' })).toBeVisible();
  // Only their own playlists: not Chloé's.
  await expect(add.getByText('Les séries de Chloé')).toHaveCount(0);
  await shot(page, 'add-to-playlist');
  await add.getByRole('button', { name: 'Ajouter à « Films du dimanche »' }).click();
  await expect.poll(() => lists.calls).toContain('ADD pl-sunday movie-dune');
  await expect(page.getByText('Ajouté à « Films du dimanche ».')).toBeVisible();

  // The collection it is in, and its page: its titles in order, « Lire » one after the other.
  const sets = page.getByRole('region', { name: 'Collections' });
  await expect(sets.getByRole('link', { name: /La saga/ })).toBeVisible();
  await sets.getByRole('link', { name: /La saga/ }).click();
  await expect(page).toHaveURL(/\/item\/set-saga$/);
  await expect(page.getByRole('heading', { name: 'La saga' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Mad Max/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Dune/ })).toBeVisible();
  await shot(page, 'collection');
  await page.getByRole('button', { name: 'Lire', exact: true }).click();
  await expect(page).toHaveURL(/\/player\/movie-madmax\?queue=[0-9a-z]+&at=0$/);
  // No "Ajouter à une collection" nor deleting for a member.
});

test('an administrator: « Ajouter à une collection », a title taken out of one, a collection deleted', async ({ page, mock }) => {
  const lists = listsMock();
  await mock({ lists, admin: true, jellycrowd: listsOn() });
  await seedSession(page);
  await page.goto('/item/movie-amelie');
  await page.getByRole('button', { name: /Plus d’actions pour « Le Fabuleux/ }).click();
  await page.getByRole('menuitem', { name: 'Ajouter à une collection' }).click();
  const add = page.getByRole('dialog', { name: /à une collection/ });
  await add.getByRole('button', { name: 'Ajouter à « La saga »' }).click();
  await expect.poll(() => lists.calls).toContain('COLLECT set-saga movie-amelie');

  await page.goto('/item/set-saga');
  await page.hover('text=Mad Max: Fury Road');
  await page.getByRole('button', { name: 'Plus d’actions pour « Mad Max: Fury Road »' }).click();
  await page.getByRole('menuitem', { name: 'Retirer de la collection' }).click();
  await expect.poll(() => lists.calls).toContain('UNCOLLECT set-saga movie-madmax');
  await page.getByRole('button', { name: /Plus d’actions pour « La saga/ }).click();
  await page.getByRole('menuitem', { name: 'Supprimer la collection' }).click();
  await page.getByRole('button', { name: 'Supprimer la collection' }).last().click();
  await expect(page).toHaveURL(/\/collections$/);
  expect(lists.calls).toContain('DELETE collection set-saga');
  await expect(page.getByText('Aucune collection pour l’instant.')).toBeVisible();
});

test('« Sélectionner » on a library: boxes on the cards, the bar acts on the ticked ones; « Tout lire à partir d\'ici » from a card', async ({ page, mock }) => {
  const lists = listsMock();
  const rec = await mock({ lists, jellycrowd: listsOn() });
  await seedSession(page);
  await page.goto('/library/lib-films');
  await page.getByRole('button', { name: 'Sélectionner' }).first().click();
  const bar = page.getByRole('region', { name: 'Sélection' });
  await expect(bar.getByText('Touche les titres à sélectionner.')).toBeVisible();
  await page.getByRole('checkbox', { name: /Mad Max/ }).click();
  await page.getByRole('checkbox', { name: /Intouchables/ }).click();
  await expect(bar.getByText('2 sélectionnés')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Mad Max/ })).toBeChecked();
  await shot(page, 'selection');
  await bar.getByRole('button', { name: 'Marquer vu' }).click();
  await expect(page.getByText('2 titres marqués vus.')).toBeVisible();
  expect(rec.played.map((c) => `${c.method} ${c.itemId}`).sort()).toEqual(['POST movie-intouchables', 'POST movie-madmax']);
  await bar.getByRole('button', { name: 'Ajouter à une liste' }).click();
  await page.getByRole('dialog', { name: 'Ajouter 2 titres à une liste' }).getByRole('button', { name: 'Ajouter à « Films du dimanche »' }).click();
  // In the grid's order (by title).
  await expect.poll(() => lists.calls).toContain('ADD pl-sunday movie-intouchables,movie-madmax');
  await bar.getByRole('button', { name: 'Lire' }).click();
  await expect(page).toHaveURL(/\/player\/movie-intouchables\?queue=[0-9a-z]+&at=0$/);

  // Back on the grid: a card's "…" plays from it on.
  await page.goto('/library/lib-films');
  await page.hover('text=Intouchables');
  await page.getByRole('button', { name: 'Plus d’actions pour « Intouchables »' }).click();
  await page.getByRole('menuitem', { name: 'Tout lire à partir d’ici' }).click();
  await expect(page).toHaveURL(/\/player\/movie-intouchables\?queue=[0-9a-z]+&at=0$/);
});

test('playlists and collections off (the default): no entry, no "…" item, their pages say so', async ({ page, mock }) => {
  await mock({ lists: listsMock() });
  await seedSession(page);
  await page.goto('/item/movie-dune');
  await expect(page.getByRole('heading', { name: /Dune/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Listes de lecture' })).toHaveCount(0);
  await page.getByRole('button', { name: /Plus d’actions pour « Dune/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Ajouter à une liste' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Collections' })).toHaveCount(0);
  await page.goto('/playlists');
  await expect(page.getByText('Les listes de lecture ne sont pas activées.')).toBeVisible();
  await page.goto('/collections');
  await expect(page.getByText('Les collections ne sont pas activées.')).toBeVisible();
});
