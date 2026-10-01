// "À voir", reviews and their moderation, reports and their reminder, polls: JellyCrowd's rules
// (WatchlistController, CommentsController, ReportsController, ReportDigest, PollsController,
// PollPolicy) through the routes.
//
// Run with: npm test

import { planReminder, type Report } from '../src/social/reports.js';
import { percent } from '../src/social/polls.js';
import { assert, run, settle, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const admin2 = m.member('admin2', { IsAdministrator: true });
const alice = m.member('alice');
const bob = m.member('bob');
const kid = m.member('kid');
m.db.prepare('INSERT INTO child_accounts (user_id, max_age) VALUES (?, 10)').run(kid.id);

// ---- À voir

test('Watchlist: newest first, one entry per title (the existing one answered), 400s, removal always 204', async () => {
  let r = await m.post('/Watchlist', alice, { TmdbId: 603, MediaType: 'movie', Title: 'The Matrix', PosterPath: '/m.jpg', ReleaseDate: '1999-03-31' });
  assert.equal(r.status, 200);
  const first = r.json;
  assert.equal(first.UserId, alice.id);
  m.world.clock.now = new Date('2026-10-02T10:01:00.000Z');
  r = await m.post('/Watchlist', alice, { tmdbId: '603', mediaType: 'movie', title: 'Matrix again' });
  assert.equal(r.json.Id, first.Id, 'already there');
  assert.equal(r.json.Title, 'The Matrix');
  await m.post('/Watchlist', alice, { TmdbId: 1396, MediaType: 'tv', Title: 'Breaking Bad' });
  r = await m.get('/Watchlist', alice);
  assert.deepEqual(r.json.map((e: any) => e.TmdbId), [1396, 603]);
  assert.deepEqual((await m.get('/Watchlist', bob)).json, []);
  assert.equal((await m.post('/Watchlist', alice, { TmdbId: 1, MediaType: 'movie', Title: ' ' })).json, 'A title is required.');
  assert.equal((await m.post('/Watchlist', alice, { TmdbId: 1, MediaType: 'book', Title: 'x' })).status, 400);
  assert.equal((await m.post('/Watchlist/Remove', alice, { TmdbId: 603, MediaType: 'movie' })).status, 204);
  assert.equal((await m.post('/Watchlist/Remove', alice, { TmdbId: 603, MediaType: 'movie' })).status, 204, 'nothing left: 204 still');
  assert.equal((await m.post('/Watchlist/Remove', alice, { TmdbId: 603, MediaType: 'x' })).status, 400);
  // A child's wish list stays within its age limit (decided 03/10; JellyCrowd checked none).
  m.set({ TmdbApiKey: 'tmdb-test-key' });
  m.tmdb.on('/movie/5/release_dates', { json: { results: [{ iso_3166_1: 'FR', release_dates: [{ certification: 'U' }] }] } });
  assert.equal((await m.post('/Watchlist', kid, { TmdbId: 5, MediaType: 'movie', Title: 'Wish' })).status, 200, 'within its age');
  m.tmdb.on('/movie/6/release_dates', { json: { results: [{ iso_3166_1: 'FR', release_dates: [{ certification: '16' }] }] } });
  r = await m.post('/Watchlist', kid, { TmdbId: 6, MediaType: 'movie', Title: 'Too old' });
  assert.equal(r.status, 403);
  assert.equal(r.json, 'This title is above your parental rating limit.');
  m.tmdb.on('/movie/7/release_dates', { status: 500 });
  assert.equal((await m.post('/Watchlist', kid, { TmdbId: 7, MediaType: 'movie', Title: '?' })).status, 503, 'a rating that cannot be read: never a guess');
  assert.equal((await m.post('/Watchlist', bob, { TmdbId: 6, MediaType: 'movie', Title: 'Too old' })).status, 200, 'an adult: no check');
  assert.deepEqual((await m.get('/Watchlist', kid)).json.map((e: any) => e.TmdbId), [5]);
});

// ---- reviews

test('Comments: off by default (empty answer, 403 to write); average over rated ones, to one decimal', async () => {
  let r = await m.get('/Comments/movie/603', alice);
  assert.deepEqual(r.json, { Average: 0, Count: 0, Reviews: [] });
  r = await m.post('/Comments', alice, { MediaType: 'movie', TmdbId: 603, Title: 'The Matrix', Text: 'x', Rating: 8 });
  assert.equal(r.status, 403);
  assert.equal(r.json, 'Reviews are disabled.');
  m.set({ CommentsEnabled: true });
  assert.equal((await m.post('/Comments', alice, { MediaType: 'movie', TmdbId: 603, Text: 'x', Rating: 11 })).status, 400);
  assert.equal((await m.post('/Comments', alice, { MediaType: 'book', TmdbId: 603, Text: 'x', Rating: 5 })).status, 400);
  await m.post('/Comments', alice, { MediaType: 'movie', TmdbId: 603, Title: ' The Matrix ', Text: `  ${'a'.repeat(2500)}  `, Rating: 8 });
  m.world.clock.now = new Date('2026-10-02T10:02:00.000Z');
  await m.post('/Comments', bob, { MediaType: 'movie', TmdbId: 603, Title: 'The Matrix', Text: 'Bien', Rating: 7 });
  // A child account writes and reads no review (decided 03/10; JellyCrowd left it to the app).
  r = await m.post('/Comments', kid, { MediaType: 'movie', TmdbId: 603, Title: 'The Matrix', Text: 'Cool', Rating: 6 });
  assert.equal(r.status, 403);
  assert.equal(r.json, 'Reviews are not open to child accounts.');
  assert.deepEqual((await m.get('/Comments/movie/603', kid)).json, { Average: 0, Count: 0, Reviews: [] });
  r = await m.get('/Comments/movie/603', alice);
  assert.equal(r.json.Average, 7.5);
  assert.equal(r.json.Count, 2);
  assert.deepEqual(r.json.Reviews.map((x: any) => [x.Rating, x.Mine, 'UserName' in x]), [[7, false, false], [8, true, false]], 'newest first; authors hidden from members');
  assert.equal(r.json.Reviews[1].Text.length, 2000, 'trimmed and cut to 2 000');
  r = await m.get('/Comments/movie/603', admin);
  assert.equal(r.json.Reviews[0].UserName, 'bob', 'administrators see the authors');
  m.set({ ShowReviewAuthors: true });
  assert.equal((await m.get('/Comments/movie/603', alice)).json.Reviews[0].UserName, 'bob');
  m.set({ ShowReviewAuthors: false });
});

test('Comments: writing again replaces and shows the review again; moderation; DeleteMine only one\'s own, even with reviews off', async () => {
  const all = (await m.get('/Comments/All', admin)).json;
  const bobs = all.find((x: any) => x.UserName === 'bob');
  assert.equal((await m.post(`/Comments/${bobs.Id}/Hide`, admin)).status, 204);
  assert.equal((await m.get('/Comments/movie/603', alice)).json.Count, 1, 'hidden left out');
  assert.equal((await m.get('/Comments/All', admin)).json.find((x: any) => x.Id === bobs.Id).Hidden, true);
  m.world.clock.now = new Date('2026-10-02T10:03:00.000Z');
  const again = await m.post('/Comments', bob, { MediaType: 'movie', TmdbId: 603, Title: '', Text: 'Revu', Rating: 9 });
  assert.equal(again.json.Id, bobs.Id);
  assert.equal(again.json.Hidden, false, 'a fresh edit shows it again');
  assert.equal(again.json.Title, 'The Matrix', 'the title kept when none is given');
  assert.equal(again.json.CreatedAt, '2026-10-02T10:03:00.000Z');
  assert.equal((await m.get('/Comments/movie/603', alice)).json.Average, 8.5, '(8 + 9) / 2');
  assert.equal((await m.post(`/Comments/${bobs.Id}/DeleteMine`, alice)).status, 404);
  m.set({ CommentsEnabled: false });
  assert.equal((await m.post(`/Comments/${bobs.Id}/DeleteMine`, bob)).status, 204);
  m.set({ CommentsEnabled: true });
  assert.equal((await m.post(`/Comments/${bobs.Id}/Show`, admin)).status, 404, 'gone');
  const alices = (await m.get('/Comments/All', admin)).json.find((x: any) => x.UserName === 'alice');
  assert.equal((await m.post(`/Comments/${alices.Id}/Delete`, admin)).status, 204);
  assert.equal((await m.post(`/Comments/${alices.Id}/Delete`, admin)).status, 404);
  assert.equal((await m.get('/Comments/All', alice)).status, 403);
});

test('Comments/All: a review written without its title gets it from TMDB, kept', async () => {
  m.db.prepare("INSERT INTO reviews (id, media_type, tmdb_id, title, user_id, user_name, text, rating, created_at, hidden) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'movie', 438631, '', ?, 'alice', 'Old', 7, '2026-09-01T00:00:00.000Z', 0)").run(alice.id);
  m.tmdb.on('/movie/438631', { json: { id: 438631, title: 'Dune' } });
  const row = (await m.get('/Comments/All', admin)).json.find((x: any) => x.TmdbId === 438631);
  assert.equal(row.Title, 'Dune');
  assert.equal((m.db.prepare("SELECT title FROM reviews WHERE id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'").get() as { title: string }).title, 'Dune');
  m.db.prepare("DELETE FROM reviews WHERE id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'").run();
});

// ---- reports

test('Reports: a title or a general one, type normalized, 400s; the administrators told in their bell', async () => {
  assert.equal((await m.post('/Reports', alice, { MediaType: 'movie', TmdbId: 603, Message: ' ' })).json, 'A message is required.');
  assert.equal((await m.post('/Reports', alice, { MediaType: 'book', Message: 'x' })).status, 400);
  const byKid = await m.post('/Reports', kid, { MediaType: 'movie', TmdbId: 603, Title: 'The Matrix', Message: 'Pas de son' });
  assert.equal(byKid.status, 403, 'a child account files none: its parents do (decided 03/10)');
  assert.equal(byKid.json, 'Reports are filed by the parents of a child account.');
  let r = await m.post('/Reports', alice, { MediaType: 'movie', TmdbId: 603, Title: 'The Matrix', Message: '  Pas de son  ', Type: 'AUDIO' });
  assert.equal(r.status, 200);
  assert.equal(r.json.Type, 'audio');
  assert.equal(r.json.Message, 'Pas de son');
  assert.equal(r.json.UserName, 'alice');
  await m.settle();
  m.world.clock.now = new Date('2026-10-02T10:04:00.000Z');
  r = await m.post('/Reports', bob, { MediaType: '', TmdbId: 9, Title: 'ignored', Message: 'Mot de passe', Type: 'whatever' });
  assert.deepEqual([r.json.MediaType, r.json.TmdbId, r.json.Title, r.json.Type], ['', 0, '', 'other']);
  await m.settle();
  const bell = (await m.get('/Notifications/Mine', admin)).json;
  assert.equal(bell.Unread, 2);
  assert.deepEqual(bell.Items.map((n: any) => [n.Event, n.Title]), [['Report', 'Nouveau signalement'], ['Report', 'Nouveau signalement']]);
  assert.equal(bell.Items[0].Message, m.api.notifications.translate(null).t('notif_report_new_body')
    .replace('{user}', 'bob').replace('{type}', 'Autre').replace('{subject}', 'Général (sans titre)').replace('{message}', 'Mot de passe'));
  assert.equal((await m.get('/Notifications/Mine', admin2)).json.Unread, 2, 'every administrator');
  assert.equal((await m.get('/Notifications/Mine', alice)).json.Unread, 0);
  const log = (await m.get('/Logs?category=report', admin)).json;
  assert.ok(log.some((e: any) => e.Message === 'New report (audio): The Matrix - alice'));
  assert.ok(log.some((e: any) => e.Message === 'New report (other): (general) - bob'));
});

test('Reports: listed newest first for administrators; resolved with a note, the member told in the bell and on their channels', async () => {
  const list = (await m.get('/Reports', admin)).json;
  assert.deepEqual(list.map((x: any) => x.UserName), ['bob', 'alice']);
  const alices = list[1];
  let r = await m.post(`/Reports/${alices.Id}/Resolve`, admin, { Response: '  Corrigé  ' });
  assert.equal(r.json.Resolved, true);
  assert.equal(r.json.AdminResponse, 'Corrigé');
  r = await m.post(`/Reports/${alices.Id}/Resolve`, admin, { Response: ' ' });
  assert.equal(r.json.AdminResponse, 'Corrigé', 'kept unless a new one is given');
  await m.settle();
  const bell = (await m.get('/Notifications/Mine', alice)).json.Items;
  assert.equal(bell[0].Event, 'None');
  assert.equal(bell[0].Title, 'The Matrix');
  assert.equal(bell[0].Message, m.api.notifications.translate(alice.id).t('notif_report_resolved_body_note').replace('{note}', 'Corrigé').replace('{title}', 'The Matrix'));
  const bobs = list[0];
  await m.post(`/Reports/${bobs.Id}/Resolve`, admin);
  await m.settle();
  const general = (await m.get('/Notifications/Mine', bob)).json.Items[0];
  assert.equal(general.Title, 'Général (sans titre)', 'a general report named, not ""');
  // Decided 02/10: by e-mail too when the member's notifications are on, whatever their categories.
  m.set({ SmtpHost: '127.0.0.1', SmtpPort: m.smtp.port, SmtpUseSsl: false, SmtpFromAddress: 'lv@example.org' });
  await m.post('/Notifications/Mine/Prefs', bob, { Enabled: true, Email: 'bob@example.org' });
  const sent = m.smtp.messages.length;
  await m.post(`/Reports/${bobs.Id}/Resolve`, admin, { Response: 'Réglé' });
  // An SMTP exchange takes longer than settle(): wait for the message.
  for (let i = 0; i < 100 && m.smtp.messages.length === sent; i++) await new Promise((r) => setTimeout(r, 30));
  assert.equal(m.smtp.messages.length, sent + 1);
  assert.deepEqual(m.smtp.messages.at(-1)!.to, ['bob@example.org']);
  await m.post('/Notifications/Mine/Prefs', bob, { Enabled: false });
  await m.post(`/Reports/${bobs.Id}/Resolve`, admin);
  await settle(500);
  assert.equal(m.smtp.messages.length, sent + 1, 'notifications off: the bell only');
  m.set({ SmtpHost: '' });
  assert.equal((await m.post(`/Reports/${bobs.Id}/Delete`, admin)).status, 204);
  assert.equal((await m.post(`/Reports/${bobs.Id}/Resolve`, admin)).status, 404);
});

test('report reminder: open reports waiting ReportReminderDays days, and a recap as old; then stamped', async () => {
  const report = (days: number, resolved = false, title = 'X'): Report => ({
    Id: `r${days}`, MediaType: 'movie', TmdbId: 1, Title: title, Season: null, Episode: null, ItemId: '', UserId: 'u', UserName: 'u', Message: 'm', Type: 'bug',
    CreatedAt: new Date(Date.parse('2026-10-10T00:00:00Z') - days * 86_400_000).toISOString(), Resolved: resolved, AdminResponse: '',
  });
  const now = new Date('2026-10-10T00:00:00Z');
  assert.equal(planReminder([report(2)], now, 3, null), null);
  assert.deepEqual(planReminder([report(4), report(5, true), report(7, false, '')], now, 3, null), { openCount: 2, oldest: report(7, false, ''), oldestAgeDays: 7 });
  assert.equal(planReminder([report(4)], now, 3, '2026-10-08T00:00:00Z'), null, 'the last recap is too recent');
  assert.equal(planReminder([report(4)], now, 0, null), null, '0 turns it off');

  m.db.prepare('DELETE FROM reports').run();
  m.db.prepare("INSERT INTO reports (id, user_id, user_name, message, created_at) VALUES ('old', ?, 'alice', 'm', '2026-09-20T00:00:00.000Z')").run(alice.id);
  m.db.prepare('DELETE FROM notifications').run();
  assert.equal(await m.api.remind(), true);
  assert.ok(m.api.settings.get('LastReportReminderUtc'), 'stamped');
  const bell = (await m.get('/Notifications/Mine', admin)).json.Items;
  assert.equal(bell.length, 1);
  assert.equal(bell[0].Title, 'Signalements en attente');
  await m.api.remind();
  assert.equal((await m.get('/Notifications/Mine', admin)).json.Items.length, 1, 'not again within the window');
});

test('Reports from a Jellyfin page (JellyCrowd 1.11): the season, the episode and the item kept, what does not fit dropped; named "Dark · S2E5"', async () => {
  const item = '0123456789ABCDEF0123456789abcdef';
  m.db.prepare('DELETE FROM notifications').run();
  let r = await m.post('/Reports', alice, { MediaType: 'tv', TmdbId: 70523, Title: 'Dark', Season: 2, Episode: 5, ItemId: '01234567-89ab-cdef-0123-456789ABCDEF', Message: 'Décalé', Type: 'subtitles' });
  assert.deepEqual([r.json.Season, r.json.Episode, r.json.ItemId], [2, 5, item.toLowerCase()], 'a GUID in any form, kept as 32 hex');
  const episode = r.json;
  r = await m.post('/Reports', alice, { MediaType: 'tv', TmdbId: 70523, Title: 'Dark', Season: 0, Message: 'Les bonus', Type: 'bug' });
  assert.deepEqual([r.json.Season, r.json.Episode, r.json.ItemId], [0, undefined, ''], 'a whole season (specials are season 0); no item');
  r = await m.post('/Reports', alice, { MediaType: 'tv', TmdbId: 70523, Title: 'Dark', Episode: 3, ItemId: 'not-a-guid', Message: 'x' });
  assert.deepEqual([r.json.Season, r.json.Episode, r.json.ItemId], [undefined, undefined, ''], 'an episode without its season, a bad id: dropped');
  r = await m.post('/Reports', alice, { MediaType: 'movie', TmdbId: 603, Title: 'The Matrix', Season: 1, Episode: 2, ItemId: '00000000-0000-0000-0000-000000000000', Message: 'x' });
  assert.deepEqual([r.json.Season, r.json.Episode, r.json.ItemId], [undefined, undefined, ''], 'no season on a film; the empty GUID is none');
  r = await m.post('/Reports', alice, { MediaType: 'tv', TmdbId: 70523, Title: 'Dark', Season: -1, Episode: 2, Message: 'x' });
  assert.deepEqual([r.json.Season, r.json.Episode], [undefined, undefined], 'a negative season');
  r = await m.post('/Reports', alice, { MediaType: '', Title: 'x', Season: 1, ItemId: item, Message: 'général' });
  assert.deepEqual([r.json.Season, r.json.ItemId], [undefined, ''], 'a general report has none');
  await m.settle();
  const listed = (await m.get('/Reports', admin)).json.find((x: any) => x.Id === episode.Id);
  assert.deepEqual([listed.Season, listed.Episode, listed.ItemId], [2, 5, item.toLowerCase()], 'listed for the administrators (jellyfin-web\'s queue reads them)');
  const bell = (await m.get('/Notifications/Mine', admin)).json.Items;
  assert.ok(bell.some((n: any) => n.Message.includes('Dark · S2E5')), 'the administrators\' notice names the episode');
  assert.ok(bell.some((n: any) => n.Message.includes('Dark · S0') && !n.Message.includes('Dark · S0E')), '…or the season');
  await m.post(`/Reports/${episode.Id}/Resolve`, admin, { Response: 'Recalés' });
  await m.settle();
  const told = (await m.get('/Notifications/Mine', alice)).json.Items[0];
  assert.equal(told.Title, 'Dark · S2E5');
  const log = (await m.get('/Logs?category=report', admin)).json;
  assert.ok(log.some((e: any) => e.Message === 'New report (subtitles): Dark · S2E5 - alice'));
  assert.ok(log.some((e: any) => e.Message === 'Report resolved: Dark · S2E5'));
  m.db.prepare('DELETE FROM reports').run();
});

// ---- polls

test('Polls: built as JellyCrowd checks them; the audience told in the bell (not the author, not a child)', async () => {
  assert.equal((await m.post('/Polls', admin, { Question: ' ', Options: ['a', 'b'] })).json, 'A question is required.');
  assert.equal((await m.post('/Polls', admin, { Question: 'Q', Options: ['a', ' '] })).json, 'A poll needs at least 2 options.');
  assert.equal((await m.post('/Polls', admin, { Question: 'Q', Options: Array.from({ length: 11 }, (_, i) => `o${i}`) })).json, 'A poll takes at most 10 options.');
  m.db.prepare('DELETE FROM notifications').run();
  const r = await m.post('/Polls', admin, { Question: 'Film du vendredi ?', Options: ['Dune', 'Alien', ''], ClosesAt: '2020-01-01T00:00:00Z' });
  assert.equal(r.status, 200);
  assert.equal(r.json.ClosesAt, undefined, 'a deadline already past: no deadline');
  assert.equal(r.json.Editable, true);
  assert.deepEqual(r.json.Options.map((o: any) => o.Text), ['Dune', 'Alien']);
  assert.deepEqual(r.json.NotVoted, ['admin', 'admin2', 'alice', 'bob'], 'the audience by name, never the child');
  await m.settle();
  const aliceBell = (await m.get('/Notifications/Mine', alice)).json.Items;
  assert.deepEqual([aliceBell[0].Event, aliceBell[0].Title, aliceBell[0].RefId], ['Poll', 'Film du vendredi ?', r.json.Id]);
  assert.equal((await m.get('/Notifications/Mine', admin)).json.Items.length, 0, 'not the author');
  assert.equal((await m.get('/Notifications/Mine', kid)).json.Items.length, 0, 'never a child');
  assert.equal((await m.get('/Polls/Mine', kid)).json.length, 0);
});

test('Polls: votes (single choice, unknown option, replaced), results hidden until voted, 403 outside the audience, 409 once closed', async () => {
  const poll = (await m.get('/Polls/All', admin)).json[0];
  const [dune, alien] = poll.Options.map((o: any) => o.Id);
  let view = (await m.get('/Polls/Mine', alice)).json[0];
  assert.deepEqual([view.Open, view.CanVote, view.Voted, view.ResultsVisible, view.TotalVotes], [true, true, false, false, 0]);
  assert.equal((await m.post(`/Polls/${poll.Id}/Vote`, alice, { OptionIds: [] })).json, 'empty');
  assert.equal((await m.post(`/Polls/${poll.Id}/Vote`, alice, { OptionIds: [dune, alien] })).json, 'single_choice');
  assert.equal((await m.post(`/Polls/${poll.Id}/Vote`, alice, { OptionIds: ['00000000000000000000000000000001'] })).json, 'unknown_option');
  view = (await m.post(`/Polls/${poll.Id}/Vote`, alice, { OptionIds: [dune] })).json;
  assert.deepEqual([view.Voted, view.ResultsVisible, view.TotalVotes, view.MyOptionIds], [true, true, 1, [dune]]);
  view = (await m.post(`/Polls/${poll.Id}/Vote`, alice, { OptionIds: [alien, alien] })).json;
  assert.deepEqual(view.Options.map((o: any) => [o.Votes, o.Percent, o.Voters]), [[0, 0, []], [1, 100, []]], 'a new vote replaces the old one; voters never shown here');
  await m.post(`/Polls/${poll.Id}/Vote`, bob, { OptionIds: [dune] });
  await m.post(`/Polls/${poll.Id}/Vote`, admin2, { OptionIds: [dune] });
  const adminView = (await m.get('/Polls/All', admin)).json[0];
  assert.deepEqual(adminView.Options.map((o: any) => [o.Votes, o.Percent, o.Voters]), [[2, 67, ['admin2', 'bob']], [1, 33, ['alice']]]);
  assert.deepEqual(adminView.NotVoted, ['admin']);
  assert.equal(adminView.Editable, false);
  assert.equal((await m.post(`/Polls/${poll.Id}`, admin, { Question: 'Q', Options: ['a', 'b'] })).status, 409);
  assert.equal((await m.post(`/Polls/${poll.Id}/Vote`, kid, { OptionIds: [dune] })).status, 403);
  assert.equal((await m.post(`/Polls/${poll.Id}/Close`, admin)).json.Closed, true);
  assert.equal((await m.post(`/Polls/${poll.Id}/Vote`, alice, { OptionIds: [dune] })).status, 409);
  view = (await m.get('/Polls/Mine', m.member('late'))).json[0];
  assert.deepEqual([view.Open, view.CanVote, view.ResultsVisible], [false, false, true], 'closed: results for all');
  m.world.clock.now = new Date('2026-10-10T10:00:00.000Z');
  assert.equal((await m.get('/Polls/Mine', alice)).json.length, 0, 'closed more than 7 days ago');
  assert.equal((await m.get('/Polls/Mine', admin)).json.length, 1, 'administrators see every poll');
  assert.equal((await m.post(`/Polls/${poll.Id}/Reopen`, admin)).json.Open, true);
  assert.equal((await m.post(`/Polls/${poll.Id}/Delete`, admin)).status, 204);
  assert.equal((await m.post(`/Polls/${poll.Id}/Delete`, admin)).status, 404);
  assert.equal(percent(1, 3), 33);
  assert.equal(percent(1, 8), 13, '12.5 away from zero');
});

test('Polls: targeted at a group; editable while nobody voted; hidden results stay hidden', async () => {
  m.db.prepare("INSERT INTO user_groups (id, position, name) VALUES ('99999999999999999999999999999999', 0, 'Club')").run();
  m.db.prepare("INSERT INTO user_group_members (group_id, user_id, position) VALUES ('99999999999999999999999999999999', ?, 0)").run(bob.id);
  const created = (await m.post('/Polls', admin, { Question: 'Club ?', Options: ['Oui', 'Non'], ShowResults: false, GroupIds: ['99999999999999999999999999999999'] })).json;
  assert.equal((await m.get('/Polls/Mine', alice)).json.length, 0, 'not in the group');
  const edited = (await m.post(`/Polls/${created.Id}`, admin, { Question: 'Club, vraiment ?', Options: ['Oui', 'Non', 'Bof'], ShowResults: false, GroupIds: ['99999999999999999999999999999999'] })).json;
  assert.equal(edited.Question, 'Club, vraiment ?');
  assert.equal(edited.Options.length, 3);
  const opt = edited.Options[0].Id;
  const view = (await m.post(`/Polls/${created.Id}/Vote`, bob, { OptionIds: [opt] })).json;
  assert.deepEqual([view.ResultsVisible, view.TotalVotes, view.Options[0].Votes], [false, 0, 0]);
});

await run(() => m.close());
