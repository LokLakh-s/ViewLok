import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import { canIdentify, identifyLookup, refreshQuery } from '@/lib/jellyfin/itemAdmin';
import { JellyfinError } from '@/lib/jellyfin/client';
import { episodeCode, removalFailure, removalLines, requestLabel } from '@/lib/jellycrowd/admin/removal';
import type { RemovalPlanDto } from '@/lib/jellycrowd/admin/types';

setLang('fr');

test('refreshQuery: jellyfin-web\'s three modes; images and trickplay replaced with a full refresh only', () => {
  assert.deepEqual(refreshQuery('scan', true, true), {
    Recursive: 'true', ImageRefreshMode: 'Default', MetadataRefreshMode: 'Default', ReplaceAllImages: 'false', RegenerateTrickplay: 'false', ReplaceAllMetadata: 'false',
  });
  assert.deepEqual(refreshQuery('missing', true, false), {
    Recursive: 'true', ImageRefreshMode: 'FullRefresh', MetadataRefreshMode: 'FullRefresh', ReplaceAllImages: 'true', RegenerateTrickplay: 'false', ReplaceAllMetadata: 'false',
  });
  assert.equal(refreshQuery('all', false, true).ReplaceAllMetadata, 'true');
  assert.equal(refreshQuery('all', false, true).RegenerateTrickplay, 'true');
});

test('identifyLookup: the name, the year, the ids typed (empty ones kept); nothing without a name or an id', () => {
  assert.deepEqual(identifyLookup({ itemId: 'i', name: '  Up ', year: '2009', ids: { Tmdb: '', Imdb: '' } }), {
    SearchInfo: { Name: 'Up', Year: 2009, ProviderIds: { Tmdb: '', Imdb: '' } }, ItemId: 'i',
  });
  assert.deepEqual(identifyLookup({ itemId: 'i', name: '', year: '', ids: { Tmdb: ' 14160 ' } }), {
    SearchInfo: { ProviderIds: { Tmdb: '14160' } }, ItemId: 'i',
  });
  assert.equal(identifyLookup({ itemId: 'i', name: ' ', year: '2009', ids: { Tmdb: '' } }), null);
});

test('canIdentify: films, series, collections… for an administrator only (itemHelper.js)', () => {
  assert.equal(canIdentify({ Id: 'm', Type: 'Movie' }, true), true);
  assert.equal(canIdentify({ Id: 's', Type: 'Series' }, true), true);
  assert.equal(canIdentify({ Id: 'e', Type: 'Episode' }, true), false);
  assert.equal(canIdentify({ Id: 'm', Type: 'Movie' }, false), false);
});

test('subtitles: the formats jellyfin-web uploads; a track with a path (a file beside the video) can be deleted', async () => {
  const { subtitleFormat, subtitleTracks } = await import('@/lib/jellyfin/itemAdmin');
  assert.equal(subtitleFormat('Film.FR.SRT'), 'srt');
  assert.equal(subtitleFormat('film.ass'), 'ass');
  assert.equal(subtitleFormat('film.txt'), null);
  assert.deepEqual(subtitleTracks([
    { Index: 0, Type: 'Subtitle', DisplayTitle: 'French - SUBRIP - External', Path: '/m/Up.fra.srt' },
    { Index: 1, Type: 'Video' },
    { Index: 3, Type: 'Subtitle', Language: 'eng' },
  ]), [
    { index: 0, title: 'French - SUBRIP - External', path: '/m/Up.fra.srt', deletable: true },
    { index: 3, title: 'eng', path: null, deletable: false },
  ]);
});

test('images: jellyfin-web\'s two lists, a page of providers\' images, an upload\'s content type', async () => {
  const { imageGroups, remoteImagesQuery, imageContentType } = await import('@/lib/jellyfin/itemAdmin');
  const g = imageGroups([
    { ImageType: 'Backdrop', ImageIndex: 1, ImageTag: 'b1' }, { ImageType: 'Primary', ImageTag: 'p' },
    { ImageType: 'Chapter', ImageIndex: 0, ImageTag: 'c' }, { ImageType: 'Backdrop', ImageIndex: 0, ImageTag: 'b0' },
  ]);
  assert.deepEqual(g.images.map((i) => i.ImageTag), ['p']);
  assert.deepEqual(g.backdrops.map((i) => i.ImageTag), ['b0', 'b1']);
  assert.deepEqual(remoteImagesQuery({ type: 'Backdrop', provider: '', allLanguages: true, startIndex: 30 }),
    { Type: 'Backdrop', StartIndex: '30', Limit: '30', IncludeAllLanguages: 'true' });
  assert.deepEqual(remoteImagesQuery({ type: '', provider: 'TheMovieDb', allLanguages: false, startIndex: 0 }),
    { ProviderName: 'TheMovieDb', StartIndex: '0', Limit: '30', IncludeAllLanguages: 'false' });
  assert.equal(imageContentType('logo.PNG'), 'image/png');
  assert.equal(imageContentType('poster.jpg'), 'image/jpg');
  assert.equal(imageContentType('poster.jpg', 'image/jpeg'), 'image/jpeg');
});

// ---- « Supprimer partout » (ViewLok's server, decided 02/10/2026)

const plan = (over: Partial<RemovalPlanDto>): RemovalPlanDto => ({ ItemId: 'i', Kind: 'movie', Name: 'Up', Active: true, Removed: [], Kept: [], ...over });
const req = (UserName: string, Season?: number, Episode?: number) => ({ Id: UserName, UserId: UserName, UserName, Status: 'Available', Season, Episode });

test('Supprimer partout: what goes, from where, whose requests, who keeps the rest of the series', () => {
  assert.deepEqual(removalLines(plan({ Backend: 'radarr', Removed: [req('alice'), req('bob')] })), [
    'Le film sera supprimé du serveur, fichiers compris.',
    'Radarr le retire aussi : il ne sera plus téléchargé.',
    'Les demandes de alice, bob disparaissent.',
  ]);
  assert.deepEqual(removalLines(plan({ Kind: 'season', Season: 2, Backend: 'sonarr', Removed: [req('bob', 2), req('carol', 2, 3)], Kept: [req('alice')] })), [
    'La saison 2 sera supprimée du serveur, fichiers compris.',
    'Sonarr ne le suit plus : il ne sera plus téléchargé.',
    'Les demandes de bob (saison 2), carol (S02E03) disparaissent.',
    'alice garde le reste de la série.',
  ]);
  assert.deepEqual(removalLines(plan({ Kind: 'episode', Season: 1, Episode: 12 })), [
    'L’épisode S01E12 sera supprimé du serveur, fichier compris.',
    'Personne ne l’a demandé.',
  ], 'no backend acting: nothing said of Radarr nor Sonarr');
  assert.equal(removalLines(plan({ Kind: 'series' }))[0], 'La série entière sera supprimée du serveur, fichiers compris.');
  assert.equal(removalLines(plan({ Kind: 'other' }))[0], 'Cet élément sera supprimé du serveur, fichiers compris.');
  assert.equal(requestLabel(req('dan', 3)), 'dan (saison 3)');
  assert.equal(episodeCode(10, 2), 'S10E02');
});

test('Supprimer partout: what a refusal says (502 to try again, 409 wanted again, 503 not yet)', () => {
  assert.match(removalFailure(new JellyfinError(502, '/x')), /réessaie/);
  assert.equal(removalFailure(new JellyfinError(409, '/x')), 'Quelqu’un vient de le demander : rien n’a été supprimé.');
  assert.match(removalFailure(new JellyfinError(503, '/x')), /basculement/);
  assert.equal(removalFailure(new Error('network')), 'La suppression a échoué. Réessaie.');
});
