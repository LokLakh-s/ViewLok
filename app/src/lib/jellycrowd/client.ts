// A small fetch client for JellyCrowd's API (/JellyCrowd/… on the Jellyfin server), with
// the same Authorization header as every Jellyfin call. A 401 is reported to the session
// (which ends it), like the Jellyfin client. Unlike it, a refusal keeps the server's
// message: JellyCrowd says why it refused a request (Api/RequestsController.cs), and the
// member must read the reason in French.

import { NetworkError, isAbort } from '../jellyfin/client';
import { buildUrl, type Query } from '../jellyfin/urls';

export class JellyCrowdError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    /** The server's message, when it sent one (English, never shown as is). */
    readonly detail: string | null,
    /** The answer's body as it came (a brick's own error body: a brick's {error, message}). */
    readonly body: string | null = null,
  ) {
    super(`JellyCrowd answered ${status} to ${path}`);
    this.name = 'JellyCrowdError';
  }
}

export interface JellyCrowdClient {
  get<T>(path: string, query?: Query, signal?: AbortSignal): Promise<T>;
  /** `body` undefined: no body (the action endpoints take none); `query`: a query string (History/Mine/Hidden). */
  post<T>(path: string, body: unknown, signal?: AbortSignal, query?: Query): Promise<T>;
  /** PUT and PATCH: a brick's relayed administration (bricks/types.ts). */
  send<T>(method: 'PUT' | 'PATCH', path: string, body: unknown, signal?: AbortSignal): Promise<T>;
}

export interface JellyCrowdClientOptions {
  /** The Jellyfin server; paths go under `${baseUrl}/JellyCrowd`. */
  baseUrl: string | (() => string);
  authorization(): string;
  onUnauthorized?(): void;
  /** A 5xx answer, with what the server said of it: a report for the gateway's log (lib/report). */
  onServerError?(status: number, method: string, path: string, detail: string | null): void;
  fetchFn?: typeof fetch;
  /** Where a path goes (lib/serverRoute.ts: ViewLok's server for JellyCrowd's routes); default: baseUrl. */
  route?(base: string, path: string): Promise<{ base: string; path: string }>;
}

/**
 * The message in an error body. ASP.NET writes `StatusCode(403, "…")` and `Conflict("…")`
 * as a JSON string, `Problem(detail: …)` as a ProblemDetails object; anything else is
 * taken as plain text. Empty (a filter's bare status code): null.
 */
export function errorDetail(text: string): string | null {
  const raw = text.trim();
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value === 'string') return value || null;
    if (value && typeof value === 'object') {
      const o = value as Record<string, unknown>;
      const d = o.detail ?? o.Detail ?? o.title ?? o.Title;
      return typeof d === 'string' && d ? d : null;
    }
    return null;
  } catch {
    return raw;
  }
}

export function createJellyCrowdClient(o: JellyCrowdClientOptions): JellyCrowdClient {
  const fetchFn = o.fetchFn ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const base = () => (typeof o.baseUrl === 'string' ? o.baseUrl : o.baseUrl());

  async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, query: Query | undefined, body: unknown, signal?: AbortSignal): Promise<T> {
    const full = `/JellyCrowd${path}`;
    const headers: Record<string, string> = { authorization: o.authorization(), accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      const target = o.route ? await o.route(base(), full) : { base: base(), path: full };
      res = await fetchFn(buildUrl(target.base, target.path, query), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if (isAbort(e)) throw e;
      throw new NetworkError(full);
    }
    if (res.status === 401) {
      o.onUnauthorized?.();
      throw new JellyCrowdError(401, full, null);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const detail = errorDetail(text);
      if (res.status >= 500) o.onServerError?.(res.status, method, full, detail);
      throw new JellyCrowdError(res.status, full, detail, text || null);
    }
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  return {
    get: (path, query, signal) => call('GET', path, query, undefined, signal),
    post: (path, body, signal, query) => call('POST', path, query, body, signal),
    send: (method, path, body, signal) => call(method, path, undefined, body, signal),
  };
}
