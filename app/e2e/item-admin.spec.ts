// An administrator's actions on a title (asked 02/10/2026), as jellyfin-web 12.1 has them: "Actualiser les
// métadonnées" (a mode, images and trickplay replaced with a full refresh) and "Identifier" (search by name, year
// or id, choose, apply). Against the mocked Jellyfin (shapes checked on Jellyfin 12.1: realtest/item_admin_check.py).

import { expect } from '@playwright/test';
import { brand } from '../src/brand';
import { displayPreferencesMock } from './display-preferences-mocks';
import { seedSession } from './mocks';
import { shot, test } from './harness';

const film = 'Mad Max: Fury Road';

test('an administrator refreshes a film from its card: the mode, the images; Jellyfin is asked, a notice says so', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/library/lib-films');
  const link = page.getByRole('link', { name: new RegExp(`^${film}`) }).first();
  await link.hover({ position: { x: 6, y: 6 } });
  await page.getByRole('button', { name: `Plus d’actions pour « ${film} »` }).click();
  const menu = page.getByRole('menu', { name: film });
  await expect(menu.getByRole('menuitem')).toHaveText([/Informations du média/, /Rechercher des sous-titres/, /Signaler un problème/, /Sélectionner/, /Tout lire à partir d’ici/, /Éditer les métadonnées/, /Modifier les images/, /Modifier les sous-titres/, /Identifier/, /Actualiser les métadonnées/, /Supprimer partout/]);
  await menu.getByRole('menuitem', { name: 'Actualiser les métadonnées' }).click();
  const dialog = page.getByRole('dialog', { name: `Actualiser les métadonnées · ${film}` });
  // The scan mode first: no image switches.
  await expect(dialog.getByRole('switch')).toHaveCount(0);
  await dialog.getByRole('combobox', { name: 'Mode d’actualisation' }).selectOption('missing');
  await dialog.getByRole('switch', { name: 'Remplacer les images existantes' }).click();
  await shot(page, 'item-admin-refresh');
  await dialog.getByRole('button', { name: /Actualiser$/ }).click();
  await expect(page.getByText(`Actualisation de « ${film} » mise en file d’attente.`)).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(rec.itemAdmin.refreshes).toEqual([{ itemId: 'movie-madmax', query: {
    Recursive: 'true', ImageRefreshMode: 'FullRefresh', MetadataRefreshMode: 'FullRefresh', ReplaceAllImages: 'true', RegenerateTrickplay: 'false', ReplaceAllMetadata: 'false',
  } }]);
});

test('an administrator identifies a film from its page: name and year, the results, one chosen, its images replaced', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/item/movie-madmax');
  const actions = page.getByRole('group', { name: 'Actions' });
  await actions.getByRole('button', { name: `Plus d’actions pour « ${film} »` }).click();
  await page.getByRole('menu', { name: film }).getByRole('menuitem', { name: 'Identifier' }).click();
  const dialog = page.getByRole('dialog', { name: `Identifier · ${film}` });
  // Nothing typed: asked for a name or an id, nothing sent.
  await dialog.getByRole('button', { name: 'Rechercher' }).click();
  await expect(dialog.getByText('Saisis un nom ou un identifiant externe.')).toBeVisible();
  expect(rec.itemAdmin.searches).toEqual([]);
  await expect(dialog.getByRole('textbox', { name: 'ID TheMovieDb Movie' })).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nom' }).fill('Mad Max');
  await dialog.getByRole('textbox', { name: 'Année' }).fill('2015');
  await dialog.getByRole('button', { name: 'Rechercher' }).click();
  const results = dialog.getByRole('list');
  await expect(results.getByRole('listitem')).toHaveCount(2);
  expect(rec.itemAdmin.searches).toEqual([{ type: 'Movie', body: { SearchInfo: { Name: 'Mad Max', Year: 2015, ProviderIds: { Tmdb: '', Imdb: '' } }, ItemId: 'movie-madmax' } }]);
  await shot(page, 'item-admin-identify-results');
  await dialog.getByRole('button', { name: 'Choisir Mad Max: Fury Road, 2015, TheMovieDb' }).click();
  await expect(dialog.getByRole('switch', { name: 'Remplacer les images existantes' })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: /OK$/ }).click();
  await expect(page.getByText(`« ${film} » est identifié : ses métadonnées arrivent.`)).toBeVisible();
  expect(rec.itemAdmin.applied).toHaveLength(1);
  expect(rec.itemAdmin.applied[0]).toMatchObject({ itemId: 'movie-madmax', replaceAllImages: 'true', body: { Name: 'Mad Max: Fury Road', ProviderIds: { Tmdb: '76341' } } });
});

test('a member has none of these entries', async ({ page, mock }) => {
  await mock();
  await seedSession(page);
  await page.goto('/item/movie-madmax');
  await page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: `Plus d’actions pour « ${film} »` }).click();
  const menu = page.getByRole('menu', { name: film });
  await expect(menu.getByRole('menuitem', { name: 'Informations du média' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Identifier' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Actualiser les métadonnées' })).toHaveCount(0);
});

test('an administrator edits a film\'s subtitles: a file beside the video deleted after a confirmation, a file uploaded', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/item/movie-madmax');
  await page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: `Plus d’actions pour « ${film} »` }).click();
  await page.getByRole('menu', { name: film }).getByRole('menuitem', { name: 'Modifier les sous-titres' }).click();
  const dialog = page.getByRole('dialog', { name: `Modifier les sous-titres · ${film}` });
  const mine = dialog.getByRole('list');
  await expect(mine.getByRole('listitem')).toHaveCount(2);
  await expect(mine).toContainText('/media/videos/movie-madmax.fre.srt');
  // Only the file beside the video can go.
  await expect(dialog.getByRole('button', { name: /^Supprimer / })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Supprimer Français - SUBRIP - Externe' }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirmer la suppression' });
  await confirm.getByRole('button', { name: /Supprimer$/ }).click();
  await expect(dialog.getByText('Sous-titres supprimés.')).toBeVisible();
  expect(rec.itemAdmin.deletes).toEqual([{ itemId: 'movie-madmax', index: 0 }]);
  // Upload: the app's language first (French, Jellyfin's "fra"), for the deaf.
  await expect(dialog.getByRole('combobox', { name: 'Langue' })).toHaveValue('fra');
  await dialog.getByRole('switch', { name: 'Sous-titrage pour sourds et malentendants' }).click();
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: /Choisir un fichier$/ }).click();
  await (await chooser).setFiles({ name: 'Mad.Max.fr.srt', mimeType: 'application/x-subrip', buffer: Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nBonjour.\n') });
  await expect(dialog.getByText('Fichier : Mad.Max.fr.srt')).toBeVisible();
  await shot(page, 'item-admin-subtitles');
  await dialog.getByRole('button', { name: /Téléverser$/ }).click();
  await expect(dialog.getByText('Sous-titres ajoutés : ils apparaissent dans le lecteur d’ici quelques instants.')).toBeVisible();
  expect(rec.itemAdmin.uploads).toEqual([{ itemId: 'movie-madmax', body: { Language: 'fra', Format: 'srt', IsForced: false, IsHearingImpaired: true, DataLength: 56 } }]);
});

test('an administrator edits a film\'s images: deleted after a confirmation, a backdrop moved, one downloaded online, a file uploaded', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/item/movie-madmax');
  await page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: `Plus d’actions pour « ${film} »` }).click();
  await page.getByRole('menu', { name: film }).getByRole('menuitem', { name: 'Modifier les images' }).click();
  const dialog = page.getByRole('dialog', { name: `Modifier les images · ${film}` });
  await expect(dialog.getByRole('list', { name: 'Images' }).getByRole('listitem')).toHaveCount(2);
  await expect(dialog.getByRole('list', { name: 'Arrière-plans' }).getByRole('listitem')).toHaveCount(2);
  await shot(page, 'item-admin-images');
  // Delete the logo, after a confirmation.
  await dialog.getByRole('button', { name: 'Supprimer l’image Logo' }).click();
  await page.getByRole('dialog', { name: 'Supprimer l’image ?' }).getByRole('button', { name: /Supprimer$/ }).click();
  await expect(dialog.getByText('Image supprimée.')).toBeVisible();
  // The first backdrop moved right.
  await dialog.getByRole('list', { name: 'Arrière-plans' }).getByRole('listitem').first().getByRole('button', { name: 'Déplacer à droite' }).click();
  await expect(dialog.getByText('Ordre des arrière-plans modifié.')).toBeVisible();
  // Online: the posters (TMDB's previews shown, OMDb's not), one downloaded.
  await dialog.getByRole('button', { name: 'Rechercher des images Principale' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Type' })).toHaveValue('Primary');
  await expect(dialog.getByRole('list').getByRole('listitem')).toHaveCount(2);
  await expect(dialog.getByText('Aperçu indisponible ici (The Open Movie Database)')).toBeVisible();
  await shot(page, 'item-admin-images-online');
  await dialog.getByRole('button', { name: 'Télécharger : Principale, 2 000 × 3 000, TheMovieDb' }).click();
  await expect(dialog.getByText('Image téléchargée.')).toBeVisible();
  // Upload a file as the backdrop.
  await dialog.getByRole('button', { name: /Retour$/ }).click();
  await dialog.getByRole('button', { name: /Téléverser une image$/ }).click();
  await dialog.getByRole('combobox', { name: 'Type d’image' }).selectOption('Backdrop');
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: /Choisir un fichier$/ }).click();
  await (await chooser).setFiles({ name: 'fond.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
  await dialog.getByRole('button', { name: /Téléverser$/ }).click();
  await expect(dialog.getByText('Image téléversée.')).toBeVisible();
  expect(rec.itemAdmin.images).toEqual([
    { action: 'delete', itemId: 'movie-madmax', type: 'Logo' },
    { action: 'move', itemId: 'movie-madmax', type: 'Backdrop', index: 0, newIndex: 1 },
    { action: 'download', itemId: 'movie-madmax', type: 'Primary', url: 'https://image.tmdb.org/t/p/original/poster-a.jpg' },
    { action: 'upload', itemId: 'movie-madmax', type: 'Backdrop', contentType: 'image/png', length: 12 },
  ]);
});

test('an administrator edits a film\'s metadata: the overview, a tag, a person, the overview locked; everything else goes back as it was', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/item/movie-madmax');
  await page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: `Plus d’actions pour « ${film} »` }).click();
  await page.getByRole('menu', { name: film }).getByRole('menuitem', { name: 'Éditer les métadonnées' }).click();
  const dialog = page.getByRole('dialog', { name: `Éditer les métadonnées · ${film}` });
  await expect(dialog.getByRole('textbox', { name: 'Titre', exact: true })).toHaveValue(film);
  await expect(dialog.getByRole('textbox', { name: 'Année' })).toHaveValue('2015');
  // A film: its critic rating, no series fields.
  await expect(dialog.getByRole('textbox', { name: 'Note des critiques' })).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'État' })).toHaveCount(0);
  await dialog.getByRole('textbox', { name: 'Synopsis' }).fill(`Un résumé écrit dans ${brand.name}.`);
  await dialog.getByRole('textbox', { name: 'Nouvelle valeur : Étiquettes' }).fill('Culte');
  await dialog.getByRole('button', { name: /Ajouter à Étiquettes$/ }).click();
  await expect(dialog.getByRole('list', { name: 'Étiquettes' }).getByRole('listitem')).toHaveText([/Culte/]);
  await dialog.getByRole('textbox', { name: 'Nom', exact: true }).fill('George Miller');
  await dialog.getByRole('combobox', { name: 'Type' }).selectOption('Director');
  await dialog.getByRole('button', { name: /Ajouter une personne$/ }).click();
  await dialog.getByRole('switch', { name: 'Synopsis' }).click();
  await shot(page, 'item-admin-metadata');
  await dialog.getByRole('button', { name: /Sauvegarder$/ }).click();
  await expect(page.getByText(`« ${film} » : élément enregistré.`)).toBeVisible();
  expect(rec.itemAdmin.saved).toHaveLength(1);
  const body = rec.itemAdmin.saved[0]!.body;
  expect(body).toMatchObject({ Id: 'movie-madmax', Name: film, ProductionYear: 2015, Overview: `Un résumé écrit dans ${brand.name}.`, Tags: ['Culte'], LockedFields: ['Overview'] });
  expect((body.People as { Name: string; Type: string }[]).at(-1)).toMatchObject({ Name: 'George Miller', Type: 'Director' });
  // Every field jellyfin-web sends is there (Jellyfin wipes a field left out).
  for (const key of ['OriginalTitle', 'ForcedSortName', 'CommunityRating', 'PremiereDate', 'DateCreated', 'OfficialRating', 'CustomRating', 'Genres', 'Studios', 'ProviderIds', 'PreferredMetadataLanguage', 'Taglines', 'LockData']) {
    expect(body, key).toHaveProperty(key);
  }
});

// ---- « Supprimer partout » (decided 02/10/2026): the files, Radarr/Sonarr and the requests.

test('« Supprimer partout » from a card: what goes is said first; a failure deletes nothing; then the film goes', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/library/lib-films');
  await page.getByRole('link', { name: new RegExp(`^${film}`) }).first().hover({ position: { x: 6, y: 6 } });
  await page.getByRole('button', { name: `Plus d’actions pour « ${film} »` }).click();
  const menu = page.getByRole('menu', { name: film });
  await expect(menu.getByRole('menuitem').last()).toHaveText(/Supprimer partout/);
  await menu.getByRole('menuitem', { name: 'Supprimer partout' }).click();
  const dialog = page.getByRole('dialog', { name: `Supprimer partout · ${film}` });
  await expect(dialog.getByText('Le film sera supprimé du serveur, fichiers compris.')).toBeVisible();
  await expect(dialog.getByText('Radarr le retire aussi : il ne sera plus téléchargé.')).toBeVisible();
  await expect(dialog.getByText('La demande de alice disparaît.')).toBeVisible();
  await expect(dialog.getByText('C’est définitif.')).toBeVisible();
  await shot(page, 'item-admin-delete');
  // Radarr, Sonarr or Jellyfin failing: said, the dialog stays, nothing recorded as deleted.
  rec.itemAdmin.removeFails = 502;
  await dialog.getByRole('button', { name: /Supprimer partout$/ }).click();
  await expect(dialog.getByText(/n’a pas fait sa part/)).toBeVisible();
  expect(rec.itemAdmin.removed).toEqual([]);
  await dialog.getByRole('button', { name: /Supprimer partout$/ }).click();
  await expect(page.getByText(`« ${film} » est supprimé partout.`)).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(rec.itemAdmin.removed).toEqual(['movie-madmax']);
});

for (const theme of ['dark', 'light'] as const) {
  test(`« Supprimer partout » on a selection (21/10/2026): every title's plan first; one failing stays and is said, the next try deletes it (${theme}, computer and phone)`, async ({ page, mock }) => {
    const rec = await mock({ admin: true, displayPreferences: displayPreferencesMock({ theme: { preset: theme } }) });
    await seedSession(page, { isAdmin: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/library/lib-films');
    await page.getByRole('button', { name: 'Sélectionner' }).first().click();
    await page.getByRole('checkbox', { name: /Mad Max/ }).click();
    await page.getByRole('checkbox', { name: /Intouchables/ }).click();
    const bar = page.getByRole('region', { name: 'Sélection' });
    await bar.getByRole('button', { name: 'Autres actions' }).click();
    await page.getByRole('menuitem', { name: 'Supprimer partout' }).click();
    const dialog = page.getByRole('dialog', { name: 'Supprimer partout · 2 titres' });
    const titles = dialog.getByRole('listitem');
    await expect(titles).toHaveCount(2);
    // In the grid's order (by title), each with what goes.
    await expect(titles.nth(0)).toContainText('Intouchables');
    await expect(titles.nth(1)).toContainText(film);
    await expect(titles.nth(1)).toContainText('Le film sera supprimé du serveur, fichiers compris.');
    await expect(titles.nth(1)).toContainText('Radarr le retire aussi : il ne sera plus téléchargé.');
    await expect(dialog.getByText('C’est définitif.')).toBeVisible();
    await shot(page, `selection-delete-${theme}`);
    // The first deletion fails (Radarr, Sonarr or Jellyfin): said with its title; the other goes all the same.
    rec.itemAdmin.removeFails = 502;
    await dialog.getByRole('button', { name: 'Supprimer partout (2)' }).click();
    await expect(dialog.getByText('1 titre supprimé. Ceux-ci restent :')).toBeVisible();
    await expect(dialog.getByText(/Intouchables : Radarr, Sonarr ou Jellyfin n’a pas fait sa part/)).toBeVisible();
    await expect(titles).toHaveCount(1);
    expect(rec.itemAdmin.removed).toEqual(['movie-madmax']);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await shot(page, `selection-delete-${theme}-phone`);
    // Again: the one left only.
    await dialog.getByRole('button', { name: 'Supprimer partout (1)' }).click();
    await expect(page.getByText('2 titres supprimés partout.')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(rec.itemAdmin.removed).toEqual(['movie-madmax', 'movie-intouchables']);
  });
}

test('a member\'s selection: no « Supprimer partout »', async ({ page, mock }) => {
  await mock({});
  await seedSession(page);
  await page.goto('/library/lib-films');
  await page.getByRole('button', { name: 'Sélectionner' }).first().click();
  await page.getByRole('checkbox', { name: /Mad Max/ }).click();
  await page.getByRole('region', { name: 'Sélection' }).getByRole('button', { name: 'Autres actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Marquer non vu' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Supprimer partout' })).toHaveCount(0);
});

test('« Supprimer partout » on a series\' page: the whole series; then a season from its own "…": whose requests go, who keeps the rest', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/item/series-severance');
  await page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: 'Plus d’actions pour « Severance »' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer partout' }).click();
  let dialog = page.getByRole('dialog', { name: 'Supprimer partout · Severance' });
  await expect(dialog.getByText('La série entière sera supprimée du serveur, fichiers compris.')).toBeVisible();
  await expect(dialog.getByText('Sonarr ne le suit plus : il ne sera plus téléchargé.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Fermer sans supprimer' }).click();
  await expect(dialog).toHaveCount(0);

  // The chosen season's "…": its administration under « Ajouter… » (jellyfin-web's season menu).
  await page.getByRole('button', { name: 'Options de « Saison 1 »' }).click();
  await page.getByRole('menu', { name: 'Saison 1' }).getByRole('menuitem', { name: 'Supprimer partout' }).click();
  dialog = page.getByRole('dialog', { name: 'Supprimer partout · Severance · Saison 1' });
  await expect(dialog.getByText('La saison 1 sera supprimée du serveur, fichiers compris.')).toBeVisible();
  await expect(dialog.getByText('La demande de bob (saison 1) disparaît.')).toBeVisible();
  await expect(dialog.getByText('alice garde le reste de la série.')).toBeVisible();
  await dialog.getByRole('button', { name: /Supprimer partout$/ }).click();
  await expect(page.getByText('« Severance · Saison 1 » est supprimé partout.')).toBeVisible();
  expect(rec.itemAdmin.removed).toEqual(['season-s1']);
});

test('« Supprimer partout » on an episode\'s page: then its series\' page', async ({ page, mock }) => {
  const rec = await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/item/ep-s1e1');
  await page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: /^Plus d’actions pour/ }).click();
  await page.getByRole('menuitem', { name: 'Supprimer partout' }).click();
  const dialog = page.getByRole('dialog', { name: /^Supprimer partout · / });
  await expect(dialog.getByText('L’épisode S01E01 sera supprimé du serveur, fichier compris.')).toBeVisible();
  await dialog.getByRole('button', { name: /Supprimer partout$/ }).click();
  await expect.poll(() => rec.itemAdmin.removed).toEqual(['ep-s1e1']);
  // The page leaves the episode, gone, for its series (a season has no page of its own).
  await expect(page).toHaveURL(/\/item\/series-severance$/);
});

test('an administrator\'s "Rechercher des sous-titres" on a card opens the search only, never the editor beside it', async ({ page, mock }) => {
  await mock({ admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/library/lib-films');
  await page.getByRole('link', { name: new RegExp(`^${film}`) }).first().hover({ position: { x: 6, y: 6 } });
  await page.getByRole('button', { name: `Plus d’actions pour « ${film} »` }).click();
  await page.getByRole('menu', { name: film }).getByRole('menuitem', { name: 'Rechercher des sous-titres' }).click();
  await expect(page.getByRole('dialog', { name: `Sous-titres pour « ${film} »` })).toBeVisible();
  await expect(page.getByRole('dialog', { name: `Modifier les sous-titres · ${film}` })).toHaveCount(0);
});
