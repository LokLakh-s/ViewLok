// The admin area's addresses (src/app/(app)/admin/). Filters and sub-views live in the
// query string, so the back button and a reload keep them.

import type { Href } from 'expo-router';

// JellyCrowd's settings (users, logs, configuration) come last, as in its own panel. The announcement is
// edited from its popup in the navigation (ui/jellycrowd/member/AnnouncementEditor.tsx), not here.
export const ADMIN_SECTIONS = ['requests', 'moderation', 'polls', 'quotas', 'stats', 'media', 'users', 'kids', 'logs', 'settings'] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

export const adminHref = (section: AdminSection) => `/admin/${section}` as Href;

/** One member's statistics. */
export const adminStatsUserHref = (userId: string, days?: number) =>
  `/admin/stats/${encodeURIComponent(userId)}${days === undefined ? '' : `?days=${days}`}` as Href;

/** The section an address belongs to (for the active tab), or null outside the area. */
export function adminSectionOf(path: string): AdminSection | null {
  const m = /^\/admin\/([^/?#]+)/.exec(path);
  return m && (ADMIN_SECTIONS as readonly string[]).includes(m[1]!) ? (m[1] as AdminSection) : null;
}
