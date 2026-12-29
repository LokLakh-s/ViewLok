// The JellyCrowd admin area's pure logic: dates, statuses, filters and order, labels,
// payloads, the typed confirmation, and the calls the typed API makes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brand } from '@/brand';
import { setLang, t } from '@/i18n';
import { createJellyfinClient, JellyfinError, NetworkError } from '@/lib/jellyfin/client';
import { adminAccess, showAdminEntry } from '@/lib/jellycrowd/admin/access';
import { announcementPayload, normalizeLevel } from '@/lib/jellycrowd/admin/announcement';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { parseServerDate, yearOf } from '@/lib/jellycrowd/admin/dates';
import { adminErrorMessage, adminFailure } from '@/lib/jellycrowd/admin/errors';
import {
  assignOwnerPayload, confirmationMatches, filterMedia, filterOwnerships, scopeLabel, searchKey, withoutMedia,
} from '@/lib/jellycrowd/admin/media';
import {
  changeBody, effectivePicks, filesNote, filterRows, groupMedia, holdingLabel, inLibrary, isMediaSort, mediaLibraries, ownershipKey, pickMovie, pickSeason, pickShow, picksSize, resultMessage,
  rowCounts, rowLibrary, rowPlayed, rowTitle, sortRows, subjectLabel, usersLabel,
} from '@/lib/jellycrowd/admin/ownership';
import {
  isGeneralReport, isReportFilter, orderReports, removeById, replaceById, reportCounts, reportTitle, reportType, resolvePayload, reviewTitle,
} from '@/lib/jellycrowd/admin/moderation';
import { audienceNames, draftFromPoll, formatDeadline, parseDeadline, pollBarPercent, pollPayload, type PollDraft } from '@/lib/jellycrowd/admin/polls';
import { formatBytes, isOverQuota, isUnlimited, quotaSegments } from '@/lib/jellycrowd/admin/quotas';
import {
  canDeleteMedia, canGiveTorrent, dayText, desiredDay, downloadBadge, downloadStatusOf, editChanges, editDraft, editPayload, isStatusFilter, normalizeStatus,
  parseDay, requestActions, requestMembers, requestTitle, sameId, showsDispatchError, statusesById, statusLabel, statusNumber, statusRank,
  torrentOutcome, visibleRequests, withoutRequest, withUpdated, EDIT_STATUSES,
} from '@/lib/jellycrowd/admin/requests';
import { adminSectionOf, adminStatsUserHref } from '@/lib/jellycrowd/admin/routes';
import { torrentActions, torrentOrder, torrentState, torrentTitle } from '@/lib/jellycrowd/admin/torrents';
import { chartBars, parsePeriod, watchHours } from '@/lib/jellycrowd/admin/stats';
import type { LibraryMediaItem, MediaReport, OwnedMediaDto, PollAdminDto, RequestRecord, TorrentDto } from '@/lib/jellycrowd/admin/types';
import { membersOf, nameLookup } from '@/lib/jellycrowd/admin/users';

const GIB = 1024 ** 3;

function request(over: Partial<RequestRecord>): RequestRecord {
  return {
    Id: 'a1'.padEnd(32, '0'), UserId: 'u1'.padEnd(32, '0'), TmdbId: 1, MediaType: 'movie', Title: 'Dune', PresentEpisodes: 0,
    Status: 'Pending', HeldForQuota: false, RequestedAt: '2026-09-01T10:00:00.0000000Z', ...over,
  };
}

function report(over: Partial<MediaReport>): MediaReport {
  return {
    Id: 'r', MediaType: 'movie', TmdbId: 1, Title: 'Dune', UserId: 'u1', UserName: 'Alice', Message: 'm', Type: 'bug',
    CreatedAt: '2026-09-01T10:00:00Z', Resolved: false, AdminResponse: '', ...over,
  };
}

// ---- dates

test('parseServerDate: UTC with or without an offset, local never', () => {
  assert.equal(parseServerDate('2026-09-01T10:00:00.0000000Z')?.toISOString(), '2026-09-01T10:00:00.000Z');
  assert.equal(parseServerDate('2026-09-01T12:00:00+02:00')?.toISOString(), '2026-09-01T10:00:00.000Z');
  // Jellyfin writes an Unspecified DateTime with milliseconds without any offset: it is UTC.
  assert.equal(parseServerDate('2026-09-01T10:00:00.123')?.toISOString(), '2026-09-01T10:00:00.123Z');
  assert.equal(parseServerDate('2026-09-01')?.toISOString(), '2026-09-01T00:00:00.000Z');
  assert.equal(parseServerDate(undefined), null);
  assert.equal(parseServerDate(''), null);
  assert.equal(parseServerDate('soon'), null);
});

test('yearOf: the year of a TMDB date', () => {
  assert.equal(yearOf('2021-10-22'), '2021');
  assert.equal(yearOf(undefined), '');
  assert.equal(yearOf('n/a'), '');
});

// ---- requests

test('normalizeStatus: names in any case, enum numbers, unknown as Pending', () => {
  assert.equal(normalizeStatus('Approved'), 'Approved');
  assert.equal(normalizeStatus('available'), 'Available');
  assert.equal(normalizeStatus(2), 'Denied');
  assert.equal(normalizeStatus('3'), 'Available');
  assert.equal(normalizeStatus('Weird'), 'Pending');
  assert.equal(normalizeStatus(undefined), 'Pending');
});

test('statusRank: pending, approved, available, denied (JellyCrowd admin order)', () => {
  assert.deepEqual(['Denied', 'Available', 'Pending', 'Approved'].sort((a, b) => statusRank(a) - statusRank(b)), ['Pending', 'Approved', 'Available', 'Denied']);
});

test('statusLabel: a pending request held by the quota reads "held"', () => {
  assert.equal(statusLabel({ Status: 'Pending', HeldForQuota: true }), 'held');
  assert.equal(statusLabel({ Status: 'Pending', HeldForQuota: false }), 'pending');
  assert.equal(statusLabel({ Status: 'Approved', HeldForQuota: false }), 'approved');
  assert.equal(statusLabel({ Status: 'Denied', HeldForQuota: false }), 'denied');
  assert.equal(statusLabel({ Status: 'Available', HeldForQuota: false }), 'available');
  setLang('fr');
  assert.equal(t('admin.requests.status.held'), 'En attente (quota)');
});

test('visibleRequests: filters by status and member, pending first, newest first within a status', () => {
  const list = [
    request({ Id: 'n1', Status: 'Available', UserId: 'alice' }),
    request({ Id: 'n2', Status: 'Pending', UserId: 'bob' }),
    request({ Id: 'n3', Status: 'Denied', UserId: 'alice' }),
    request({ Id: 'n4', Status: 'Pending', UserId: 'alice' }),
    request({ Id: 'n5', Status: 'Approved', UserId: 'bob' }),
  ];
  assert.deepEqual(visibleRequests(list, { status: 'all', member: null }).map((r) => r.Id), ['n2', 'n4', 'n5', 'n1', 'n3']);
  assert.deepEqual(visibleRequests(list, { status: 'pending', member: null }).map((r) => r.Id), ['n2', 'n4']);
  assert.deepEqual(visibleRequests(list, { status: 'all', member: 'ALICE' }).map((r) => r.Id), ['n4', 'n1', 'n3']);
  assert.deepEqual(visibleRequests(list, { status: 'denied', member: 'bob' }), []);
  assert.equal(list[0]!.Id, 'n1', 'the input is not sorted in place');
  assert.ok(isStatusFilter('available') && !isStatusFilter('held'));
});

test('requestMembers: each requester once, by name', () => {
  const list = [request({ UserId: 'b' }), request({ UserId: 'a' }), request({ UserId: 'B' })];
  const names: Record<string, string> = { a: 'Zoé', b: 'Ali' };
  assert.deepEqual(requestMembers(list, (id) => names[id.toLowerCase()] ?? '?'), [{ id: 'b', name: 'Ali' }, { id: 'a', name: 'Zoé' }]);
});

test('requestTitle: title, year, season and episode (as JellyCrowd)', () => {
  assert.equal(requestTitle({ Title: 'Dune', ReleaseDate: '2021-10-22' }), 'Dune (2021)');
  assert.equal(requestTitle({ Title: 'Severance', Season: 2 }), 'Severance · S2');
  assert.equal(requestTitle({ Title: 'Severance', ReleaseDate: '2022-02-18', Season: 1, Episode: 4 }), 'Severance (2022) · S1E4');
  assert.equal(requestTitle({ Title: 'Doctor Who', Season: 0 }), 'Doctor Who · S0');
});

test('requestActions and dispatch errors', () => {
  assert.deepEqual(requestActions({ Status: 'Pending' }), ['approve', 'deny']);
  assert.deepEqual(requestActions({ Status: 'Approved' }), ['retry']);
  const now = Date.parse('2026-11-02T22:00:00Z');
  assert.deepEqual(requestActions({ Status: 'Approved', DesiredAt: '2026-11-05T00:00:00Z' }, now), [], 'not out yet: searched on its date');
  assert.deepEqual(requestActions({ Status: 'Approved', AwaitingReleaseDate: true }, now), [], 'no release date yet');
  assert.deepEqual(requestActions({ Status: 'Approved', DesiredAt: '2026-10-30T00:00:00Z' }, now), ['retry']);
  assert.deepEqual(requestActions({ Status: 'Available' }), []);
  assert.deepEqual(requestActions({ Status: 'Denied' }), []);
  assert.equal(showsDispatchError({ Status: 'Approved', DispatchError: 'Sonarr is not configured' }), true);
  assert.equal(showsDispatchError({ Status: 'Available', DispatchError: 'old' }), false);
  assert.equal(showsDispatchError({ Status: 'Approved' }), false);
});

test('downloadBadge: only while queued, downloading or importing', () => {
  const s = (State: string, Percent = 0) => ({ RequestId: 'x', State, Percent, SizeBytes: 0 });
  assert.deepEqual(downloadBadge(s('queued', 0)), { state: 'queued', percent: null });
  assert.deepEqual(downloadBadge(s('downloading', 41.6)), { state: 'downloading', percent: 42 });
  assert.deepEqual(downloadBadge(s('importing', 100)), { state: 'importing', percent: 100 });
  assert.equal(downloadBadge(s('completed', 100)), null);
  assert.equal(downloadBadge(s('warning')), null);
  assert.equal(downloadBadge(undefined), null);
  const byId = statusesById([{ RequestId: 'ABCDEF', State: 'queued', Percent: 0, SizeBytes: 0 }]);
  assert.equal(downloadStatusOf(byId, { Id: 'abcdef' })?.State, 'queued');
});

test('withUpdated and sameId: ids compared without dashes nor case', () => {
  assert.ok(sameId('A1B2-C3', 'a1b2c3'));
  assert.ok(!sameId('', ''));
  const list = [request({ Id: 'aa' }), request({ Id: 'bb' })];
  const next = withUpdated(list, request({ Id: 'bb', Status: 'Approved' }));
  assert.deepEqual(next.map((r) => r.Status), ['Pending', 'Approved']);
  assert.equal(list[1]!.Status, 'Pending');
});

test('withoutRequest and canDeleteMedia: only an available request not flagged yet (requestRow)', () => {
  const list = [request({ Id: 'AA-1' }), request({ Id: 'bb' })];
  assert.deepEqual(withoutRequest(list, 'aa1').map((r) => r.Id), ['bb']);
  assert.equal(list.length, 2);
  assert.equal(canDeleteMedia({ Status: 'Available' }), true);
  assert.equal(canDeleteMedia({ Status: 3 as never }), true);
  assert.equal(canDeleteMedia({ Status: 'Available', DeletionRequestedAt: '2026-10-01T10:00:00.0000000Z' }), false);
  for (const status of ['Pending', 'Approved', 'Denied'] as const) assert.equal(canDeleteMedia({ Status: status }), false);
});

test('« Donner un torrent »: a show request approved or available, and what became of it in words (28/10/2026)', () => {
  setLang('fr');
  assert.equal(canGiveTorrent({ MediaType: 'tv', Status: 'Approved' }), true);
  assert.equal(canGiveTorrent({ MediaType: 'tv', Status: 'Available' }), true, 'its files may lack French');
  assert.equal(canGiveTorrent({ MediaType: 'tv', Status: 'Available', DeletionRequestedAt: '2026-10-01T10:00:00Z' }), false);
  for (const status of ['Pending', 'Denied'] as const) assert.equal(canGiveTorrent({ MediaType: 'tv', Status: status }), false, status);
  assert.equal(canGiveTorrent({ MediaType: 'movie', Status: 'Approved' }), false);
  assert.deepEqual(torrentOutcome({ Outcome: 'sent', Season: 1, Episode: null, Files: 12, SizeBytes: 3_071_000_000 }), { sent: true, text: 'Saison 1 envoyée à Sonarr : 12 fichiers, 3,1 Go.' });
  assert.equal(torrentOutcome({ Outcome: 'sent', Season: 2, Episode: 7, Files: 1, SizeBytes: 250_000_000 }).text, 'Épisode 7 de la saison 2 envoyé à Sonarr (250 Mo).');
  assert.deepEqual(torrentOutcome({ Outcome: 'not-covering', Season: 1, Lacking: [13] }), { sent: false, text: 'Il manque à ce torrent l’épisode 13 de la saison 1 : rien n’a été envoyé.' });
  assert.equal(torrentOutcome({ Outcome: 'not-covering', Season: 1, Lacking: [12, 13] }).text, 'Il manque à ce torrent les épisodes 12, 13 de la saison 1 : rien n’a été envoyé.');
  assert.equal(torrentOutcome({ Outcome: 'rejected', Reasons: ['Not an upgrade', 'Size too large'] }).text, 'Sonarr l’a refusé : Not an upgrade · Size too large');
  assert.equal(torrentOutcome({ Outcome: 'rejected' }).text, 'Sonarr l’a refusé.');
  for (const outcome of ['not-configured', 'not-a-series', 'not-in-sonarr', 'nothing-needed', 'bad-source', 'not-found', 'no-torrent-file', 'busy', 'failed', 'what?']) {
    const said = torrentOutcome({ Outcome: outcome, Reason: 'x' });
    assert.equal(said.sent, false);
    assert.ok(!said.text.includes('admin.requests'), `${outcome}: a text, not a key`);
  }
});

test('statusNumber: RequestStatus.cs numbers, in the order of JellyCrowd’s menu', () => {
  assert.deepEqual(EDIT_STATUSES.map(statusNumber), [0, 1, 2, 3]);
  assert.deepEqual(EDIT_STATUSES, ['Pending', 'Approved', 'Denied', 'Available']);
  assert.equal(statusNumber('available'), 3);
  assert.equal(statusNumber(1), 1);
});

test('desired day: the server’s day as JellyCrowd’s date field shows it, typed back as a date field sends it', () => {
  assert.equal(desiredDay({ DesiredAt: '2026-09-30T23:30:00.0000000Z' }), '2026-09-30');
  assert.equal(desiredDay({ DesiredAt: '2026-10-15T00:00:00' }), '2026-10-15');
  assert.equal(desiredDay({}), '');
  assert.equal(desiredDay({ DesiredAt: 'soon' }), '');
  assert.equal(dayText('2026-10-05'), '05/10/2026');
  assert.equal(dayText(''), '');
  assert.equal(parseDay('15/10/2026'), '2026-10-15');
  assert.equal(parseDay(' 5/1/2027 '), '2027-01-05');
  assert.equal(parseDay('2026-10-15'), '2026-10-15');
  assert.equal(parseDay(''), null);
  assert.equal(parseDay('   '), null);
  assert.equal(parseDay('31/02/2026'), 'invalid');
  assert.equal(parseDay('15/13/2026'), 'invalid');
  assert.equal(parseDay('15/10/26'), 'invalid');
  assert.equal(parseDay('demain'), 'invalid');
});

test('editPayload: Models/AdminEditRequestDto.cs, every field sent as Web/admin.js adminEdit does', () => {
  const season = request({ Status: 'Pending', Season: 2, DesiredAt: '2026-09-30T18:12:00.0000000Z' });
  assert.deepEqual(editDraft(season), { status: 'Pending', day: '30/09/2026' });
  assert.equal(editChanges(season, editDraft(season)), false);
  // Status only: the date goes back untouched (time included), the season kept.
  assert.deepEqual(editPayload(season, { status: 'Approved', day: '30/09/2026' }),
    { ok: true, body: { Status: 1, Season: 2, Episode: null, DesiredAt: '2026-09-30T18:12:00.0000000Z' } });
  // Another day: sent as a date field gives it.
  assert.deepEqual(editPayload(season, { status: 'Pending', day: '15/10/2026' }),
    { ok: true, body: { Status: 0, Season: 2, Episode: null, DesiredAt: '2026-10-15' } });
  assert.equal(editChanges(season, { status: 'Pending', day: '15/10/2026' }), true);
  // Emptied: cleared.
  assert.deepEqual(editPayload(season, { status: 'Pending', day: '' }), { ok: true, body: { Status: 0, Season: 2, Episode: null, DesiredAt: null } });
  // Not a day: nothing to send (and saving says so).
  assert.deepEqual(editPayload(season, { status: 'Pending', day: '31/02/2026' }), { ok: false, error: 'dayInvalid' });
  assert.equal(editChanges(season, { status: 'Pending', day: '31/02/2026' }), true);
  // A film without a desired date; an episode.
  const film = request({ Status: 'Available' });
  assert.deepEqual(editDraft(film), { status: 'Available', day: '' });
  assert.deepEqual(editPayload(film, { status: 'Denied', day: '' }), { ok: true, body: { Status: 2, Season: null, Episode: null, DesiredAt: null } });
  const episode = request({ Season: 1, Episode: 4 });
  assert.deepEqual(editPayload(episode, editDraft(episode)), { ok: true, body: { Status: 0, Season: 1, Episode: 4, DesiredAt: null } });
});

// ---- moderation

test('orderReports: open first, oldest first within each group', () => {
  const list = [
    report({ Id: 'new-open', CreatedAt: '2026-09-03T00:00:00Z' }),
    report({ Id: 'old-done', CreatedAt: '2026-09-01T00:00:00Z', Resolved: true }),
    report({ Id: 'old-open', CreatedAt: '2026-09-02T00:00:00Z' }),
  ];
  assert.deepEqual(orderReports(list, 'open').map((r) => r.Id), ['old-open', 'new-open']);
  assert.deepEqual(orderReports(list, 'resolved').map((r) => r.Id), ['old-done']);
  assert.deepEqual(orderReports(list, 'all').map((r) => r.Id), ['old-open', 'new-open', 'old-done']);
  assert.deepEqual(reportCounts(list), { open: 2, resolved: 1, all: 3 });
  assert.equal(list[0]!.Id, 'new-open', 'the input is untouched');
  assert.ok(isReportFilter('resolved') && !isReportFilter('closed'));
});

test('reports: categories, general reports, resolution payload', () => {
  assert.equal(reportType('Subtitles'), 'subtitles');
  assert.equal(reportType('playback'), 'other');
  assert.equal(reportType(undefined), 'other');
  assert.ok(isGeneralReport({ Title: '' }));
  assert.deepEqual(resolvePayload('  Remplacé par la VF  '), { Response: 'Remplacé par la VF' });
  assert.deepEqual(resolvePayload('   '), {});
});

test('reportTitle: the season or episode a report was filed from (JellyCrowd 1.11), as MediaReport.TitleOf', () => {
  assert.equal(reportTitle({ Title: 'Dark', Season: 2, Episode: 5 }, 'Général'), 'Dark · S2E5');
  assert.equal(reportTitle({ Title: 'Dark', Season: 0 }, 'Général'), 'Dark · S0', 'a whole season (specials: 0)');
  assert.equal(reportTitle({ Title: 'The Matrix' }, 'Général'), 'The Matrix', 'a report from before 1.11, or the whole title');
  assert.equal(reportTitle({ Title: '', Season: 1 }, 'Général'), 'Général');
});

test('reviewTitle, replaceById, removeById', () => {
  const label = (m: string) => (m === 'tv' ? 'Série' : 'Film');
  assert.equal(reviewTitle({ Title: 'Dune', MediaType: 'movie', TmdbId: 438631 }, label), 'Dune (Film)');
  assert.equal(reviewTitle({ Title: '', MediaType: 'tv', TmdbId: 95396 }, label), 'Série #95396');
  const list = [{ Id: 'a', v: 1 }, { Id: 'b', v: 2 }];
  assert.deepEqual(replaceById(list, { Id: 'b', v: 3 }), [{ Id: 'a', v: 1 }, { Id: 'b', v: 3 }]);
  assert.deepEqual(removeById(list, 'a'), [{ Id: 'b', v: 2 }]);
});

// ---- polls

const draft = (over: Partial<PollDraft>): PollDraft => ({ question: 'Quel film ?', options: ['A', 'B'], multiChoice: false, showResults: true, deadline: '', groupIds: [], ...over });
const NOW = new Date(2026, 9, 1, 12, 0);

test('parseDeadline: French or ISO date and time, real dates only', () => {
  assert.equal(parseDeadline(''), null);
  assert.deepEqual(parseDeadline('31/12/2026 20:00'), new Date(2026, 11, 31, 20, 0));
  assert.deepEqual(parseDeadline('2026-12-31 20:00'), new Date(2026, 11, 31, 20, 0));
  assert.deepEqual(parseDeadline('2026-12-31T20:00'), new Date(2026, 11, 31, 20, 0));
  assert.deepEqual(parseDeadline('1/2/2027 9h05'), new Date(2027, 1, 1, 9, 5));
  assert.equal(parseDeadline('31/02/2027 10:00'), 'invalid');
  assert.equal(parseDeadline('31/12/2026'), 'invalid');
  assert.equal(parseDeadline('demain'), 'invalid');
  assert.equal(formatDeadline(new Date(2026, 0, 5, 8, 3)), '2026-01-05T08:03', 'as the picker takes it (datetime-local)');
});

test('pollPayload: checks, then the PollDto body (Models/PollDto.cs)', () => {
  assert.deepEqual(pollPayload(draft({ question: '  ' }), NOW), { ok: false, error: 'questionRequired' });
  assert.deepEqual(pollPayload(draft({ options: ['A', '  '] }), NOW), { ok: false, error: 'minOptions' });
  assert.deepEqual(pollPayload(draft({ options: Array.from({ length: 11 }, (_, i) => `R${i}`) }), NOW), { ok: false, error: 'maxOptions' });
  assert.deepEqual(pollPayload(draft({ deadline: 'bientôt' }), NOW), { ok: false, error: 'deadlineInvalid' });
  assert.deepEqual(pollPayload(draft({ deadline: '01/10/2026 11:00' }), NOW), { ok: false, error: 'deadlinePast' });
  const ok = pollPayload(draft({ question: ' Quel film ? ', options: [' Dune ', '', 'Alien'], multiChoice: true, showResults: false,
    deadline: '02/10/2026 20:30', groupIds: ['g1', 'g1', 'g2'] }), NOW);
  assert.deepEqual(ok, { ok: true, body: {
    Question: 'Quel film ?', Options: ['Dune', 'Alien'], MultiChoice: true, ShowResults: false,
    ClosesAt: new Date(2026, 9, 2, 20, 30).toISOString(), GroupIds: ['g1', 'g2'],
  } });
  const open = pollPayload(draft({}), NOW);
  assert.ok(open.ok && open.body.ClosesAt === null && open.body.GroupIds.length === 0);
});

test('draftFromPoll: a new poll as JellyCrowd starts it, an existing one with its audience kept', () => {
  assert.deepEqual(draftFromPoll(null), { question: '', options: ['', ''], multiChoice: false, showResults: true, deadline: '', groupIds: [] });
  const poll: PollAdminDto = {
    Id: 'p', Question: 'Q', MultiChoice: true, ShowResults: false, CreatedAt: '2026-09-01T00:00:00Z', ClosesAt: new Date(2026, 11, 31, 20, 0).toISOString(),
    Open: true, Closed: false, GroupIds: ['g1'], TotalVotes: 0, NotVoted: [], Editable: true,
    Options: [{ Id: 'o1', Text: 'A', Votes: 0, Percent: 0, Voters: [] }, { Id: 'o2', Text: 'B', Votes: 0, Percent: 0, Voters: [] }],
  };
  assert.deepEqual(draftFromPoll(poll), { question: 'Q', options: ['A', 'B'], multiChoice: true, showResults: false, deadline: '2026-12-31T20:00', groupIds: ['g1'] });
});

test('audienceNames and pollBarPercent', () => {
  const groups = [{ Id: 'g1', Name: 'Famille', MemberCount: 3 }];
  assert.equal(audienceNames([], groups), null);
  assert.deepEqual(audienceNames(['g1', 'gone'], groups), ['Famille', 'gone']);
  assert.equal(pollBarPercent({ Percent: 140 }), 100);
  assert.equal(pollBarPercent({ Percent: -3 }), 0);
  assert.equal(pollBarPercent({ Percent: 33.4 }), 33);
});

// ---- quotas

test('over quota: more on disk than the quota; unlimited never; reserved does not count', () => {
  assert.equal(isOverQuota({ Unlimited: false, QuotaBytes: 100 * GIB, UsedBytes: 101 * GIB }), true);
  assert.equal(isOverQuota({ Unlimited: false, QuotaBytes: 100 * GIB, UsedBytes: 100 * GIB }), false);
  assert.equal(isOverQuota({ Unlimited: true, QuotaBytes: 100 * GIB, UsedBytes: 500 * GIB }), false);
  assert.equal(isOverQuota({ Unlimited: false, QuotaBytes: 0, UsedBytes: 500 * GIB }), false);
});

test('quota figures: unlimited, the bar, the tier, sizes', () => {
  assert.ok(isUnlimited({ Unlimited: true, QuotaBytes: 5 }));
  assert.ok(isUnlimited({ Unlimited: false, QuotaBytes: 0 }));
  assert.deepEqual(quotaSegments(25 * GIB, 10 * GIB, 100 * GIB), { used: 25, reserved: 10 });
  // Reserved is drawn after used, both clamped to the bar.
  assert.deepEqual(quotaSegments(90 * GIB, 40 * GIB, 100 * GIB), { used: 90, reserved: 10 });
  assert.deepEqual(quotaSegments(150 * GIB, 5 * GIB, 100 * GIB), { used: 100, reserved: 0 });
  assert.deepEqual(quotaSegments(5, 5, 0), { used: 0, reserved: 0 });
  setLang('fr');
  assert.equal(formatBytes(12.34 * GIB), '12,3 Gio');
  assert.equal(formatBytes(512), '512 o');
  setLang('en');
  assert.equal(formatBytes(1.5 * 1024 ** 4), '1.5 TiB');
  setLang('fr');
});

// ---- media and the typed confirmation

const item = (over: Partial<LibraryMediaItem>): LibraryMediaItem => ({ JellyfinItemId: 'i1', TmdbId: 1, MediaType: 'movie', Title: 'Amélie', SizeBytes: 1, OwnerCount: 0, ...over });

test('confirmationMatches: every letter and accent, but not case, spaces nor curly quotes', () => {
  assert.ok(confirmationMatches('Le Fabuleux Destin d’Amélie Poulain', "le fabuleux  destin d'amélie poulain "));
  assert.ok(confirmationMatches('Dune', 'DUNE'));
  assert.ok(!confirmationMatches('Le Fabuleux Destin d’Amélie Poulain', 'Le Fabuleux Destin d’Amelie Poulain'));
  assert.ok(!confirmationMatches('Dune', 'Dune 2'));
  assert.ok(!confirmationMatches('Dune', ''));
  assert.ok(!confirmationMatches('', ''));
});

test('media filters, scope labels, assign payload (Models/AdminCreateRequestDto.cs)', () => {
  assert.equal(searchKey('  Amélie  POULAIN '), 'amelie poulain');
  assert.deepEqual(filterMedia([item({}), item({ JellyfinItemId: 'i2', Title: 'Dune' })], 'ame').map((m) => m.Title), ['Amélie']);
  const owned = [{ MediaType: 'tv', TmdbId: 2, Title: 'Severance', Season: 1, Owners: [{ Name: 'Bob' }] }];
  assert.equal(filterOwnerships(owned, 'bob').length, 1);
  assert.equal(filterOwnerships(owned, 'alice').length, 0);
  assert.equal(scopeLabel({ Season: 1, Episode: 4 }), 'S1E4');
  assert.equal(scopeLabel({ Season: 2 }), 'S2');
  assert.equal(scopeLabel({}), '');
  assert.deepEqual(assignOwnerPayload(item({ TmdbId: 194, Title: 'Amélie' }), 'u1'), { UserId: 'u1', TmdbId: 194, MediaType: 'movie', Title: 'Amélie' });
  assert.deepEqual(assignOwnerPayload(item({ MediaType: 'tv', TmdbId: 95396, Title: 'Severance', Season: 1 }), 'u2'),
    { UserId: 'u2', TmdbId: 95396, MediaType: 'tv', Title: 'Severance', Season: 1 });
  assert.deepEqual(withoutMedia([item({}), item({ JellyfinItemId: 'i2' })], 'i1').map((m) => m.JellyfinItemId), ['i2']);
});

// ---- "Appartenance" (JellyCrowd 1.9; ViewLok's server answers the same routes)

const owned = (fields: Partial<OwnedMediaDto>): OwnedMediaDto => ({ JellyfinItemId: 'i', MediaType: 'movie', TmdbId: 1, Title: 'Amélie', SizeBytes: 0, Owners: [], ...fields });

test('médias: a show on one line with its seasons; keys, counts and the filter by title or owner, accents ignored, and the mode', () => {
  setLang('fr');
  const list = [
    owned({ TmdbId: 1, Owners: [{ UserId: 'b', Name: 'Bob' }] }),
    owned({ JellyfinItemId: 's1', MediaType: 'tv', TmdbId: 2, Title: 'Berlin', Season: 1, SeriesItemId: 'b0', SizeBytes: 10 }),
    owned({ JellyfinItemId: 's2', MediaType: 'tv', TmdbId: 2, Title: 'Berlin', Season: 2, SeriesItemId: 'b0', SizeBytes: 5, Owners: [{ UserId: 'z', Name: 'Zoé' }] }),
    owned({ JellyfinItemId: 'w0', MediaType: 'tv', TmdbId: 3, Title: 'Whole', SizeBytes: 7 }),
  ];
  assert.equal(ownershipKey(list[1]!), 'tv:2:1');
  assert.equal(ownershipKey(owned({ MediaType: 'tv', TmdbId: 2 })), 'tv:2:');
  const rows = groupMedia(list);
  assert.deepEqual(rows.map((r) => r.key), ['movie:1:', 'tv:2:*', 'tv:3:*'], 'one line per movie and per show');
  const berlin = rows[1] as Extract<typeof rows[number], { kind: 'show' }>;
  assert.deepEqual([berlin.seasons.map((x) => x.Season), berlin.sizeBytes, berlin.seriesItemId, berlin.owners.map((o) => o.Name)], [[1, 2], 15, 'b0', ['Zoé']]);
  const whole = rows[2] as Extract<typeof rows[number], { kind: 'show' }>;
  assert.deepEqual([whole.seasons.length, whole.whole?.JellyfinItemId, whole.seriesItemId], [0, 'w0', 'w0'], 'a show listed whole: its item is the show');
  assert.deepEqual(rowCounts(rows), { all: 3, owned: 2, orphans: 2 }, 'Berlin is owned and has a season with no owner');
  assert.deepEqual(filterRows(rows, 'amelie', 'all').map((r) => r.key), ['movie:1:']);
  assert.deepEqual(filterRows(rows, ' ZOE ', 'all').map((r) => r.key), ['tv:2:*'], 'an owner of a season finds the show');
  assert.deepEqual(filterRows(rows, '', 'orphans').map((r) => r.key), ['tv:2:*', 'tv:3:*']);
  assert.deepEqual(filterRows(rows, '', 'owned').map((r) => r.key), ['movie:1:', 'tv:2:*']);
});

test('médias: what is picked - a movie, a whole show (its show item, Season null), a season; a season goes with its picked show', () => {
  const list = [
    owned({ JellyfinItemId: 'm', TmdbId: 1, SizeBytes: 3, Owners: [{ UserId: 'b', Name: 'Bob' }] }),
    owned({ JellyfinItemId: 's1', MediaType: 'tv', TmdbId: 2, Title: 'Berlin', Season: 1, SeriesItemId: 'b0', SizeBytes: 10 }),
    owned({ JellyfinItemId: 's2', MediaType: 'tv', TmdbId: 2, Title: 'Berlin', Season: 2, SeriesItemId: 'b0', SizeBytes: 5 }),
  ];
  const rows = groupMedia(list);
  const show = pickShow(rows[1] as Extract<typeof rows[number], { kind: 'show' }>);
  assert.deepEqual([show.itemId, show.sizeBytes, show.media.Season], ['b0', 15, undefined]);
  assert.deepEqual(changeBody([show.media], ['u']).Media, [{ MediaType: 'tv', TmdbId: 2, Title: 'Berlin', PosterPath: null, Season: null }], 'given or taken whole');
  const movie = pickMovie(list[0]!);
  assert.deepEqual([movie.itemId, movie.owners], ['m', 1]);
  const season = pickSeason(list[2]!);
  assert.deepEqual(effectivePicks([movie, season, show]).map((p) => p.key), ['movie:1:', 'tv:2:*'], 'the season goes with its show');
  assert.deepEqual(effectivePicks([season]).map((p) => p.itemId), ['s2']);
});

test('ownership: how an owner holds a season; what the dialogs and the result say', () => {
  setLang('fr');
  assert.equal(holdingLabel({ UserId: 'a', Name: 'A', WholeShow: true }), 'série entière');
  assert.equal(holdingLabel({ UserId: 'a', Name: 'A', Episodes: [1, 3] }), 'ép. 1, 3');
  assert.equal(holdingLabel({ UserId: 'a', Name: 'A' }), '');
  assert.equal(subjectLabel([{ Title: 'Dune' }]), '« Dune »');
  assert.equal(subjectLabel([{ Title: 'Berlin', Season: 2 }]), `« Berlin » (${t('admin.media.season', { n: 2 })})`);
  assert.equal(subjectLabel([{ Title: 'a' }, { Title: 'b' }]), '2 médias');
  assert.equal(usersLabel(['a', 'b', 'c']), 'a, b, c');
  assert.equal(usersLabel(['a', 'b', 'c', 'd']), '4 membres');
  assert.equal(resultMessage({ Given: 3, AlreadyOwned: 1, Removed: 0, NotOwned: 0, Failed: 0 }), '3 donnés · 1 déjà possédé');
  assert.equal(resultMessage({ Given: 0, AlreadyOwned: 0, Removed: 1, NotOwned: 2, Failed: 0 }), '1 retiré · 2 non possédés');
  assert.equal(resultMessage({ Given: 0, AlreadyOwned: 0, Removed: 0, NotOwned: 0, Failed: 0 }), 'Rien n’a changé.');
  setLang('en');
  assert.equal(resultMessage({ Given: 0, AlreadyOwned: 0, Removed: 0, NotOwned: 0, Failed: 2 }), '2 not in the library');
  setLang('fr');
});

test('ownership: the body sent; the files kept or cleaned, from either server\'s settings', () => {
  setLang('fr');
  assert.deepEqual(changeBody([owned({ MediaType: 'tv', TmdbId: 2, Title: 'Berlin', Season: 2, PosterPath: '/b.jpg' }), owned({ TmdbId: 1 })], ['u1']), {
    UserIds: ['u1'],
    Media: [{ MediaType: 'tv', TmdbId: 2, Title: 'Berlin', PosterPath: '/b.jpg', Season: 2 }, { MediaType: 'movie', TmdbId: 1, Title: 'Amélie', PosterPath: null, Season: null }],
  });
  assert.equal(filesNote(null), 'Les fichiers restent.');
  assert.equal(filesNote({ UnownedCleanupLibraryIds: [], DeletionRetentionHours: 1 }), 'Les fichiers restent.');
  assert.match(filesNote({ UnownedCleanupLibraryIds: ['films'], DeletionRetentionHours: 1 }), /au bout de 1 heure\.$/);
  assert.match(filesNote({ DeleteOrphanMedia: true, OrphanCleanupLibraryIds: ['s'], DeletionRetentionHours: 24 }), /au bout de 24 heures\.$/);
  assert.equal(filesNote({ DeleteOrphanMedia: false, OrphanCleanupLibraryIds: ['s'] }), 'Les fichiers restent.');
  assert.match(filesNote({ UnownedCleanupLibraryIds: ['films'], DeletionRetentionHours: 0 }), /au passage suivant/);
});

// ---- stats, announcement, access, routes, users

test('stats: periods, hours, chart', () => {
  assert.equal(parsePeriod('7'), 7);
  assert.equal(parsePeriod('0'), 0);
  assert.equal(parsePeriod(undefined), 30);
  assert.equal(parsePeriod(''), 30);
  assert.equal(parsePeriod('12'), 30);
  assert.equal(watchHours(89), 1);
  assert.equal(watchHours(undefined), 0);
  assert.deepEqual(chartBars([{ Date: 'd1', Plays: 4, Minutes: 60 }, { Date: 'd2', Plays: 0, Minutes: 0 }, { Date: 'd3', Plays: 1, Minutes: 5 }]).map((b) => b.height),
    [100, 0, 25]);
  assert.equal(chartBars([{ Date: 'd', Plays: 1, Minutes: 0 }, { Date: 'e', Plays: 100, Minutes: 0 }])[0]!.height, 2);
});

test('announcement: level and payload (Models/AnnouncementDto.cs), the audience always sent', () => {
  assert.equal(normalizeLevel('RED'), 'red');
  assert.equal(normalizeLevel('blue'), 'green');
  assert.deepEqual(announcementPayload('  Maintenance ce soir  ', 'yellow', ['g1', 'g1']), { Text: 'Maintenance ce soir', Level: 'yellow', GroupIds: ['g1'] });
  assert.deepEqual(announcementPayload('', 'green', []), { Text: '', Level: 'green', GroupIds: [] });
});

test('access: the entry for an admin unless JellyCrowd says no; the area only when both agree', () => {
  assert.equal(showAdminEntry(false, { IsAdmin: true }), false);
  assert.equal(showAdminEntry(true, null), true);
  assert.equal(showAdminEntry(true, { IsAdmin: true }), true);
  assert.equal(showAdminEntry(true, { IsAdmin: false }), false);
  assert.equal(adminAccess(true, { IsAdmin: true }), 'granted');
  assert.equal(adminAccess(true, { IsAdmin: false }), 'refused');
  assert.equal(adminAccess(false, { IsAdmin: true }), 'refused');
});

test('errors: 403 refusal, 404 / 503 the server missing or not ready, network', () => {
  setLang('fr');
  assert.equal(adminFailure(new JellyfinError(403, '/x')), 'forbidden');
  assert.equal(adminFailure(new JellyfinError(404, '/x')), 'missing');
  assert.equal(adminFailure(new JellyfinError(503, '/x')), 'unavailable');
  assert.equal(adminFailure(new JellyfinError(409, '/x')), 'conflict');
  assert.equal(adminFailure(new JellyfinError(500, '/x')), 'server');
  assert.equal(adminFailure(new NetworkError('/x')), 'network');
  assert.match(adminErrorMessage(new JellyfinError(404, '/x')), new RegExp(`serveur de ${brand.name} ne répond pas`));
  assert.match(adminErrorMessage(new JellyfinError(404, '/x'), true), /n’existe plus/);
  assert.match(adminErrorMessage(new JellyfinError(500, '/x')), /\(500\)/);
});

test('routes and names', () => {
  assert.equal(adminSectionOf('/admin/stats/abc'), 'stats');
  assert.equal(adminSectionOf('/admin/requests'), 'requests');
  assert.equal(adminSectionOf('/admin'), null);
  assert.equal(adminSectionOf('/search'), null);
  assert.equal(adminStatsUserHref('a b', 7), '/admin/stats/a%20b?days=7');
  const users = [{ Id: 'BBBB-1', Name: 'Zoé' }, { Id: 'aaaa', Name: 'Ali' }];
  assert.deepEqual(membersOf(users).map((m) => m.name), ['Ali', 'Zoé']);
  const nameOf = nameLookup(users, '?');
  assert.equal(nameOf('bbbb1'), 'Zoé');
  assert.equal(nameOf('cccc'), '?');
  assert.equal(nameOf(undefined), '?');
});

test('i18n: plurals of the admin texts', () => {
  setLang('fr');
  assert.equal(t('admin.requests.count', { count: 1 }), '1 demande');
  assert.equal(t('admin.requests.count', { count: 3 }), '3 demandes');
  assert.equal(t('admin.common.owners', { count: 0 }), '0 propriétaire');
  setLang('en');
  assert.equal(t('admin.common.owners', { count: 0 }), '0 owners');
  setLang('fr');
});

// ---- the typed API: methods, paths, query strings and bodies

function recorder() {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const client = createJellyfinClient({
    baseUrl: 'https://tv.example',
    authorization: () => 'MediaBrowser Token="t"',
    fetchFn: async (input, init) => {
      calls.push({ method: init?.method ?? 'GET', url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(init?.method === 'POST' ? '' : '[]', { status: 200 });
    },
  });
  return { calls, client };
}

test('adminApi: Ownership, then Ownership/Give and Ownership/Remove with the change (JellyCrowd 1.9 or ViewLok)', async () => {
  const { calls, client } = recorder();
  await adminApi.ownership(client);
  await adminApi.giveOwnership(client, { UserIds: ['u1'], Media: [{ MediaType: 'movie', TmdbId: 1, Title: 'Dune', PosterPath: null, Season: null }] });
  await adminApi.removeOwnership(client, { UserIds: ['u1'], Media: [] });
  assert.deepEqual(calls.map((x) => `${x.method} ${new URL(x.url).pathname}`), ['GET /JellyCrowd/Ownership', 'POST /JellyCrowd/Ownership/Give', 'POST /JellyCrowd/Ownership/Remove']);
  assert.deepEqual(calls[1]!.body, { UserIds: ['u1'], Media: [{ MediaType: 'movie', TmdbId: 1, Title: 'Dune', PosterPath: null, Season: null }] });
});

test('adminApi: the JellyCrowd routes it calls', async () => {
  const { calls, client } = recorder();
  await adminApi.requests(client);
  await adminApi.approve(client, 'r1');
  await adminApi.deny(client, 'r1');
  await adminApi.retry(client, 'r1');
  await adminApi.retryAll(client);
  await adminApi.assignOwner(client, { UserId: 'u', TmdbId: 1, MediaType: 'movie', Title: 'Dune' });
  await adminApi.moderateComment(client, 'c1', 'Hide');
  await adminApi.resolveReport(client, 'p1', { Response: 'ok' });
  await adminApi.setPollClosed(client, 'q1', true);
  await adminApi.setPollClosed(client, 'q1', false);
  await adminApi.statsOverview(client, 0);
  await adminApi.libraryMedia(client, false);
  await adminApi.deleteLibraryMedia(client, 'i1');
  await adminApi.setAnnouncement(client, { Text: 'x', Level: 'red', GroupIds: [] });
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url.replace('https://tv.example', '')}`), [
    'GET /JellyCrowd/Requests',
    'POST /JellyCrowd/Requests/r1/Approve',
    'POST /JellyCrowd/Requests/r1/Deny',
    'POST /JellyCrowd/Requests/r1/Retry',
    'POST /JellyCrowd/Requests/RetryAll',
    'POST /JellyCrowd/Requests/AssignOwner',
    'POST /JellyCrowd/Comments/c1/Hide',
    'POST /JellyCrowd/Reports/p1/Resolve',
    'POST /JellyCrowd/Polls/q1/Close',
    'POST /JellyCrowd/Polls/q1/Reopen',
    'GET /JellyCrowd/Stats/Overview?windowDays=0',
    'GET /JellyCrowd/Maintenance/Media?orphansOnly=false',
    'POST /JellyCrowd/Maintenance/Media/i1/Delete',
    'POST /JellyCrowd/Settings/Announcement',
  ]);
  assert.equal(calls[1]!.body, undefined, 'approve takes no body');
  assert.equal(calls[2]!.body, undefined, 'deny takes no reason');
  assert.deepEqual(calls[7]!.body, { Response: 'ok' });
  assert.deepEqual(calls[13]!.body, { Text: 'x', Level: 'red', GroupIds: [] });
});

test('adminApi: editing, deleting the media of, and removing a request (RequestsController.cs)', async () => {
  const { calls, client } = recorder();
  await adminApi.editRequest(client, 'r 1', { Status: 1, Season: 2, Episode: null, DesiredAt: '2026-10-15' });
  await adminApi.deleteRequestMedia(client, 'r1');
  await adminApi.deleteRequest(client, 'r1');
  await adminApi.giveTorrent(client, 'r1', 'https://www.tracker.example/torrent/379783');
  assert.deepEqual(calls.map((c) => [c.method, c.url.replace('https://tv.example', ''), c.body]), [
    ['POST', '/JellyCrowd/Requests/r%201/Edit', { Status: 1, Season: 2, Episode: null, DesiredAt: '2026-10-15' }],
    ['POST', '/JellyCrowd/Requests/r1/DeleteMedia', undefined],
    ['POST', '/JellyCrowd/Requests/r1/Delete', undefined],
    ['POST', '/JellyCrowd/Requests/r1/Torrent', { Source: 'https://www.tracker.example/torrent/379783' }],
  ]);
});

test('Demandes in rows (20/10/2026): the tabs\' counts, what waits first by default, one row per title and state, the search', async () => {
  const { defaultStatusFilter, requestRows, statusCounts } = await import('@/lib/jellycrowd/admin/requests');
  const req = (o: Partial<RequestRecord> & Pick<RequestRecord, 'Id' | 'UserId' | 'TmdbId'>): RequestRecord =>
    ({ MediaType: 'movie', Title: `T${o.TmdbId}`, Status: 'Pending', HeldForQuota: false, PresentEpisodes: 0, RequestedAt: '2026-10-01T00:00:00Z', ...o });
  const requests = [
    req({ Id: '1', UserId: 'bob', TmdbId: 10, Title: 'Dune' }),
    req({ Id: '2', UserId: 'emma', TmdbId: 10, Title: 'Dune' }),
    req({ Id: '3', UserId: 'chloe', TmdbId: 10, Title: 'Dune', Status: 'Approved' }),
    req({ Id: '4', UserId: 'emma', TmdbId: 20, Title: 'Severance', MediaType: 'tv', Season: 2 }),
    req({ Id: '5', UserId: 'bob', TmdbId: 20, Title: 'Severance', MediaType: 'tv', Season: 1 }),
    req({ Id: '6', UserId: 'bob', TmdbId: 30, Title: 'Amélie', Status: 'Available' }),
  ];
  assert.deepEqual(statusCounts(requests), { all: 6, pending: 4, approved: 1, available: 1, denied: 0 });
  assert.equal(defaultStatusFilter(requests), 'pending');
  assert.equal(defaultStatusFilter(requests.filter((r) => r.Status !== 'Pending')), 'all', 'nothing waits: everything');
  const names: Record<string, string> = { bob: 'Bob', emma: 'Emma', chloe: 'Chloé' };
  const nameOf = (id: string) => names[id] ?? '?';
  const pending = requestRows(requests, { status: 'pending', member: null }, '', nameOf);
  assert.deepEqual(pending.map((r) => [r.first.Title, r.first.Season ?? null, r.requests.map((x) => x.UserId)]),
    [['Dune', null, ['bob', 'emma']], ['Severance', 2, ['emma']], ['Severance', 1, ['bob']]], 'two members, one row; two seasons, two rows');
  const all = requestRows(requests, { status: 'all', member: null }, '', nameOf);
  assert.equal(all.filter((r) => r.first.Title === 'Dune').length, 2, 'another state, another row');
  assert.deepEqual(requestRows(requests, { status: 'all', member: null }, 'amelie', nameOf).map((r) => r.first.Title), ['Amélie'], 'accents aside');
  assert.deepEqual(requestRows(requests, { status: 'all', member: null }, 'chlo', nameOf).map((r) => r.first.Id), ['3'], 'a member\'s name');
});

test('Médias in lines (20/10/2026): the biggest first, by title, by the last watched (never last); a show’s last play is its seasons’ latest; the weight', () => {
  const media = (Title: string, size: number, LastPlayedAt: string | null, extra: Partial<OwnedMediaDto> = {}): OwnedMediaDto => ({
    JellyfinItemId: Title, MediaType: 'movie', TmdbId: Title.length, Title, SizeBytes: size * GIB, Owners: [], LastPlayedAt, ...extra,
  });
  const rows = groupMedia([
    media('Zodiac', 5, null),
    media('Arcane', 3, '2026-10-01T10:00:00Z', { MediaType: 'tv', TmdbId: 90, Season: 1 }),
    media('Arcane', 9, '2026-10-12T10:00:00Z', { MediaType: 'tv', TmdbId: 90, Season: 2, JellyfinItemId: 'a2' }),
    media('Brazil', 5, '2026-09-01T10:00:00Z'),
    media('Élysée', 1, null),
  ]);
  assert.equal(rowPlayed(rows.find((r) => rowTitle(r) === 'Arcane')!), '2026-10-12T10:00:00Z');
  assert.deepEqual(sortRows(rows, 'size').map(rowTitle), ['Arcane', 'Brazil', 'Zodiac', 'Élysée']);
  assert.deepEqual(sortRows(rows, 'title').map(rowTitle), ['Arcane', 'Brazil', 'Élysée', 'Zodiac']);
  assert.deepEqual(sortRows(rows, 'played').map(rowTitle), ['Arcane', 'Brazil', 'Zodiac', 'Élysée']);
  assert.equal(picksSize(effectivePicks(rows.map((r) => (r.kind === 'movie' ? pickMovie(r.item) : pickShow(r))))), 23 * GIB);
  assert.ok(isMediaSort('played'));
  assert.ok(!isMediaSort('size ') && !isMediaSort(undefined));
});

test('Médias by library (20/10/2026): a show in its seasons\' library, the libraries by name with their counts, unknown left out', () => {
  const media = (Title: string, extra: Partial<OwnedMediaDto>): OwnedMediaDto => ({ JellyfinItemId: Title, MediaType: 'movie', TmdbId: Title.length, Title, SizeBytes: 0, Owners: [], ...extra });
  const rows = groupMedia([
    media('Dune', { LibraryId: 'f', LibraryName: 'Films' }),
    media('Arcane', { MediaType: 'tv', TmdbId: 90, Season: 1, LibraryId: 's', LibraryName: 'Séries' }),
    media('Arcane', { MediaType: 'tv', TmdbId: 90, Season: 2, JellyfinItemId: 'a2', LibraryId: 's', LibraryName: 'Séries' }),
    media('Alien', { LibraryId: 'f', LibraryName: 'Films' }),
    media('Old', {}),
  ]);
  assert.deepEqual(rowLibrary(rows.find((r) => rowTitle(r) === 'Arcane')!), { id: 's', name: 'Séries' });
  assert.deepEqual(mediaLibraries(rows), [{ id: 'f', name: 'Films', count: 2 }, { id: 's', name: 'Séries', count: 1 }]);
  assert.deepEqual(inLibrary(rows, 'f').map(rowTitle), ['Dune', 'Alien']);
  assert.equal(inLibrary(rows, null).length, 4);
});

test('Téléchargements (29/10/2026): each torrent\'s state in a word, under way first, its title and menu; the API calls', async () => {
  const base: TorrentDto = {
    Hash: 'a'.repeat(40), Name: 'The.Mentalist.S05.MULTi', Category: 'sonarr', Phase: 'local', Stopped: false, Stalled: false, Copy: true, RemoteProgress: 1, RemoteSpeed: 0,
    Seeds: 0, LocalProgress: 0.6, LocalSpeed: 5e6, EtaSeconds: 600, SizeBytes: 1e9, Files: 22, FilesTotal: 88, AddedAt: '2026-10-29T10:00:00.000Z',
    Error: null, RetryAt: null, Arr: 'sonarr', Title: 'The Mentalist', Episodes: 'S05E01-E22', Request: null,
  };
  const of = (over: Partial<TorrentDto>): TorrentDto => ({ ...base, ...over });
  assert.deepEqual(torrentState(base), { key: 'local', tone: 'accent' });
  assert.equal(torrentState(of({ Phase: 'remote', Stalled: true })).key, 'stalled');
  assert.equal(torrentState(of({ Phase: 'remote', Stopped: true })).key, 'stopped');
  assert.equal(torrentState(of({ Phase: 'error', Stopped: true })).key, 'error');
  assert.equal(torrentState(of({ Phase: 'queued' })).tone, 'gold');
  const list = [of({ Hash: 'd', Phase: 'done' }), of({ Hash: 'e', Phase: 'error' }), of({ Hash: 'r', Phase: 'remote' }), of({ Hash: 'l2', AddedAt: '2026-10-29T11:00:00.000Z' }), of({ Hash: 'l1' })];
  assert.deepEqual([...list].sort(torrentOrder).map((x) => x.Hash), ['l2', 'l1', 'r', 'e', 'd']);
  assert.equal(torrentTitle(base), 'The Mentalist · S05E01-E22');
  assert.equal(torrentTitle(of({ Title: null, Episodes: null })), 'The.Mentalist.S05.MULTi');
  assert.equal(torrentTitle(of({ Title: null, Episodes: null, Request: { Id: 'q', Title: 'Le Mentaliste', Season: 5, Episode: null, UserName: 'A' } })), 'Le Mentaliste');
  assert.deepEqual(torrentActions(base), ['stop', 'delete']);
  assert.deepEqual(torrentActions(of({ Stopped: true })), ['start', 'delete']);
  assert.deepEqual(torrentActions(of({ Phase: 'error' })), ['retry', 'delete']);
  assert.deepEqual(torrentActions(of({ Phase: 'done' })), ['delete']);
  const { calls, client } = recorder();
  await adminApi.torrents(client);
  await adminApi.torrentAction(client, 'a'.repeat(40), 'Stop');
  await adminApi.torrentAction(client, 'a'.repeat(40), 'Delete');
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url.replace('https://tv.example', '')}`), [
    'GET /JellyCrowd/Torrents', `POST /JellyCrowd/Torrents/${'a'.repeat(40)}/Stop`, `POST /JellyCrowd/Torrents/${'a'.repeat(40)}/Delete`,
  ]);
});
