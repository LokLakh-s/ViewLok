import { test } from 'node:test';
import assert from 'node:assert/strict';
import { episodeLabel, formatClock, formatRuntime, progressPercent, resumeTicks, TICKS_PER_SECOND, yearLabel } from '@/lib/format';
import { setLang } from '@/i18n';
import { defaultSeason } from '@/lib/series';
import { cardText } from '@/ui/itemText';

const min = (m: number) => m * 60 * TICKS_PER_SECOND;

test('formatRuntime', () => {
  setLang('fr');
  assert.equal(formatRuntime(min(52)), '52 min');
  assert.equal(formatRuntime(min(120)), '2 h');
  assert.equal(formatRuntime(min(112)), '1 h 52 min');
  assert.equal(formatRuntime(undefined), null);
  assert.equal(formatRuntime(10 * TICKS_PER_SECOND), null);
});

test('formatClock', () => {
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(min(12) + 5 * TICKS_PER_SECOND), '12:05');
  assert.equal(formatClock(min(62) + 13 * TICKS_PER_SECOND), '1:02:13');
});

test('episodeLabel', () => {
  setLang('fr');
  assert.equal(episodeLabel({ ParentIndexNumber: 1, IndexNumber: 3 }), 'S1 · É3');
  assert.equal(episodeLabel({ IndexNumber: 3 }), null);
  setLang('en');
  assert.equal(episodeLabel({ ParentIndexNumber: 0, IndexNumber: 2 }), 'S0 · E2');
  setLang('fr');
});

test('yearLabel: a film its year, a series its span', () => {
  setLang('fr');
  assert.equal(yearLabel({ Type: 'Movie', ProductionYear: 2021 }), '2021');
  assert.equal(yearLabel({ Type: 'Series', ProductionYear: 2015, Status: 'Ended', EndDate: '2019-06-01T00:00:00Z' }), '2015 – 2019');
  assert.equal(yearLabel({ Type: 'Series', ProductionYear: 2015, Status: 'Ended', EndDate: '2015-12-01T00:00:00Z' }), '2015');
  assert.equal(yearLabel({ Type: 'Series', ProductionYear: 2021, Status: 'Continuing' }), 'depuis 2021');
  assert.equal(yearLabel({ Type: 'Movie' }), null);
});

test('resume position and progress', () => {
  assert.equal(resumeTicks({ Id: 'a' }), 0);
  assert.equal(resumeTicks({ Id: 'a', UserData: { PlaybackPositionTicks: 500 } }), 500);
  assert.equal(progressPercent({ Id: 'a', UserData: { PlaybackPositionTicks: 0, PlayedPercentage: 40 } }), null, 'not started');
  assert.equal(progressPercent({ Id: 'a', UserData: { PlaybackPositionTicks: 5, PlayedPercentage: 42.5 } }), 42.5);
  assert.equal(progressPercent({ Id: 'a', RunTimeTicks: 200, UserData: { PlaybackPositionTicks: 50 } }), 25);
  assert.equal(progressPercent({ Id: 'a', UserData: { PlaybackPositionTicks: 50 } }), null, 'no length known');
});

test('defaultSeason: the next episode\'s season, else the first regular one', () => {
  const seasons = [{ Id: 'sp', IndexNumber: 0 }, { Id: 's1', IndexNumber: 1 }, { Id: 's2', IndexNumber: 2 }];
  assert.equal(defaultSeason(seasons, { Id: 'e', SeasonId: 's2' }), 's2');
  assert.equal(defaultSeason(seasons, null), 's1', 'not the specials');
  assert.equal(defaultSeason(seasons, { Id: 'e', SeasonId: 'gone' }), 's1');
  assert.equal(defaultSeason([{ Id: 'sp', IndexNumber: 0 }], null), 'sp');
  assert.equal(defaultSeason([], null), null);
  assert.equal(defaultSeason(seasons, { Id: 'e', SeasonId: 's1' }, 's2'), 's2', 'the one asked for');
  assert.equal(defaultSeason(seasons, null, 'gone'), 's1');
});

test('cardText: an episode goes by its series, then its number and name', () => {
  setLang('fr');
  assert.deepEqual(cardText({ Id: 'e', Type: 'Episode', Name: 'Bœuf', SeriesName: 'The Bear', ParentIndexNumber: 2, IndexNumber: 1 }), { title: 'The Bear', subtitle: 'S2 · É1 · Bœuf' });
  assert.deepEqual(cardText({ Id: 'e', Type: 'Episode', Name: 'Pilote' }), { title: 'Pilote', subtitle: 'Pilote' });
  assert.deepEqual(cardText({ Id: 'm', Type: 'Movie', Name: 'Dune', ProductionYear: 2021 }), { title: 'Dune', subtitle: '2021' });
  assert.deepEqual(cardText({ Id: 'm', Type: 'Movie', Name: 'Sans date' }), { title: 'Sans date', subtitle: null });
});
