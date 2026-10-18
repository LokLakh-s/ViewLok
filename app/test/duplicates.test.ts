// « Doublons » in « Médias » (lib/jellycrowd/admin/duplicates.ts, 19/10/2026): a title in more than one file, how it
// is named, what each file says (size, arrival, who placed it), and the search.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import { backendUnknown, duplicateTitle, fileFacts, fileName, filterDuplicates } from '@/lib/jellycrowd/admin/duplicates';
import type { DuplicateDto } from '@/lib/jellycrowd/admin/types';

setLang('fr');

const episode: DuplicateDto = {
  ItemId: 'a', Type: 'Episode', Name: 'Le retour du fils prodige', SeriesName: 'The Leftovers', SeasonNumber: 1, EpisodeNumber: 10, Backend: 'Sonarr',
  Files: [
    { ItemId: 'b', Path: '/media/tv/The Leftovers (2014)/Season 01/The.Leftovers.S01E10.mkv', Size: 4_102_316_654, DateCreated: '2026-10-18T22:48:46Z', KnownByBackend: true, Deletable: false },
    { ItemId: 'a', Path: '/media/tv/The Leftovers (2014)/Season 01/The Leftovers S01E10 copy.mkv', Size: 4_102_316_654, KnownByBackend: false, Deletable: true },
  ],
};
const movie: DuplicateDto = {
  ItemId: 'm', Type: 'Movie', Name: 'Là-haut', Backend: 'Radarr',
  Files: [{ ItemId: 'm', Path: '/media/movies/Up/Up - 1080p.mkv', Deletable: false }, { ItemId: 'n', Path: '/media/movies/Up/Up - 720p.mkv', Deletable: false }],
};

test('duplicateTitle: an episode by its show and numbers, a movie by its name', () => {
  assert.equal(duplicateTitle(episode), 'The Leftovers · S1E10 · Le retour du fils prodige');
  assert.equal(duplicateTitle(movie), 'Là-haut');
  assert.equal(duplicateTitle({ ...episode, SeasonNumber: undefined }), 'The Leftovers · Le retour du fils prodige');
});

test('fileFacts: the size, the arrival, then Sonarr or « copie à part »; nothing about who when it could not be asked', () => {
  const [known, copy] = episode.Files;
  assert.match(fileFacts(known!, 'Sonarr'), /^3,8\u00a0Gio · arrivé le .+ · Sonarr$/);
  assert.equal(fileFacts(copy!, 'Sonarr'), '3,8\u00a0Gio · copie à part');
  assert.equal(fileFacts(movie.Files[0]!, 'Radarr'), '');
  assert.equal(backendUnknown(movie), true);
  assert.equal(backendUnknown(episode), false);
});

test('fileName and the search', () => {
  assert.equal(fileName('/media/tv/X/Season 01/a b.mkv'), 'a b.mkv');
  assert.deepEqual(filterDuplicates([episode, movie], 'leftovers').map((d) => d.ItemId), ['a']);
  assert.deepEqual(filterDuplicates([episode, movie], 'la-haut').map((d) => d.ItemId), ['m'], 'accents and case aside');
  assert.equal(filterDuplicates([episode, movie], '').length, 2);
});
