// « Sorties de ce que j'aime » (social/liked-releases.ts, 10/11/2026): a liked series' new season told when its date is
// published (again if it moves) and on its first day, a liked film's saga's new film on its release; once each, in the
// member's language, the bell opening the title (on ViewLok when there); nobody told who turned it off.
//
// Run with: npm test

import { brand } from '../src/brand/index.js';
import { isKindEnabled } from '../src/notify/service.js';
import { alertKey, longDate, releaseMessage, releaseRef, seasonReleases, sequelReleases, type Release } from '../src/social/liked-releases.js';
import { stringsFor } from '../src/notify/strings.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const fr = stringsFor('fr');

test('a series: a season ahead told with its date (not past the horizon), its first week told as out, specials and old seasons never', () => {
  const seasons = [
    { SeasonNumber: 0, AirDate: '2026-11-10' }, { SeasonNumber: 1, AirDate: '2022-02-18' }, { SeasonNumber: 2, AirDate: '2026-11-04' },
    { SeasonNumber: 3, AirDate: '2027-01-16' }, { SeasonNumber: 4, AirDate: '2028-06-01' }, { SeasonNumber: 5, AirDate: null },
  ];
  const got = seasonReleases({ tmdbId: 95396, title: 'Severance', posterPath: null, seasons }, '2026-11-10', (s) => (s === 2 ? 'item2' : null));
  assert.deepEqual(got.map((r) => [r.kind, 'season' in r ? r.season : 0, 'itemId' in r ? r.itemId : '-']), [
    ['season-released', 2, 'item2'], ['season-announced', 3, '-'],
  ]);
  assert.equal(seasonReleases({ tmdbId: 1, title: 'x', posterPath: null, seasons: [{ SeasonNumber: 2, AirDate: '2026-11-02' }] }, '2026-11-10', () => null).length, 0,
    'out 8 days ago: past the window');
});

test('a saga: its other films out in the last week, not the ones the member likes', () => {
  const parts = [
    { TmdbId: 438631, Title: 'Dune', ReleaseDate: '2021-09-15' }, { TmdbId: 693134, Title: 'Dune : Deuxième partie', ReleaseDate: '2026-11-10' },
    { TmdbId: 1170608, Title: 'Dune : Le Messie', ReleaseDate: '2026-12-18' },
  ];
  const got = sequelReleases('Dune - Saga', parts, '2026-11-10', new Set([438631]), (id) => (id === 693134 ? 'm2' : null));
  assert.deepEqual(got, [{ kind: 'sequel-released', tmdbId: 693134, title: 'Dune : Deuxième partie', posterPath: null, saga: 'Dune - Saga', date: '2026-11-10', itemId: 'm2' }]);
  assert.equal(sequelReleases('Dune - Saga', parts, '2026-11-10', new Set([693134]), () => null).length, 0, 'liked already: no news');
});

test('the messages, the ledger\'s keys and what the bell opens', () => {
  const announced: Release = { kind: 'season-announced', tmdbId: 95396, title: 'Severance', posterPath: null, season: 3, date: '2027-01-16' };
  assert.deepEqual(releaseMessage(announced, '2026-11-10', fr, 'fr'), {
    title: 'Severance', subject: 'Saison 3 de « Severance » : sortie le 16 janvier 2027',
    body: 'La saison 3 de « Severance », une série que tu aimes, sortira le 16 janvier 2027.',
  });
  assert.equal(alertKey(announced), 'tv:95396:s3:announced:2027-01-16', 'a moved date is another alert');
  assert.equal(releaseRef(announced), 'tv:95396', 'not on ViewLok: its page in the catalogue');
  const out: Release = { kind: 'season-released', tmdbId: 95396, title: 'Severance', posterPath: null, season: 3, date: '2027-01-16', itemId: null };
  assert.equal(releaseMessage(out, '2027-01-16', fr, 'fr').body, 'La saison 3 de « Severance », une série que tu aimes, est sortie aujourd’hui. Tu peux la demander depuis sa fiche.');
  assert.equal(releaseMessage({ ...out, itemId: 'abc' }, '2027-01-18', stringsFor('en'), 'en').body,
    `Season 3 of "Severance", a series you like, came out on 16 January 2027, and it is already on ${brand.name}.`);
  assert.equal(releaseRef({ ...out, itemId: 'abc' }), 'abc', 'on ViewLok: the title there');
  assert.equal(alertKey(out), 'tv:95396:s3:released');
  assert.equal(longDate('2027-03-01', 'fr'), '1 mars 2027');
  assert.equal(isKindEnabled({ notifyAvailableUnreleased: false, notifyAvailableReleased: false, notifyDecisions: false, notifyQuotaExpiry: false, notifyLikedReleases: true }, 'LikedRelease'), true);
  assert.equal(isKindEnabled({ notifyAvailableUnreleased: true, notifyAvailableReleased: true, notifyDecisions: true, notifyQuotaExpiry: true }, 'LikedRelease'), false,
    'by e-mail and ntfy only when ticked');
});

const m = await startMembers();
const alice = m.member('alice');
const bob = m.member('bob');
const carol = m.member('carol');
const dave = m.member('dave', { IsDisabled: true });
m.set({ TmdbApiKey: 'tmdb-test-key' });

let severanceS3 = '2027-01-16';
m.tmdb.on(/^\/tv\/95396$/, () => ({ json: { id: 95396, name: 'Severance', poster_path: '/sev.jpg', seasons: [
  { season_number: 1, air_date: '2022-02-18', episode_count: 9 }, { season_number: 2, air_date: '2025-01-17', episode_count: 10 },
  { season_number: 3, air_date: severanceS3, episode_count: 10 },
] } }));
m.tmdb.on(/^\/movie\/438631$/, (q) => ({ json: { id: 438631, title: 'Dune', release_date: '2021-09-15',
  belongs_to_collection: { id: 726871, name: q.query.get('language')?.startsWith('fr') ? 'Dune - Saga' : 'Dune Collection' } } }));
m.tmdb.on(/^\/collection\/726871$/, (q) => ({ json: { id: 726871, name: q.query.get('language')?.startsWith('fr') ? 'Dune - Saga' : 'Dune Collection', parts: [
  { id: 438631, title: 'Dune', release_date: '2021-09-15', poster_path: '/d1.jpg' },
  { id: 1170608, title: q.query.get('language')?.startsWith('fr') ? 'Dune : Le Messie' : 'Dune: Messiah', release_date: '2026-11-08', poster_path: '/d3.jpg' },
] } }));
// Dune : Le Messie is on ViewLok already.
m.db.prepare("INSERT INTO library_items (item_id, type, name, tmdb_id, synced_at) VALUES ('d3', 'Movie', 'Dune : Le Messie', 1170608, '2026-11-09T00:00:00.000Z')").run();

const bellOf = async (who: typeof alice) => (await m.get('/Notifications/Mine', who)).json.Items.filter((n: any) => n.Event === 'LikedRelease')
  .map((n: any) => [n.Title, n.Message, n.RefId ?? null]);

test('a pass: each member told once, in their language; turned off or disabled: nothing; a moved date told again; the first day', async () => {
  m.world.clock.now = new Date('2026-11-10T08:00:00.000Z');
  for (const who of [alice, bob, carol, dave]) {
    await m.post('/Likes', who, { TmdbId: 95396, MediaType: 'tv', Title: 'Severance' });
  }
  await m.post('/Likes', alice, { TmdbId: 438631, MediaType: 'movie', Title: 'Dune' });
  await m.post('/Notifications/Mine/Language', carol, { Language: 'en' });
  let r = await m.get('/Notifications/Mine/Prefs', bob);
  assert.deepEqual([r.json.LikedReleases, r.json.NotifyLikedReleases], [true, false], 'on for everyone, by e-mail or ntfy when ticked');
  r = await m.post('/Notifications/Mine/Prefs', bob, { Enabled: true, LikedReleases: false });
  assert.equal(r.json.LikedReleases, false);
  r = await m.post('/Notifications/Mine/Prefs', bob, { Enabled: true });
  assert.equal(r.json.LikedReleases, false, 'an app that does not send it keeps it');

  assert.equal(await m.api.likedReleases.run(), 3);
  // Told in the same instant: in any order.
  assert.deepEqual((await bellOf(alice)).sort(), [
    ['Dune : Le Messie', `« Dune : Le Messie », un nouveau film de « Dune - Saga » que tu aimes, est sorti le 8 novembre 2026, et il est déjà sur ${brand.name}.`, 'd3'],
    ['Severance', 'La saison 3 de « Severance », une série que tu aimes, sortira le 16 janvier 2027.', 'tv:95396'],
  ]);
  assert.deepEqual(await bellOf(carol), [['Severance', 'Season 3 of "Severance", a series you like, comes out on 16 January 2027.', 'tv:95396']]);
  assert.deepEqual(await bellOf(bob), [], 'turned off');
  assert.deepEqual(await bellOf(dave), [], 'a disabled account');

  assert.equal(await m.api.likedReleases.run(), 0, 'told once');
  severanceS3 = '2027-02-20';
  m.world.clock.now = new Date('2026-11-11T08:00:00.000Z');
  assert.equal(await m.api.likedReleases.run(), 2, 'the date moved: Alice and Carol told again');
  assert.equal((await bellOf(alice)).filter((n: any) => n[1].includes('20 février 2027')).length, 1);

  m.world.clock.now = new Date('2027-02-20T07:00:00.000Z');
  assert.equal(await m.api.likedReleases.run(), 2, 'its first day');
  assert.ok((await bellOf(alice)).some((n: any) => n[1] === 'La saison 3 de « Severance », une série que tu aimes, est sortie aujourd’hui. Tu peux la demander depuis sa fiche.'));
  assert.equal(await m.api.likedReleases.run(), 0);
});

await run(() => m.close());
