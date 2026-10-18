// "Mon activité"'s pictures (lib/historyPictures.ts, asked 15/10/2026): by the ids ViewLok's server gives, else by name
// in the member's library (JellyCrowd's answers), a movie by its title, an episode by its series', never between two.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyPicture, libraryByName, needsNames, seriesOfLabel } from '@/lib/historyPictures';
import type { BaseItem } from '@/lib/jellyfin/types';

const item = (Id: string, Type: string, Name: string, tag = `t-${Id}`) => ({ Id, Type, Name, ImageTags: { Primary: tag } }) as unknown as BaseItem;

test('by the server\'s ids: a movie its own poster, an episode its series\'', () => {
  assert.deepEqual(historyPicture({ itemId: 'm1', type: 'Movie', name: 'Dune' }, null), { itemId: 'm1', type: 'Primary' });
  assert.deepEqual(historyPicture({ itemId: 'e1', seriesId: 's1', type: 'Episode', name: 'Pilot', seriesName: 'Severance' }, null), { itemId: 's1', type: 'Primary' });
  assert.equal(needsNames({ itemId: 'e1', seriesId: 's1', type: 'Episode', name: 'Pilot' }), false);
  assert.equal(needsNames({ type: 'Movie', name: 'Dune' }), true);
});

test('by name (JellyCrowd\'s answers): one title alone bearing it, case and spaces aside; two: none', () => {
  const byName = libraryByName([
    item('m1', 'Movie', 'Dune'), item('s1', 'Series', 'Severance'), item('m2', 'Movie', 'Solaris'), item('m3', 'Movie', 'Solaris'), item('s2', 'Series', 'Dune'),
  ]);
  assert.deepEqual(historyPicture({ type: 'Movie', name: ' dune ' }, byName), { itemId: 'm1', type: 'Primary', tag: 't-m1' });
  assert.deepEqual(historyPicture({ type: 'Episode', name: 'Pilot', seriesName: 'Severance' }, byName), { itemId: 's1', type: 'Primary', tag: 't-s1' });
  assert.deepEqual(historyPicture({ type: 'Series', name: 'Dune' }, byName), { itemId: 's2', type: 'Primary', tag: 't-s2' }, 'a top list\'s series');
  assert.equal(historyPicture({ type: 'Movie', name: 'Solaris' }, byName), null, 'two films of that name');
  assert.equal(historyPicture({ type: 'Movie', name: 'Gone' }, byName), null, 'no longer on ViewLok');
  assert.equal(historyPicture({ type: 'Movie', name: 'Dune' }, null), null, 'the library not known yet');
});

test('a recent play\'s label: "The Office · S2E5" is The Office\'s; a film\'s as it is', () => {
  assert.equal(seriesOfLabel('The Office · S2E5'), 'The Office');
  assert.equal(seriesOfLabel('Love, Death · Robots · S1E3 · Sonnie'), 'Love, Death · Robots');
  assert.equal(seriesOfLabel('Dune'), 'Dune');
});
