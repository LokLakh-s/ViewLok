// Opening a Jellyfin session for a user on an app's device, without their password: Quick Connect, started with the
// app's header, authorized with the gateway's API key in between. For a member signed in through a provider (a
// brick, accounts.ts) and for a child's profile (kids/).

import type { FastifyBaseLogger } from 'fastify';
import { SignInError } from './errors.js';
import { JellyfinError, normalizeId, type JellyfinClient, type JellyfinUser } from './jellyfin.js';

type WithJellyfin = { jellyfin: JellyfinClient };

/**
 * Jellyfin refused to open one more session: is the user at their limit (Policy.MaxActiveSessions, counted as
 * Jellyfin counts it: every session it holds for them, SessionManager)? Then too_many_sessions, with the devices in
 * the log. Anything uncertain (no limit, the sessions not readable): nothing, the caller's refusal stands.
 */
async function atSessionLimit(ctx: WithJellyfin, log: FastifyBaseLogger, user: JellyfinUser): Promise<void> {
  const max = Number(user.Policy.MaxActiveSessions ?? 0);
  if (!(max > 0)) return;
  let mine: Record<string, unknown>[];
  try {
    const id = normalizeId(user.Id);
    mine = (await ctx.jellyfin.sessions()).filter((s): s is Record<string, unknown> =>
      typeof s === 'object' && s !== null && normalizeId(String((s as Record<string, unknown>).UserId ?? '')) === id);
  } catch {
    return;
  }
  if (mine.length < max) return;
  log.warn({ max, devices: mine.map((s) => `${String(s.Client ?? '?')} (${String(s.DeviceName ?? '?')})`) },
    'OIDC sign-in refused: the user is at their maximum number of sessions');
  // The member's own devices, the least recently used first (the one forgotten somewhere): the app offers to close one.
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  const devices = mine.filter((s) => text(s.DeviceId)).map((s) => ({
    DeviceId: text(s.DeviceId), DeviceName: text(s.DeviceName), Client: text(s.Client), LastActivityDate: text(s.LastActivityDate),
  })).sort((a, b) => (a.LastActivityDate ?? '').localeCompare(b.LastActivityDate ?? ''));
  throw new SignInError('too_many_sessions', { MaxSessions: max, Sessions: devices });
}

// Quick Connect: a refusal (4xx) means Jellyfin will not open this session (Quick Connect
// off, too many sessions…); anything else means it is unavailable. Also opens a child's
// profile session (kids/).
export async function openSession(
  ctx: WithJellyfin,
  log: FastifyBaseLogger,
  user: JellyfinUser,
  deviceHeader: string,
): Promise<{ body: string; deviceId: string | null }> {
  const step = async <T>(call: () => Promise<T>, refused?: () => Promise<void>): Promise<T> => {
    try {
      return await call();
    } catch (err) {
      if (!(err instanceof JellyfinError)) throw err;
      if (err.refused) {
        await refused?.();
        log.warn({ reason: err.message, detail: err.detail || undefined }, 'OIDC sign-in refused by Jellyfin\'s Quick Connect (is Quick Connect enabled?)');
        throw new SignInError('sign_in_refused');
      }
      log.warn({ reason: err.message }, 'OIDC sign-in failed: Jellyfin is unavailable');
      throw new SignInError('jellyfin_unavailable');
    }
  };
  const { code, secret } = await step(() => ctx.jellyfin.initiateQuickConnect(deviceHeader));
  // Refused there, most often (21/10/2026): the user's session limit reached; said so, the app explains it.
  await step(() => ctx.jellyfin.authorizeQuickConnect(code, user.Id), () => atSessionLimit(ctx, log, user));
  return step(() => ctx.jellyfin.authenticateWithQuickConnect(secret, deviceHeader));
}
