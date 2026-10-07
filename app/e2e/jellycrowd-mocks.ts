// JellyCrowd 1.4.3.0 as the browser sees it under https://the server's address/JellyCrowd/, and
// TMDB's image CDN. The routes, filters and status codes follow the plugin's controllers
// (LokLakh-s/JellyCrowd, Jellyfin.Plugin.JellyCrowd/Api/*.cs); the bodies come from
// e2e/jellycrowd-fixtures.ts and, for the member's features beyond the catalogue,
// e2e/jellycrowd-member-fixtures.ts. A scenario shapes it with jellycrowdMock({...}) and
// reads back what the app sent (`created`, `member.posts`).

import type { Request, Route } from '@playwright/test';
import { portraitPicture, scenePicture } from './pictures';
import type {
  CatalogItem, CatalogMediaType, CreateRequestDto, DownloadStatusDto, Episode, LanguageSettingDto, QuotaInfo, RequestRecord, Season, VisibilitySettingDto,
  WatchProvider,
} from '../src/lib/jellycrowd/types';
import type { MyHistoryDto } from '../src/lib/jellycrowd/activity';
import type { BrandingDto } from '../src/lib/jellycrowd/branding';
import type { MediaAdminRequestDto } from '../src/lib/jellycrowd/catalogExtras';
import type { MediaReviewsDto } from '../src/lib/jellycrowd/comments';
import type { MediaUsageDto } from '../src/lib/jellycrowd/myMedia';
import type { UserNotificationPrefs, UserNotificationsDto } from '../src/lib/jellycrowd/notifications';
import type { LocalIntrosDto } from '../src/lib/intros';
import type { OutroSkipDto } from '../src/lib/jellycrowd/playback';
import type { PollViewDto } from '../src/lib/jellycrowd/polls';
import type { WatchlistEntry } from '../src/lib/jellycrowd/watchlist';
import * as ex from './jellycrowd-explore-fixtures';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import * as px from './jellycrowd-parity-fixtures';

/** The member's state beyond the catalogue (ViewLok 0.4.0); each scenario gets its own copy. */
export interface MemberState {
  watchlist: WatchlistEntry[];
  /** By title ("movie:1084736"); absent: no review yet. */
  reviews: Record<string, MediaReviewsDto>;
  polls: PollViewDto[];
  notifications: UserNotificationsDto;
  prefs: UserNotificationPrefs;
  myMedia: MediaUsageDto[];
  history: MyHistoryDto;
  localIntros: LocalIntrosDto;
  /** Playback/Outro by Jellyfin item id; absent: 204. */
  outros: Record<string, OutroSkipDto>;
  /** Every member POST beyond Requests (watchlist, reviews, votes, reports, request actions…), in order. */
  posts: { path: string; body: unknown; query: URLSearchParams }[];
  /** A different answer to one member action (path after /JellyCrowd), e.g. a 409. */
  answer?(path: string, body: unknown): Answer | undefined;
}

export function memberState(o: Partial<MemberState> = {}): MemberState {
  return {
    watchlist: [], reviews: {}, polls: [], notifications: { Items: [], Unread: 0 }, prefs: mx.prefs(), myMedia: mx.myMedia(),
    history: mx.history(), localIntros: mx.localIntrosOff, outros: {}, ...o, posts: [],
  };
}

export interface Answer {
  status: number;
  /** Sent as JSON; absent: an empty body (a filter's bare status code). */
  body?: unknown;
}

export interface JellyCrowdMock {
  language: LanguageSettingDto;
  visibility: VisibilitySettingDto;
  /** absent: the plugin is not there (Jellyfin answers 404); tmdb: TMDB unreachable (503 on the catalogue). */
  down?: 'absent' | 'tmdb';
  quota: QuotaInfo;
  mine: RequestRecord[];
  statuses: DownloadStatusDto[];
  /** GET Catalog/Recommendations (empty without seeds). */
  recommendations: CatalogItem[];
  /** GET Catalog/Search: the titles holding the words (default: e2e/jellycrowd-fixtures.ts, catalog). */
  search?: CatalogItem[];
  /** GET Catalog/Providers/{type} (default: none, so no platform rows ask the catalogue). */
  providers: Record<CatalogMediaType, WatchProvider[]>;
  /** GET Catalog/Details (default: e2e/jellycrowd-fixtures.ts, details). */
  details(mediaType: string, tmdbId: number): CatalogItem | null;
  /** GET Catalog/Seasons and Catalog/Episodes (default: e2e/jellycrowd-fixtures.ts, without ViewLok's presence). */
  seasons(tmdbId: number): Season[];
  episodes(tmdbId: number, season: number): Episode[];
  /** POST Requests: what the server answers to one body. */
  respond(body: CreateRequestDto): Answer;
  /** GET Settings/Branding (anonymous; default: branding off, no drawer links). */
  branding: BrandingDto;
  /** Every POST Requests body, in order. */
  created: CreateRequestDto[];
  /** GET Requests/Media/{type}/{tmdbId} (administrators), by "movie/1084736"; absent: []. */
  mediaRequests?: Record<string, MediaAdminRequestDto[]>;
  member: MemberState;
}

/** A request the server took: the record it stores and returns (Status, HeldForQuota). */
export function accepted(body: CreateRequestDto, status: RequestRecord['Status'] = 'Pending', held = false): RequestRecord {
  return fx.record({
    TmdbId: body.TmdbId, MediaType: body.MediaType, Title: body.Title, PosterPath: body.PosterPath ?? undefined,
    ReleaseDate: body.ReleaseDate ?? undefined, Season: body.Season ?? undefined, Episode: body.Episode ?? undefined,
    Status: status, HeldForQuota: held, EstimatedEpisodes: 1,
    Id: fx.guid(`created-${body.TmdbId}-${body.Season}-${body.Episode}-${Math.random()}`),
    RequestedAt: fx.instant(Date.now()), DesiredAt: fx.instant(Date.now()),
  });
}

/** A refusal as ASP.NET writes `StatusCode(n, "…")` / `Conflict("…")` under [Produces(json)]: a JSON string. */
export const refused = (status: number, message?: string): Answer => ({ status, body: message });

export function jellycrowdMock(o: Partial<Omit<JellyCrowdMock, 'created' | 'member'>> & { member?: Partial<MemberState> } = {}): JellyCrowdMock {
  const { member, ...rest } = o;
  return {
    language: fx.languageSettings(),
    visibility: fx.visibilitySettings(),
    quota: fx.quota(),
    mine: fx.defaultMine(),
    statuses: [],
    recommendations: [],
    providers: { movie: [], tv: [] },
    details: fx.details,
    seasons: (tmdbId) => fx.seasons[tmdbId] ?? [],
    episodes: fx.episodes,
    respond: (body) => ({ status: 200, body: accepted(body) }),
    branding: px.branding(),
    ...rest,
    created: [],
    member: memberState(member),
  };
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, accept',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};

function send(route: Route, a: Answer): Promise<void> {
  if (a.body === undefined) return route.fulfill({ status: a.status, headers: CORS, body: '' });
  return route.fulfill({ status: a.status, contentType: 'application/json; charset=utf-8', headers: CORS, body: JSON.stringify(a.body) });
}

/** ProblemDetails, as Problem(detail:, statusCode: 503) writes it (Api/CatalogController.cs, Upstream). */
const tmdbDown: Answer = {
  status: 503,
  body: { type: 'https://tools.ietf.org/html/rfc9110#section-15.6.4', title: 'Service Unavailable', status: 503, detail: 'The TMDB service is currently unreachable.' },
};

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** One /JellyCrowd/… call. Throws on anything the app should not ask (the test then fails). */
export function jellycrowdRoute(req: Request, url: URL, route: Route, m: JellyCrowdMock): Promise<void> {
  const p = url.pathname.replace(/^\/JellyCrowd/, '');
  const q = url.searchParams;
  const get = req.method() === 'GET';
  if (m.down === 'absent') return send(route, { status: 404 });

  // Api/SettingsController.cs
  if (get && p === '/Settings/Language') return send(route, { status: 200, body: m.language });
  if (get && p === '/Settings/Visibility') return send(route, { status: 200, body: m.visibility });
  if (get && p === '/Settings/LocalIntros') return send(route, { status: 200, body: m.member.localIntros });
  if (get && p === '/Settings/Branding') return send(route, { status: 200, body: m.branding });

  // Controllers without the visibility filter: the player's credits, the member's stats.
  const unfiltered = memberUnfilteredRoute(req, url, m);
  if (unfiltered) return send(route, unfiltered);

  // Api/PluginVisibilityFilter.cs: hidden from this member, every other controller answers a bare 403.
  if (!m.visibility.Visible) return send(route, { status: 403 });

  // Api/CatalogController.cs
  if (p.startsWith('/Catalog/')) {
    if (m.down === 'tmdb') return send(route, tmdbDown);
    if (!get) throw new Error(`unexpected ${req.method()} ${p}`);
    const ok = (body: unknown) => send(route, { status: 200, body });
    if (p === '/Catalog/Trending') return ok(fx.trending);
    if (p === '/Catalog/Popular') return ok(fx.popular);
    if (p === '/Catalog/Recommendations') return ok(m.recommendations);
    const genres = /^\/Catalog\/Genres\/(movie|tv)$/.exec(p);
    if (genres) return ok(fx.genres[genres[1]!]);
    if (p === '/Catalog/Discover') {
      const type = q.get('mediaType') === 'tv' ? 'tv' : 'movie';
      const page = Number(q.get('page') ?? 1);
      // CatalogController.Discover: a season range on series must be at least 1, min ≤ max (400 otherwise), filtered after the fact.
      const [minS, maxS] = [q.get('minSeasons'), q.get('maxSeasons')].map((v) => (v === null ? null : Number(v)));
      if (type === 'tv' && (minS !== null || maxS !== null)) {
        if ((minS !== null && minS! < 1) || (maxS !== null && maxS! < 1) || (minS !== null && maxS !== null && minS! > maxS!)) {
          return send(route, { status: 400, body: "The season range must be at least 1, with 'minSeasons' not above 'maxSeasons'." });
        }
        return ok(ex.seasonPage(page));
      }
      if (q.get('withPeople')) return ok(ex.filmography(Number(q.get('withPeople')), page));
      if (q.get('watchProviders')) {
        if (!q.get('watchRegion')) throw new Error('watchProviders without watchRegion');
        return ok(ex.providerPage(type, Number(q.get('watchProviders')), page));
      }
      // `genres=18,35`: several at once (CatalogController.Discover, "Comma-separated TMDB genre ids").
      return ok(fx.discoverPage(type, (q.get('genres') ?? '').split(',').map(Number).filter((n) => n > 0), page));
    }
    const providers = /^\/Catalog\/Providers\/(movie|tv)$/.exec(p);
    if (providers) return ok(m.providers[providers[1] as CatalogMediaType]);
    if (p === '/Catalog/Search') {
      const term = fold(q.get('query') ?? '');
      if (!term) return send(route, { status: 400, body: "The 'query' parameter is required." });
      if (m.visibility.IsChild || Number(q.get('page') ?? 1) > 1) return ok([]);
      return ok((m.search ?? fx.catalog).filter((i) => fold(i.Title).includes(term)));
    }
    // ViewLok's own: a person's page (gateway/src/catalog/people.ts).
    const person = /^\/Catalog\/Person\/(\d+)$/.exec(p);
    if (person) {
      const page = fx.personPage(Number(person[1]));
      return page ? ok(page) : send(route, { status: 404 });
    }
    const detail = /^\/Catalog\/Details\/(movie|tv)\/(\d+)$/.exec(p);
    if (detail) {
      const found = m.details(detail[1]!, Number(detail[2]));
      return found ? ok(found) : send(route, { status: 404 });
    }
    const related = /^\/Catalog\/Related\/(movie|tv)\/(\d+)$/.exec(p);
    if (related) return ok(fx.catalog.filter((i) => i.MediaType === related[1] && i.TmdbId !== Number(related[2])).slice(0, 6));
    const saga = /^\/Catalog\/Collection\/(\d+)$/.exec(p);
    if (saga) return ok(fx.collections[Number(saga[1])] ?? []);
    const seasons = /^\/Catalog\/Seasons\/(\d+)$/.exec(p);
    if (seasons) return ok(m.seasons(Number(seasons[1])));
    const episodes = /^\/Catalog\/Episodes\/(\d+)\/(\d+)$/.exec(p);
    if (episodes) return ok(m.episodes(Number(episodes[1]), Number(episodes[2])));
    if (p === '/Catalog/Calendar') return ok(mx.calendar(q.get('from') ?? '', q.get('to') ?? ''));
  }

  const member = memberRoute(req, url, m);
  if (member) return send(route, member);

  // Api/RequestsController.cs
  if (p === '/Requests' && req.method() === 'POST') {
    const body = req.postDataJSON() as CreateRequestDto;
    m.created.push(body);
    const answer = m.respond(body);
    if (answer.status === 200) m.mine.unshift(answer.body as RequestRecord);
    return send(route, answer);
  }
  if (get && p === '/Requests/Mine') return send(route, { status: 200, body: m.mine });
  if (get && p === '/Requests/Mine/DownloadStatus') return send(route, { status: 200, body: m.statuses });
  // RequestsController.Media: every request of one title, newest first; RequiresElevation (a bare 403 for a member).
  const media = /^\/Requests\/Media\/(movie|tv)\/(\d+)$/.exec(p);
  if (get && media) return send(route, m.visibility.IsAdmin ? { status: 200, body: m.mediaRequests?.[`${media[1]}/${media[2]}`] ?? [] } : { status: 403 });

  // Api/QuotaController.cs
  if (get && p === '/Quota/Me') return send(route, { status: 200, body: m.quota });

  throw new Error(`unmocked JellyCrowd call ${req.method()} ${url.pathname}`);
}

/** Api/PlaybackController.cs, Api/StatsController.cs (Me): no visibility filter. */
function memberUnfilteredRoute(req: Request, url: URL, m: JellyCrowdMock): Answer | null {
  const p = url.pathname.replace(/^\/JellyCrowd/, '');
  if (req.method() !== 'GET') return null;
  const outro = /^\/Playback\/Outro\/([^/]+)$/.exec(p);
  // 204 when the feature is off or nothing was found (PlaybackController.Outro).
  if (outro) return m.language.SkipOutroEnabled && m.member.outros[outro[1]!] ? { status: 200, body: m.member.outros[outro[1]!] } : { status: 204 };
  if (p === '/Stats/Me') return { status: 200, body: mx.dashboard(Number(url.searchParams.get('windowDays') ?? 30)) };
  return null;
}

/** The member's controllers beyond the catalogue, behind the visibility filter (already applied). */
function memberRoute(req: Request, url: URL, m: JellyCrowdMock): Answer | null {
  const p = url.pathname.replace(/^\/JellyCrowd/, '');
  const s = m.member;
  const get = req.method() === 'GET';
  if (!get && req.method() !== 'POST') return null;
  const body = !get && req.postData() ? (req.postDataJSON() as Record<string, unknown>) : undefined;
  if (!get) {
    s.posts.push({ path: p, body, query: url.searchParams });
    const custom = s.answer?.(p, body);
    if (custom) return custom;
  }
  const ok = (b?: unknown): Answer => (b === undefined ? { status: 204 } : { status: 200, body: b });
  let r: RegExpExecArray | null;

  // Api/WatchlistController.cs
  if (p === '/Watchlist') {
    if (get) return ok(s.watchlist);
    const dto = body as unknown as { TmdbId: number; MediaType: string; Title: string; PosterPath?: string; ReleaseDate?: string };
    if (!dto?.Title) return { status: 400, body: 'A title is required.' };
    let entry = s.watchlist.find((e) => e.TmdbId === dto.TmdbId && e.MediaType === dto.MediaType);
    if (!entry) {
      entry = { Id: fx.guid(`watch-${dto.MediaType}-${dto.TmdbId}`), UserId: fx.ALICE, TmdbId: dto.TmdbId, MediaType: dto.MediaType, Title: dto.Title,
        ...(dto.PosterPath ? { PosterPath: dto.PosterPath } : {}), ...(dto.ReleaseDate ? { ReleaseDate: dto.ReleaseDate } : {}), AddedAt: fx.instant(Date.now()) };
      s.watchlist.unshift(entry);
    }
    return ok(entry);
  }
  if (p === '/Watchlist/Remove' && !get) {
    const dto = body as unknown as { TmdbId: number; MediaType: string };
    s.watchlist = s.watchlist.filter((e) => !(e.TmdbId === dto.TmdbId && e.MediaType === dto.MediaType));
    return ok();
  }

  // Api/CommentsController.cs (the admin's routes are e2e/jellycrowdAdmin.ts's)
  if ((r = /^\/Comments\/(movie|tv)\/(\d+)$/.exec(p)) && get) {
    if (!m.language.CommentsEnabled) return ok({ Average: 0, Count: 0, Reviews: [] });
    return ok(s.reviews[`${r[1]}:${r[2]}`] ?? { Average: 0, Count: 0, Reviews: [] });
  }
  if (p === '/Comments' && !get) {
    if (!m.language.CommentsEnabled) return { status: 403, body: 'Reviews are disabled.' };
    const dto = body as unknown as { MediaType: string; TmdbId: number; Title: string; Text: string; Rating: number };
    if (!(dto.Rating >= 1 && dto.Rating <= 10)) return { status: 400, body: 'A rating from 1 to 10 is required.' };
    const key = `${dto.MediaType}:${dto.TmdbId}`;
    const current = s.reviews[key] ?? { Average: 0, Count: 0, Reviews: [] };
    const others = current.Reviews.filter((x) => !x.Mine);
    const mine = { Id: fx.guid(`review-alice-${key}`), Rating: dto.Rating, Text: dto.Text, CreatedAt: fx.instant(Date.now()), Mine: true };
    const all = [mine, ...others];
    const rated = all.filter((x) => x.Rating > 0);
    s.reviews[key] = { Average: Math.round((rated.reduce((n, x) => n + x.Rating, 0) / rated.length) * 10) / 10, Count: rated.length, Reviews: all };
    return ok({ Id: mine.Id, MediaType: dto.MediaType, TmdbId: dto.TmdbId, Title: dto.Title, UserId: fx.ALICE, UserName: 'Alice', Text: dto.Text,
      Rating: dto.Rating, CreatedAt: mine.CreatedAt, Hidden: false });
  }
  if ((r = /^\/Comments\/([0-9a-f]{32})\/DeleteMine$/.exec(p)) && !get) {
    for (const [key, dto] of Object.entries(s.reviews)) {
      if (dto.Reviews.some((x) => x.Id === r![1] && x.Mine)) {
        const rest = dto.Reviews.filter((x) => x.Id !== r![1]);
        const rated = rest.filter((x) => x.Rating > 0);
        s.reviews[key] = { Average: rated.length ? Math.round((rated.reduce((n, x) => n + x.Rating, 0) / rated.length) * 10) / 10 : 0, Count: rated.length, Reviews: rest };
        return ok();
      }
    }
    return { status: 404 };
  }

  // Api/PollsController.cs (Mine, Vote)
  if (p === '/Polls/Mine' && get) return ok(s.polls);
  if ((r = /^\/Polls\/([0-9a-f]{32})\/Vote$/.exec(p)) && !get) {
    const poll = s.polls.find((x) => x.Id === r![1]);
    if (!poll) return { status: 404 };
    if (!poll.Open) return { status: 409, body: 'This poll is closed.' };
    const picked = ((body as { OptionIds?: string[] })?.OptionIds ?? []);
    if (!picked.length) return { status: 400, body: 'empty' };
    const updated = mx.votedPoll(poll, picked);
    s.polls = s.polls.map((x) => (x.Id === poll.Id ? updated : x));
    return ok(updated);
  }

  // Api/UserNotificationsController.cs
  if (p === '/Notifications/Mine' && get) return ok(s.notifications);
  if (p === '/Notifications/Mine/Read' && !get) {
    s.notifications = { Items: s.notifications.Items.map((n) => ({ ...n, Read: true })), Unread: 0 };
    return ok();
  }
  if (p === '/Notifications/Mine/Clear' && !get) {
    s.notifications = { Items: [], Unread: 0 };
    return ok();
  }
  if ((r = /^\/Notifications\/Mine\/Clear\/([0-9a-f]{32})$/.exec(p)) && !get) {
    const items = s.notifications.Items.filter((n) => n.Id !== r![1]);
    s.notifications = { Items: items, Unread: items.filter((n) => !n.Read).length };
    return ok();
  }
  if (p === '/Notifications/Mine/Prefs') {
    if (get) return ok(s.prefs);
    const dto = body as unknown as UserNotificationPrefs;
    const email = dto.Email?.trim() || undefined;
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s.]+$/.test(email)) return { status: 400, body: 'Enter a valid e-mail address, or leave it blank to turn e-mail off.' };
    s.prefs = { ...dto, UserId: fx.ALICE, Email: email, HistoryHidden: s.prefs.HistoryHidden };
    if (!email) delete s.prefs.Email;
    return ok(s.prefs);
  }

  // Api/QuotaController.cs (MyMedia)
  if (p === '/Quota/MyMedia' && get) return ok(s.myMedia);

  // Api/HistoryController.cs
  if (p === '/History/Mine' && get) return ok(s.history);
  if (p === '/History/Mine/Hidden' && !get) {
    s.history = url.searchParams.get('hidden') === 'true' ? { Hidden: true, Entries: [] } : mx.history();
    return ok();
  }
  if (p === '/History/Mine/Clear' && !get) {
    const removed = s.history.Entries.length;
    s.history = { Hidden: s.history.Hidden, Entries: [] };
    return ok(removed);
  }
  if ((r = /^\/History\/Mine\/([0-9a-f]{32})\/Delete$/.exec(p)) && !get) {
    const before = s.history.Entries.length;
    s.history = { ...s.history, Entries: s.history.Entries.filter((e) => e.Id !== r![1]) };
    return s.history.Entries.length < before ? ok() : { status: 404 };
  }

  // Api/ReportsController.cs (Post)
  if (p === '/Reports' && !get) {
    const dto = body as unknown as { MediaType?: string; TmdbId?: number; Title?: string; Message: string; Type: string };
    if (!dto?.Message?.trim()) return { status: 400, body: 'A message is required.' };
    const general = !dto.MediaType;
    return ok({ Id: fx.guid(`report-${dto.Message}`), MediaType: general ? '' : dto.MediaType, TmdbId: general ? 0 : dto.TmdbId, Title: general ? '' : dto.Title,
      UserId: fx.ALICE, UserName: 'Alice', Message: dto.Message.trim(), Type: dto.Type, CreatedAt: fx.instant(Date.now()), Resolved: false, AdminResponse: '' });
  }

  // Api/RequestsController.cs: what a member does with a request, and ForUser (administrators)
  if (p === '/Requests/Claim' && !get) {
    // The member owns it now (an available request); claiming it again renews it.
    const dto = body as unknown as CreateRequestDto;
    const id = fx.guid(`claim-${dto.TmdbId}-${dto.Season}`);
    const owned = fx.record({ TmdbId: dto.TmdbId, MediaType: dto.MediaType, Title: dto.Title, Status: 'Available', Season: dto.Season ?? undefined,
      AvailableAt: fx.instant(Date.now()), Id: id });
    if (!m.mine.some((r) => r.Id === id)) m.mine.unshift(owned);
    return ok(owned);
  }
  if (p === '/Requests/ForUser' && !get) {
    if (!m.visibility.IsAdmin) return { status: 403 };
    const dto = body as unknown as CreateRequestDto & { UserId: string };
    return ok({ ...accepted(dto, 'Approved'), UserId: dto.UserId });
  }
  if ((r = /^\/Requests\/([0-9a-f]{32})\/(Cancel|Retry|RequestDeletion|CancelDeletion|Renew)$/.exec(p)) && !get) {
    const [, id, action] = r;
    if (action === 'Cancel') {
      const found = m.mine.find((x) => x.Id === id && (x.Status === 'Pending' || x.Status === 'Approved'));
      if (!found) return { status: 404 };
      m.mine = m.mine.filter((x) => x !== found);
      return ok();
    }
    if (action === 'Retry') {
      const found = m.mine.find((x) => x.Id === id);
      if (!found) return { status: 404 };
      if (found.Status !== 'Approved') return { status: 409, body: 'Only an approved request can be retried.' };
      delete found.DispatchError;
      return ok(found);
    }
    const media = s.myMedia.find((x) => x.RequestId === id);
    if (!media) return { status: 404 };
    // ViewLok's server (22/10/2026): one ownership kept for a new period (90 days here).
    if (action === 'Renew') {
      if (media.DeletionRequestedAt) return { status: 404 };
      media.ExpiresAt = fx.instant(Date.now() + 90 * 86_400_000);
      return ok(fx.record({ Id: id!, TmdbId: media.TmdbId, MediaType: media.MediaType, Title: media.Title, Status: 'Available' }));
    }
    if (action === 'RequestDeletion') {
      media.DeletionRequestedAt = fx.instant(Date.now());
      media.DeletionAt = fx.instant(Date.now() + 24 * 3_600_000);
    } else {
      delete media.DeletionRequestedAt;
      delete media.DeletionAt;
    }
    return ok(fx.record({ Id: id!, TmdbId: media.TmdbId, MediaType: media.MediaType, Title: media.Title, Status: 'Available' }));
  }
  return null;
}

/**
 * A TMDB picture: a poster or a backdrop drawn like a photograph, a person's portrait
 * (e2e/pictures.ts); a platform's logo, its initial on a colour of its own.
 */
export function tmdbPicture(url: URL): string {
  const path = url.pathname.replace(/^\/t\/p\/\w+/, '');
  if (path.startsWith('/profile') || path.startsWith('/cast')) return portraitPicture(path);
  if (path.startsWith('/poster')) return scenePicture(path, 400, 600, true);
  if (path.startsWith('/backdrop')) return scenePicture(path, 1280, 720);
  let hash = 0;
  for (const c of path) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  const tmdbId = Number(/(\d+)/.exec(path)?.[1] ?? 0);
  // A platform's logo (square, its name) and a person's photo (portrait) are e2e/jellycrowd-explore-fixtures.ts's.
  const slug = /^\/(?:logo|profile)-([a-z]+)/.exec(path)?.[1];
  const name = slug ?? fx.catalog.find((i) => i.TmdbId === tmdbId)?.Title ?? (/(\d+)/.exec(path)?.[1] ?? '');
  const [w, h] = path.startsWith('/logo') ? [200, 200] : path.startsWith('/poster') || path.startsWith('/profile') ? [400, 600] : [640, 360];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},50%,40%)"/><stop offset="1" stop-color="hsl(${(hue + 90) % 360},50%,14%)"/></linearGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
    <text x="50%" y="${slug ? '64%' : '50%'}" fill="#fff" font-family="sans-serif" font-size="${slug ? Math.round(w * 0.42) : Math.round(w / 14)}" font-weight="700" text-anchor="middle">${(slug ? name.slice(0, 1).toUpperCase() : name).replace(/[<>&"]/g, '')}</text>
  </svg>`;
}
