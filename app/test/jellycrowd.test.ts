import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import { NetworkError } from '@/lib/jellyfin/client';
import { createJellyCrowdClient, errorDetail, JellyCrowdError } from '@/lib/jellycrowd/client';
import { discoverQuery, jellycrowdApi, searchQuery, trendingQuery } from '@/lib/jellycrowd/api';
import { contentLocale } from '@/lib/jellycrowd/locale';
import { enabledMediaTypes, failureKind, requestScope, resolveAccess } from '@/lib/jellycrowd/access';
import { cardKey, cardState, indexByTitle, movieRequest, normalizeStatus, requestedParts, statusLabel, titleStatus } from '@/lib/jellycrowd/status';
import { isRequestable, seasonLines, seasonTally } from '@/lib/jellycrowd/seasons';
import {
  airsAfter, buildRequestRows, episodePayload, isBlocked, nextEpisodeDate, requestPlace, scheduledFor, seasonPayload, seasonRequestPlan, sortRank, splitRequestRows, titlePayload,
} from '@/lib/jellycrowd/requests';
import { formatBytes, formatBytesDecimal, quotaFull, quotaPercent, quotaView } from '@/lib/jellycrowd/quota';
import {
  batchFeedback, catalogErrorMessage, requestErrorMessage, requestOutcome, requestRefusal, singleFeedback, type RequestRefusal, type SendResult,
} from '@/lib/jellycrowd/errors';
import { downloadLabel, rowTitle } from '@/lib/jellycrowd/labels';
import { backdropUrl, posterUrl } from '@/lib/jellycrowd/images';
import { formatDate, parseDate } from '@/lib/jellycrowd/format';
import { discoverHref, titleHref } from '@/lib/jellycrowd/routes';
import { catalogSearchHref } from '@/lib/search/address';
import type { CatalogItem, DownloadStatusDto, Episode, QuotaInfo, RequestRecord } from '@/lib/jellycrowd/types';

setLang('fr');

const NOW = Date.UTC(2026, 9, 1, 12);
const DAY = 86_400_000;
const GiB = 1024 ** 3;
const iso = (ms: number) => new Date(ms).toISOString();
const FR = { language: 'fr-FR', region: 'FR' };

const item = (o: Partial<CatalogItem> = {}): CatalogItem => ({
  TmdbId: 126308, MediaType: 'tv', Title: 'Shōgun', PosterPath: '/p.jpg', ReleaseDate: '2024-02-27', VoteAverage: 8.6, Available: false,
  Genres: [], Cast: [], Directors: [], Writers: [], Requested: false, ...o,
});

let n = 0;
const req = (o: Partial<RequestRecord> = {}): RequestRecord => ({
  Id: `r${++n}`, UserId: 'u', TmdbId: 1, MediaType: 'movie', Title: 'Film', Status: 'Pending', PresentEpisodes: 0, HeldForQuota: false,
  RequestedAt: iso(NOW - DAY), ...o,
});

const quota = (o: Partial<QuotaInfo> = {}): QuotaInfo => ({
  UsedBytes: 100 * GiB, ReservedBytes: 0, QuotaBytes: 500 * GiB, Unlimited: false, ...o,
});

const fail = (status: number, detail: string | null = null) => new JellyCrowdError(status, '/JellyCrowd/Requests', detail);

// ---- client and endpoints

function fakeFetch(respond: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return respond(String(input), init ?? {});
  }) as typeof fetch;
  return { fn, calls };
}

test('client: paths under /JellyCrowd, the MediaBrowser header, JSON both ways', async () => {
  const f = fakeFetch(() => new Response(JSON.stringify({ Id: 'x', Status: 'Pending' }), { status: 200 }));
  const c = createJellyCrowdClient({ baseUrl: 'https://jellyfin.example/', authorization: () => 'MediaBrowser Token="t"', fetchFn: f.fn });
  await jellycrowdApi.trending(c, FR);
  await jellycrowdApi.create(c, titlePayload(item({ MediaType: 'movie', TmdbId: 603, Title: 'Matrix' })));
  assert.equal(f.calls[0]!.url, 'https://jellyfin.example/JellyCrowd/Catalog/Trending?language=fr-FR&region=FR');
  assert.equal((f.calls[0]!.init.headers as Record<string, string>).authorization, 'MediaBrowser Token="t"');
  assert.equal(f.calls[1]!.url, 'https://jellyfin.example/JellyCrowd/Requests');
  assert.equal(f.calls[1]!.init.method, 'POST');
  assert.equal((f.calls[1]!.init.headers as Record<string, string>)['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(String(f.calls[1]!.init.body)), {
    TmdbId: 603, MediaType: 'movie', Title: 'Matrix', PosterPath: '/p.jpg', ReleaseDate: '2024-02-27', DesiredAt: null, Season: null, Episode: null,
  });
});

test('client: a refusal keeps the server\'s message; 401 ends the session; no answer is a network error', async () => {
  let unauthorized = 0;
  const answers: Record<string, Response> = {
    '/JellyCrowd/Requests': new Response(JSON.stringify('Requests are disabled for your account.'), { status: 403 }),
    '/JellyCrowd/Quota/Me': new Response(null, { status: 401 }),
    '/JellyCrowd/Catalog/Popular': new Response(JSON.stringify({ title: 'Service Unavailable', status: 503, detail: 'The TMDB service is currently unreachable.' }), { status: 503 }),
  };
  const c = createJellyCrowdClient({
    baseUrl: 'https://tv', authorization: () => 'h', onUnauthorized: () => { unauthorized++; },
    fetchFn: (async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path === '/JellyCrowd/Requests/Mine') throw new TypeError('Failed to fetch');
      return answers[path]!;
    }) as typeof fetch,
  });
  await assert.rejects(jellycrowdApi.create(c, seasonPayload(item(), 1)), (e) => e instanceof JellyCrowdError && e.status === 403 && e.detail === 'Requests are disabled for your account.');
  await assert.rejects(jellycrowdApi.quota(c), (e) => e instanceof JellyCrowdError && e.status === 401);
  assert.equal(unauthorized, 1);
  await assert.rejects(jellycrowdApi.popular(c, FR), (e) => e instanceof JellyCrowdError && e.detail === 'The TMDB service is currently unreachable.');
  await assert.rejects(jellycrowdApi.mine(c), (e) => e instanceof NetworkError);
});

test('errorDetail: JSON string, ProblemDetails, plain text, nothing', () => {
  assert.equal(errorDetail('"A title is required."'), 'A title is required.');
  assert.equal(errorDetail('{"title":"Not Found","status":404}'), 'Not Found');
  assert.equal(errorDetail('{"detail":"x","title":"y"}'), 'x');
  assert.equal(errorDetail('Too many'), 'Too many');
  assert.equal(errorDetail(''), null);
  assert.equal(errorDetail('{}'), null);
});

test('queries: language and region, a genre only when one is chosen, 1-based pages', () => {
  assert.deepEqual(trendingQuery(FR), { language: 'fr-FR', region: 'FR' });
  assert.deepEqual(discoverQuery({ mediaType: 'tv', genreId: 18, page: 2, locale: FR }), { mediaType: 'tv', genres: '18', sortBy: 'popularity', page: 2, language: 'fr-FR', region: 'FR' });
  assert.equal(discoverQuery({ mediaType: 'movie', genreId: 0, page: 1, locale: FR }).genres, undefined);
  assert.deepEqual(searchQuery('monte', 1, FR), { query: 'monte', language: 'fr-FR', page: 1 });
});

test('contentLocale: the interface language, the browser\'s region when it names one', () => {
  assert.deepEqual(contentLocale('fr', ['fr-BE', 'en-US']), { language: 'fr-FR', region: 'BE' });
  assert.deepEqual(contentLocale('fr', ['fr']), { language: 'fr-FR', region: 'FR' });
  assert.deepEqual(contentLocale('fr', ['en-US']), { language: 'fr-FR', region: 'FR' });
  assert.deepEqual(contentLocale('en', ['en-GB']), { language: 'en-US', region: 'GB' });
  assert.deepEqual(contentLocale('de', []), { language: 'en-US', region: 'US' });
});

// ---- access

test('requestScope: on unless explicitly off; all off reads as all on (like the server)', () => {
  assert.deepEqual(requestScope({}), { movies: true, series: true, allowSeries: true, allowSeason: true, allowEpisode: true });
  assert.deepEqual(requestScope({ MoviesEnabled: false, AllowSeriesRequests: false }), { movies: false, series: true, allowSeries: false, allowSeason: true, allowEpisode: true });
  assert.deepEqual(requestScope({ MoviesEnabled: false, SeriesEnabled: false }).movies, true);
  const tv = requestScope({ AllowSeriesRequests: false, AllowSeasonRequests: false, AllowEpisodeRequests: false });
  assert.deepEqual([tv.allowSeries, tv.allowSeason, tv.allowEpisode], [true, true, true]);
  assert.deepEqual(enabledMediaTypes(requestScope({ MoviesEnabled: false })), ['tv']);
});

test('resolveAccess: visible, hidden, unavailable', () => {
  const ok = <T,>(value: T) => ({ ok: true as const, value });
  const ko = (error: unknown) => ({ ok: false as const, error });
  const settings = { Hidden: false, MoviesEnabled: true } as never;
  assert.deepEqual(resolveAccess(ok(settings), ok({ Visible: true, IsChild: true, IsAdmin: false } as never)),
    { kind: 'visible', scope: { ...requestScope({}), noRequests: true }, isChild: true, isAdmin: false, fields: { Visible: true, IsChild: true, IsAdmin: false } },
    'a child requests nothing (JellyCrowd 1.6)');
  assert.equal(resolveAccess(ok(settings), ok({ Visible: true, IsChild: false } as never)).kind === 'visible'
    && (resolveAccess(ok(settings), ok({ Visible: true } as never)) as { scope: { noRequests?: boolean } }).scope.noRequests, undefined);
  // The server's decision for this member wins: an override shows it in config mode.
  assert.equal(resolveAccess(ok({ Hidden: true } as never), ok({ Visible: true } as never)).kind, 'visible');
  assert.equal(resolveAccess(ok(settings), ok({ Visible: false } as never)).kind, 'hidden');
  // The answer as it came, for the bricks' own fields (bricks/types.ts: the bricks' own).
  assert.equal((resolveAccess(ok(settings), ok({ Visible: true, BrickField: false } as never)) as { fields?: Record<string, unknown> }).fields?.BrickField, false);
  // Without the member's answer: config mode hides (fails closed), else out of order.
  assert.equal(resolveAccess(ok({ Hidden: true } as never), ko(new NetworkError('/x'))).kind, 'hidden');
  assert.equal(resolveAccess(ok(settings), ko(new NetworkError('/x'))).kind, 'unavailable');
  assert.equal(resolveAccess(ok(settings), ko(fail(403))).kind, 'hidden');
  assert.equal(resolveAccess(ko(fail(404)), ok({ Visible: true } as never)).kind, 'unavailable');
  assert.equal(resolveAccess(ko(new NetworkError('/x')), ko(new NetworkError('/x'))).kind, 'unavailable');
});

test('failureKind and catalogErrorMessage: TMDB, network, absent, refused', () => {
  assert.equal(failureKind(fail(503)), 'tmdb');
  assert.equal(failureKind(new NetworkError('/x')), 'network');
  assert.equal(failureKind(fail(404)), 'notFound');
  assert.equal(failureKind(fail(500)), 'unavailable');
  assert.equal(failureKind(fail(403)), 'hidden');
  assert.match(catalogErrorMessage(fail(503)), /TMDB/);
  assert.match(catalogErrorMessage(new NetworkError('/x')), /Le serveur ne répond pas/);
  assert.match(catalogErrorMessage(fail(404)), /ne répond pas pour le moment/);
  assert.match(catalogErrorMessage(fail(418)), /\(418\)/);
});

// ---- statuses and cards

test('normalizeStatus: names, the enum\'s numbers, anything else is pending', () => {
  assert.equal(normalizeStatus('Approved'), 'Approved');
  assert.equal(normalizeStatus('available'), 'Available');
  assert.equal(normalizeStatus(2), 'Denied');
  assert.equal(normalizeStatus('3'), 'Available');
  assert.equal(normalizeStatus('Weird'), 'Pending');
  assert.equal(statusLabel({ Status: 'Pending', HeldForQuota: true }), 'held');
  assert.equal(statusLabel({ Status: 'Pending', HeldForQuota: false }), 'pending');
  assert.equal(statusLabel({ Status: 'Approved', HeldForQuota: true }), 'approved');
});

test('titleStatus: the most advanced live request of a title', () => {
  assert.equal(titleStatus([]), null);
  assert.equal(titleStatus([req({ Status: 'Denied' }), req({ Status: 'Pending' }), req({ Status: 'Approved' })]), 'approved');
  assert.equal(titleStatus([req({ Status: 'Pending', HeldForQuota: true }), req({ Status: 'Pending' })]), 'pending');
  assert.equal(titleStatus([req({ Status: 'Pending', HeldForQuota: true }), req({ Status: 'Available' })]), 'held');
  assert.equal(titleStatus([req({ Status: 'Denied' })]), 'denied');
});

test('cardState: in the library, requested by me, requestable, or not offered', () => {
  const scope = requestScope({ MoviesEnabled: false });
  const mine = indexByTitle([req({ TmdbId: 126308, MediaType: 'tv', Status: 'Approved', Season: 1 }), req({ TmdbId: 5, MediaType: 'tv', Status: 'Denied' })]);
  assert.deepEqual(cardState(item({ Available: true }), mine, scope), { kind: 'available' });
  assert.deepEqual(cardState(item(), mine, scope), { kind: 'requested', status: 'approved' });
  // A denied title can be asked for again.
  assert.deepEqual(cardState(item({ TmdbId: 5 }), mine, scope), { kind: 'requestable' });
  // Not this member's: Requested (any member's) does not count.
  assert.deepEqual(cardState(item({ TmdbId: 6, Requested: true }), mine, scope), { kind: 'requestable' });
  assert.deepEqual(cardState(item({ TmdbId: 7, MediaType: 'movie' }), mine, scope), { kind: 'none' });
  // Same id, other type: another title.
  assert.deepEqual(cardState(item({ MediaType: 'movie' }), mine, requestScope({})), { kind: 'requestable' });
});

test('a saga\'s part (21/10/2026): its own key; requested when the series, its season or itself is', () => {
  const scope = requestScope({});
  const part = (n: number, o: Partial<CatalogItem> = {}) => item({ TmdbId: 292496, MediaType: 'tv', SagaPart: true, SeasonNumber: 1, EpisodeNumber: n, ...o });
  assert.equal(cardKey(part(2)), 'tv:292496:1:2');
  assert.equal(cardKey(item({ TmdbId: 292496, MediaType: 'tv' })), 'tv:292496', 'the series\' own card');
  const one = indexByTitle([req({ TmdbId: 292496, MediaType: 'tv', Status: 'Pending', Season: 1, Episode: 1 })]);
  assert.deepEqual(cardState(part(1), one, scope), { kind: 'requested', status: 'pending' });
  assert.deepEqual(cardState(part(2), one, scope), { kind: 'requestable' }, 'the other part was not asked for');
  const season = indexByTitle([req({ TmdbId: 292496, MediaType: 'tv', Status: 'Approved', Season: 1 })]);
  assert.deepEqual(cardState(part(2), season, scope), { kind: 'requested', status: 'approved' });
  const whole = indexByTitle([req({ TmdbId: 292496, MediaType: 'tv', Status: 'Approved' })]);
  assert.deepEqual(cardState(part(2), whole, scope), { kind: 'requested', status: 'approved' });
  assert.deepEqual(cardState(part(2, { Available: true }), one, scope), { kind: 'available' });
});

test('seasonLines (asked 07/10): each season in the library, in part, asked for, not out yet, or to request', () => {
  const seasons = [
    { SeasonNumber: 0, Name: 'Spéciaux', EpisodeCount: 2, PresentEpisodes: 2 },
    { SeasonNumber: 1, Name: 'Saison 1', EpisodeCount: 7, AiredEpisodes: 7, PresentEpisodes: 7 },
    { SeasonNumber: 2, Name: 'Saison 2', EpisodeCount: 13, AiredEpisodes: 13, PresentEpisodes: 5 },
    { SeasonNumber: 3, Name: 'Saison 3', EpisodeCount: 13, AiredEpisodes: 13, PresentEpisodes: 0 },
    { SeasonNumber: 4, Name: 'Saison 4', EpisodeCount: 13, AiredEpisodes: 13, PresentEpisodes: 2 },
    { SeasonNumber: 5, Name: 'Saison 5', EpisodeCount: 10, AiredEpisodes: 4, PresentEpisodes: 4 },
    { SeasonNumber: 6, Name: 'Saison 6', EpisodeCount: 10, AiredEpisodes: 0, PresentEpisodes: 0 },
    { SeasonNumber: 7, Name: 'Saison 7', EpisodeCount: 8, PresentEpisodes: 0 },
    { SeasonNumber: 8, Name: 'Saison 8', EpisodeCount: 8, AirDate: '2027-01-10' },
  ];
  const mine = [
    req({ TmdbId: 9, MediaType: 'tv', Season: 4, Status: 'Approved' }),
    req({ TmdbId: 9, MediaType: 'tv', Season: 7, Status: 'Denied' }),
    req({ TmdbId: 10, MediaType: 'tv', Season: 3, Status: 'Pending' }),
  ];
  const lines = seasonLines(seasons, mine, 9, '2026-10-07');
  assert.deepEqual(lines.map((l) => [l.season.SeasonNumber, l.state, l.present, l.out, l.request]), [
    [1, 'available', 7, 7, null],
    [2, 'partial', 5, 13, null],
    [3, 'missing', 0, 13, null], // another series' request does not count
    [4, 'requested', 2, 13, 'approved'],
    [5, 'available', 4, 4, null], // still airing: all that is out is there
    [6, 'upcoming', 0, 0, null],
    [7, 'missing', 0, 8, null], // a denied request can be made again
    [8, 'upcoming', 0, 0, null], // no count from the server: its date
  ]);
  assert.deepEqual(lines.filter(isRequestable).map((l) => l.season.SeasonNumber), [2, 3, 6, 7, 8]);
  assert.deepEqual(seasonTally(lines), { available: 2, partial: 1, requested: 1, upcoming: 2, missing: 2 });
  // The whole series asked for: every season not there yet is "requested".
  const whole = seasonLines(seasons, [req({ TmdbId: 9, MediaType: 'tv', Status: 'Pending', HeldForQuota: true })], 9, '2026-10-07');
  assert.deepEqual(whole.map((l) => l.state), ['available', 'requested', 'requested', 'requested', 'available', 'requested', 'requested', 'requested']);
  assert.equal(whole[1]!.request, 'held');
});

test('requestedParts and movieRequest: what is already asked for, denied ones aside', () => {
  const all = [
    req({ TmdbId: 9, MediaType: 'tv', Season: 1 }),
    req({ TmdbId: 9, MediaType: 'tv', Season: 2, Episode: 3, Status: 'Available' }),
    req({ TmdbId: 9, MediaType: 'tv', Season: 4, Status: 'Denied' }),
    req({ TmdbId: 8, MediaType: 'tv', Season: 5 }),
    req({ TmdbId: 9, MediaType: 'movie', Status: 'Approved' }),
  ];
  const parts = requestedParts(all, 9);
  assert.equal(parts.whole, false);
  assert.deepEqual([...parts.seasons], [1]);
  assert.deepEqual([...parts.episodes], ['2:3']);
  assert.equal(requestedParts([req({ TmdbId: 9, MediaType: 'tv' })], 9).whole, true);
  assert.equal(movieRequest(all, 9)?.Status, 'Approved');
  assert.equal(movieRequest([req({ TmdbId: 9, Status: 'Denied' })], 9), null);
});

// ---- payloads

test('payloads: a film or a whole series, a season, an episode on its air date', () => {
  const s = item();
  assert.deepEqual(titlePayload(s), { TmdbId: 126308, MediaType: 'tv', Title: 'Shōgun', PosterPath: '/p.jpg', ReleaseDate: '2024-02-27', DesiredAt: null, Season: null, Episode: null });
  assert.deepEqual(seasonPayload(s, 2), { ...titlePayload(s), Season: 2, Episode: null });
  assert.deepEqual(episodePayload(s, { SeasonNumber: 2, EpisodeNumber: 4, AirDate: '2026-10-08' }), { ...titlePayload(s), ReleaseDate: '2026-10-08', Season: 2, Episode: 4 });
  // No air date yet: the series' date (the server takes TMDB's anyway).
  assert.equal(episodePayload(s, { SeasonNumber: 2, EpisodeNumber: 5 }).ReleaseDate, '2024-02-27');
  assert.equal(titlePayload(item({ PosterPath: undefined, ReleaseDate: undefined })).PosterPath, null);
});

test('airsAfter: a TMDB day is a local day', () => {
  const now = new Date(2026, 9, 1, 15).getTime();
  assert.equal(airsAfter('2026-10-02', now), true);
  assert.equal(airsAfter('2026-10-01', now), false);
  assert.equal(airsAfter('2026-09-30', now), false);
  assert.equal(airsAfter(undefined, now), false);
  assert.equal(airsAfter('soon', now), false);
});

test('seasonRequestPlan: one request for an aired season, one per episode for a season still airing', () => {
  const s = item();
  const now = new Date(2026, 9, 1, 15).getTime();
  const ep = (e: number, AirDate?: string): Episode => ({ SeasonNumber: 9, EpisodeNumber: e, Name: `E${e}`, AirDate });
  const aired = [ep(1, '2026-01-01'), ep(2, '2026-01-08')];
  assert.deepEqual(seasonRequestPlan(s, 1, aired, { allowEpisode: true, nowMs: now }), [seasonPayload(s, 1)]);
  const airing = [ep(0, '2026-09-01'), ep(1, '2026-09-24'), ep(2, '2026-10-08'), ep(3)];
  const plan = seasonRequestPlan(s, 2, airing, { allowEpisode: true, nowMs: now });
  // Unnumbered placeholders left out; the season number is the one asked (not the listing's).
  assert.deepEqual(plan.map((p) => [p.Season, p.Episode, p.ReleaseDate]), [[2, 1, '2026-09-24'], [2, 2, '2026-10-08'], [2, 3, '2024-02-27']]);
  // Without episode requests, a still-airing season goes as one request (the server would refuse each episode).
  assert.deepEqual(seasonRequestPlan(s, 2, airing, { allowEpisode: false, nowMs: now }), [seasonPayload(s, 2)]);
  // Episodes unknown: one request.
  assert.deepEqual(seasonRequestPlan(s, 2, null, { allowEpisode: true, nowMs: now }), [seasonPayload(s, 2)]);
});

// ---- "Mes demandes"

test('isBlocked: approved, a send error, older than 10 minutes, not being deleted', () => {
  const base = { Status: 'Approved' as const, DispatchError: 'Radarr: not found' };
  assert.equal(isBlocked(req({ ...base, DispatchAttemptedAt: iso(NOW - 11 * 60_000) }), NOW), true);
  assert.equal(isBlocked(req({ ...base, DispatchAttemptedAt: iso(NOW - 9 * 60_000) }), NOW), false);
  // No date of the attempt: as old as can be.
  assert.equal(isBlocked(req(base), NOW), true);
  assert.equal(isBlocked(req({ ...base, Status: 'Pending' }), NOW), false);
  assert.equal(isBlocked(req({ ...base, DeletionRequestedAt: iso(NOW) }), NOW), false);
  assert.equal(isBlocked(req({ Status: 'Approved' }), NOW), false);
});

test('scheduledFor and sortRank: the tiers of the list', () => {
  const future = iso(NOW + DAY);
  assert.equal(scheduledFor(req({ Status: 'Approved', DesiredAt: future }), NOW), future);
  assert.equal(scheduledFor(req({ Status: 'Available', DesiredAt: future }), NOW), null);
  assert.equal(scheduledFor(req({ Status: 'Pending', DesiredAt: iso(NOW - DAY) }), NOW), null);
  assert.equal(sortRank(req({ Status: 'Pending' }), false, NOW), 0);
  assert.equal(sortRank(req({ Status: 'Approved' }), false, NOW), 1);
  assert.equal(sortRank(req({ Status: 'Approved' }), true, NOW), 2);
  assert.equal(sortRank(req({ Status: 'Available', DeletionRequestedAt: iso(NOW) }), false, NOW), 3);
  assert.equal(sortRank(req({ Status: 'Approved', DesiredAt: future }), true, NOW), 4);
  assert.equal(sortRank(req({ Status: 'Available' }), false, NOW), 5);
  assert.equal(sortRank(req({ Status: 'Denied' }), false, NOW), 6);
});

test('buildRequestRows: a season\'s requests as one row, a/b available, sorted, downloads attached', () => {
  const ep = (e: number, Status: RequestRecord['Status'], o: Partial<RequestRecord> = {}) =>
    req({ Id: `ep${e}`, TmdbId: 94605, MediaType: 'tv', Title: 'Arcane', Season: 2, Episode: e, Status, ReleaseDate: '2026-09-01', ...o });
  const requests: RequestRecord[] = [
    req({ Id: 'denied', Status: 'Denied', Title: 'Refusé' }),
    ep(1, 'Available', { JellyfinItemId: 'jf-ep1' }),
    ep(2, 'Approved'),
    // Airs in 3 days: scheduled for then.
    ep(3, 'Approved', { ReleaseDate: iso(NOW + 3 * DAY), DesiredAt: iso(NOW + 3 * DAY) }),
    req({ Id: 'lone', TmdbId: 77, MediaType: 'tv', Title: 'Solo', Season: 1, Episode: 2, Status: 'Approved' }),
    req({ Id: 'film', Title: 'Film', Status: 'Pending', ReleaseDate: '1999-03-31' }),
  ];
  const statuses: DownloadStatusDto[] = [{ RequestId: 'ep2', State: 'downloading', Percent: 50, SizeBytes: 0 }];
  const rows = buildRequestRows(requests, statuses, NOW);
  assert.deepEqual(rows.map((r) => r.key), ['film', 'lone', 'tv:94605:2', 'denied']);
  const season = rows[2]!;
  assert.equal(season.grouped, true);
  assert.deepEqual(season.episodes, { available: 1, total: 3 });
  assert.deepEqual(season.status, { kind: 'partial', available: 1, total: 3 });
  assert.equal(season.download?.RequestId, 'ep2');
  assert.equal(season.nextEpisodeAt, NOW + 3 * DAY);
  assert.equal(season.jellyfinItemId, 'jf-ep1');
  assert.equal(season.rank, 2);
  // A lone episode of a season stays a row of its own.
  assert.equal(rows[1]!.grouped, false);
  assert.equal(rows[1]!.episode, 2);
  assert.equal(rows[0]!.year, '1999');
});

test('buildRequestRows: a season-level request groups with its episodes; all available, all being deleted', () => {
  const s = (o: Partial<RequestRecord>) => req({ TmdbId: 3, MediaType: 'tv', Title: 'S', Season: 1, ...o });
  const all = buildRequestRows([s({ Status: 'Available' }), s({ Episode: 1, Status: 'Available' }), s({ Episode: 2, Status: 'Available' })], [], NOW);
  assert.equal(all.length, 1);
  // Only real episodes are counted.
  assert.deepEqual(all[0]!.episodes, { available: 2, total: 2 });
  assert.deepEqual(all[0]!.status, { kind: 'status', status: 'available' });
  const gone = buildRequestRows([s({ Episode: 1, DeletionRequestedAt: iso(NOW) }), s({ Episode: 2, DeletionRequestedAt: iso(NOW) })], [], NOW);
  assert.deepEqual(gone[0]!.status, { kind: 'deletion' });
  const none = buildRequestRows([s({ Episode: 1, Status: 'Pending', HeldForQuota: true }), s({ Episode: 2 })], [], NOW);
  assert.deepEqual(none[0]!.status, { kind: 'status', status: 'held' });
  const single = buildRequestRows([req({ Status: 'Available', DeletionRequestedAt: iso(NOW) })], [], NOW);
  assert.deepEqual(single[0]!.status, { kind: 'deletion' });
});

test('« Mes médias » (22/10/2026): each row in one place - on its way, in the library (available, being deleted), denied', () => {
  const s = (o: Partial<RequestRecord>) => req({ TmdbId: 3, MediaType: 'tv', Title: 'S', Season: 1, ...o });
  const rows = buildRequestRows([
    req({ Id: 'pending', Status: 'Pending' }), req({ Id: 'held', Status: 'Pending', HeldForQuota: true }), req({ Id: 'approved', Status: 'Approved' }),
    req({ Id: 'later', Status: 'Approved', DesiredAt: iso(NOW + 3 * DAY) }), req({ Id: 'here', Status: 'Available' }),
    req({ Id: 'going', Status: 'Available', DeletionRequestedAt: iso(NOW) }), req({ Id: 'no', Status: 'Denied' }),
    s({ Id: 'e1', Episode: 1, Status: 'Available' }), s({ Id: 'e2', Episode: 2, Status: 'Approved' }),
  ], [], NOW);
  const where = Object.fromEntries(rows.map((r) => [r.key, requestPlace(r)]));
  assert.deepEqual(where, {
    pending: 'progress', held: 'progress', approved: 'progress', later: 'progress', 'tv:3:1': 'progress', here: 'library', going: 'library', no: 'denied',
  }, 'a season partly there is still on its way');
  const split = splitRequestRows(rows);
  assert.deepEqual([split.progress.map((r) => r.key), split.denied.map((r) => r.key)], [['pending', 'held', 'approved', 'tv:3:1', 'later'], ['no']]);
});

test('nextEpisodeDate: the earliest date ahead among episodes not yet available', () => {
  const rs = [
    req({ Status: 'Available', ReleaseDate: iso(NOW + DAY) }),
    req({ Status: 'Approved', ReleaseDate: iso(NOW + 5 * DAY) }),
    req({ Status: 'Approved', DesiredAt: iso(NOW + 2 * DAY) }),
    req({ Status: 'Approved', ReleaseDate: iso(NOW - DAY) }),
  ];
  assert.equal(nextEpisodeDate(rs, NOW), NOW + 2 * DAY);
  assert.equal(nextEpisodeDate([req({ Status: 'Approved', ReleaseDate: iso(NOW - DAY) })], NOW), null);
});

test('labels: a row\'s title, a download\'s progress', () => {
  assert.equal(rowTitle({ title: 'Arcane', year: '2021', season: 2, episode: null }), 'Arcane (2021) · Saison 2');
  assert.equal(rowTitle({ title: 'Arcane', year: null, season: 1, episode: 3 }), 'Arcane · S1 · É3');
  assert.equal(rowTitle({ title: 'Matrix', year: '1999', season: null, episode: null }), 'Matrix (1999)');
  assert.equal(downloadLabel({ RequestId: 'r', State: 'downloading', Percent: 42.4, SizeBytes: 4_200_000_000, TimeLeft: '00:12:00' }), 'Téléchargement 42 % · 4,2 Go · reste 00:12:00');
  assert.equal(downloadLabel({ RequestId: 'r', State: 'importing', Percent: 100, SizeBytes: 0 }), 'Import en cours 100 %');
  assert.equal(downloadLabel({ RequestId: 'r', State: 'unreleased', Percent: 0, SizeBytes: 0 }, '2026-11-10'), 'Pas encore sorti · 10 novembre 2026');
  assert.equal(downloadLabel({ RequestId: 'r', State: 'missing', Percent: 0, SizeBytes: 0 }), 'Introuvable pour l’instant');
  assert.equal(downloadLabel({ RequestId: 'r', State: 'paused', Percent: 0, SizeBytes: 0 }), 'paused');
});

// ---- quota

test('quota: full only when used reaches a limited quota; sizes as JellyCrowd counts them', () => {
  assert.equal(quotaFull(quota()), false);
  assert.equal(quotaFull(quota({ UsedBytes: 500 * GiB })), true);
  assert.equal(quotaFull(quota({ UsedBytes: 600 * GiB, Unlimited: true })), false);
  assert.equal(quotaFull(quota({ UsedBytes: 600 * GiB, QuotaBytes: 0 })), false);
  assert.equal(quotaFull(null), false);
  assert.equal(quotaPercent(quota({ UsedBytes: 125 * GiB })), 25);
  assert.equal(quotaPercent(quota({ UsedBytes: 900 * GiB })), 100);
  assert.equal(formatBytes(Math.round(120.5 * GiB)), '120,5 Gio');
  assert.equal(formatBytes(500 * GiB), '500 Gio');
  assert.equal(formatBytes(512), '512 o');
  assert.equal(formatBytesDecimal(4_200_000_000), '4,2 Go');
  assert.deepEqual(quotaView(quota({ UsedBytes: Math.round(120.5 * GiB) })), { unlimited: false, label: '120,5 Gio sur 500 Gio', percent: 24, full: false });
  assert.equal(quotaView(quota({ Unlimited: true, QuotaBytes: 0 })).label, '100 Gio utilisés (illimité)');
  setLang('en');
  assert.equal(formatBytes(Math.round(1.5 * GiB)), '1.5 GiB');
  setLang('fr');
});

// ---- answers in words

test('requestRefusal: every status of POST Requests, the three 403s, the two 429s', () => {
  const cases: [unknown, RequestRefusal][] = [
    [fail(400, 'A title is required.'), 'invalid'],
    [fail(403, 'Requests are disabled for your account.'), 'disabledForAccount'],
    [fail(403, 'This media type is not available on this server.'), 'mediaTypeOff'],
    [fail(403, 'This request granularity is not allowed on this server.'), 'granularityOff'],
    [fail(403), 'forbidden'],
    [fail(409, 'You already have this title, or it is already on its way.'), 'alreadyCovered'],
    [fail(422, 'This request is larger than your whole disk quota.'), 'tooLarge'],
    [fail(429, 'You have reached your request limit for this period.'), 'periodCap'],
    [fail(429), 'rateLimited'],
    [fail(503, 'The TMDB service is currently unreachable.'), 'tmdb'],
    [new NetworkError('/x'), 'network'],
    [fail(500), 'server'],
    [new Error('boom'), 'server'],
  ];
  for (const [e, want] of cases) assert.equal(requestRefusal(e), want, String(e));
  const messages = new Set(cases.map(([e]) => requestErrorMessage(e)));
  assert.equal(messages.size, 12, 'each refusal has its own words');
  assert.match(requestErrorMessage(fail(422)), /dépasse à elle seule tout ton quota/);
  assert.match(requestErrorMessage(fail(409)), /déjà ce titre, ou il est déjà en route/);
});

test('requestOutcome and singleFeedback: approved, pending, held by the quota, already there', () => {
  assert.equal(requestOutcome(req({ Status: 'Approved' })), 'approved');
  assert.equal(requestOutcome(req({ Status: 'Pending' })), 'pending');
  assert.equal(requestOutcome(req({ Status: 'Pending', HeldForQuota: true })), 'held');
  const held = singleFeedback({ ok: true, record: req({ Status: 'Pending', HeldForQuota: true }) });
  assert.equal(held.state, 'held');
  assert.equal(held.tone, 'warn');
  assert.match(held.text, /repartira toute seule dès que de la place se libère/);
  assert.deepEqual(singleFeedback({ ok: false, error: fail(409) }).state, 'already');
  assert.deepEqual(singleFeedback({ ok: false, error: fail(422) }).tone, 'error');
});

test('batchFeedback: a season episode by episode', () => {
  const ok = (o: Partial<RequestRecord> = {}): SendResult => ({ ok: true, record: req(o) });
  const ko = (status: number, detail?: string): SendResult => ({ ok: false, error: fail(status, detail ?? null) });
  const all = batchFeedback(2, [ok(), ok(), ok()]);
  assert.equal(all.state, 'requested');
  assert.match(all.text, /^Saison 2 : 3 épisodes demandés\. C’est demandé : la demande attend/);
  // Episodes already there are not failures.
  assert.match(batchFeedback(2, [ok(), ko(409)]).text, /^Saison 2 : 1 épisode demandé\./);
  assert.equal(batchFeedback(2, [ok(), ok({ HeldForQuota: true })]).state, 'held');
  const partial = batchFeedback(2, [ok(), ko(429)]);
  assert.equal(partial.tone, 'warn');
  assert.match(partial.text, /^Saison 2 : 1 épisodes demandés sur 2\. Trop de demandes/);
  assert.equal(batchFeedback(2, [ko(409), ko(409)]).state, 'already');
  const none = batchFeedback(2, [ko(403, 'This request granularity is not allowed on this server.'), ko(409)]);
  assert.equal(none.state, 'failed');
  assert.match(none.text, /n’accepte pas ce genre de demande/);
});

// ---- small helpers

test('images, dates, addresses', () => {
  assert.equal(posterUrl('/a.jpg', 232), 'https://image.tmdb.org/t/p/w342/a.jpg');
  assert.equal(posterUrl('/a.jpg', 2000), 'https://image.tmdb.org/t/p/w780/a.jpg');
  assert.equal(posterUrl(undefined, 100), null);
  assert.equal(backdropUrl('/b.jpg', 2880), 'https://image.tmdb.org/t/p/w1280/b.jpg');
  assert.equal(parseDate('2026-03-14')?.getDate(), 14);
  assert.equal(parseDate('nope'), null);
  assert.equal(formatDate('2026-03-14'), '14 mars 2026');
  assert.equal(formatDate('soon'), 'soon');
  assert.equal(discoverHref(), '/discover');
  // The catalogue's words, type and genre are Recherche's now.
  assert.equal(catalogSearchHref({ q: 'été & co', type: 'tv', genre: 18 }), '/search?mode=catalog&q=%C3%A9t%C3%A9+%26+co&type=tv&genre=18');
  assert.equal(titleHref('tv', 95396), '/discover/tv/95396');
});
