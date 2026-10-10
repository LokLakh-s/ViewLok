// What the app tells the gateway of its own failures (POST /lokview-api/ClientLog, gateway/src/clientlog.ts): a
// screen that broke, an error nothing caught, a playback that failed, a server error. Without it a failure on a
// phone leaves no trace on the server (the request dialog stopped the Android app, 08/10/2026: only the member
// could tell). The report goes to the gateway's log, read by the administrator to fix the bug.
//
// Sent with the app's Jellyfin header (the member, the app's version and device) and never blocking: a report
// that cannot leave is dropped. The same failure is sent once a minute at most (its repeats counted in the next),
// 50 reports per run at most: a loop cannot flood the gateway. A test build has no gateway: nothing is sent.

import { sessionStore } from '../auth/store';
import { APP_VERSION, gatewayUrl, TEST_BUILD } from '../config';
import { deviceInfo } from '../device';
import { buildAuthorizationHeader } from '../jellyfin/header';
import { system } from './system';

export type ReportKind = 'error' | 'crash' | 'render' | 'playback' | 'request' | 'warning';
export type ReportContext = Record<string, string | number | boolean | null | undefined>;

const WINDOW_MS = 60_000;
const MAX_PER_RUN = 50;

let route: string | null = null;
let sent = 0;
const recent = new Map<string, { at: number; folded: number }>();

/** The screen the member is on (the root layout follows the router): said with each report. */
export function setReportRoute(path: string): void {
  route = path;
}

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s);

/** A failure's text and stack, whatever was thrown. */
export function describeError(error: unknown): { message: string; stack: string | null } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`, stack: error.stack ?? null };
  if (typeof error === 'string') return { message: error, stack: null };
  try {
    return { message: JSON.stringify(error) ?? String(error), stack: null };
  } catch {
    return { message: String(error), stack: null };
  }
}

/**
 * Reports a failure; resolves once sent (or dropped), never rejects. `extraStack`: React's component
 * stack of a screen that broke.
 */
export function reportProblem(kind: ReportKind, error: unknown, context: ReportContext = {}, extraStack?: string | null): Promise<void> {
  try {
    if (TEST_BUILD) return Promise.resolve();
    const { message, stack } = describeError(error);
    const key = `${kind}|${message}`;
    const now = Date.now();
    const seen = recent.get(key);
    if (seen && now - seen.at < WINDOW_MS) {
      seen.folded++;
      return Promise.resolve();
    }
    if (sent >= MAX_PER_RUN) return Promise.resolve();
    sent++;
    recent.set(key, { at: now, folded: 0 });
    const sys = system();
    const clean: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(context)) if (v !== undefined) clean[k] = v;
    return send({
      Kind: kind,
      Message: cut(message, 2000),
      Stack: [stack, extraStack].filter(Boolean).map((s) => cut(s!, 3000)).join('\n--- components ---\n') || undefined,
      Route: route ?? undefined,
      Platform: sys.platform,
      Os: sys.os,
      AppVersion: APP_VERSION,
      At: new Date(now).toISOString(),
      Count: (seen?.folded ?? 0) + 1,
      Context: clean,
    });
  } catch {
    return Promise.resolve();
  }
}

async function send(body: unknown): Promise<void> {
  const abort = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = setTimeout(() => abort?.abort(), 4000);
  try {
    await fetch(`${gatewayUrl()}/ClientLog`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: buildAuthorizationHeader(deviceInfo(), sessionStore.token()) },
      body: JSON.stringify(body),
      // A tab closing does not cut it.
      keepalive: true,
      signal: abort?.signal,
    });
  } catch {
    // Lost: nothing else to do with it.
  } finally {
    clearTimeout(timer);
  }
}

/** For the tests: forgets what was sent. */
export function resetReports(): void {
  sent = 0;
  recent.clear();
  route = null;
}

