// JellyCrowd's visibility answer (GET Settings/Visibility) for the open session, the one
// source every reader shares: the catalogue's access (../useAccess.ts), the navigation's
// "Administration" entry and the admin area. Asked once per session token and kept in
// memory; a failure is asked again next time. Errors are the Jellyfin client's
// (JellyfinError, NetworkError), which both readers understand (../access.ts isRefusal,
// ./errors.ts).

import { sessionStore } from '../../auth/store';
import { jellyfin } from '../../jellyfin';
import { adminApi } from './api';
import type { VisibilitySettingDto } from './types';

let cached: { token: string; answer: Promise<VisibilitySettingDto> } | null = null;

/** The answer for this session. */
export function loadVisibility(): Promise<VisibilitySettingDto> {
  const token = sessionStore.token() ?? '';
  if (cached && cached.token === token) return cached.answer;
  const answer = adminApi.visibility(jellyfin);
  cached = { token, answer };
  answer.catch(() => { if (cached?.answer === answer) cached = null; });
  return answer;
}

/** Forgets the cached answer: the next reader asks again (after the announcement is saved: ../useAccess.ts, refreshVisibility). */
export function forgetVisibility(): void {
  cached = null;
}
