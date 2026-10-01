// What the apps report of their own failures (POST /ClientLog): a screen that broke, an error nothing
// caught, a playback that failed. Without it a crash on a phone leaves no trace on the server (the
// Android app stopped on the request dialog, 08/10/2026, and only the member could tell). The report
// goes to the gateway's log, nowhere else.
//
// Anyone may post (a crash can come before the sign-in), so a report is bounded: known fields only,
// strings cut, a small flat context, and every token-looking value masked before it is logged.

export interface ClientReport {
  /** What happened: error (caught), crash (uncaught), render (a screen broke), playback, request, warning. */
  kind: string;
  message: string;
  stack: string | null;
  /** The screen (the app's path), the platform, the system, the app's version, the app's clock. */
  route: string | null;
  platform: string | null;
  os: string | null;
  appVersion: string | null;
  at: string | null;
  /** The same report this many times since the previous one sent (the app folds repeats). */
  count: number;
  context: Record<string, string | number | boolean | null>;
}

const KINDS = new Set(['error', 'crash', 'render', 'playback', 'request', 'warning']);

// Jellyfin's tokens in a URL or header, bearer tokens, JWTs (an ID token in an error message).
const SECRETS: [RegExp, string][] = [
  [/(?<![\w])((?:api_?key|token|access_token|id_?token|refresh_token|code|password)=)[^&#\s"']+/gi, '$1***'],
  [/(Token\s*=\s*")[^"]*(")/gi, '$1***$2'],
  [/(Bearer\s+)[\w.~+/=-]+/gi, '$1***'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '***'],
];

/** The text with every token-looking value masked. */
export function redactSecrets(text: string): string {
  return SECRETS.reduce((s, [re, by]) => s.replace(re, by), text);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s ? redactSecrets(s.length > max ? `${s.slice(0, max)}…` : s) : null;
}

const MAX_CONTEXT_KEYS = 20;

/** A report from a request body; null when it is not one (no message). */
export function parseClientReport(body: unknown): ClientReport | null {
  if (!isObject(body)) return null;
  const message = text(body.Message, 2000);
  if (!message) return null;
  const kind = typeof body.Kind === 'string' && KINDS.has(body.Kind) ? body.Kind : 'error';
  const context: ClientReport['context'] = {};
  if (isObject(body.Context)) {
    for (const [key, value] of Object.entries(body.Context).slice(0, MAX_CONTEXT_KEYS)) {
      const k = key.slice(0, 40);
      if (typeof value === 'string') context[k] = text(value, 300);
      else if (typeof value === 'number' && Number.isFinite(value)) context[k] = value;
      else if (typeof value === 'boolean' || value === null) context[k] = value;
    }
  }
  const count = typeof body.Count === 'number' && Number.isInteger(body.Count) && body.Count > 0 ? Math.min(body.Count, 10_000) : 1;
  return {
    kind,
    message,
    stack: text(body.Stack, 6000),
    route: text(body.Route, 300),
    platform: text(body.Platform, 20),
    os: text(body.Os, 200),
    appVersion: text(body.AppVersion, 40),
    at: text(body.At, 40),
    count,
    context,
  };
}
