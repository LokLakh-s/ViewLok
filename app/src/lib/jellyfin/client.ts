// A small typed fetch client for the Jellyfin HTTP API. Every call carries the
// MediaBrowser Authorization header (device + token); a 401 means the token is dead:
// the client reports it (the session ends, a silent sign-in follows) and throws.

import { t } from '@/i18n';
import { buildUrl, type Query } from './urls';

export class JellyfinError extends Error {
  constructor(readonly status: number, readonly path: string) {
    super(`Jellyfin answered ${status} to ${path}`);
    this.name = 'JellyfinError';
  }
}

/** Nothing answered (no network, server down, CORS refusal): fetch's own TypeError. */
export class NetworkError extends Error {
  constructor(readonly path: string) {
    super(`No answer from Jellyfin to ${path}`);
    this.name = 'NetworkError';
  }
}

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  /** A body sent as it is (an image's base64 text for POST /Items/{id}/Images/{type}), instead of `body`'s JSON. */
  raw?: { text: string; contentType: string };
  signal?: AbortSignal;
  /** Lets the request outlive the page (the last report when a tab closes); headers still go. */
  keepalive?: boolean;
  /** The answer as text, not JSON (a server log file, GET /System/Logs/Log). */
  text?: boolean;
  /** The answer as a Blob (a picture that needs the member's header: the player's trickplay tiles). */
  blob?: boolean;
}

export interface JellyfinClient {
  readonly baseUrl: string;
  request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, options?: RequestOptions): Promise<T>;
}

export interface ClientOptions {
  /** A function: read at each call (an address found while the app runs, lib/servers.ts). */
  baseUrl: string | (() => string);
  /** The full Authorization header for the next call (device, and token when signed in). */
  authorization(): string;
  onUnauthorized?(): void;
  /** A 5xx answer: the server failed (a report for the gateway's log, lib/report). */
  onServerError?(status: number, method: string, path: string): void;
  fetchFn?: typeof fetch;
  /** Where a path goes (lib/serverRoute.ts: JellyCrowd's routes move to ViewLok's server); default: baseUrl. */
  route?(base: string, path: string): Promise<{ base: string; path: string }>;
}

export function createJellyfinClient(o: ClientOptions): JellyfinClient {
  const fetchFn = o.fetchFn ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const base = () => (typeof o.baseUrl === 'string' ? o.baseUrl : o.baseUrl());
  return {
    get baseUrl() { return base(); },
    async request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, options: RequestOptions = {}): Promise<T> {
      const headers: Record<string, string> = { authorization: o.authorization(), accept: options.text ? 'text/plain' : options.blob ? '*/*' : 'application/json' };
      if (options.raw) headers['content-type'] = options.raw.contentType;
      else if (options.body !== undefined) headers['content-type'] = 'application/json';
      let res: Response;
      try {
        const target = o.route ? await o.route(base(), path) : { base: base(), path };
        res = await fetchFn(buildUrl(target.base, target.path, options.query), {
          method,
          headers,
          body: options.raw ? options.raw.text : options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: options.signal,
          ...(options.keepalive ? { keepalive: true } : {}),
        });
      } catch (e) {
        if (isAbort(e)) throw e;
        throw new NetworkError(path);
      }
      if (res.status === 401) {
        o.onUnauthorized?.();
        throw new JellyfinError(401, path);
      }
      if (!res.ok) {
        if (res.status >= 500) o.onServerError?.(res.status, method, path);
        throw new JellyfinError(res.status, path);
      }
      if (options.blob) return (await res.blob()) as T;
      const text = await res.text();
      if (options.text) return text as T;
      return (text ? JSON.parse(text) : undefined) as T;
    },
  };
}

export function isAbort(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError';
}

/** An error as a member reads it: never "Failed to fetch" nor a stack trace. */
export function errorMessage(e: unknown): string {
  if (e instanceof JellyfinError) return t('common.serverError', { status: e.status });
  return t('common.networkError');
}
