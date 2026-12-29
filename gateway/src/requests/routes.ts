// The requests' API, JellyCrowd's routes and shapes under /lokview-api/ (JC/Api/RequestsController.cs,
// QuotaController.cs, ChildrenController.cs, line references below). Requests/…, Quota/… and
// Children/… sit behind the visibility and rate-limit filters, as JellyCrowd's controllers do.
//
// Refusals as ASP.NET writes them: BadRequest("…"), StatusCode(403, "…"), Conflict("…"),
// UnprocessableEntity("…") and StatusCode(429/503, "…") as a JSON string; NotFound() as
// ProblemDetails; Forbid() bare; a request id that is not a GUID is a binding error (400).

import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Caller } from '../api/caller.js';
import { BindingError, body, dateField, field, intField, message, noContent, notFound, ok, routeGuid, routeInt, stringField } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { MovieShelves } from '../catalog/shelves.js';
import type { LibraryIndex } from '../library/index.js';
import { normalizeId } from '../jellyfin.js';
import type { ActivityLog } from '../members/activity.js';
import type { UserDirectory } from '../members/directory.js';
import type { MemberPolicy } from '../members/policy.js';
import type { NotificationService } from '../notify/service.js';
import { titleOf } from '../notify/messages.js';
import type { QuotaService } from '../quota/service.js';
import type { DownloadsService } from '../servarr/downloads.js';
import { packOutcomeDto, type PackFallback } from '../servarr/pack-fallback.js';
import type { ServarrStatusService } from '../servarr/status.js';
import type { SettingsStore } from '../settings.js';
import type { WatchlistStore } from '../social/watchlist.js';
import type { CreateRequest, CreationResult, RequestCreationService } from './creation.js';
import type { DownloadDispatcher } from './dispatcher.js';
import { expiryAt, type KeepPolicy } from './keep.js';

const isoOrNull = (t: number | null) => (t === null ? null : new Date(t).toISOString());
import type { LinkResult } from './link.js';
import type { KeyedLock } from './locks.js';
import type { OwnershipMedia, OwnershipService } from './ownership.js';
import { isValidMediaType, requestDto, STATUSES, type RequestRecord, type RequestStatus } from './model.js';
import { isMediaTypeEnabled, type RequestPolicy } from './policy.js';
import { isRetriable, overlaps } from './scope.js';
import type { RequestStore } from './store.js';

export interface RequestRoutesDeps {
  store: RequestStore;
  creator: RequestCreationService;
  dispatcher: DownloadDispatcher;
  quota: QuotaService;
  status: ServarrStatusService;
  index: LibraryIndex;
  settings: SettingsStore;
  policy: RequestPolicy;
  members: MemberPolicy;
  notifications: NotificationService;
  activity: ActivityLog;
  directory: UserDirectory;
  watchlist: WatchlistStore;
  users: KeyedLock;
  ownership: OwnershipService;
  /** How long each member keeps their media (keep.ts); none: the general time for all. */
  keep?: KeepPolicy;
  /** Seasons taken out of packs Sonarr will not take (servarr/pack-fallback.ts); none: Requests/{id}/Torrent is not found. */
  packs?: PackFallback;
  /** ViewLok's torrents at the torrent client, for its admin (servarr/downloads.ts); none: Torrents is not found. */
  downloads?: DownloadsService;
  /** « Relier à un film » (link.ts): the request's TMDB id written on a library item, then reconciled. */
  link?: (requestId: string, itemId: string, caller: Caller) => Promise<LinkResult>;
  /** What a film is filed as (catalog/shelves.ts, 15/11/2026): a request's and a member's medium say it. */
  shelves?: Pick<MovieShelves, 'of'>;
  /** The member's media that are no requests, after theirs (a brick's videos, as films). */
  moreMedia?(userId: string): Promise<object[]>;
  now: () => Date;
}

/** The most members × media one ownership change may touch (JellyCrowd 1.9), so a stray call cannot rewrite every request. */
export const MAX_OWNERSHIP_PAIRS = 5000;

const EMPTY_GUID = '00000000000000000000000000000000';

/** A route's {id} bound to a Guid: anything else is ASP.NET's binding error (400). */
function guidParam(req: FastifyRequest, name = 'id'): string {
  const id = routeGuid((req.params as Record<string, string>)[name]);
  if (id === null) throw new BindingError(name);
  return id;
}

/** A Guid from JSON; absent or null reads as Guid.Empty. */
function guidField(source: unknown, name: string): string {
  const v = field(source, name);
  if (v === undefined || v === null) return EMPTY_GUID;
  const id = typeof v === 'string' ? normalizeId(v) : null;
  if (id === null) throw new BindingError(name);
  return id;
}

/** A RequestStatus from JSON (JsonStringEnumConverter: its name without regard to case, or its number). */
function statusField(source: unknown, name: string): RequestStatus | undefined {
  const v = field(source, name);
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < STATUSES.length) return STATUSES[v];
  if (typeof v === 'string') {
    const hit = STATUSES.find((s) => s.toLowerCase() === v.trim().toLowerCase());
    if (hit) return hit;
  }
  throw new BindingError(name);
}

/** CreateRequestDto (JC/Models/CreateRequestDto.cs): TmdbId 0 and an empty title when absent. */
export function readCreateRequest(b: unknown): CreateRequest {
  return {
    tmdbId: intField(b, 'TmdbId') ?? 0,
    mediaType: stringField(b, 'MediaType') ?? '',
    title: stringField(b, 'Title') ?? '',
    posterPath: stringField(b, 'PosterPath') ?? null,
    releaseDate: stringField(b, 'ReleaseDate') ?? null,
    season: intField(b, 'Season') ?? null,
    episode: intField(b, 'Episode') ?? null,
    desiredAt: dateField(b, 'DesiredAt') ?? null,
  };
}

/** ToActionResult (:868-877). */
function answer(reply: FastifyReply, result: CreationResult): FastifyReply {
  if (result.outcome === 'Created') return ok(reply, requestDto(result.request));
  const status = { Invalid: 400, Forbidden: 403, AlreadyCovered: 409, TooLarge: 422, RateLimited: 429, Unavailable: 503 }[result.outcome];
  return message(reply, status, result.message);
}

export function requestRoutes(r: Router, d: RequestRoutesDeps) {
  const member = { access: 'member' as const, filters: true };
  const admin = { access: 'admin' as const, filters: true };
  // A film filed in Documentaires or Humoristes says so (catalog/shelves.ts); others carry no Shelf.
  const shelfOf = (x: { mediaType: string; tmdbId: number }) => {
    const shelf = x.mediaType === 'movie' ? d.shelves?.of(x.tmdbId) ?? null : null;
    return shelf ? { Shelf: shelf } : {};
  };
  const dto = (x: RequestRecord) => ({ ...requestDto(x), ...shelfOf(x) });
  const log = (category: string, text: string, user: string) => {
    try {
      d.activity.log('info', category, text, user);
    } catch {
      // best-effort
    }
  };

  // FindOwnableItemId (:117-132): a season must hold an episode to be owned.
  const ownableItemId = (mediaType: string, tmdbId: number, season: number | null, episode: number | null): string | null =>
    d.ownership.ownableItemId(mediaType, tmdbId, season, episode);

  // FitsInQuotaAsync (:138-148): committed plus the title's size on disk; a size of 0 is no free pass.
  const fitsInQuota = (userId: string, mediaType: string, tmdbId: number, season: number | null, episode: number | null): boolean => {
    const quota = d.quota.quotaBytes(userId);
    if (quota <= 0) return true;
    return d.quota.committedBytes(userId) + d.index.getSizeBytes(mediaType, tmdbId, season, episode) <= quota;
  };

  /** POST Requests (:99-112). */
  r.post('/Requests', member, async (req, reply, caller) => answer(reply, await d.creator.create(caller.id, readCreateRequest(body(req)), caller.isAdmin)));

  /**
   * POST Requests/Claim (:166-264): a title already in the library, owned at its real size;
   * renewed when already owned (the documented 409 never happens), refused (422) while the
   * member is strictly over quota (lesson 24).
   */
  r.post('/Requests/Claim', member, async (req, reply, caller) => {
    const b = body(req);
    const c = readCreateRequest(b);
    if (b === null || !c.title.trim()) return message(reply, 400, 'A title is required.');
    if (!isValidMediaType(c.mediaType)) return message(reply, 400, "The 'mediaType' must be 'movie' or 'tv'.");
    if (!isMediaTypeEnabled(d.settings.all(), c.mediaType)) return message(reply, 403, 'This media type is not available on this server.');
    if (d.policy.isChild(caller.id)) return message(reply, 403, "Child accounts don't add titles: a parent requests for them.");
    const parental = await d.creator.checkParental(caller.id, c.mediaType, c.tmdbId);
    if (parental) return answer(reply, parental);
    const itemId = ownableItemId(c.mediaType, c.tmdbId, c.season, c.episode);
    if (!itemId) return message(reply, 400, 'This title is not available in the library.');
    return d.users.run(caller.id, () => {
      const owned = d.store.byUser(caller.id).find((x) => x.tmdbId === c.tmdbId && x.mediaType === c.mediaType && x.status === 'Available'
        && overlaps(c.season, c.episode, x.season, x.episode));
      if (owned) {
        if (d.quota.isOverQuota(caller.id)) return message(reply, 422, 'Your library is over your disk quota. Free some space before renewing.');
        return ok(reply, dto(d.store.renewAvailable(owned.id, d.now())!));
      }
      if (!fitsInQuota(caller.id, c.mediaType, c.tmdbId, c.season, c.episode)) return message(reply, 422, 'Adding this title would exceed your disk quota. Free some space first.');
      const created = d.store.create({
        userId: caller.id, tmdbId: c.tmdbId, mediaType: c.mediaType, title: c.title, posterPath: c.posterPath, releaseDate: c.releaseDate,
        season: c.season, episode: c.episode, status: 'Available', jellyfinItemId: itemId, availableAt: d.now().toISOString(),
      });
      log('user', `${caller.name} added ${created.title} to their library`, caller.name);
      return ok(reply, dto(created));
    });
  });

  /** GET Requests/Mine (:272-280): newest first. */
  r.get('/Requests/Mine', member, (_req, reply, caller) => ok(reply, d.store.byUser(caller.id).map(dto)));

  /** GET Requests/Mine/DownloadStatus (:290-299). */
  r.get('/Requests/Mine/DownloadStatus', member, async (_req, reply, caller) => ok(reply, await d.status.statuses(d.store.byUser(caller.id))));

  /** GET Requests (:307-314): administrators, every request. */
  r.get('/Requests', admin, (_req, reply) => ok(reply, d.store.all().map(dto)));

  /** GET Requests/Ownerships (:323-362): who owns which exact scope, by title then season and episode. */
  r.get('/Requests/Ownerships', admin, async (_req, reply) => {
    const groups = new Map<string, RequestRecord[]>();
    for (const x of d.store.all().filter((y) => y.status === 'Available')) {
      const key = `${x.mediaType}:${x.tmdbId}:${x.season ?? '*'}:${x.episode ?? '*'}`;
      groups.set(key, [...(groups.get(key) ?? []), x]);
    }
    const out = [];
    for (const g of groups.values()) {
      const first = g[0]!;
      const byUser = new Map<string, RequestRecord[]>();
      for (const x of g) byUser.set(x.userId, [...(byUser.get(x.userId) ?? []), x]);
      const owners = [];
      for (const [userId, xs] of byUser) {
        const since = xs.map((x) => x.availableAt).filter((v): v is string => v !== null).sort().at(-1) ?? null;
        owners.push({ Name: await d.directory.name(userId), SinceUtc: since });
      }
      owners.sort((a, b) => ordinalIgnoreCase(a.Name, b.Name));
      out.push({ MediaType: first.mediaType, TmdbId: first.tmdbId, Title: first.title, PosterPath: first.posterPath, Season: first.season, Episode: first.episode, Owners: owners });
    }
    out.sort((a, b) => ordinalIgnoreCase(a.Title, b.Title) || (a.Season ?? 0) - (b.Season ?? 0) || (a.Episode ?? 0) - (b.Episode ?? 0));
    return ok(reply, out);
  });

  /** GET Requests/Media/{mediaType}/{tmdbId:int} (:373-393): newest first; the type matched without regard to case. */
  r.get('/Requests/Media/:mediaType/:tmdbId', admin, async (req, reply) => {
    const { mediaType, tmdbId } = req.params as { mediaType: string; tmdbId: string };
    const id = routeInt(tmdbId);
    if (id === null) return notFound(reply);
    const out = [];
    for (const x of d.store.all().filter((y) => y.tmdbId === id && y.mediaType.toLowerCase() === mediaType.toLowerCase())) {
      out.push({ UserName: await d.directory.name(x.userId), Status: x.status, Season: x.season, Episode: x.episode, RequestedAt: x.requestedAt });
    }
    return ok(reply, out);
  });

  /** GET Requests/All/DownloadStatus (:402-410). */
  r.get('/Requests/All/DownloadStatus', admin, async (_req, reply) => ok(reply, await d.status.statuses(d.store.all())));

  // DecideAsync (:879-898): no state guard; Approve sends it to the backend (Deny withdraws nothing, 1-demandes §20 B 5).
  const decide = (status: RequestStatus) => (req: FastifyRequest, reply: FastifyReply, caller: Caller) => {
    const id = guidParam(req);
    const updated = d.store.updateStatus(id, status, caller.id);
    if (!updated) return notFound(reply);
    void d.notifications.requestEvent(updated, status === 'Approved' ? 'Approved' : 'Denied').catch(() => undefined);
    if (status === 'Approved') void d.dispatcher.dispatch(updated).catch(() => undefined);
    return ok(reply, dto(updated));
  };
  r.post('/Requests/:id/Approve', admin, decide('Approved'));
  r.post('/Requests/:id/Deny', admin, decide('Denied'));

  /** POST Requests/{id}/RequestDeletion (:450-465). */
  r.post('/Requests/:id/RequestDeletion', member, (req, reply, caller) => {
    const updated = d.store.requestDeletion(guidParam(req), caller.id);
    if (!updated) return notFound(reply);
    log('user', `${caller.name} requested deletion of ${updated.title}`, caller.name);
    return ok(reply, dto(updated));
  });

  /** POST Requests/{id}/CancelDeletion (:477-506): 409 at one minute or less before the deadline. */
  r.post('/Requests/:id/CancelDeletion', member, (req, reply, caller) => {
    const id = guidParam(req);
    const existing = d.store.get(id);
    if (!existing || existing.userId !== caller.id || existing.deletionRequestedAt === null) return notFound(reply);
    const deadline = Date.parse(existing.deletionRequestedAt) + (d.settings.get('DeletionRetentionHours') as number) * 3600_000;
    if (deadline - d.now().getTime() <= 60_000) return message(reply, 409, 'Too late to cancel - the deletion is imminent.');
    const updated = d.store.cancelDeletion(id, caller.id);
    if (!updated) return notFound(reply);
    log('user', `${caller.name} cancelled deletion of ${updated.title}`, caller.name);
    return ok(reply, dto(updated));
  });

  /**
   * POST Requests/{id}/Renew (ViewLok's own, 22/10/2026: a series or a season could not be renewed): one ownership of
   * the member (Available, no deletion asked) kept for a new period, as Claim renews a film; « Mes médias » renews a
   * season or a series ownership by ownership. 404 for anything else; 422 while the member is strictly over quota (as Claim).
   */
  r.post('/Requests/:id/Renew', member, (req, reply, caller) => {
    const id = guidParam(req);
    return d.users.run(caller.id, () => {
      const existing = d.store.get(id);
      if (!existing || existing.userId !== caller.id || existing.status !== 'Available' || existing.deletionRequestedAt !== null) return notFound(reply);
      if (d.quota.isOverQuota(caller.id)) return message(reply, 422, 'Your library is over your disk quota. Free some space before renewing.');
      const updated = d.store.renewAvailable(id, d.now());
      return updated ? ok(reply, dto(updated)) : notFound(reply);
    });
  });

  /**
   * POST Requests/{id}/Cancel (:518-538): the member's own only (an administrator too), erased
   * first, then withdrawn from the backend in the background when it may have reached it (lesson 15).
   */
  r.post('/Requests/:id/Cancel', member, (req, reply, caller) => {
    const id = guidParam(req);
    const existing = d.store.get(id);
    const cancelled = d.store.cancel(id, caller.id);
    if (cancelled && existing && (existing.status === 'Approved' || existing.dispatchedAt !== null)) void d.dispatcher.cancel(existing);
    return cancelled ? noContent(reply) : notFound(reply);
  });

  /** POST Requests/{id}/Retry (:551-582): administrators, or members when AllowUserRetrySearch; any request for an administrator. */
  r.post('/Requests/:id/Retry', member, async (req, reply, caller) => {
    const id = guidParam(req);
    if (!caller.isAdmin && d.settings.get('AllowUserRetrySearch') !== true) return reply.code(403).send();
    const existing = d.store.get(id);
    if (!existing || (!caller.isAdmin && existing.userId !== caller.id)) return notFound(reply);
    if (existing.status !== 'Approved') return message(reply, 409, 'Only an approved request can be retried.');
    if (!isRetriable(existing, d.now())) return message(reply, 409, 'This title is not out yet: it is searched for on its release date.');
    await d.dispatcher.retry(existing);
    return ok(reply, dto(d.store.get(id) ?? existing));
  });

  /**
   * POST Requests/{id}/Torrent { Source } (ViewLok's own, 28/10/2026): an administrator's torrent for a show request - its
   * page at the indexer or its hash -, the request's season of it fetched and handed to Sonarr (servarr/pack-fallback.ts).
   * What happened, always 200 once the request exists.
   */
  r.post('/Requests/:id/Torrent', admin, async (req, reply) => {
    const id = guidParam(req);
    const source = stringField(body(req), 'Source');
    if (!d.packs) return notFound(reply);
    if (!source?.trim()) return message(reply, 400, 'A torrent\'s page or hash is required.');
    const outcome = await d.packs.give(id, source);
    return outcome ? ok(reply, packOutcomeDto(outcome)) : notFound(reply);
  });

  /**
   * ViewLok's own (29/10/2026): its torrents at the torrent client (its account there sees ViewLok's alone), each step apart, tied to
   * the request it serves; paused, resumed (a failed one tried again), deleted (through its *arr, which looks for
   * another release; else at the client with its files).
   */
  const hashParam = (req: FastifyRequest) => String((req.params as { hash?: unknown }).hash ?? '').toLowerCase();
  const HASH = /^[0-9a-f]{40}$/;
  r.get('/Torrents', admin, async (_req, reply) => (d.downloads ? ok(reply, await d.downloads.list()) : notFound(reply)));
  for (const [path, action] of [['Stop', 'stop'], ['Start', 'start']] as const) {
    r.post(`/Torrents/:hash/${path}`, admin, async (req, reply) => {
      const hash = hashParam(req);
      if (!d.downloads || !HASH.test(hash)) return notFound(reply);
      const done = await d.downloads.act(hash, action).catch(() => null);
      if (done === null) return message(reply, 502, 'The torrent client did not answer.');
      return done === true ? ok(reply, await d.downloads.list()) : notFound(reply);
    });
  }
  r.post('/Torrents/:hash/Delete', admin, async (req, reply) => {
    const hash = hashParam(req);
    if (!d.downloads || !HASH.test(hash)) return notFound(reply);
    const outcome = await d.downloads.remove(hash);
    if (outcome === 'not-found' || outcome === 'not-configured') return notFound(reply);
    if (outcome === 'failed') return message(reply, 502, 'The torrent client or the *arr did not answer.');
    return ok(reply, { Outcome: outcome, ...(await d.downloads.list()) });
  });

  /** POST Requests/RetryAll (:592-617); the titles not out yet left alone (dispatcher.retry). */
  r.post('/Requests/RetryAll', admin, async (_req, reply) => {
    const now = d.now();
    const candidates = d.store.all().filter((x) => isRetriable(x, now));
    let retried = 0;
    for (const x of candidates) if (await d.dispatcher.retry(x)) retried++;
    return ok(reply, { Retried: retried, Failed: candidates.length - retried, Total: candidates.length });
  });

  /** POST Requests/{id}/Delete (:627-641): the record only, neither backend nor file. */
  r.post('/Requests/:id/Delete', admin, (req, reply) => {
    const id = guidParam(req);
    if (!d.store.get(id)) return notFound(reply);
    d.store.delete(id);
    return noContent(reply);
  });

  /** POST Requests/{id}/DeleteMedia (:653-668): flagged; the deletion task removes the media after the retention. */
  r.post('/Requests/:id/DeleteMedia', admin, (req, reply, caller) => {
    const updated = d.store.adminFlagDeletion(guidParam(req));
    if (!updated) return notFound(reply);
    log('admin', `${caller.name} flagged "${updated.title}" for media deletion`, caller.name);
    return ok(reply, dto(updated));
  });

  /**
   * POST Requests/{id}/Edit (:680-694): no guard; a missing Status is Pending (the enum's
   * default, 1-demandes §20 B 7, reproduced); nothing sent, nothing notified.
   */
  r.post('/Requests/:id/Edit', admin, (req, reply) => {
    const id = guidParam(req);
    const b = body(req);
    if (b === null) return message(reply, 400, 'A payload is required.');
    const status = statusField(b, 'Status') ?? 'Pending';
    const updated = d.store.adminUpdate(id, status, intField(b, 'Season') ?? null, intField(b, 'Episode') ?? null, dateField(b, 'DesiredAt') ?? null);
    return updated ? ok(reply, dto(updated)) : notFound(reply);
  });

  /**
   * POST Requests/{id}/Link (ViewLok's, 01/11/2026), { ItemId }: the library's title that answers the request - a movie,
   * a series for a show. Its TMDB id becomes the request's, then the requests of that title become available as an
   * arrival makes them: told, linked, kept (link.ts).
   */
  r.post('/Requests/:id/Link', admin, async (req, reply, caller) => {
    if (!d.link) return notFound(reply);
    const id = guidParam(req);
    const itemId = normalizeId(stringField(body(req), 'ItemId') ?? '');
    if (itemId === null) return message(reply, 400, 'An item is required.');
    const result = await d.link(id, itemId, caller);
    if (!result.ok) return message(reply, result.status, result.message);
    log('user', `${caller.name} linked ${result.record.title} to a library item${result.previousTmdbId ? ` (was TMDB ${result.previousTmdbId})` : ''}`, caller.name);
    return ok(reply, dto(result.record));
  });

  /** POST Requests/ForUser (:708-717). */
  r.post('/Requests/ForUser', admin, async (req, reply) => {
    const b = body(req);
    const target = guidField(b, 'UserId');
    const result = await d.creator.createOnBehalf(target === EMPTY_GUID ? null : target, readCreateRequest(b), statusField(b, 'Status') ?? null);
    return answer(reply, result);
  });

  /** POST Requests/ForChild (:733-751): the request is the child's (lesson: a child does not request, a parent does). */
  r.post('/Requests/ForChild', member, async (req, reply, caller) => {
    const b = body(req);
    if (b === null) return message(reply, 400, 'A request is required.');
    return answer(reply, await d.creator.createForChild(caller.id, guidField(b, 'ChildId'), readCreateRequest(b)));
  });

  /**
   * POST Requests/AssignOwner (:763-837): a title already in the library to a member, without
   * quota nor parental check; renewed when owned; the member's bell only.
   */
  r.post('/Requests/AssignOwner', admin, async (req, reply, caller) => {
    const b = body(req);
    const c = readCreateRequest(b);
    if (b === null || !c.title.trim()) return message(reply, 400, 'A title is required.');
    if (!isValidMediaType(c.mediaType)) return message(reply, 400, "The 'mediaType' must be 'movie' or 'tv'.");
    const target = guidField(b, 'UserId');
    if (target === EMPTY_GUID) return message(reply, 400, 'A target user is required.');
    const grant = await d.ownership.giveOne(target, { ...c, episode: c.episode });
    if (!grant) return message(reply, 400, 'This title is not available in the library.');
    if (grant.created) log('user', `${caller.name} assigned ${grant.record.title} to ${await d.directory.name(target)}`, caller.name);
    return ok(reply, dto(grant.record));
  });

  // ---- Ownership/… (JellyCrowd 1.9: the « Appartenance » screen)

  /** GET Ownership: the library's movies and seasons with their owners. */
  r.get('/Ownership', admin, async (_req, reply) => ok(reply, await d.ownership.list()));

  // OwnershipChangeDto: the members and the media; refused without either, or past MAX_OWNERSHIP_PAIRS.
  const readChange = (b: unknown): { userIds: string[]; media: OwnershipMedia[] } | string => {
    const users = field(b, 'UserIds');
    const media = field(b, 'Media');
    const userIds = (Array.isArray(users) ? users : []).map((u, i) => {
      const id = typeof u === 'string' ? normalizeId(u) : null;
      if (id === null) throw new BindingError(`UserIds[${i}]`);
      return id;
    }).filter((id) => id !== EMPTY_GUID);
    if (userIds.length === 0) return 'At least one member is required.';
    if (!Array.isArray(media) || media.length === 0) return 'At least one media is required.';
    if (userIds.length * media.length > MAX_OWNERSHIP_PAIRS) return `Too many members × media at once (${MAX_OWNERSHIP_PAIRS} at most).`;
    return {
      userIds,
      media: media.map((m) => ({
        mediaType: stringField(m, 'MediaType') ?? '', tmdbId: intField(m, 'TmdbId') ?? 0, title: stringField(m, 'Title') ?? '',
        posterPath: stringField(m, 'PosterPath') ?? null, season: intField(m, 'Season') ?? null, episode: intField(m, 'Episode') ?? null,
        releaseDate: stringField(m, 'ReleaseDate') ?? null,
      })),
    };
  };
  const changeDto = (c: { given: number; alreadyOwned: number; removed: number; notOwned: number; failed: number }) =>
    ({ Given: c.given, AlreadyOwned: c.alreadyOwned, Removed: c.removed, NotOwned: c.notOwned, Failed: c.failed });

  /** POST Ownership/Give: media of the library to members (told, as AssignOwner; one owned already is renewed). */
  r.post('/Ownership/Give', admin, async (req, reply, caller) => {
    const change = readChange(body(req));
    if (typeof change === 'string') return message(reply, 400, change);
    return ok(reply, changeDto(await d.ownership.give(change.userIds, change.media, caller.name)));
  });

  /** POST Ownership/Remove: media taken away from members, silently (quota freed, files kept). */
  r.post('/Ownership/Remove', admin, async (req, reply, caller) => {
    const change = readChange(body(req));
    if (typeof change === 'string') return message(reply, 400, change);
    return ok(reply, changeDto(await d.ownership.remove(change.userIds, change.media, caller.name)));
  });

  // ---- Quota/… (QuotaController.cs)

  /** GET Quota/Me (:52-69): ReservedBytes 0 for a member - an upper bound, shown to administrators only (lesson 25). */
  r.get('/Quota/Me', member, (_req, reply, caller) => {
    const info = d.quota.usage(caller.id);
    if (!caller.isAdmin) info.ReservedBytes = 0;
    return ok(reply, info);
  });

  /** GET Quota/All (:77-105): every member with a request, one size lookup per title. */
  r.get('/Quota/All', admin, (_req, reply) => {
    const userIds = [...new Set(d.store.all().map((x) => x.userId))];
    const usages = d.quota.usages(userIds);
    return ok(reply, userIds.map((userId) => {
      const u = usages.get(userId)!;
      return { UserId: userId, UsedBytes: u.UsedBytes, ReservedBytes: u.ReservedBytes, QuotaBytes: u.QuotaBytes, Unlimited: u.Unlimited, Tier: u.Tier };
    }));
  });

  /**
   * GET Quota/MyMedia (:113-156): the member's owned titles, their size, how many own the same
   * media (a count only), the deletion and expiry times - the expiry with the member's own time
   * since 20/10/2026 (keep.ts; JellyCrowd: MediaExpiryDays for everyone, children included).
   */
  r.get('/Quota/MyMedia', member, async (_req, reply, caller) => {
    const all = d.store.all();
    const s = d.settings.all();
    const retentionHours = s.DeletionRetentionHours as number;
    // The member's own time (keep.ts, 20/10/2026), the films' or the series' (11/12/2026).
    const expiryDays = (kind: string) => (d.keep ? d.keep.daysOf(caller.id, kind === 'tv' ? 'tv' : 'movie') : s.MediaExpiryDays as number);
    const owners = all.filter((x) => x.status === 'Available');
    // Unreadable (hardly), the requests alone.
    const more = d.moreMedia ? await d.moreMedia(caller.id).catch(() => [] as object[]) : [];
    return ok(reply, [...all.filter((x) => x.userId === caller.id && x.status === 'Available').map((x) => ({
      RequestId: x.id, MediaType: x.mediaType, TmdbId: x.tmdbId, Title: x.title, PosterPath: x.posterPath, Season: x.season, Episode: x.episode,
      // What its row opens: a series' row is the series, whatever part of it is owned (29/12/2026).
      JellyfinItemId: d.index.findItemId(x.mediaType, x.tmdbId) ?? x.jellyfinItemId, SizeBytes: d.index.getSizeBytes(x.mediaType, x.tmdbId, x.season, x.episode),
      OwnerCount: new Set(owners.filter((o) => o.tmdbId === x.tmdbId && o.mediaType === x.mediaType && overlaps(x.season, x.episode, o.season, o.episode)).map((o) => o.userId)).size,
      DeletionRequestedAt: x.deletionRequestedAt,
      DeletionAt: x.deletionRequestedAt === null ? null : new Date(Date.parse(x.deletionRequestedAt) + retentionHours * 3600_000).toISOString(),
      ExpiresAt: x.availableAt === null ? null : isoOrNull(expiryAt(d.settings, x.availableAt, expiryDays(x.mediaType))),
      ...shelfOf(x),
    })), ...more]);
  });

  /**
   * GET Quota/Keep (ViewLok's own, 20/10/2026): how long the member's media are kept, their choice, what they may
   * choose (keep.ts), the films' at the top and the series' in Series (11/12/2026). POST Quota/Keep {Days, Kind}: their
   * choice for 'movie' (the default, an older app's) or 'tv', null for the general time; 400 for a time not offered or a
   * member who may not choose (a child, or nothing lapses).
   */
  r.get('/Quota/Keep', member, (_req, reply, caller) => (d.keep ? ok(reply, d.keep.view(caller.id)) : notFound(reply)));
  r.post('/Quota/Keep', member, (req, reply, caller) => {
    if (!d.keep) return notFound(reply);
    const { Days: days, Kind: kind = 'movie' } = (body(req) as { Days?: unknown; Kind?: unknown } | undefined) ?? {};
    if (days !== null && (typeof days !== 'number' || !Number.isInteger(days))) return message(reply, 400, 'Days: a whole number of days, or null.');
    if (kind !== 'movie' && kind !== 'tv') return message(reply, 400, "Kind: 'movie' or 'tv'.");
    if (!d.keep.choose(caller.id, days, kind)) return message(reply, 400, 'This time cannot be chosen.');
    return ok(reply, d.keep.view(caller.id));
  });

  // ---- Children/… (ChildrenController.cs)

  /**
   * GET Children/Mine (:65-87): each child of the caller with their wish list, their requests
   * and their quota - ReservedBytes left in (1-demandes §20 B 14, reproduced).
   */
  r.get('/Children/Mine', member, async (_req, reply, caller) => {
    const out = [];
    for (const child of d.members.childrenOf(caller.id)) {
      out.push({
        UserId: child.userId, Name: await d.directory.name(child.userId), MaxAge: child.maxAge,
        Wishlist: d.watchlist.mine(child.userId), Requests: d.store.byUser(child.userId).map(dto), Quota: d.quota.usage(child.userId),
      });
    }
    return ok(reply, out);
  });
}

/** StringComparer.OrdinalIgnoreCase: by UTF-16 code units of the upper-cased strings. */
export function ordinalIgnoreCase(a: string, b: string): number {
  const x = a.toUpperCase();
  const y = b.toUpperCase();
  return x < y ? -1 : x > y ? 1 : 0;
}
