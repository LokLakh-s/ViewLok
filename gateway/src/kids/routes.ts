// The child accounts' endpoints, ViewLok's own (nginx exposes them under /lokview-api/, prefix
// stripped), with the gateway's error contract ({ Error, Message }, errors.ts). The app calls them
// with its usual Jellyfin header (device and token). What JellyCrowd 1.6 already serves keeps its
// route: "Mes enfants" is Children/Mine, a request for a child is Requests/ForChild.
//
//   GET    /kids/me                         who the caller is: a child (and whose), their children, their code, whom to go back to
//   GET    /kids/eligibility                ?mediaType=movie|tv&tmdbId=: which of the caller's children a title suits
//   PUT    /kids/pin                        { Pin, CurrentPin? }: the caller's parent code (4 digits)
//   POST   /kids/:childId/session           the child's profile on this device (the parent's session ends; a code needed)
//   POST   /kids/return                     { Pin }: from the child's profile back to the parent who handed the device over
//   GET    /kids/admin                      administrators: children, parents, the Enfants library
//   PUT    /kids/admin/settings             { LibraryId }: the Enfants library
//   POST   /kids/admin/children             a child: created ({ Name }) or an existing account ({ ExistingUserId })
//   PATCH  /kids/admin/children/:childId    its parents, age, provider account, quota
//   DELETE /kids/admin/children/:childId    deletes it, its Jellyfin account with it (decided 02/10/2026)
//   DELETE /kids/admin/pins/:parentId       forgets a parent's code (forgotten: they choose a new one)
//
// Until ViewLok acts (LOKVIEW_ACTIVE), JellyCrowd manages the child accounts: what would change a Jellyfin
// account or session (the administration's writes, a switch to a child) is refused (lokview_inactive). Going
// back to the parent never is: a device handed over before ViewLok stopped acting must come back.

import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { errorBody, ERRORS, SignInError, type ErrorCode } from '../errors.js';
import { normalizeIp } from '../net.js';
import { RateLimiter } from '../ratelimit.js';
import {
  adminOverview, caller, childOf, createChild, deleteChild, eligibilityFor, openChildProfile, parseChildChanges, parseChildForm, profile,
  requireAdmin, resetParentPin, returnToParent, setLibrary, setParentPin, updateChild, type KidsContext,
} from './service.js';

function fail(reply: FastifyReply, code: ErrorCode): FastifyReply {
  return reply.code(ERRORS[code][0]).send(errorBody(code));
}

const childIdOf = (req: FastifyRequest) => String((req.params as { childId?: string }).childId ?? '');

export function registerKidsRoutes(app: FastifyInstance, ctx: KidsContext, limits: { max: number; windowMs: number }): void {
  const limiter = new RateLimiter(limits.max, limits.windowMs);
  // Opening a profile opens a Jellyfin session, and a code typed is a guess: half the general rate (10 a minute
  // by default, per address, which a family's devices share behind one box). Guessing is stopped by the code's
  // own lockout (kids/pin.ts: five wrong codes in a row, 15 min); a third of that let one typo, after choosing a
  // code and switching, block the way back for a minute (seen in the real test, e2e/kids_e2e.py).
  const sessionLimiter = new RateLimiter(Math.max(1, Math.round(limits.max / 2)), limits.windowMs);

  const limited = (which: RateLimiter) => async (req: FastifyRequest, reply: FastifyReply) => {
    const wait = which.hit(normalizeIp(req.ip));
    if (wait > 0) {
      req.log.info('child accounts: rate limited');
      reply.header('retry-after', String(wait));
      return fail(reply, 'rate_limited');
    }
  };

  /** Runs a handler; a refusal with a code becomes its answer. */
  const handle = (run: (req: FastifyRequest, log: FastifyBaseLogger) => Promise<unknown>) =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        const body = await run(req, req.log);
        if (body === undefined) return reply.code(204).send();
        return reply.type('application/json; charset=utf-8').send(body);
      } catch (err) {
        if (err instanceof SignInError) return fail(reply, err.code);
        throw err;
      }
    };

  const opts = { onRequest: limited(limiter) };
  const who = (req: FastifyRequest, log: FastifyBaseLogger) => caller(ctx, log, req.headers.authorization);
  const admin = async (req: FastifyRequest, log: FastifyBaseLogger) => {
    const user = await who(req, log);
    requireAdmin(log, user);
    return user;
  };
  const acting = (log: FastifyBaseLogger) => {
    if (ctx.config.active) return;
    log.info('child accounts: refused, ViewLok does not act yet (LOKVIEW_ACTIVE off)');
    throw new SignInError('lokview_inactive');
  };
  const invalid = (log: FastifyBaseLogger, what: string): never => {
    log.info(`child accounts: malformed ${what}`);
    throw new SignInError('invalid_request');
  };

  app.get('/kids/me', opts, handle(async (req, log) => profile(ctx, log, await who(req, log), req.headers.authorization)));

  // A code typed is a guess: as scarce as a sign-in (the store also locks it after five wrong ones).
  app.put('/kids/pin', { onRequest: limited(sessionLimiter) }, handle(async (req, log) => {
    const user = await who(req, log);
    const b = (req.body ?? {}) as { Pin?: unknown; CurrentPin?: unknown };
    setParentPin(ctx, log, user, b.Pin, b.CurrentPin);
    return undefined;
  }));

  app.post('/kids/return', { onRequest: limited(sessionLimiter) }, handle(async (req, log) => {
    const child = await who(req, log);
    const back = await returnToParent(ctx, log, child, req.headers.authorization!, (req.body as { Pin?: unknown } | null)?.Pin);
    return { Session: back.session, DeviceId: back.deviceId };
  }));

  app.get('/kids/eligibility', opts, handle(async (req, log) => {
    const user = await who(req, log);
    const q = req.query as { mediaType?: string; tmdbId?: string };
    const tmdbId = Number(q.tmdbId);
    if ((q.mediaType !== 'movie' && q.mediaType !== 'tv') || !Number.isInteger(tmdbId) || tmdbId <= 0) invalid(log, 'eligibility query');
    return eligibilityFor(ctx, log, user, q.mediaType!, tmdbId);
  }));

  app.post('/kids/:childId/session', { onRequest: limited(sessionLimiter) }, handle(async (req, log) => {
    const parent = await who(req, log);
    acting(log);
    const child = childOf(ctx, log, parent, childIdOf(req));
    const opened = await openChildProfile(ctx, log, parent, req.headers.authorization!, child);
    return { Session: opened.session, DeviceId: opened.deviceId };
  }));

  app.get('/kids/admin', opts, handle(async (req, log) => {
    await admin(req, log);
    return adminOverview(ctx, log);
  }));

  app.put('/kids/admin/settings', opts, handle(async (req, log) => {
    await admin(req, log);
    acting(log);
    const libraryId = (req.body as { LibraryId?: unknown } | null)?.LibraryId;
    if (typeof libraryId !== 'string' || !libraryId) invalid(log, 'settings');
    const failed = await setLibrary(ctx, log, libraryId as string);
    return { ...(await adminOverview(ctx, log)), FailedChildren: failed };
  }));

  app.post('/kids/admin/children', opts, handle(async (req, log) => {
    await admin(req, log);
    acting(log);
    const form = parseChildForm(req.body) ?? invalid(log, 'new child');
    const userId = await createChild(ctx, log, form);
    return { UserId: userId, ...(await adminOverview(ctx, log)) };
  }));

  app.patch('/kids/admin/children/:childId', opts, handle(async (req, log) => {
    await admin(req, log);
    acting(log);
    const changes = parseChildChanges(req.body) ?? invalid(log, 'child changes');
    await updateChild(ctx, log, childIdOf(req), changes);
    return adminOverview(ctx, log);
  }));

  app.delete('/kids/admin/pins/:parentId', opts, handle(async (req, log) => {
    await admin(req, log);
    resetParentPin(ctx, log, String((req.params as { parentId?: string }).parentId ?? ''));
    return adminOverview(ctx, log);
  }));

  app.delete('/kids/admin/children/:childId', opts, handle(async (req, log) => {
    await admin(req, log);
    acting(log);
    await deleteChild(ctx, log, childIdOf(req));
    return adminOverview(ctx, log);
  }));
}
