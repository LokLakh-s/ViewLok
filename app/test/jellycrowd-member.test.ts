// JellyCrowd's member features (ViewLok 0.4.0): settings, watchlist, reviews, polls,
// notifications, calendar, "Mes médias", activity, request actions, reports,
// announcement, the player's credits and intros. Pure logic, and the paths and bodies
// sent, against the C# controllers of plugin 1.4.3.0.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import { createJellyCrowdClient } from '@/lib/jellycrowd/client';
import { memberSettings, announcementLevel } from '@/lib/jellycrowd/settings';
import { entryAsItem, watchlistApi, watchlistKeys, watchlistPayload, type WatchlistEntry } from '@/lib/jellycrowd/watchlist';
import { commentsApi, myReview, reviewPayload, starFill, MAX_REVIEW_LENGTH } from '@/lib/jellycrowd/comments';
import {
  pollBarPercent, pollDismiss, pollSelectionValid, pollsApi, pollsAwaitingAnswer, pollToggleSelection, pollToPrompt, replacePoll, voteRefusal,
  type PollViewDto,
} from '@/lib/jellycrowd/polls';
import { badgeText, deliveryOn, isEmailish, notificationPollId, notificationsApi, notificationTone, prefsForm, prefsPayload } from '@/lib/jellycrowd/notifications';
import { calendarApi, episodeTag, groupByReleaseDate, monthMatrix, parseDay, stepAnchor, viewDays, viewRange, weekStart } from '@/lib/jellycrowd/calendar';
import { buildMediaTree, countdownParts, myMediaApi, nodeState, ownersKind, quotaOver, type MediaUsageDto } from '@/lib/jellycrowd/myMedia';
import { activityApi, dailyBars, filterHistory, historyEntryLabel, hours, type PlaybackHistoryEntryDto } from '@/lib/jellycrowd/activity';
import {
  bulkFailures, cancellable, claimOutcome, claimPayload, forUserPayload, ownsScope, requestActionsApi, retriable, rowActions, sagaPlan, scopesOverlap,
} from '@/lib/jellycrowd/requestActions';
import { GENERAL_REPORT_TYPES, reportPayload, reportsApi, TITLE_REPORT_TYPES } from '@/lib/jellycrowd/reports';
import { decodeEntities, htmlRuns } from '@/lib/jellycrowd/markup';
import { announcementBlocks, inlineRuns, isNewAnnouncement } from '@/lib/jellycrowd/announcement';
import { inOutro, nextPreroll, outroSecondsLeft, outroSkipPlan } from '@/lib/jellycrowd/playback';
import { catalogTitleOf } from '@/lib/jellycrowd/libraryTitle';
import { desiredAtValue, seasonRequestPlan, titlePayload } from '@/lib/jellycrowd/requests';
import type { CatalogItem, Episode, QuotaInfo, RequestRecord } from '@/lib/jellycrowd/types';

setLang('fr');

const NOW = Date.UTC(2026, 9, 1, 12);
const DAY = 86_400_000;
const GiB = 1024 ** 3;
const TPS = 10_000_000;

const item = (o: Partial<CatalogItem> = {}): CatalogItem => ({
  TmdbId: 98, MediaType: 'movie', Title: 'Gladiator', PosterPath: '/p.jpg', ReleaseDate: '2000-05-01', VoteAverage: 8.2, Available: false,
  Genres: [], Cast: [], Directors: [], Writers: [], Requested: false, ...o,
});

let n = 0;
const req = (o: Partial<RequestRecord> = {}): RequestRecord => ({
  Id: `r${++n}`, UserId: 'u', TmdbId: 1, MediaType: 'movie', Title: 'Film', Status: 'Pending', PresentEpisodes: 0, HeldForQuota: false,
  RequestedAt: new Date(NOW - DAY).toISOString(), ...o,
});

function fakeClient(respond: (method: string, url: string, body: unknown) => Response = () => new Response(null, { status: 204 })) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as unknown : undefined;
    calls.push({ method: init?.method ?? 'GET', url: String(input), body });
    return respond(init?.method ?? 'GET', String(input), body);
  }) as typeof fetch;
  const client = createJellyCrowdClient({ baseUrl: 'https://tv.example', authorization: () => 'MediaBrowser Token="t"', fetchFn });
  return { client, calls };
}

// ---- settings (Api/SettingsController.cs)

test('settings: reviews off for a child, retry for an admin or when opted in, the announcement meant for the member', () => {
  const lang = { CommentsEnabled: true, AllowUserRetrySearch: false, GuideEnabled: true, SkipOutroEnabled: true, AnnouncementText: 'Global', AnnouncementLevel: 'red' };
  const member = memberSettings(lang, { Visible: true, IsAdmin: false, IsChild: false, AnnouncementText: 'Pour toi', AnnouncementLevel: 'yellow' });
  assert.deepEqual(member, {
    isAdmin: false, isChild: false, commentsEnabled: true, allowRetry: false, guideEnabled: true, skipOutroEnabled: true,
    announcement: { text: 'Pour toi', level: 'yellow' }, playlistsEnabled: false, collectionsEnabled: false,
  });
  // Playlists and collections: the administrator's choice (21/10/2026), off unless said.
  assert.deepEqual([memberSettings({ ...lang, PlaylistsEnabled: true, CollectionsEnabled: true }, null)].map((x) => [x.playlistsEnabled, x.collectionsEnabled]), [[true, true]]);
  // A child: no reviews (VisibilitySettingDto: "the client hides free-text search and reviews").
  assert.equal(memberSettings(lang, { IsChild: true }).commentsEnabled, false);
  // An admin is never a child, and may retry.
  const admin = memberSettings(lang, { IsAdmin: true, IsChild: true });
  assert.equal(admin.isChild, false);
  assert.equal(admin.allowRetry, true);
  assert.equal(memberSettings({ AllowUserRetrySearch: true }, {}).allowRetry, true);
  // The signed-in answer wins, blank included (a targeted announcement not for this member).
  assert.equal(memberSettings(lang, { AnnouncementText: '' }).announcement, null);
  // Without it, the anonymous (global) one stands.
  assert.deepEqual(memberSettings(lang, null).announcement, { text: 'Global', level: 'red' });
  assert.equal(announcementLevel('purple'), 'green');
});

// ---- watchlist (Api/WatchlistController.cs)

test('watchlist: bodies, keys, an entry as a card that claims nothing', async () => {
  const body = watchlistPayload(item({ PosterPath: undefined }));
  assert.deepEqual(body, { TmdbId: 98, MediaType: 'movie', Title: 'Gladiator', PosterPath: null, ReleaseDate: '2000-05-01' });
  const { client, calls } = fakeClient((m) => (m === 'GET' ? new Response('[]') : new Response(JSON.stringify({ Id: 'x' }))));
  await watchlistApi.list(client);
  await watchlistApi.add(client, body);
  await watchlistApi.remove(client, body);
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), [
    'GET https://tv.example/JellyCrowd/Watchlist', 'POST https://tv.example/JellyCrowd/Watchlist', 'POST https://tv.example/JellyCrowd/Watchlist/Remove',
  ]);
  const entry: WatchlistEntry = { Id: 'e', UserId: 'u', TmdbId: 1399, MediaType: 'tv', Title: 'GoT', AddedAt: '2026-09-01T00:00:00Z' };
  assert.deepEqual([...watchlistKeys([entry])], ['tv:1399']);
  assert.equal(entryAsItem(entry).Available, false);
});

// ---- reviews (Api/CommentsController.cs)

test('reviews: stars, mine, the body cut where the server cuts', async () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => starFill(7, i)), [100, 100, 100, 50, 0]);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => Math.round(starFill(7.3, i))), [100, 100, 100, 65, 0]);
  assert.equal(starFill(-3, 0), 0);
  const dto = { Average: 7, Count: 2, Reviews: [{ Id: 'a', Rating: 6, Text: '', CreatedAt: '', Mine: false }, { Id: 'b', Rating: 8, Text: 'Top', CreatedAt: '', Mine: true }] };
  assert.equal(myReview(dto)?.Id, 'b');
  assert.equal(myReview(null), null);
  const body = reviewPayload({ mediaType: 'tv', tmdbId: 5, title: ' Arcane ', text: `  ${'x'.repeat(2500)} `, rating: 11 });
  assert.equal(body.Text.length, MAX_REVIEW_LENGTH);
  assert.equal(body.Rating, 10);
  assert.equal(body.Title, 'Arcane');
  const { client, calls } = fakeClient(() => new Response(JSON.stringify(dto)));
  await commentsApi.list(client, 'tv', 5);
  await commentsApi.post(client, body);
  await commentsApi.deleteMine(client, 'b');
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), [
    'GET https://tv.example/JellyCrowd/Comments/tv/5', 'POST https://tv.example/JellyCrowd/Comments', 'POST https://tv.example/JellyCrowd/Comments/b/DeleteMine',
  ]);
  assert.equal(calls[2]!.body, undefined);
});

// ---- polls (Api/PollsController.cs)

const poll = (o: Partial<PollViewDto> = {}): PollViewDto => ({
  Id: 'p1', Question: 'Q ?', Options: [{ Id: 'o1', Text: 'A', Votes: 0, Percent: 0, Voters: [] }, { Id: 'o2', Text: 'B', Votes: 0, Percent: 0, Voters: [] }],
  MultiChoice: false, Open: true, CanVote: true, Voted: false, MyOptionIds: [], ResultsVisible: false, TotalVotes: 0, ...o,
});

test('polls: what is owed, a ballot, the prompt once per session, a vote sent', async () => {
  const polls = [poll(), poll({ Id: 'p2', Voted: true }), poll({ Id: 'p3', CanVote: false }), poll({ Id: 'p4' })];
  assert.deepEqual(pollsAwaitingAnswer(polls).map((p) => p.Id), ['p1', 'p4']);
  assert.equal(pollSelectionValid(poll(), []), false);
  assert.equal(pollSelectionValid(poll(), ['o1', 'o2']), false);
  assert.equal(pollSelectionValid(poll({ MultiChoice: true }), ['o1', 'o2']), true);
  assert.deepEqual(pollToggleSelection(['o1'], 'o2', false), ['o2']);
  assert.deepEqual(pollToggleSelection(['o1'], 'o1', false), []);
  assert.deepEqual(pollToggleSelection(['o1'], 'o2', true), ['o1', 'o2']);
  assert.deepEqual(pollToggleSelection(['o1', 'o2'], 'o1', true), ['o2']);
  assert.equal(pollBarPercent({ Percent: 140 }), 100);
  assert.equal(pollBarPercent({ Percent: -1 }), 0);
  const store = new Map<string, string>();
  const session = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => { store.set(k, v); } };
  assert.equal(pollToPrompt(polls, session)?.Id, 'p1');
  pollDismiss(session, 'p1');
  assert.equal(pollToPrompt(polls, session)?.Id, 'p4');
  pollDismiss(session, 'p4');
  assert.equal(pollToPrompt(polls, session), null);
  const throwing = { get: () => { throw new Error('blocked'); }, set: () => { throw new Error('blocked'); } };
  assert.equal(pollToPrompt(polls, throwing)?.Id, 'p1');
  assert.deepEqual(replacePoll(polls, poll({ Id: 'p1', Voted: true })).map((p) => p.Voted), [true, true, false, false]);
  assert.deepEqual([409, 403, 400, 404, 500, null].map(voteRefusal), ['closed', 'notForYou', 'invalid', 'gone', 'failed', 'failed']);
  const { client, calls } = fakeClient(() => new Response(JSON.stringify(poll())));
  await pollsApi.mine(client);
  await pollsApi.vote(client, 'p1', ['o2']);
  assert.equal(calls[0]!.url, 'https://tv.example/JellyCrowd/Polls/Mine');
  assert.deepEqual(calls[1], { method: 'POST', url: 'https://tv.example/JellyCrowd/Polls/p1/Vote', body: { OptionIds: ['o2'] } });
});

// ---- notifications (Api/UserNotificationsController.cs)

test('notifications: the counter, tones, a poll to open, the preferences form', async () => {
  assert.equal(badgeText(0), null);
  assert.equal(badgeText(7), '7');
  assert.equal(badgeText(150), '99+');
  assert.deepEqual(['Approved', 'AvailableUnreleased', 'Denied', 'Failed', 'QuotaExpiry', 'Report', 'Poll', 'Decision'].map((event) => notificationTone(event)),
    ['good', 'good', 'bad', 'bad', 'warn', 'report', 'poll', 'other']);
  const base = { Id: 'n', UserId: 'u', Title: 'T', Message: 'M', CreatedAt: '', Read: false };
  assert.equal(notificationPollId({ ...base, Event: 'Poll', RefId: 'p1' }), 'p1');
  assert.equal(notificationPollId({ ...base, Event: 'Approved', RefId: 'p1' }), null);
  assert.equal(isEmailish('alice@example.fr'), true);
  assert.equal(isEmailish('alice@example'), false);
  assert.equal(isEmailish('a b@example.fr'), false);
  assert.equal(isEmailish('a@b@example.fr'), false);
  // No e-mail: nothing can be sent, the switch reads off (and is kept as set).
  assert.equal(deliveryOn(prefsForm({ Enabled: true, NtfyTopic: 'x' })), false);
  assert.equal(deliveryOn(prefsForm({ Email: 'a@b.fr' })), true);
  assert.equal(deliveryOn(prefsForm({ Email: 'a@b.fr', Enabled: false })), false);
  const form = prefsForm({ Enabled: true, Email: 'alice@example.fr', NotifyDecisions: true });
  assert.deepEqual(prefsPayload({ ...form, ntfyTopic: ' topic ' }), {
    Enabled: true, Email: 'alice@example.fr', NtfyTopic: 'topic', NotifyAvailableUnreleased: false, NotifyAvailableReleased: false,
    NotifyDecisions: true, NotifyQuotaExpiry: false,
  });
  assert.deepEqual(prefsPayload({ ...form, email: ' ' }).Email, '');
  // ViewLok's server (it says ByEmail): the account's e-mail counts, ntfy alone too, and "By e-mail" goes back to it.
  const lv = prefsForm({ Enabled: true, AccountEmail: 'alice@friends.test', ByEmail: true });
  assert.equal(deliveryOn(lv), true, 'the account\'s e-mail');
  assert.equal(deliveryOn({ ...lv, byEmail: false }), false, 'e-mail off, no ntfy');
  assert.equal(deliveryOn({ ...lv, byEmail: false, ntfyTopic: 'x' }), true, 'ntfy alone');
  assert.equal(prefsPayload({ ...lv, byEmail: false }).ByEmail, false);
  assert.equal('ByEmail' in prefsPayload(form), false, 'never sent to JellyCrowd');
  // « Sorties de ce que j'aime » (10/11/2026): on unless turned off, by e-mail and ntfy when ticked; ViewLok's server only.
  assert.deepEqual([lv.likedReleases, lv.likedNotify], [true, false]);
  assert.deepEqual(prefsForm({ ByEmail: true, LikedReleases: false, NotifyLikedReleases: true }), { ...prefsForm({ ByEmail: true }), likedReleases: false, likedNotify: true });
  assert.deepEqual([prefsPayload({ ...lv, likedReleases: false }).LikedReleases, prefsPayload(lv).NotifyLikedReleases], [false, false]);
  assert.equal('LikedReleases' in prefsPayload(form), false, 'never sent to JellyCrowd');
  const { client, calls } = fakeClient(() => new Response(null, { status: 204 }));
  await notificationsApi.markAllRead(client);
  await notificationsApi.clearAll(client);
  await notificationsApi.clearOne(client, 'abc');
  assert.deepEqual(calls.map((c) => c.url.replace('https://tv.example/JellyCrowd', '')), ['/Notifications/Mine/Read', '/Notifications/Mine/Clear', '/Notifications/Mine/Clear/abc']);
});

// ---- calendar (Api/CatalogController.cs, Calendar)

test('calendar: Monday-first months, weeks, days, ranges and steps', async () => {
  // October 2026 starts on a Thursday.
  const oct = monthMatrix(2026, 9);
  assert.equal(oct.length, 5);
  assert.deepEqual(oct[0]!.slice(0, 4), [null, null, null, { day: 1, iso: '2026-10-01' }]);
  assert.deepEqual(oct[4]!.slice(5), [{ day: 31, iso: '2026-10-31' }, null]);
  const thursday = new Date(2026, 9, 1);
  assert.equal(weekStart(thursday).getDate(), 28);
  assert.deepEqual(viewRange('month', thursday), { from: '2026-10-01', to: '2026-10-31' });
  assert.deepEqual(viewRange('week', thursday), { from: '2026-09-28', to: '2026-10-04' });
  assert.deepEqual(viewRange('day', thursday), { from: '2026-10-01', to: '2026-10-01' });
  assert.equal(viewDays('week', thursday).length, 7);
  assert.equal(stepAnchor('month', new Date(2026, 0, 31), 1).getMonth(), 1);
  assert.equal(stepAnchor('week', thursday, -1).getDate(), 24);
  assert.equal(stepAnchor('day', thursday, 1).getDate(), 2);
  assert.equal(parseDay('2026-02-30')?.getMonth(), 2);
  assert.equal(parseDay('nope'), null);
  const byDay = groupByReleaseDate([item({ ReleaseDate: '2026-10-02' }), item({ TmdbId: 2, ReleaseDate: undefined }), item({ TmdbId: 3, ReleaseDate: '2026-10-02T00:00:00' })]);
  assert.deepEqual([...byDay.keys()], ['2026-10-02']);
  assert.equal(byDay.get('2026-10-02')!.length, 2);
  assert.equal(episodeTag({ SeasonNumber: 2, EpisodeNumber: 5 }), 'S2E5');
  assert.equal(episodeTag({}), '');
  const { client, calls } = fakeClient(() => new Response('[]'));
  await calendarApi.releases(client, { from: '2026-10-01', to: '2026-10-31' }, { language: 'fr-FR', region: 'FR' }, { originalLanguage: 'ja' });
  const url = new URL(calls[0]!.url);
  assert.equal(url.pathname, '/JellyCrowd/Catalog/Calendar');
  assert.deepEqual(Object.fromEntries(url.searchParams), { language: 'fr-FR', region: 'FR', from: '2026-10-01', to: '2026-10-31', originalLanguage: 'ja' });
});

// ---- "Mes médias" (Api/QuotaController.cs, MyMedia)

const media = (o: Partial<MediaUsageDto>): MediaUsageDto => ({ RequestId: `m${++n}`, MediaType: 'movie', TmdbId: 1, Title: 'Film', SizeBytes: GiB, OwnerCount: 1, ...o });

test('"Mes médias": films flat, a series as seasons and episodes, what each node offers', async () => {
  const tree = buildMediaTree([
    media({ Title: 'Dune', TmdbId: 10 }),
    media({ MediaType: 'tv', TmdbId: 20, Title: 'Arcane', Season: 2, Episode: 3, SizeBytes: 2 * GiB, OwnerCount: 3 }),
    media({ MediaType: 'tv', TmdbId: 20, Title: 'Arcane', Season: 1, SizeBytes: 5 * GiB, JellyfinItemId: 'series-arcane' }),
    media({ MediaType: 'tv', TmdbId: 20, Title: 'Arcane', Season: 2, Episode: 1, SizeBytes: GiB }),
  ]);
  assert.deepEqual(tree.map((x) => x.kind), ['title', 'series']);
  const series = tree[1]!;
  assert.ok(series.kind === 'series');
  assert.equal(series.sizeBytes, 8 * GiB);
  assert.equal(series.jellyfinItemId, 'series-arcane');
  assert.deepEqual(series.seasons.map((s) => [s.number, s.sizeBytes / GiB, s.episodes.map((e) => e.Episode), s.ownerCount]), [[1, 5, [], 1], [2, 3, [1, 3], 3]]);
  const a = media({ DeletionRequestedAt: '2026-10-01T00:00:00Z', DeletionAt: '2026-10-02T00:00:00Z' });
  const b = media({});
  assert.deepEqual(nodeState([a, b]), { flagged: false, deletionAt: null, toDelete: [b.RequestId], toKeep: [a.RequestId, b.RequestId], toRenew: [] });
  assert.deepEqual(nodeState([a]), { flagged: true, deletionAt: '2026-10-02T00:00:00Z', toDelete: [a.RequestId], toKeep: [a.RequestId], toRenew: [] });
  // A season's or a series' ownerships renewed one by one (22/10/2026): those that lapse, none of a deletion asked.
  const lapsing = media({ RequestId: 'c', ExpiresAt: '2026-11-01T00:00:00Z' });
  assert.deepEqual(nodeState([a, b, lapsing, { ...a, ExpiresAt: '2026-11-01T00:00:00Z' }]).toRenew, ['c']);
  assert.deepEqual(countdownParts(NOW + 3 * DAY + 4 * 3_600_000 + 60_000, NOW), { days: 3, hours: 4, minutes: 1 });
  assert.equal(countdownParts(NOW - 1, NOW), null);
  assert.deepEqual([0, 1, 2, 5].map(ownersKind), [{ kind: 'none' }, { kind: 'onlyYou' }, { kind: 'shared', others: 1 }, { kind: 'shared', others: 4 }]);
  const q = (o: Partial<QuotaInfo>): QuotaInfo => ({ UsedBytes: 10, ReservedBytes: 0, QuotaBytes: 10, Unlimited: false, ...o });
  assert.equal(quotaOver(q({})), false);
  assert.equal(quotaOver(q({ UsedBytes: 11 })), true);
  assert.equal(quotaOver(q({ UsedBytes: 11, Unlimited: true })), false);
  const { client, calls } = fakeClient(() => new Response('[]'));
  await myMediaApi.list(client);
  assert.equal(calls[0]!.url, 'https://tv.example/JellyCrowd/Quota/MyMedia');
});

// ---- activity (Api/StatsController.cs Me, Api/HistoryController.cs)

test('activity: history lines and filters, hours, the chart, the calls', async () => {
  const e = (o: Partial<PlaybackHistoryEntryDto>): PlaybackHistoryEntryDto => ({
    Id: `h${++n}`, Title: 'Dune', ItemType: 'Movie', SeriesName: '', LibraryName: 'Films', PlayedAtUtc: '2026-09-20T20:00:00Z', Minutes: 120, ...o,
  });
  assert.equal(historyEntryLabel(e({})), 'Dune');
  assert.equal(historyEntryLabel(e({ SeriesName: 'Severance', Season: 1, Episode: 2, Title: 'Half Loop' })), 'Severance · S1E2 · Half Loop');
  assert.equal(historyEntryLabel(e({ SeriesName: 'Severance', Title: 'Severance' })), 'Severance');
  const all = [e({}), e({ SeriesName: 'Severance', Title: 'Half Loop', LibraryName: 'Séries', PlayedAtUtc: '2026-09-25T10:00:00Z' })];
  assert.equal(filterHistory(all, { query: 'sév', from: '', to: '' }).length, 0);
  assert.equal(filterHistory(all, { query: 'SEVER', from: '', to: '' }).length, 1);
  assert.equal(filterHistory(all, { query: 'séries', from: '', to: '' }).length, 1);
  assert.equal(filterHistory(all, { query: '', from: '2026-09-21', to: '' }).length, 1);
  assert.equal(filterHistory(all, { query: '', from: '', to: '2026-09-20' }).length, 1);
  assert.equal(hours(150), 3);
  assert.deepEqual(dailyBars([{ Date: 'a', Plays: 1, Minutes: 30 }, { Date: 'b', Plays: 4, Minutes: 60 }], 'minutes'), [0.5, 1]);
  assert.deepEqual(dailyBars([{ Date: 'a', Plays: 0, Minutes: 0 }], 'plays'), [0]);
  const { client, calls } = fakeClient((_m, url) => new Response(url.includes('Clear') ? '3' : '{}'));
  await activityApi.stats(client, 0);
  await activityApi.setHidden(client, true);
  assert.equal(await activityApi.clear(client), 3);
  await activityApi.deleteOne(client, 'h1');
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url.replace('https://tv.example/JellyCrowd', '')}`), [
    'GET /Stats/Me?windowDays=0', 'POST /History/Mine/Hidden?hidden=true', 'POST /History/Mine/Clear', 'POST /History/Mine/h1/Delete',
  ]);
});

// ---- request actions (Api/RequestsController.cs)

test('request actions: cancel and retry per row, a saga, a claim and who owns what, on behalf of a member', async () => {
  const pending = req({ Status: 'Pending' });
  const approved = req({ Status: 'Approved' });
  const deleting = req({ Status: 'Approved', DeletionRequestedAt: '2026-09-30T00:00:00Z' });
  const available = req({ Status: 'Available' });
  assert.deepEqual([pending, approved, deleting, available].map(cancellable), [true, true, false, false]);
  assert.deepEqual([pending, approved, deleting, available].map((r) => retriable(r)), [false, true, false, false]);
  const now = Date.parse('2026-11-02T22:00:00Z');
  assert.equal(retriable(req({ Status: 'Approved', DesiredAt: '2026-11-05T00:00:00Z' }), now), false, 'not out yet: searched on its date');
  assert.equal(retriable(req({ Status: 'Approved', AwaitingReleaseDate: true }), now), false, 'no release date yet');
  assert.equal(retriable(req({ Status: 'Approved', DesiredAt: '2026-11-01T00:00:00Z' }), now), true, 'out');
  assert.deepEqual(rowActions([pending, approved], { allowRetry: false }), { cancel: [pending, approved], retry: [] });
  assert.deepEqual(rowActions([pending, approved], { allowRetry: true }).retry, [approved]);
  assert.equal(bulkFailures([true, true]), null);
  assert.deepEqual(bulkFailures([true, false, false]), { failed: 2, total: 3 });

  assert.equal(scopesOverlap(null, null, 2, null), true);
  assert.equal(scopesOverlap(1, null, 2, null), false);
  assert.equal(scopesOverlap(2, null, 2, 5), true);
  assert.equal(scopesOverlap(2, 4, 2, 5), false);
  const target = { mediaType: 'tv' as const, tmdbId: 7, title: 'Arcane', season: 2 };
  assert.equal(ownsScope([req({ TmdbId: 7, MediaType: 'tv', Status: 'Available' })], target), true);
  assert.equal(ownsScope([req({ TmdbId: 7, MediaType: 'tv', Status: 'Available', Season: 1 })], target), false);
  assert.equal(ownsScope([req({ TmdbId: 7, MediaType: 'tv', Status: 'Available', DeletionRequestedAt: 'x' })], target), false);
  assert.equal(ownsScope([req({ TmdbId: 7, MediaType: 'tv', Status: 'Approved' })], target), false);
  assert.deepEqual(claimPayload(target), { TmdbId: 7, MediaType: 'tv', Title: 'Arcane', PosterPath: null, ReleaseDate: null, Season: 2, Episode: null });
  assert.deepEqual([null, 409, 422, 403, 500].map(claimOutcome), ['added', 'already', 'tooBig', 'forbidden', 'failed']);

  const saga = sagaPlan([item({ TmdbId: 98, Available: true }), item({ TmdbId: 558449, Title: 'Gladiator II', ReleaseDate: '2024-11-05' })]);
  assert.deepEqual(saga, [{ TmdbId: 558449, MediaType: 'movie', Title: 'Gladiator II', PosterPath: '/p.jpg', ReleaseDate: '2024-11-05', Season: null, Episode: null, DesiredAt: null }]);
  assert.deepEqual(forUserPayload(titlePayload(item(), '2026-12-24'), 'bob'), {
    TmdbId: 98, MediaType: 'movie', Title: 'Gladiator', PosterPath: '/p.jpg', ReleaseDate: '2000-05-01', Season: null, Episode: null, UserId: 'bob',
  });

  const { client, calls } = fakeClient(() => new Response('{}'));
  await requestActionsApi.cancel(client, 'r1');
  await requestActionsApi.retry(client, 'r1');
  await requestActionsApi.claim(client, claimPayload(target));
  await requestActionsApi.requestDeletion(client, 'r1');
  await requestActionsApi.cancelDeletion(client, 'r1');
  await requestActionsApi.forUser(client, forUserPayload(titlePayload(item()), 'bob'));
  assert.deepEqual(calls.map((c) => c.url.replace('https://tv.example/JellyCrowd', '')), [
    '/Requests/r1/Cancel', '/Requests/r1/Retry', '/Requests/Claim', '/Requests/r1/RequestDeletion', '/Requests/r1/CancelDeletion', '/Requests/ForUser',
  ]);
  assert.ok(calls.every((c) => c.method === 'POST'));
});

test('desired date: a later day goes as a day, today or nothing as now; a season still airing ignores it', () => {
  assert.equal(desiredAtValue('2026-12-24', '2026-10-01'), '2026-12-24');
  assert.equal(desiredAtValue('2026-10-01', '2026-10-01'), null);
  assert.equal(desiredAtValue('', '2026-10-01'), null);
  assert.equal(desiredAtValue('24/12/2026', '2026-10-01'), null);
  assert.equal(titlePayload(item(), '2026-12-24').DesiredAt, '2026-12-24');
  const show = item({ TmdbId: 5, MediaType: 'tv' });
  const ep = (e: number, air: string): Episode => ({ SeasonNumber: 2, EpisodeNumber: e, Name: '', AirDate: air });
  assert.equal(seasonRequestPlan(show, 1, [ep(1, '2020-01-01')], { allowEpisode: true, nowMs: NOW, desiredAt: '2026-12-24' })[0]!.DesiredAt, '2026-12-24');
  const airing = seasonRequestPlan(show, 2, [ep(1, '2026-09-01'), ep(2, '2026-12-01')], { allowEpisode: true, nowMs: NOW, desiredAt: '2026-12-24' });
  assert.deepEqual(airing.map((p) => p.DesiredAt), [null, null]);
});

// ---- reports (Api/ReportsController.cs)

test('reports: about a title or general, the types offered', async () => {
  assert.deepEqual(TITLE_REPORT_TYPES, ['bug', 'subtitles', 'audio', 'quality', 'other']);
  assert.ok(GENERAL_REPORT_TYPES.includes('account'));
  assert.deepEqual(reportPayload({ message: '  Pas de son ', type: 'audio', title: { mediaType: 'movie', tmdbId: 98, title: 'Gladiator' } }),
    { MediaType: 'movie', TmdbId: 98, Title: 'Gladiator', Message: 'Pas de son', Type: 'audio' });
  assert.deepEqual(reportPayload({ message: 'Mot de passe', type: 'account' }), { Message: 'Mot de passe', Type: 'account' });
  assert.deepEqual(reportPayload({ message: 'x', type: 'bug', title: { mediaType: 'tv', tmdbId: 70523, title: 'Dark', itemId: 'abc123' } }),
    { MediaType: 'tv', TmdbId: 70523, Title: 'Dark', ItemId: 'abc123', Message: 'x', Type: 'bug' }, 'from a library page: its item');
  const { client, calls } = fakeClient(() => new Response('{}'));
  await reportsApi.send(client, reportPayload({ message: 'x', type: 'other' }));
  assert.equal(calls[0]!.url, 'https://tv.example/JellyCrowd/Reports');
});

// ---- the markup (the announcement's HTML)

test('markup: HTML as runs, safe links only, entities decoded', () => {
  assert.deepEqual(htmlRuns('Clique sur <b>Catalogue</b>&nbsp;!<br>Puis <a href="https://x.fr/a?b=1&amp;c=2">ici</a> <a href="javascript:alert(1)">non</a> <script>x</script>'), [
    { text: 'Clique sur ' }, { text: 'Catalogue', bold: true }, { text: ' !\nPuis ' }, { text: 'ici', href: 'https://x.fr/a?b=1&c=2' }, { text: ' non x' },
  ]);
  assert.equal(decodeEntities('&#233;&#x27;&unknown;'), 'é\'&unknown;');
});

test('announcement: light markdown, safe links, lists, new until opened', () => {
  assert.deepEqual(inlineRuns('**Maintenance** samedi, voir [le statut](https://status.example/a_b_c) <b>x</b>'), [
    { text: 'Maintenance', bold: true }, { text: ' samedi, voir ' }, { text: 'le statut', href: 'https://status.example/a_b_c' }, { text: ' <b>x</b>' },
  ]);
  assert.deepEqual(inlineRuns('[clic](javascript:alert(1)) ~~vieux~~ __souligné__ _penché_'), [
    { text: '[clic](javascript:alert(1)) ' }, { text: 'vieux', strike: true }, { text: ' ' }, { text: 'souligné', underline: true }, { text: ' ' }, { text: 'penché', italic: true },
  ]);
  assert.deepEqual(inlineRuns('[écrire](mailto:admin@example.fr)'), [{ text: 'écrire', href: 'mailto:admin@example.fr' }]);
  const blocks = announcementBlocks('Ce soir :\n- un film\n* une série\nBonne soirée');
  assert.deepEqual(blocks.map((b) => b.kind), ['line', 'list', 'line']);
  assert.equal(blocks[1]!.kind === 'list' && blocks[1]!.items.length, 2);
  assert.equal(isNewAnnouncement({ text: 'Hello', level: 'green' }, null), true);
  assert.equal(isNewAnnouncement({ text: 'Hello', level: 'green' }, 'Hello'), false);
  assert.equal(isNewAnnouncement(null, null), false);
});

// ---- the player's extras (Api/PlaybackController.cs; the server's intros: test/intros.test.ts)

test('player: the credits plan (next episode or bonus), when the control shows, Jellyfin\'s intros one after the other', () => {
  const at = (s: number) => s * TPS;
  // The credits run to (nearly) the end: the next episode, after 5 s.
  assert.deepEqual(outroSkipPlan({ OutroStartTicks: at(1300), OutroEndTicks: at(1390), RunTimeTicks: at(1400) }), { mode: 'next', autoSkipSeconds: 5, seekSeconds: 1400 });
  // A post-credits scene: jump to it.
  assert.deepEqual(outroSkipPlan({ OutroStartTicks: at(1300), OutroEndTicks: at(1350), RunTimeTicks: at(1400) }), { mode: 'bonus', autoSkipSeconds: 0, seekSeconds: 1350 });
  assert.equal(outroSkipPlan({ OutroStartTicks: at(10), OutroEndTicks: at(5), RunTimeTicks: at(100) }), null);
  assert.equal(outroSkipPlan({ OutroStartTicks: at(10), OutroEndTicks: at(200), RunTimeTicks: at(100) }), null);
  assert.equal(outroSkipPlan(null), null);
  const outro = { OutroStartTicks: at(100), OutroEndTicks: at(110), RunTimeTicks: at(112) };
  assert.deepEqual([99.9, 100, 109.5, 109.7, 111].map((s) => inOutro(outro, s)), [false, true, true, false, false]);

  // The next episode's countdown, and the intros one after the other.
  assert.equal(outroSecondsLeft(NOW + 4_200, NOW), 5);
  assert.equal(outroSecondsLeft(NOW + 1, NOW), 1);
  assert.equal(outroSecondsLeft(NOW - 10, NOW), 0);
  assert.deepEqual(nextPreroll({ ids: ['a', 'b'], index: 0 }), { ids: ['a', 'b'], index: 1 });
  assert.equal(nextPreroll({ ids: ['a', 'b'], index: 1 }), null);
});

test('library titles: found in the catalogue by their TMDB id, films and series only', () => {
  assert.deepEqual(catalogTitleOf({ Id: 'm', Type: 'Movie', ProviderIds: { Tmdb: '693134' } }), { mediaType: 'movie', tmdbId: 693134 });
  assert.deepEqual(catalogTitleOf({ Id: 's', Type: 'Series', ProviderIds: { tmdb: ' 95396 ' } }), { mediaType: 'tv', tmdbId: 95396 });
  assert.deepEqual(catalogTitleOf({ Id: 's', Type: 'Series', ProviderIds: { Tmdb: '113988', ViewLokShow: '299939' } }), { mediaType: 'tv', tmdbId: 299939 }, 'the show it is shown as');
  assert.equal(catalogTitleOf({ Id: 'e', Type: 'Episode', ProviderIds: { Tmdb: '1' } }), null);
  assert.equal(catalogTitleOf({ Id: 'm', Type: 'Movie', ProviderIds: { Imdb: 'tt1' } }), null);
  assert.equal(catalogTitleOf({ Id: 'm', Type: 'Movie', ProviderIds: { Tmdb: '12abc' } }), null);
  assert.equal(catalogTitleOf(null), null);
});

test('the announcement\'s end (ViewLok\'s own, 19/10/2026): past it, none; its last day as the editor shows it, its end as sent', async () => {
  const { endOfDay, lastDayOf, announcementPayload } = await import('@/lib/jellycrowd/admin/announcement');
  const lang = { AnnouncementText: 'Global', AnnouncementLevel: 'red' };
  const v = { AnnouncementText: 'Panne', AnnouncementLevel: 'yellow', AnnouncementEndsAt: '2026-10-21T22:00:00.000Z' };
  assert.deepEqual(memberSettings(lang, v, new Date('2026-10-21T21:59:00Z')).announcement, { text: 'Panne', level: 'yellow' });
  assert.equal(memberSettings(lang, v, new Date('2026-10-21T22:00:00Z')).announcement, null);
  const day = '2026-10-21';
  const end = endOfDay(day)!;
  assert.equal(new Date(end).getDate(), 22, 'the next midnight, this device\'s time');
  assert.equal(lastDayOf(end), day, 'shown back as the same last day');
  assert.equal(lastDayOf(null), '');
  assert.equal(announcementPayload('x', 'green', [], '').EndsAt, null, 'no day: no end');
  assert.equal('EndsAt' in announcementPayload('x', 'green', []), false, 'JellyCrowd\'s server: not sent');
});
