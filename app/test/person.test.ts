// A person's page (lib/person.ts, decided 20/10/2026: rows as a music app's artist page): which title goes in which row,
// the rows' order by what the person is known for, each row's order, their age, the lines about their life.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import { ageAt, inRow, knownLabel, lifeLines, personHref, personRows, rowItems, rowOrder, type PersonCredit } from '@/lib/person';

const credit = (o: Partial<PersonCredit> & Pick<PersonCredit, 'TmdbId'>): PersonCredit => ({
  MediaType: 'movie', Title: `T${o.TmdbId}`, VoteAverage: 7, Available: false, Genres: [], Cast: [], Directors: [], Writers: [], Requested: false,
  Characters: ['Role'], Jobs: [], Departments: [], Popularity: 1, VoteCount: 100, EpisodeCount: null, Appearance: false, Short: false, ...o,
});

test('a title in its rows: acted films, series, shorts; directing, writing; as themselves in Appearances only', () => {
  const film = credit({ TmdbId: 1 });
  const series = credit({ TmdbId: 2, MediaType: 'tv' });
  const short = credit({ TmdbId: 3, Short: true });
  const talk = credit({ TmdbId: 4, MediaType: 'tv', Characters: ['Self'], Appearance: true, VoteCount: 5000 });
  const directed = credit({ TmdbId: 5, Characters: [], Jobs: ['Director'], Departments: ['Directing'] });
  const both = credit({ TmdbId: 6, Jobs: ['Director'], Departments: ['Directing'] });
  const written = credit({ TmdbId: 7, Characters: [], Jobs: ['Screenplay'], Departments: ['Writing'] });
  const rows = (c: PersonCredit) => (['films', 'series', 'shorts', 'directing', 'writing', 'appearances'] as const).filter((r) => inRow(c, r));
  assert.deepEqual(rows(film), ['films']);
  assert.deepEqual(rows(series), ['series']);
  assert.deepEqual(rows(short), ['shorts']);
  assert.deepEqual(rows(talk), ['appearances']);
  assert.deepEqual(rows(directed), ['directing']);
  assert.deepEqual(rows(both), ['films', 'directing']);
  assert.deepEqual(rows(written), ['writing']);
  assert.ok(!inRow(talk, 'best'), 'a talk show is never among the best known');
});

test('the rows\' order: on ViewLok, the best known, then what they are known for first; empty rows left out', () => {
  assert.deepEqual(rowOrder('Acting'), ['library', 'best', 'films', 'series', 'shorts', 'directing', 'writing', 'appearances']);
  assert.deepEqual(rowOrder('Directing').slice(0, 4), ['library', 'best', 'directing', 'films']);
  assert.deepEqual(rowOrder('Writing').slice(0, 3), ['library', 'best', 'writing']);
  const page = { KnownFor: 'Acting', Credits: [credit({ TmdbId: 1, Available: true }), credit({ TmdbId: 2, MediaType: 'tv', VoteCount: 3 })] };
  assert.deepEqual(personRows(page).map((r) => r.row), ['library', 'best', 'films', 'series']);
});

test('each row\'s order: the best known by votes (twelve, with some votes); the others newest first, the undated first of all', () => {
  const credits = [
    credit({ TmdbId: 1, ReleaseDate: '2001-12-19', VoteCount: 25000 }),
    credit({ TmdbId: 2, ReleaseDate: '2024-03-01', VoteCount: 900 }),
    credit({ TmdbId: 3, ReleaseDate: undefined, VoteCount: 0 }),
    credit({ TmdbId: 4, ReleaseDate: '2010-01-01', VoteCount: 5 }),
  ];
  assert.deepEqual(rowItems({ Credits: credits }, 'films').map((c) => c.TmdbId), [3, 2, 4, 1]);
  assert.deepEqual(rowItems({ Credits: credits }, 'best').map((c) => c.TmdbId), [1, 2], 'fewer than 20 votes: not "known"');
  const many = Array.from({ length: 30 }, (_, i) => credit({ TmdbId: 100 + i, VoteCount: 1000 + i }));
  assert.equal(rowItems({ Credits: many }, 'best').length, 12);
});

test('age: in whole years, the day before the birthday a year less; at death', () => {
  assert.equal(ageAt('1969-05-14', new Date('2026-05-13T12:00:00Z')), 56);
  assert.equal(ageAt('1969-05-14', new Date('2026-05-14T12:00:00Z')), 57);
  assert.equal(ageAt(null, new Date()), null);
  assert.equal(ageAt('1969', new Date()), null);
});

test('the lines about their life, in French, as a woman, a man or anyone; the first of the month is "1er"', () => {
  setLang('fr');
  const now = new Date('2026-10-20T12:00:00Z');
  assert.deepEqual(lifeLines({ Gender: 1, Birthday: '1969-05-14', Deathday: null, PlaceOfBirth: 'Melbourne, Victoria, Australia' }, now),
    ['Née le 14 mai 1969 à Melbourne, Victoria, Australia (57 ans)']);
  assert.deepEqual(lifeLines({ Gender: 2, Birthday: '1940-03-01', Deathday: '2020-01-01', PlaceOfBirth: null }, now),
    ['Né le 1er mars 1940', 'Mort le 1er janvier 2020, à 79 ans']);
  assert.deepEqual(lifeLines({ Gender: 0, Birthday: null, Deathday: null, PlaceOfBirth: 'Lyon' }, now), ['Naissance : Lyon']);
  assert.deepEqual(lifeLines({ Gender: 3, Birthday: null, Deathday: null, PlaceOfBirth: null }, now), []);
  assert.equal(knownLabel({ KnownFor: 'Acting', Gender: 1 }), 'Actrice');
  assert.equal(knownLabel({ KnownFor: 'Directing', Gender: 2 }), 'Réalisateur');
  assert.equal(knownLabel({ KnownFor: 'Acting', Gender: 0 }), 'Interprète');
  assert.equal(knownLabel({ KnownFor: 'Something', Gender: 1 }), null);
});

test('the page\'s address: TMDB\'s id, or a library person\'s Jellyfin id with their name', () => {
  assert.equal(personHref(112), '/person/112');
  assert.equal(personHref('0123456789abcdef0123456789abcdef', 'Cate Blanchett'), '/person/0123456789abcdef0123456789abcdef?name=Cate%20Blanchett');
});
