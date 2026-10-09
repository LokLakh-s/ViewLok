// Who gets the "Administration" area: a Jellyfin administrator (the session says so,
// from the user's policy), as JellyCrowd confirms (GET Settings/Visibility, IsAdmin;
// asked by visibility.ts).

import type { VisibilitySettingDto } from './types';

/**
 * Whether to show the entry in the navigation: the session is an admin's, and JellyCrowd did
 * not say otherwise. A JellyCrowd out of order (no answer yet, 404, 503, network) leaves
 * the entry in place: the area itself then says what is wrong.
 */
export function showAdminEntry(sessionIsAdmin: boolean, visibility: Pick<VisibilitySettingDto, 'IsAdmin'> | null | undefined): boolean {
  return sessionIsAdmin && visibility?.IsAdmin !== false;
}

/** What the area shows: the sections, or the refusal page. */
export function adminAccess(sessionIsAdmin: boolean, visibility: Pick<VisibilitySettingDto, 'IsAdmin'>): 'granted' | 'refused' {
  return sessionIsAdmin && visibility.IsAdmin ? 'granted' : 'refused';
}
