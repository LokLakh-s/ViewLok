import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateValue, formFromItem, itemFromForm, lockableFields, visibleFields, type EditableItem } from '@/lib/jellyfin/metadataEdit';

const movie: EditableItem = {
  Id: 'm', Name: 'Là-haut', Type: 'Movie', MediaType: 'Video', OriginalTitle: 'Up', ProductionYear: 2009, CommunityRating: 7.9,
  PremiereDate: '2009-05-28T00:00:00.0000000Z', DateCreated: '2026-07-04T21:33:49.1584742Z', Genres: ['Animation'], Tags: [],
  Studios: [{ Name: 'Pixar', Id: 's1' }], People: [{ Id: 'p1', Name: 'Ed Asner', Role: 'Carl', Type: 'Actor' }], ProviderIds: { Tmdb: '14160' },
  LockData: false, LockedFields: ['Tags'], Taglines: ['L’aventure'], OfficialRating: 'FR-U',
};

test('formFromItem → itemFromForm: unchanged, everything goes back as it was (dates with their time)', () => {
  const body = itemFromForm(movie, formFromItem(movie));
  assert.equal(body.Name, 'Là-haut');
  assert.equal(body.OriginalTitle, 'Up');
  assert.equal(body.PremiereDate, '2009-05-28T00:00:00.0000000Z');
  assert.equal(body.DateCreated, '2026-07-04T21:33:49.1584742Z');
  assert.equal(body.CommunityRating, 7.9);
  assert.equal(body.ProductionYear, 2009);
  assert.deepEqual(body.Studios, [{ Name: 'Pixar' }]);
  assert.deepEqual(body.People, [{ Name: 'Ed Asner', Role: 'Carl', Type: 'Actor', Id: 'p1' }]);
  assert.deepEqual(body.ProviderIds, { Tmdb: '14160' });
  assert.deepEqual(body.LockedFields, ['Tags']);
  assert.deepEqual(body.Taglines, ['L’aventure']);
  assert.equal(body.OfficialRating, 'FR-U');
  assert.equal('RunTimeTicks' in body, false);
});

test('itemFromForm: edits - a new day, an empty rating, a field locked, a tagline removed', () => {
  const f = formFromItem(movie);
  const body = itemFromForm(movie, { ...f, premiereDate: '2009-05-29', communityRating: '', enabledFields: f.enabledFields.filter((x) => x !== 'Overview'), tagline: '' });
  assert.equal(body.PremiereDate, '2009-05-29');
  assert.equal(body.CommunityRating, null);
  assert.deepEqual(body.LockedFields, ['Overview', 'Tags']);
  assert.deepEqual(body.Taglines, []);
});

test('dateValue: empty → null; the same day keeps the time; another day is the day', () => {
  assert.equal(dateValue('', '2009-05-28T00:00:00Z'), null);
  assert.equal(dateValue('2009-05-28', '2009-05-28T10:20:30Z'), '2009-05-28T10:20:30Z');
  assert.equal(dateValue('2009-06-01', '2009-05-28T10:20:30Z'), '2009-06-01');
});

test('a series: its run time in minutes, status, air days; Runtime lockable; its episode orders', () => {
  const series: EditableItem = { Id: 's', Name: 'Shtisel', Type: 'Series', IsFolder: true, RunTimeTicks: 45 * 600_000_000, Status: 'Ended', AirDays: ['Sunday'], AirTime: '21:00' };
  const f = formFromItem(series);
  assert.equal(f.seriesRuntime, '45');
  const body = itemFromForm(series, { ...f, seriesRuntime: '50', status: 'Continuing' });
  assert.equal(body.RunTimeTicks, 50 * 600_000_000);
  assert.equal(body.Status, 'Continuing');
  assert.deepEqual(body.AirDays, ['Sunday']);
  assert.deepEqual(lockableFields(series), ['Name', 'Overview', 'Genres', 'OfficialRating', 'Cast', 'ProductionLocations', 'Runtime', 'Studios', 'Tags']);
  const v = visibleFields(series);
  assert.equal(v.seriesFields, true);
  assert.equal(v.endDate, true);
  assert.equal(v.criticRating, false);
  assert.equal(v.displayOrder?.[0], '');
});

test('visibleFields: an episode has its numbers, a special its "airs before" fields; a film its critic rating and 3D', () => {
  const ep = visibleFields({ Id: 'e', Type: 'Episode', MediaType: 'Video', ParentIndexNumber: 0 });
  assert.deepEqual([ep.indexNumber, ep.parentIndexNumber, ep.specialEpisode, ep.seriesFields], [true, true, true, false]);
  const film = visibleFields(movie);
  assert.deepEqual([film.criticRating, film.video3D, film.indexNumber, film.displayOrder], [true, true, false, null]);
});
