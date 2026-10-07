// Bibliothèques, jellyfin-web's dashboard pages in ViewLok (docs/PARITE-TABLEAU-DE-BORD.md): the libraries, a new one,
// one managed (folders, options, plugins in order, images to download), and Affichage, Métadonnées, NFO - against
// Jellyfin 12.1's routes (mocked in e2e/serverAdmin.ts).

import { expect, type Page } from '@playwright/test';
import { shot, test } from './harness';
import { LIBRARIES } from './jellycrowd-settings-fixtures';
import { seedSession, type Recorded } from './mocks';

const FILMS = LIBRARIES[0]!.ItemId;

const DESKTOP = { width: 1440, height: 900 };
const calls = (rec: Recorded, method: string, path: string | RegExp) =>
  rec.server.filter((c) => c.method === method && (typeof path === 'string' ? c.path === path : path.test(c.path)));

async function open(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
}

test('the libraries: cards with their kind, folders and a scan in progress; renamed, deleted after a confirmation', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/libraries', 'Bibliothèques');
  const films = page.getByRole('group', { name: 'Films', exact: true });
  await expect(films).toContainText('/data/films');
  const series = page.getByRole('group', { name: 'Séries', exact: true });
  await expect(series).toContainText('/data/series');
  await expect(series.getByRole('progressbar', { name: 'Scan de « Séries »' })).toHaveAttribute('aria-valuenow', '37');
  await shot(page, 'admin-libraries');

  await series.getByRole('button', { name: 'Actions sur « Séries »' }).click();
  await page.getByRole('menuitem', { name: 'Renommer' }).click();
  const rename = page.getByRole('dialog', { name: 'Renommer « Séries »' });
  await expect(rename).toContainText('fait perdre toutes ses métadonnées');
  await rename.getByRole('textbox', { name: 'Nouveau nom' }).fill('Séries TV');
  await rename.getByRole('button', { name: 'Renommer' }).click();
  await expect(page.getByRole('group', { name: 'Séries TV' })).toBeVisible();
  expect(calls(rec, 'POST', '/Library/VirtualFolders/Name').map((c) => [c.query.get('name'), c.query.get('newName'), c.query.get('refreshLibrary')]))
    .toEqual([['Séries', 'Séries TV', 'true']]);

  await page.getByRole('button', { name: 'Actions sur « Séries TV »' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  await expect(page.getByRole('dialog')).toContainText('/data/series');
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByText('Bibliothèque « Séries TV » supprimée.')).toBeVisible();
  expect(calls(rec, 'DELETE', '/Library/VirtualFolders').map((c) => c.query.get('name'))).toEqual(['Séries TV']);
});

test('a new library: its kind, name and folders, its options with the server\'s plugins; added and scanned', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, '/admin/libraries', 'Bibliothèques');
  await page.getByRole('button', { name: 'Ajouter une bibliothèque' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter une bibliothèque' });
  await dialog.getByRole('button', { name: /^Type de contenu/ }).click();
  await dialog.getByRole('radio', { name: 'Films', exact: true }).click();
  await expect(dialog.getByRole('textbox', { name: 'Nom affiché' })).toHaveValue('Films');
  await dialog.getByRole('textbox', { name: 'Nom affiché' }).fill('Films 4K');
  await dialog.getByRole('button', { name: 'Ajouter un dossier' }).click();
  const browser = page.getByRole('dialog', { name: 'Ajouter un dossier' });
  await browser.getByRole('button', { name: 'films' }).click();
  await browser.getByRole('button', { name: 'Choisir ce chemin' }).click();
  await expect(dialog.getByRole('list', { name: 'Dossiers' })).toContainText('/media/films');
  // The server's plugins for movies, ticked as it says by default.
  const fetchers = dialog.getByRole('group', { name: 'Sources de métadonnées : Films' });
  await expect(fetchers.getByRole('checkbox', { name: 'TheMovieDb' })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('checkbox', { name: 'Extraire les images des chapitres', exact: true }).click();
  await shot(page, 'admin-libraries-new');
  await dialog.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.getByText('Bibliothèque « Films 4K » ajoutée')).toBeVisible();
  const added = calls(rec, 'POST', '/Library/VirtualFolders');
  expect(added).toHaveLength(1);
  expect([added[0]!.query.get('name'), added[0]!.query.get('collectionType'), added[0]!.query.get('paths'), added[0]!.query.get('refreshLibrary')])
    .toEqual(['Films 4K', 'movies', '/media/films', 'true']);
  const options = (added[0]!.body as { LibraryOptions: Record<string, unknown> }).LibraryOptions;
  expect(options).toMatchObject({ Enabled: true, EnableRealtimeMonitor: true, EnableChapterImageExtraction: true, PathInfos: [{ Path: '/media/films' }],
    LocalMetadataReaderOrder: ['Nfo'], MetadataSavers: [], SubtitleFetcherOrder: ['Open Subtitles'], DisabledSubtitleFetchers: [] });
  expect(options.TypeOptions).toEqual([expect.objectContaining({ Type: 'Movie', MetadataFetchers: ['TheMovieDb', 'The Open Movie Database'],
    ImageOptions: [{ Type: 'Backdrop', Limit: 1, MinWidth: 1280 }] })]);
});

test('a library managed: a folder added and one removed at once; options saved over the ones read again, plugins reordered', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await open(page, `/admin/libraries/${FILMS}`, 'Films');
  await page.getByRole('button', { name: 'Ajouter un dossier' }).click();
  await page.getByRole('dialog', { name: 'Ajouter un dossier' }).getByRole('button', { name: 'series' }).click();
  await page.getByRole('dialog', { name: 'Ajouter un dossier' }).getByRole('button', { name: 'Choisir ce chemin' }).click();
  await expect(page.getByText('Dossier /media/series ajouté.')).toBeVisible();
  expect(calls(rec, 'POST', '/Library/VirtualFolders/Paths').map((c) => c.body)).toEqual([{ Name: 'Films', PathInfo: { Path: '/media/series' } }]);
  await page.getByRole('button', { name: 'Retirer le dossier /data/films' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retirer le dossier' }).click();
  await expect(page.getByText('Dossier /data/films retiré.')).toBeVisible();

  await expect(page.getByRole('button', { name: 'Langue de téléchargement préférée : French' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Surveiller les dossiers en temps réel' }).click();
  const fetchers = page.getByRole('group', { name: 'Sources de métadonnées : Films' });
  await fetchers.getByRole('button', { name: 'Monter « The Open Movie Database »' }).click();
  await page.getByRole('button', { name: 'Images à télécharger : Films' }).click();
  const images = page.getByRole('dialog', { name: 'Images à télécharger : Films' });
  await images.getByRole('textbox', { name: 'Nombre maximal : Backdrop' }).fill('5');
  await images.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('2 modifications');
  await shot(page, 'admin-library');
  // Meanwhile, another administrator changes another option: it must survive the save.
  const lib = rec.serverState.libraries.find((l) => l.ItemId === FILMS)!;
  lib.LibraryOptions = { ...lib.LibraryOptions, SaveLocalMetadata: true };
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  const saved = calls(rec, 'POST', '/Library/VirtualFolders/LibraryOptions').map((c) => c.body as { Id: string; LibraryOptions: Record<string, unknown> });
  expect(saved).toHaveLength(1);
  expect(saved[0]!.Id).toBe(FILMS);
  expect(saved[0]!.LibraryOptions).toMatchObject({ EnableRealtimeMonitor: false, SaveLocalMetadata: true, CustomTagDelimiters: ['/', '|', ';', '\\'],
    DisabledLocalMetadataReaders: [], MediaSegmentProviderOrder: ['Chapter Segments Provider', 'Jelly Crowd'] });
  expect(saved[0]!.LibraryOptions.TypeOptions).toEqual([expect.objectContaining({
    Type: 'Movie', MetadataFetcherOrder: ['The Open Movie Database', 'TheMovieDb'], ImageOptions: expect.arrayContaining([{ Type: 'Backdrop', Limit: 5, MinWidth: 1280 }]),
  })]);
});

test('Affichage, Métadonnées, NFO: each saved into its own configuration', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  // A tab of Bibliothèques since 20/10/2026.
  await open(page, '/admin/libraries/display', 'Bibliothèques');
  await expect(page.getByRole('navigation', { name: 'Bibliothèques : pages' }).getByRole('link', { name: 'Affichage' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: /^Date d’ajout d’un nouveau titre/ }).click();
  await page.getByRole('radio', { name: 'La date de création du fichier' }).click();
  await page.getByRole('checkbox', { name: 'Regrouper les films en collections' }).click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  expect(calls(rec, 'POST', '/System/Configuration/metadata').map((c) => c.body)).toEqual([{ UseFileCreationTimeForDateAdded: true }]);
  expect(calls(rec, 'POST', '/System/Configuration').map((c) => (c.body as Record<string, unknown>).EnableGroupingMoviesIntoCollections)).toEqual([true]);
  await shot(page, 'admin-libraries-display');

  await page.getByRole('navigation', { name: 'Bibliothèques : pages' }).getByRole('link', { name: 'Métadonnées' }).click();
  await expect(page.getByRole('navigation', { name: 'Bibliothèques : pages' }).getByRole('link', { name: 'Métadonnées' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('textbox', { name: 'Intervalle' }).fill('300');
  await page.getByRole('button', { name: /^Résolution/ }).click();
  await page.getByRole('radio', { name: '720p' }).click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  expect(calls(rec, 'POST', '/System/Configuration').at(-1)!.body).toMatchObject({ DummyChapterDuration: 300, ChapterImageResolution: 'P720' });

  await page.getByRole('navigation', { name: 'Bibliothèques : pages' }).getByRole('link', { name: 'NFO' }).click();
  await page.getByRole('button', { name: /^Enregistrer dans les NFO ce qu’a vu/ }).click();
  await page.getByRole('radio', { name: 'Bob' }).click();
  await page.getByRole('checkbox', { name: 'Enregistrer le chemin des images dans les NFO' }).click();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Enregistrement des réglages' })).toContainText('Enregistré.');
  expect(calls(rec, 'POST', '/System/Configuration/xbmcmetadata').map((c) => c.body)).toEqual([
    expect.objectContaining({ SaveImagePathsInNfo: true, ReleaseDateFormat: 'yyyy-MM-dd', UserId: expect.stringMatching(/^[0-9a-f]{32}$/) }),
  ]);
});
