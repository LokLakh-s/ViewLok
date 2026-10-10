// What is not worth a report among the rejections nobody handled: a cancelled call, no network (the member's
// connection, not a bug), a dead session (the app signs in again), and the server errors the clients already
// reported (lib/jellyfin/index.ts, lib/jellycrowd/index.ts).

export function worthReporting(reason: unknown): boolean {
  const e = reason as { name?: unknown; status?: unknown } | null;
  if (!e || typeof e !== 'object') return true;
  if (e.name === 'AbortError' || e.name === 'NetworkError') return false;
  if ((e.name === 'JellyfinError' || e.name === 'JellyCrowdError') && typeof e.status === 'number' && (e.status === 401 || e.status >= 500)) return false;
  return true;
}
