// What a brick of the app (src/bricks/types.ts) adds to the faked servers (e2e/mocks.ts): its routes on ViewLok's server
// and on Jellyfin, what the account may do with it. A test gives its own (`mock({ bricks: [...] })`); the bricks the app
// was built with answer after them, as they do when a test says nothing of them (installed.ts).

import type { Page, Request, Route } from '@playwright/test';
import type { Recorded } from './mocks';

/** What a page of another address needs to read an answer. */
export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, accept',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};

export interface BrickCall {
  req: Request;
  url: URL;
  route: Route;
  /** Answers JSON, with CORS. */
  json(body: unknown, status?: number): Promise<void>;
  /** What the app did so far in this test. */
  rec: Recorded;
}

/** The call answered; null: not this brick's. */
export type BrickAnswer = Promise<void> | null;

export interface BrickMock {
  /** A test's own takes the place of the default one of that name. */
  name?: string;
  /** Addresses of its own it answers for (`host`), routed by `install`. */
  hosts?: readonly string[];
  install?(page: Page, rec: Recorded): Promise<void>;
  /** ViewLok's server: `sub`, the path under /lokview-api. */
  gateway?(call: BrickCall & { sub: string }): BrickAnswer;
  /** Jellyfin, before the library of e2e/fixtures.ts. */
  jellyfin?(call: BrickCall): BrickAnswer;
  /** Its own settings (GET Admin/Settings), with their values. */
  settings?: Record<string, unknown>;
  /** What the account's policy has besides (GET /Users/Me). */
  policy?: Record<string, unknown>;
}

/** The first answer to a call of ViewLok's server or of Jellyfin. */
export function bricksAnswer(bricks: readonly BrickMock[], server: 'gateway', call: BrickCall & { sub: string }): BrickAnswer;
export function bricksAnswer(bricks: readonly BrickMock[], server: 'jellyfin', call: BrickCall): BrickAnswer;
export function bricksAnswer(bricks: readonly BrickMock[], server: 'gateway' | 'jellyfin', call: BrickCall & { sub?: string }): BrickAnswer {
  for (const brick of bricks) {
    const answer = server === 'gateway' ? brick.gateway?.(call as BrickCall & { sub: string }) : brick.jellyfin?.(call);
    if (answer) return answer;
  }
  return null;
}
