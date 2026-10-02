// Downloads (asked 20/10/2026): a member allowed to download (Jellyfin's EnableContentDownloading, ticked in
// Utilisateurs) gets an item's file as it is, at most DownloadsPerDay files a day (Paris time) and DownloadSpeedMBps
// for all their downloads together; administrators have no limit. Two doors, one rule:
//   GET  /Downloads/Jellyfin/{itemId}   Jellyfin's own "Télécharger" (jellyfin-web, the Jellyfin apps): the proxy
//        before Jellyfin may send its /Items/{id}/Download here, with the app's credentials (its
//        Authorization header, or the ApiKey of jellyfin-web's link: Jellyfin 12.1 refuses the older api_key);
//   POST /Downloads/Ticket {ItemId}     ViewLok's button: a link without the member's token in it, good for a day
//        (resumed downloads), to GET /Downloads/File/{ticket}; also says how many files are left today.
// The file comes from Jellyfin, asked with the member's own credentials: Jellyfin checks the right and the access to
// the item, and serves the ranges. A file counts when Jellyfin starts sending it; the same one again that day is free.

import { randomBytes } from 'node:crypto';
import { pipeline, Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { tokenOf, type Caller, type CallerResolver } from '../api/caller.js';
import { bare, body, field, message, notFound, ok, problem, query } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { Db } from '../db.js';
import { normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { SettingsStore } from '../settings.js';
import { SpeedLimiter, throttled } from './speed.js';
import { DownloadStore } from './store.js';

/** How long a ticket's link works: a day, for a download resumed later. */
const TICKET_MS = 24 * 3600_000;
const MAX_TICKETS = 2000;
/** Jellyfin's headers a download keeps (its name, size, the range served). */
const PASSED_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'content-disposition', 'last-modified', 'etag'];

type Refusal = 'not_allowed' | 'daily_limit';

interface Ticket {
  authorization: string;
  itemId: string;
  expires: number;
}

export interface DownloadDeps {
  db: Db;
  jellyfin: JellyfinClient;
  callers: CallerResolver;
  settings: SettingsStore;
  log: FastifyBaseLogger;
  now: () => Date;
  limiter?: SpeedLimiter;
}

export class Downloads {
  readonly store: DownloadStore;
  private readonly limiter: SpeedLimiter;
  private readonly tickets = new Map<string, Ticket>();

  constructor(private readonly d: DownloadDeps) {
    this.store = new DownloadStore(d.db, d.now);
    this.limiter = d.limiter ?? new SpeedLimiter();
  }

  /** The files the member can still start today; null: no limit (an administrator, or none set). */
  left(caller: Caller): number | null {
    const limit = this.d.settings.get('DownloadsPerDay') as number;
    if (caller.isAdmin || limit <= 0) return null;
    return Math.max(0, limit - this.store.count(caller.id));
  }

  /** Why the member cannot start this file now, or null: their right, then the day's number. */
  refusal(caller: Caller, itemId: string): Refusal | null {
    // An administrator's right is Jellyfin's to judge.
    if (!caller.isAdmin && caller.policy.EnableContentDownloading !== true) return 'not_allowed';
    return this.left(caller) === 0 && !this.store.has(caller.id, itemId) ? 'daily_limit' : null;
  }

  /** A link's ticket for this file, with the member's credentials kept in memory only (a restart forgets them). */
  ticket(authorization: string, itemId: string): string {
    const now = this.d.now().getTime();
    for (const [k, t] of this.tickets) if (t.expires <= now) this.tickets.delete(k);
    while (this.tickets.size >= MAX_TICKETS) this.tickets.delete(this.tickets.keys().next().value!);
    const id = randomBytes(24).toString('base64url');
    this.tickets.set(id, { authorization, itemId, expires: now + TICKET_MS });
    return id;
  }

  /** The ticket's file and credentials, or null: unknown or out of date. */
  redeem(id: string): Ticket | null {
    const t = this.tickets.get(id);
    return t && t.expires > this.d.now().getTime() ? t : null;
  }

  /** The member's speed, bytes a second; 0: as fast as it goes. */
  private rate(caller: Caller): number {
    return caller.isAdmin ? 0 : (this.d.settings.get('DownloadSpeedMBps') as number) * 1_000_000;
  }

  /** Sends the file from Jellyfin, counted and at the member's speed, or the refusal. */
  async serve(req: FastifyRequest, reply: FastifyReply, o: { caller: Caller; authorization: string; itemId: string; via: 'jellyfin' | 'lokview' }) {
    const { caller, itemId, via } = o;
    const refused = this.refusal(caller, itemId);
    if (refused) {
      this.d.log.info({ download: { user: caller.name, itemId, via, refused } }, 'download refused');
      return refused === 'not_allowed' ? bare(reply, 403) : message(reply, 429, 'The day\'s number of downloads is reached; try again tomorrow.');
    }
    const head = req.method === 'HEAD';
    const abort = new AbortController();
    reply.raw.on('close', () => abort.abort());
    const header = (name: string) => (typeof req.headers[name] === 'string' ? (req.headers[name] as string) : undefined);
    let upstream: Response;
    try {
      upstream = await this.d.jellyfin.download(itemId, o.authorization, { method: head ? 'HEAD' : 'GET', range: header('range'), ifRange: header('if-range'), signal: abort.signal });
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'download: Jellyfin could not be reached');
      return problem(reply, 503, 'Jellyfin cannot be reached; try again later.');
    }
    reply.code(upstream.status);
    for (const h of PASSED_HEADERS) {
      const v = upstream.headers.get(h);
      if (v) reply.header(h, v);
    }
    // HEAD: Jellyfin 12.1 answers 405 (checked 20/10/2026); passed on as it is.
    if (head || !upstream.body) return reply.send();
    // Jellyfin's refusal (no right, no such item, a range it cannot serve) as it is.
    if (upstream.status !== 200 && upstream.status !== 206) return reply.send(Buffer.from(await upstream.arrayBuffer()));

    if (this.store.record(caller.id, itemId)) {
      const limit = this.d.settings.get('DownloadsPerDay') as number;
      this.d.log.info({ download: { user: caller.name, itemId, via, today: this.store.count(caller.id), limit: caller.isAdmin ? 0 : limit } }, 'download started');
    }
    const out = pipeline(Readable.fromWeb(upstream.body as WebReadableStream<Uint8Array>), throttled(this.limiter, caller.id, () => this.rate(caller)), (err) => {
      if (err && !abort.signal.aborted) req.log.warn({ err: err.message }, 'download: cut short');
    });
    return reply.send(out);
  }
}

/** A download link's credentials: the app's MediaBrowser header, else jellyfin-web's ApiKey (as a header). */
function credentials(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  if (tokenOf(header)) return header!;
  const key = query(req, 'ApiKey');
  return key && /^[\w-]+$/.test(key) ? `MediaBrowser Token="${key}"` : null;
}

export function downloadRoutes(app: FastifyInstance, r: Router, downloads: Downloads, callers: CallerResolver) {
  const who = async (req: FastifyRequest, reply: FastifyReply, authorization: string): Promise<Caller | null> => {
    try {
      const caller = await callers.resolve(authorization);
      if (!caller) bare(reply, 401);
      else req.lvUser = caller.name;
      return caller;
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'download: Jellyfin could not tell who calls');
      problem(reply, 503, 'Jellyfin cannot be reached; try again later.');
      return null;
    }
  };

  // Jellyfin's door (nginx: /Items/{id}/Download).
  app.get<{ Params: { itemId: string } }>('/Downloads/Jellyfin/:itemId', async (req, reply) => {
    const itemId = normalizeId(req.params.itemId);
    if (!itemId) return notFound(reply);
    const authorization = credentials(req);
    if (!authorization) return bare(reply, 401);
    const caller = await who(req, reply, authorization);
    return caller ? downloads.serve(req, reply, { caller, authorization, itemId, via: 'jellyfin' }) : reply;
  });

  // ViewLok's button: its link, and what is left today (after this file).
  r.post('/Downloads/Ticket', { access: 'member' }, (req, reply, caller) => {
    const itemId = normalizeId(String(field(body(req), 'ItemId') ?? ''));
    if (!itemId) return message(reply, 400, 'ItemId is required.');
    const refused = downloads.refusal(caller, itemId);
    if (refused === 'not_allowed') return message(reply, 403, 'This account may not download.');
    if (refused === 'daily_limit') return message(reply, 429, 'The day\'s number of downloads is reached; try again tomorrow.');
    const left = downloads.left(caller);
    const counted = downloads.store.has(caller.id, itemId);
    return ok(reply, {
      Path: `Downloads/File/${downloads.ticket(req.headers.authorization!, itemId)}`,
      Left: left === null ? null : counted ? left : Math.max(0, left - 1),
    });
  });

  app.get<{ Params: { ticket: string } }>('/Downloads/File/:ticket', async (req, reply) => {
    const ticket = downloads.redeem(req.params.ticket);
    if (!ticket) return notFound(reply);
    // Who it is now: a right taken back or a session ended since stops the link.
    const caller = await who(req, reply, ticket.authorization);
    return caller ? downloads.serve(req, reply, { caller, authorization: ticket.authorization, itemId: ticket.itemId, via: 'lokview' }) : reply;
  });
}
