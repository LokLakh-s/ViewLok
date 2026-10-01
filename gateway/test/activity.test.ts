// The member's activity: the history JellyCrowd kept from the playback events (here, the watch's),
// History/…, Stats/… (JellyCrowd's aggregations and roundings), the quota shown with them,
// "Continue watching" (hide, unhide, back on playback), Viewing/Mine (the version and subtitles,
// and the member's Jellyfin playback settings) and AutoRequests/Mine.
//
// Run with: npm test

import { buildDailySeries, buildOverview, label } from '../src/activity/stats.js';
import type { PlaybackRecord } from '../src/activity/history.js';
import { playbackFor, threeLetter, twoLetter } from '../src/activity/routes.js';
import { deduplicate } from '../src/quota/usage.js';
import type { PlaybackEvent } from '../src/watch/playback.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const rec = (extra: Partial<PlaybackRecord>): PlaybackRecord => ({
  id: 'x', userId: 'u1', userName: 'alice', itemId: 'i1', itemName: 'Dune', itemType: 'Movie', seriesName: '', seriesId: '', season: null, episode: null,
  client: 'ViewLok', libraryName: 'Films', playedAt: '2026-10-01T20:00:00.000Z', minutes: 10, ...extra,
});

test('aggregation: tops by plays then minutes, users by minutes, labels, minutes to one decimal (.NET)', () => {
  const records = [
    rec({ id: '1', itemId: 'a', itemName: 'A', minutes: 10.25, playedAt: '2026-10-01T22:00:00.000Z' }),
    rec({ id: '2', itemId: 'a', itemName: '', minutes: 20, userId: 'u2', userName: 'bob', playedAt: '2026-10-01T21:00:00.000Z' }),
    rec({ id: '3', itemId: 'b', itemName: 'B', minutes: 100, playedAt: '2026-10-01T20:00:00.000Z' }),
    rec({ id: '4', itemType: 'Episode', itemId: 'e1', itemName: 'Pilot', seriesId: 's1', seriesName: 'Show', season: 1, episode: 2, minutes: 40, playedAt: '2026-09-30T20:00:00.000Z' }),
  ];
  const o = buildOverview(records, 8, 20);
  assert.equal(o.TotalPlays, 4);
  assert.equal(o.TotalMinutes, 170.2, '170.25 to even');
  assert.deepEqual(o.TopMovies.map((x) => [x.ItemId, x.Name, x.Plays, x.Minutes]), [['a', 'A', 2, 30.2], ['b', 'B', 1, 100]]);
  assert.deepEqual(o.TopShows, [{ ItemId: 's1', Name: 'Show', Plays: 1, Minutes: 40 }]);
  assert.deepEqual(o.TopUsers.map((u) => [u.Name, u.Minutes]), [['alice', 150.2], ['bob', 20]]);
  assert.equal(label(records[3]!), 'Show · S1E2');
  assert.equal(o.Recent[0]!.Label, 'A');
  assert.deepEqual(o.Recent.map((x) => [x.ItemId, x.SeriesId]), [['a', null], ['a', null], ['b', null], ['e1', 's1']], 'ViewLok\'s: the pictures\' ids');
  const daily = buildDailySeries(records, new Date('2026-10-02T08:00:00Z'), 3);
  assert.deepEqual(daily, [
    { Date: '2026-09-30', Plays: 1, Minutes: 40 }, { Date: '2026-10-01', Plays: 3, Minutes: 130.2 }, { Date: '2026-10-02', Plays: 0, Minutes: 0 },
  ]);
});

test('quota shown in the statistics: claims covered by a broader one once', () => {
  const kept = deduplicate([
    { mediaType: 'tv', tmdbId: 1, season: 1, episode: null }, { mediaType: 'tv', tmdbId: 1, season: null, episode: null },
    { mediaType: 'tv', tmdbId: 1, season: null, episode: null }, { mediaType: 'tv', tmdbId: 2, season: 1, episode: 3 }, { mediaType: 'tv', tmdbId: 2, season: 1, episode: null },
  ]);
  assert.deepEqual(kept.map((c) => [c.tmdbId, c.season, c.episode]), [[1, null, null], [2, 1, null]]);
});

test('languages: two and three letters as Jellyfin\'s cultures say; the playback settings of each version', () => {
  assert.equal(twoLetter('fra'), 'fr');
  assert.equal(twoLetter('French'), 'fr');
  assert.equal(twoLetter('und'), null);
  assert.equal(twoLetter('xx'), 'xx');
  assert.equal(threeLetter('fr'), 'fra');
  assert.deepEqual(playbackFor('dubbed', 'fra', 'eng'), { setAudio: true, audioLanguage: 'fra', playDefaultAudioTrack: false, subtitleLanguage: 'eng', alwaysSubtitles: false });
  assert.deepEqual(playbackFor('original', 'fra', null), { setAudio: true, audioLanguage: null, playDefaultAudioTrack: true, subtitleLanguage: null, alwaysSubtitles: false });
  assert.deepEqual(playbackFor('subtitled', 'fra', 'eng'), { setAudio: true, audioLanguage: null, playDefaultAudioTrack: true, subtitleLanguage: 'fra', alwaysSubtitles: true });
  assert.equal(playbackFor('', 'fra', 'eng').setAudio, false);
});

// ---- through the server

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
const bob = m.member('bob');

let clock = Date.parse('2026-10-02T20:00:00.000Z');
const event = (kind: PlaybackEvent['kind'], who: { id: string; name: string }, item: Partial<PlaybackEvent['item']>, watchedMs: number, session = 's1'): PlaybackEvent => ({
  kind, at: new Date(clock).toISOString(), sessionId: session, userId: who.id, userName: who.name, client: 'Jellyfin Android', deviceId: 'd', deviceName: 'Phone', appVersion: '2.6.3',
  stream: { method: 'DirectPlay', mediaSourceId: null, audioStreamIndex: 1, subtitleStreamIndex: null, transcode: null }, streamChanged: false,
  item: { id: 'ep1', type: 'Episode', name: 'Pilot', seriesId: 'show1', seriesName: 'Severance', season: 1, episode: 1, ...item },
  startedAt: new Date(clock).toISOString(), positionTicks: 0, paused: false, watchedMs, totalWatchedMs: watchedMs,
});
const feed = async (e: PlaybackEvent) => {
  m.api.onWatchEvent(e);
  await m.api.recorder.idle();
};

test('history from the watch: kept at the stop from 1 min, dated from the start, minutes to 2 decimals, the library by its folder', async () => {
  m.jellyfin.ancestry.ep1 = [{ Id: 'season1', Type: 'Season', Name: 'Season 1' }, { Id: 'show1', Type: 'Series', Name: 'Severance' }, { Id: 'lib', Type: 'CollectionFolder', Name: 'Séries' }];
  const a = { id: alice.id, name: 'alice' };
  await feed(event('playback-started', a, {}, 0));
  const start = new Date(clock).toISOString();
  clock += 60_000;
  await feed(event('playback-progress', a, {}, 50_000));
  clock += 60_000;
  await feed(event('playback-stopped', a, {}, 20_123));
  // Too short: under a minute.
  await feed(event('playback-started', a, { id: 'm1', type: 'Movie', name: 'Dune', seriesId: null, seriesName: null, season: null, episode: null }, 0, 's2'));
  await feed(event('playback-stopped', a, { id: 'm1', type: 'Movie', name: 'Dune', seriesId: null, seriesName: null, season: null, episode: null }, 59_000, 's2'));
  const h = (await m.get('/History/Mine', alice)).json;
  assert.equal(h.Hidden, false);
  assert.deepEqual(h.Entries.map((e: any) => [e.Title, e.ItemType, e.SeriesName, e.Season, e.Episode, e.LibraryName, e.PlayedAtUtc, e.Minutes, e.ItemId, e.SeriesId]), [
    ['Pilot', 'Episode', 'Severance', 1, 1, 'Séries', start, 1.17, 'ep1', 'show1'],
  ]);
});

test('history: nothing captured while StatsEnabled is off; a playback seen first by its progress starts then', async () => {
  const b = { id: bob.id, name: 'bob' };
  m.set({ StatsEnabled: false });
  await feed(event('playback-started', b, {}, 0, 's3'));
  m.set({ StatsEnabled: true });
  clock += 30_000;
  await feed(event('playback-progress', b, {}, 30_000, 's3'));
  clock += 90_000;
  await feed(event('playback-stopped', b, {}, 90_000, 's3'));
  const h = (await m.get('/History/Mine', bob)).json.Entries;
  assert.equal(h.length, 1);
  assert.equal(h[0].Minutes, 1.5, 'counted from the progress');
});

test('History/Mine: hidden (recording goes on), one entry deleted (only one\'s own), all cleared with the count', async () => {
  assert.equal((await m.post('/History/Mine/Hidden?hidden=true', alice)).status, 204);
  assert.deepEqual((await m.get('/History/Mine', alice)).json, { Hidden: true, Entries: [] });
  await m.post('/History/Mine/Hidden?hidden=false', alice);
  assert.equal((await m.post('/History/Mine/Hidden?hidden=maybe', alice)).status, 400);
  const id = (await m.get('/History/Mine', alice)).json.Entries[0].Id;
  assert.equal((await m.post(`/History/Mine/${id}/Delete`, bob)).status, 404);
  assert.equal((await m.post(`/History/Mine/${id}/Delete`, alice)).status, 204);
  m.db.prepare("INSERT INTO playback_history (id, user_id, item_id, played_at, minutes) VALUES ('h1', ?, 'x', '2026-09-01T00:00:00.000Z', 5), ('h2', ?, 'y', '2026-09-02T00:00:00.000Z', 5)").run(alice.id, alice.id);
  const cleared = await m.post('/History/Mine/Clear', alice);
  assert.equal(cleared.json, 2);
});

test('Stats/Me: plays, rank among the viewers, requests by status, quota from the library; no filter, any StatsEnabled', async () => {
  m.db.prepare('DELETE FROM playback_history').run();
  const add = (id: string, user: string, minutes: number, at: string, type = 'Movie') =>
    m.db.prepare("INSERT INTO playback_history (id, user_id, user_name, item_id, item_name, item_type, library_name, played_at, minutes) VALUES (?, ?, ?, ?, 'T', ?, 'Films', ?, ?)").run(id, user, user === alice.id ? 'alice' : 'bob', `i${id}`, type, at, minutes);
  add('1', alice.id, 30, '2026-10-01T10:00:00.000Z');
  add('2', bob.id, 90, '2026-10-01T11:00:00.000Z');
  add('3', alice.id, 15, '2026-06-01T10:00:00.000Z');
  m.db.prepare("INSERT INTO requests (id, user_id, tmdb_id, media_type, title, status, requested_at) VALUES ('r1', ?, 603, 'movie', 'The Matrix', 'Available', '2026-09-01T00:00:00.000Z'), ('r2', ?, 1, 'movie', 'X', 'Pending', '2026-09-01T00:00:00.000Z')").run(alice.id, alice.id);
  m.db.prepare("INSERT INTO library_items (item_id, type, name, tmdb_id, size_bytes, synced_at) VALUES ('m603', 'Movie', 'The Matrix', 603, 7000000000, '2026-10-01T00:00:00.000Z')").run();
  m.set({ StatsEnabled: false });
  const r = (await m.get('/Stats/Me', alice)).json;
  assert.deepEqual([r.WindowDays, r.TotalPlays, r.TotalMinutes, r.RankByMinutes, r.RankedUsers], [30, 1, 30, 2, 2]);
  assert.deepEqual([r.RequestsTotal, r.RequestsPending, r.RequestsAvailable], [2, 1, 1]);
  assert.deepEqual([r.QuotaUsedBytes, r.QuotaTotalBytes, r.QuotaUnlimited], [7000000000, 50 * 1024 ** 3, false]);
  assert.equal(r.DataSinceUtc, '2026-06-01T10:00:00.000Z', 'the earliest of anyone');
  assert.equal(r.Daily.length, 30);
  assert.deepEqual(r.ByLibrary, [{ ItemId: '', Name: 'Films', Plays: 1, Minutes: 30 }]);
  const all = (await m.get('/Stats/Me?windowDays=-3', alice)).json;
  assert.deepEqual([all.WindowDays, all.TotalPlays, all.Daily.length], [0, 2, 90]);
  m.set({ StatsEnabled: true });
  m.db.prepare('INSERT INTO quota_overrides (user_id, quota_bytes) VALUES (?, 0)').run(alice.id);
  assert.equal((await m.get('/Stats/Me', alice)).json.QuotaUnlimited, true);
});

test('Stats for administrators: overview with the library counts, a member\'s dashboard, who plays now', async () => {
  m.jellyfin.addItem({ Id: 'aa', Type: 'Movie', Name: 'A' });
  m.jellyfin.addItem({ Id: 'bb', Type: 'Series', Name: 'B' });
  m.jellyfin.addItem({ Id: 'cc', Type: 'Episode', Name: 'C' });
  m.jellyfin.addItem({ Id: 'dd', Type: 'Episode', Name: 'D' });
  const o = (await m.get('/Stats/Overview?windowDays=0', admin)).json;
  assert.deepEqual([o.LibraryMovies, o.LibraryShows, o.LibraryEpisodes, o.TotalPlays, o.UniqueUsers], [1, 1, 2, 3, 2]);
  assert.deepEqual(o.TopUsers.map((u: any) => u.Name), ['bob', 'alice']);
  assert.equal((await m.get(`/Stats/User/${alice.id}?windowDays=0`, admin)).json.TotalPlays, 2);
  assert.equal((await m.get('/Stats/User/not-a-guid', admin)).status, 400);
  m.jellyfin.liveSessions = [
    { Id: 's', UserName: 'bob', Client: 'Jellyfin Web', NowPlayingItem: { Type: 'Episode', Name: 'Pilot', SeriesName: 'Severance', ParentIndexNumber: 1, IndexNumber: 2, RunTimeTicks: 1000 }, PlayState: { PositionTicks: 333, IsPaused: true } },
    { Id: 'idle', UserName: 'alice', Client: 'x' },
  ];
  assert.deepEqual((await m.get('/Stats/Sessions', admin)).json, [{ UserName: 'bob', Label: 'Severance · S1E2', Type: 'Episode', Client: 'Jellyfin Web', PositionPercent: 33, Paused: true }]);
  assert.equal((await m.get('/Stats/Overview', alice)).status, 403);
});

test('Continue watching: hide (an episode hides its show, 404 for an unknown item), list, unhide, back on playback', async () => {
  m.jellyfin.addItem({ Id: 'ep9', Type: 'Episode', Name: 'Ep', SeriesId: 'ser9', SeriesName: 'Show 9' } as never);
  m.jellyfin.addItem({ Id: 'mov9', Type: 'Movie', Name: 'Film 9' });
  m.jellyfin.addItem({ Id: 'ep10', Type: 'Episode', Name: 'Ep 2', SeriesId: 'ser9', SeriesName: 'Show 9' } as never);
  const ids = { ep9: '000000000000000000000000000000e9', mov9: '0000000000000000000000000000a009', ep10: '000000000000000000000000000000ea' };
  m.jellyfin.items.find((i) => i.Id === 'ep9')!.Id = ids.ep9;
  m.jellyfin.items.find((i) => i.Id === 'mov9')!.Id = ids.mov9;
  m.jellyfin.items.find((i) => i.Id === 'ep10')!.Id = ids.ep10;
  for (const i of m.jellyfin.items) if ((i as any).SeriesId === 'ser9') (i as any).SeriesId = '00000000000000000000000000000se9'.replace('se9', '5e9');
  assert.equal((await m.post('/ContinueWatching/Hide/0123456789abcdef0123456789abcdef', alice)).status, 404);
  assert.equal((await m.post(`/ContinueWatching/Hide/${ids.ep9}`, alice)).status, 204);
  m.world.clock.now = new Date('2026-10-02T10:01:00.000Z');
  assert.equal((await m.post(`/ContinueWatching/Hide/${ids.ep10}`, alice)).status, 204, 'the same show: replaces the entry');
  m.world.clock.now = new Date('2026-10-02T10:02:00.000Z');
  assert.equal((await m.post(`/ContinueWatching/Hide/${ids.mov9}`, alice)).status, 204);
  let list = (await m.get('/ContinueWatching/Hidden', alice)).json;
  assert.deepEqual(list.map((e: any) => [e.ItemId, e.SeriesId ?? null, e.Title]), [
    [ids.mov9, null, 'Film 9'], [ids.ep10, '000000000000000000000000000005e9', 'Show 9'],
  ]);
  assert.equal((await m.post('/ContinueWatching/Unhide/000000000000000000000000000005e9', alice)).status, 204, 'by the show\'s id');
  assert.equal((await m.post('/ContinueWatching/Unhide/000000000000000000000000000005e9', alice)).status, 404);
  m.api.onWatchEvent(event('playback-started', { id: alice.id, name: 'alice' }, { id: ids.mov9, type: 'Movie', seriesId: null }, 0, 's9'));
  list = (await m.get('/ContinueWatching/Hidden', alice)).json;
  assert.deepEqual(list, [], 'played again in any app: back');
});

test('Continue watching: a second version of an episode (Jellyfin lists only the first) hides its show too', async () => {
  const show = '0000000000000000000000000000ab00', first = '0000000000000000000000000000ab01', second = '0000000000000000000000000000ab02';
  m.jellyfin.addItem({ Id: first, Type: 'Episode', Name: 'Ep 10', SeriesId: show, SeriesName: 'Show 10' } as never);
  m.jellyfin.addItem({ Id: second, Type: 'Episode', Name: 'Ep 10', SeriesId: show, SeriesName: 'Show 10', PrimaryVersionId: first } as never);
  assert.equal((await m.post(`/ContinueWatching/Hide/${second}`, alice)).status, 204);
  const list = (await m.get('/ContinueWatching/Hidden', alice)).json.filter((e: any) => e.SeriesId === show);
  assert.deepEqual(list.map((e: any) => [e.ItemId, e.Title]), [[second, 'Show 10']]);
  assert.equal((await m.post(`/ContinueWatching/Unhide/${show}`, alice)).status, 204);
});

test('Viewing/Mine: offered or not, checked, then the member\'s Jellyfin playback settings', async () => {
  let r = await m.get('/Viewing/Mine', alice);
  assert.deepEqual(r.json, { LanguagePreferencesAvailable: false, SubtitleDownloadsAvailable: false, DubLanguage: 'fr', LanguagePreference: '', SubtitleLanguages: [] });
  r = await m.post('/Viewing/Mine', alice, { LanguagePreference: 'dubbed', SubtitleLanguages: ['en'] });
  assert.equal(r.json.LanguagePreference, '', 'not offered: not saved');
  assert.equal(m.jellyfin.users.get(alice.user.Id)!.Configuration.AudioLanguagePreference, null, 'nothing to apply');
  m.set({ LanguagePreferencesEnabled: true, SubtitleDownloadsEnabled: true });
  assert.equal((await m.post('/Viewing/Mine', alice, { LanguagePreference: 'vf' })).status, 400);
  assert.equal((await m.post('/Viewing/Mine', alice, { SubtitleLanguages: ['en', 'fr', 'de', 'es', 'it', 'pt'] })).status, 400);
  assert.equal((await m.post('/Viewing/Mine', alice, { SubtitleLanguages: ['eng'] })).status, 400);
  r = await m.post('/Viewing/Mine', alice, { LanguagePreference: 'Dubbed', SubtitleLanguages: ['EN', 'en', 'es'] });
  assert.deepEqual([r.json.LanguagePreference, r.json.SubtitleLanguages], ['dubbed', ['en', 'es']]);
  let c = m.jellyfin.users.get(alice.user.Id)!.Configuration;
  assert.deepEqual([c.AudioLanguagePreference, c.PlayDefaultAudioTrack, c.SubtitleLanguagePreference, c.SubtitleMode], ['fra', false, 'eng', 'Default']);
  assert.equal(c.EnableNextEpisodeAutoPlay, true, 'the rest of the configuration kept');
  await m.post('/Viewing/Mine', alice, { LanguagePreference: 'subtitled', SubtitleLanguages: [] });
  c = m.jellyfin.users.get(alice.user.Id)!.Configuration;
  assert.deepEqual([c.AudioLanguagePreference, c.PlayDefaultAudioTrack, c.SubtitleLanguagePreference, c.SubtitleMode], [null, true, 'fra', 'Always']);
  await m.post('/Viewing/Mine', alice, { LanguagePreference: 'original', SubtitleLanguages: [] });
  c = m.jellyfin.users.get(alice.user.Id)!.Configuration;
  assert.deepEqual([c.AudioLanguagePreference, c.PlayDefaultAudioTrack, c.SubtitleMode], [null, true, 'Default'], 'leaving the VOSTFR: the mode from before (decided 02/10; JellyCrowd left Always)');
  m.jellyfin.users.get(alice.user.Id)!.Configuration.SubtitleMode = 'Smart';
  await m.post('/Viewing/Mine', alice, { LanguagePreference: 'subtitled', SubtitleLanguages: [] });
  await m.post('/Viewing/Mine', alice, { LanguagePreference: 'subtitled', SubtitleLanguages: ['en'] });
  assert.equal(m.jellyfin.users.get(alice.user.Id)!.Configuration.SubtitleMode, 'Always');
  await m.post('/Viewing/Mine', alice, { LanguagePreference: 'dubbed', SubtitleLanguages: [] });
  assert.equal(m.jellyfin.users.get(alice.user.Id)!.Configuration.SubtitleMode, 'Smart', 'the member\'s own mode, kept across a second VOSTFR save');
  m.set({ DubbedLanguage: 'English' });
  assert.equal((await m.get('/Viewing/Mine', alice)).json.DubLanguage, 'en');
  m.jellyfin.faults.updateConfiguration = 500;
  assert.equal((await m.post('/Viewing/Mine', alice, { LanguagePreference: 'original' })).status, 200, 'saved even when Jellyfin refuses the settings');
  delete m.jellyfin.faults.updateConfiguration;
  m.set({ LanguagePreferencesEnabled: false, SubtitleDownloadsEnabled: false, DubbedLanguage: '' });
});

test('AutoRequests/Mine: the option, 403 to turn it on when not offered, off always allowed', async () => {
  assert.deepEqual((await m.get('/AutoRequests/Mine', alice)).json, { Available: false, Enabled: false, EpisodesLeft: 2 });
  const r = await m.post('/AutoRequests/Mine?enabled=true', alice);
  assert.equal(r.status, 403);
  assert.equal(r.json, 'Automatic requests are not offered on this server.');
  assert.equal((await m.post('/AutoRequests/Mine?enabled=false', alice)).status, 204);
  m.set({ AutoNextSeasonEnabled: true, AutoNextSeasonEpisodesLeft: 4 });
  assert.equal((await m.post('/AutoRequests/Mine?Enabled=TRUE', alice)).status, 204);
  assert.deepEqual((await m.get('/AutoRequests/Mine', alice)).json, { Available: true, Enabled: true, EpisodesLeft: 4 });
  assert.equal((await m.get('/Notifications/Mine/Prefs', alice)).json.AutoRequestNextSeason, true, 'on the shared record');
});

await run(() => m.close());
