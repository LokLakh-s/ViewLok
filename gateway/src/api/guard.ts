// What stands in front of every member and admin route, in JellyCrowd's order:
//   1. who calls ([Authorize]): a refused or missing token is a bare 401;
//   2. administrators only ([Authorize(Policy = "RequiresElevation")]): a member gets a bare 403;
//   3. the visibility filter (JC/Api/PluginVisibilityFilter.cs:33-52): with HiddenFromUsers, a
//      member without PluginAccess gets a bare 403; so does, since 03/10, a member whose PluginAccess
//      is false without it (JellyCrowd let them through; the app hides the features from them);
//   4. the rate limit (JC/Api/RateLimitFilter.cs:38-71, JC/Services/RateLimiter.cs:23-47): per
//      member and per minute, writes and reads counted apart, administrators exempt, a bare 429.
// Filters 3 and 4 apply to the controllers JellyCrowd put them on (2-membres §1.1).

import type { FastifyBaseLogger, FastifyReply, FastifyRequest } from 'fastify';
import { JellyfinError } from '../jellyfin.js';
import type { MemberPolicy } from '../members/policy.js';
import type { SettingsStore } from '../settings.js';
import type { Caller, CallerResolver } from './caller.js';
import { bare, BindingError, problem } from './http.js';

const WINDOW_MS = 60_000;

/**
 * JellyCrowd's limiter: a queue of hit times per key; times older than the window leave it; a
 * full queue refuses without recording the refused hit. Idle keys are forgotten once a window
 * (JellyCrowd kept them forever; the answers are the same).
 */
export class MemberRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private lastSweep = 0;

  constructor(private readonly now: () => number = Date.now) {}

  tryAcquire(key: string, max: number): boolean {
    if (max <= 0) return true;
    const now = this.now();
    this.sweep(now);
    const cutoff = now - WINDOW_MS;
    const queue = (this.hits.get(key) ?? []).filter((t) => t >= cutoff);
    if (queue.length >= max) {
      this.hits.set(key, queue);
      return false;
    }
    queue.push(now);
    this.hits.set(key, queue);
    return true;
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < WINDOW_MS) return;
    this.lastSweep = now;
    for (const [key, times] of this.hits) if (!times.some((t) => t >= now - WINDOW_MS)) this.hits.delete(key);
  }
}

export type Access = 'anonymous' | 'member' | 'admin';

export interface GuardContext {
  callers: CallerResolver;
  policy: MemberPolicy;
  settings: SettingsStore;
  limiter: MemberRateLimiter;
  log: FastifyBaseLogger;
  /** After a member is known, before their route: housekeeping in their name (social/playlists.ts, sweep); never waited for. */
  afterCaller?(caller: Caller, authorization: string): void;
}

export interface RouteOptions {
  access: Access;
  /** The visibility and rate-limit filters of JellyCrowd's member controllers. */
  filters?: boolean;
  /** The body's largest size, for a route that carries a picture (the server's default otherwise: 64 KB). */
  bodyLimit?: number;
}

export type Handler = (req: FastifyRequest, reply: FastifyReply, caller: Caller) => Promise<unknown> | unknown;
export type AnonymousHandler = (req: FastifyRequest, reply: FastifyReply) => Promise<unknown> | unknown;

/** Wraps a handler with the guards; binding errors become JellyCrowd's 400. */
export function guarded(ctx: GuardContext, options: RouteOptions, handler: Handler | AnonymousHandler) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      if (options.access === 'anonymous') return await (handler as AnonymousHandler)(req, reply);

      let caller: Caller | null;
      try {
        caller = await ctx.callers.resolve(req.headers.authorization);
      } catch (err) {
        req.log.warn({ err: (err as Error).message }, 'member API: Jellyfin could not tell who calls');
        return problem(reply, 503, 'Jellyfin cannot be reached; try again later.');
      }
      if (!caller) return bare(reply, 401);
      // For the request's log line (requestlog.ts).
      req.lvUser = caller.name;
      try {
        ctx.afterCaller?.(caller, req.headers.authorization ?? '');
      } catch (err) {
        req.log.warn({ err: (err as Error).message }, 'member API: housekeeping failed');
      }
      if (options.access === 'admin' && !caller.isAdmin) return bare(reply, 403);

      if (options.filters) {
        const settings = ctx.settings.all();
        if (!ctx.policy.isVisibleTo(caller.id, caller.isAdmin, settings.HiddenFromUsers === true)) return bare(reply, 403);
        if (!caller.isAdmin) {
          const isGet = req.method === 'GET';
          const isMutating = !isGet && req.method !== 'HEAD' && req.method !== 'OPTIONS';
          const max = isMutating ? (settings.RateLimitPerMinute as number) : isGet ? (settings.RateLimitGetPerMinute as number) : 0;
          if (max > 0 && !ctx.limiter.tryAcquire(isGet ? `${caller.id}:get` : caller.id, max)) return bare(reply, 429);
        }
      }
      return await (handler as Handler)(req, reply, caller);
    } catch (err) {
      if (err instanceof BindingError) {
        return reply.code(400).type('application/problem+json; charset=utf-8').send(JSON.stringify({
          title: 'One or more validation errors occurred.', status: 400, errors: { [err.field]: [err.message] },
        }));
      }
      if (err instanceof JellyfinError) {
        req.log.warn({ err: err.message }, 'member API: Jellyfin call failed');
        return problem(reply, 503, 'Jellyfin cannot be reached; try again later.');
      }
      throw err;
    }
  };
}
