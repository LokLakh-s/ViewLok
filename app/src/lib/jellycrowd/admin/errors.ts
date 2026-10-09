// What a failed JellyCrowd call means for an admin screen. A 401 is the session's
// business (lib/session.tsx ends it); a 403 means "not an administrator" (the refusal
// page); a 404 or 503 means JellyCrowd is missing or not ready on the server.

import { t } from '@/i18n';
import { JellyfinError } from '../../jellyfin/client';

export type AdminFailure = 'forbidden' | 'missing' | 'unavailable' | 'conflict' | 'server' | 'network';

export function adminFailure(e: unknown): AdminFailure {
  if (!(e instanceof JellyfinError)) return 'network';
  if (e.status === 403) return 'forbidden';
  if (e.status === 404) return 'missing';
  if (e.status === 503) return 'unavailable';
  if (e.status === 409) return 'conflict';
  return 'server';
}

/** The message for a failed load or action (a 404 on an action means the item is gone). */
export function adminErrorMessage(e: unknown, onAction = false): string {
  const failure = adminFailure(e);
  switch (failure) {
    case 'forbidden': return t('admin.errors.forbidden');
    case 'missing': return onAction ? t('admin.errors.gone') : t('admin.errors.missing');
    case 'unavailable': return t('admin.errors.unavailable');
    case 'conflict': return t('admin.errors.conflict');
    case 'server': return t('common.serverError', { status: e instanceof JellyfinError ? e.status : 0 });
    default: return t('common.networkError');
  }
}
