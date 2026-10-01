// One log line per request, in place of Fastify's two ("incoming request", "request completed"): what
// was asked, the answer and its time, and who asked - the app, its version and device (from the
// MediaBrowser header the apps send), the member when the member API knew them. Enough to follow a
// bug report back to its requests. Never a token: the header's Token is not read here, and the
// query parameters that may carry one are masked, as is a download link's ticket.

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { parseAuthorizationHeader } from './device.js';
import { isSitePath } from './site.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** The member who called, once the member API resolved them (api/guard.ts): their Jellyfin name. */
    lvUser: string | null;
  }
}

const SECRET_PARAMS = /([?&](?:api_?key|token|access_token|id_?token|refresh_token|code|password|pw)=)[^&#]*/gi;

/** A download link's ticket (downloads/routes.ts): it opens a file for a day, as a token would. */
const TICKET_PATH = /(\/Downloads\/File\/)[^/?#]+/i;

/** The URL with the values of its secret-bearing query parameters, and a download link's ticket, masked. */
export const redactUrl = (url: string) => url.replace(SECRET_PARAMS, '$1***').replace(TICKET_PATH, '$1***');

export interface AppIdentity {
  client: string;
  version: string;
  device: string;
  deviceId: string;
}

/** The app of a request, from its MediaBrowser header; null without one. */
export function appOf(header: string | undefined): AppIdentity | null {
  const params = parseAuthorizationHeader(header);
  if (!params) return null;
  const field = (name: string) => (params.get(name) ?? '').trim().slice(0, 80);
  const app = { client: field('client'), version: field('version'), device: field('device'), deviceId: field('deviceid') };
  return app.client || app.version || app.device || app.deviceId ? app : null;
}

/** What a log line says of a request. */
export function requestFacts(req: FastifyRequest) {
  return {
    method: req.method,
    url: redactUrl(req.url),
    ip: req.ip,
    ...(req.lvUser ? { user: req.lvUser } : {}),
    ...(() => {
      const app = appOf(req.headers.authorization);
      return app ? { app } : {};
    })(),
  };
}

export function registerRequestLog(app: FastifyInstance): void {
  app.decorateRequest('lvUser', null);
  app.addHook('onResponse', async (req, reply) => {
    const status = reply.statusCode;
    // Probes, preflights and the site's files: only when something is wrong.
    const quiet = req.method === 'OPTIONS' || req.url === '/health' || isSitePath(req.url);
    if (quiet && status < 400) return;
    // Not `req`: pino's request serializer would replace it.
    const line = { request: requestFacts(req), status, ms: Math.round(reply.elapsedTime) };
    if (status >= 500) req.log.warn(line, 'request failed');
    else req.log.info(line, 'request');
  });
}
