// Declares the API's routes with their guards (guard.ts). Paths are JellyCrowd's, relative to
// /JellyCrowd/ there and to /lokview-api/ here (nginx strips the prefix).

import type { FastifyInstance, HTTPMethods } from 'fastify';
import { guarded, type AnonymousHandler, type GuardContext, type Handler, type RouteOptions } from './guard.js';

export interface Router {
  get(path: string, options: RouteOptions & { access: 'member' | 'admin' }, handler: Handler): void;
  post(path: string, options: RouteOptions & { access: 'member' | 'admin' }, handler: Handler): void;
  getAnonymous(path: string, handler: AnonymousHandler): void;
  /** Several methods on one path: a brick's relay. */
  route(methods: HTTPMethods[], path: string, options: RouteOptions & { access: 'member' | 'admin' }, handler: Handler): void;
}

export function router(app: FastifyInstance, ctx: GuardContext): Router {
  // A route's own body limit, when it has one (RouteOptions.bodyLimit), for Fastify.
  const limit = (o: RouteOptions) => (o.bodyLimit ? { bodyLimit: o.bodyLimit } : {});
  return {
    get: (path, options, handler) => void app.get(path, limit(options), guarded(ctx, options, handler)),
    post: (path, options, handler) => void app.post(path, limit(options), guarded(ctx, options, handler)),
    getAnonymous: (path, handler) => void app.get(path, guarded(ctx, { access: 'anonymous' }, handler)),
    route: (methods, path, options, handler) => void app.route({ method: methods, url: path, ...limit(options), handler: guarded(ctx, options, handler) }),
  };
}
