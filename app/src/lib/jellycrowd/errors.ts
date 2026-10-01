// Every answer to a request, in plain words: what POST /JellyCrowd/Requests returned
// (Api/RequestsController.cs, Create) or why it refused, and why a catalogue call failed.

import { t, type Key } from '@/i18n';
import { NetworkError } from '../jellyfin/client';
import { failureKind } from './access';
import { JellyCrowdError } from './client';
import { normalizeStatus } from './status';
import type { RequestRecord } from './types';

/** Why a request was refused, as a key of catalog.requestErrors. */
export type RequestRefusal =
  | 'invalid'
  | 'disabledForAccount'
  | 'mediaTypeOff'
  | 'granularityOff'
  | 'forbidden'
  | 'alreadyCovered'
  | 'tooLarge'
  | 'periodCap'
  | 'rateLimited'
  | 'tmdb'
  | 'network'
  | 'server';

/**
 * The refusal behind an error. 403 has three reasons, told apart by the server's own
 * message; a 403 without one comes from the visibility filter (Api/PluginVisibilityFilter.cs).
 * 429 is the period cap when the server says so, else the per-minute rate limit
 * (Api/RateLimitFilter.cs answers with no body).
 */
export function requestRefusal(e: unknown): RequestRefusal {
  if (e instanceof NetworkError) return 'network';
  if (!(e instanceof JellyCrowdError)) return 'server';
  const detail = (e.detail ?? '').toLowerCase();
  switch (e.status) {
    case 400: return 'invalid';
    case 403:
      if (detail.includes('disabled for your account')) return 'disabledForAccount';
      if (detail.includes('media type')) return 'mediaTypeOff';
      if (detail.includes('granularity')) return 'granularityOff';
      return 'forbidden';
    case 409: return 'alreadyCovered';
    case 422: return 'tooLarge';
    case 429: return detail.includes('period') ? 'periodCap' : 'rateLimited';
    case 503: return 'tmdb';
    default: return 'server';
  }
}

export const requestErrorMessage = (e: unknown) => t(`catalog.requestErrors.${requestRefusal(e)}` as Key);

/** What became of a request the server accepted. */
export type RequestOutcome = 'approved' | 'pending' | 'held' | 'heldSpace' | 'available';

export function requestOutcome(r: RequestRecord): RequestOutcome {
  const s = normalizeStatus(r.Status);
  if (s === 'Approved') return 'approved';
  if (s === 'Available') return 'available';
  return r.HeldForSpace ? 'heldSpace' : r.HeldForQuota ? 'held' : 'pending';
}

const isHeld = (o: RequestOutcome) => o === 'held' || o === 'heldSpace';

export const requestOutcomeMessage = (o: RequestOutcome) => t(`catalog.outcomes.${o}` as Key);

/** One POST of a batch (the episodes of a season): the record, or why it was refused. */
export type SendResult = { ok: true; record: RequestRecord } | { ok: false; error: unknown };

/** How a request button ends: sent, sent but held by the quota, there already, refused. */
export type SendState = 'requested' | 'held' | 'already' | 'failed';

export interface Feedback {
  tone: 'ok' | 'warn' | 'error';
  text: string;
  state: SendState;
}

/** The feedback of one request. */
export function singleFeedback(r: SendResult): Feedback {
  if (r.ok) {
    const o = requestOutcome(r.record);
    return { tone: isHeld(o) ? 'warn' : 'ok', text: requestOutcomeMessage(o), state: isHeld(o) ? 'held' : 'requested' };
  }
  const already = requestRefusal(r.error) === 'alreadyCovered';
  return { tone: already ? 'warn' : 'error', text: requestErrorMessage(r.error), state: already ? 'already' : 'failed' };
}

/**
 * The feedback of a season asked for episode by episode. Episodes already there (409)
 * are not failures. Held by the quota if any episode was; a partial failure says how many
 * went through and why the others did not.
 */
export function batchFeedback(season: number, results: readonly SendResult[]): Feedback {
  const sent = results.filter((r): r is Extract<SendResult, { ok: true }> => r.ok);
  const refused = results.filter((r): r is Extract<SendResult, { ok: false }> => !r.ok);
  const failures = refused.filter((r) => requestRefusal(r.error) !== 'alreadyCovered');
  if (!sent.length) return failures.length ? singleFeedback(failures[0]!) : singleFeedback(refused[0] ?? { ok: false, error: null });
  const held = sent.some((r) => r.record.HeldForQuota);
  const outcome = sent.some((r) => r.record.HeldForSpace) ? 'heldSpace' : held ? 'held' : requestOutcome(sent[0]!.record);
  if (failures.length) {
    return {
      tone: 'warn',
      text: t('catalog.dialog.seasonPartial', { n: season, sent: sent.length, total: results.length, reason: requestErrorMessage(failures[0]!.error) }),
      state: held ? 'held' : 'requested',
    };
  }
  return {
    tone: held ? 'warn' : 'ok',
    text: `${t('catalog.dialog.seasonEpisodes', { n: season, count: sent.length })}. ${requestOutcomeMessage(outcome)}`,
    state: held ? 'held' : 'requested',
  };
}

/** A catalogue load that failed, for the member: JellyCrowd, TMDB, the network. */
export function catalogErrorMessage(e: unknown): string {
  switch (failureKind(e)) {
    case 'tmdb': return t('catalog.errors.tmdb');
    case 'network': return t('common.networkError');
    case 'hidden': return t('catalog.errors.hidden');
    case 'notFound':
    case 'unavailable': return t('catalog.errors.unavailable');
    default: return e instanceof JellyCrowdError ? t('catalog.errors.server', { status: e.status }) : t('catalog.errors.unavailable');
  }
}
