// What JellyCrowd's settings decide for this member, beyond the catalogue's access
// (access.ts): reviews, "Relancer la recherche", the guide, the smart "skip the credits",
// the announcement. Read from GET Settings/Language (anonymous, instance-wide) and GET
// Settings/Visibility (this member: admin, child, the announcement meant for them), as
// JellyCrowd's own pages read them (Web/header.js loadConfigLang and
// resolveAdminVisibility; Web/catalog.js loadScope; Web/requests.js loadConfigLang).

import type { LanguageSettingDto, VisibilitySettingDto } from './types';

/** Models/AnnouncementDto.cs: green (info), yellow (attention), red (alert). */
export type AnnouncementLevel = 'green' | 'yellow' | 'red';

export interface Announcement {
  /** Light markdown (announcement.ts). */
  text: string;
  level: AnnouncementLevel;
}

export interface MemberSettings {
  isAdmin: boolean;
  isChild: boolean;
  /** Reviews on title and item pages: the admin's opt-in, never for a child account (catalog.js, loadScope). */
  commentsEnabled: boolean;
  /** "Relancer la recherche" on an approved request: an administrator, or a member the admin opted in (requests.js). */
  allowRetry: boolean;
  /** The guide (header.js: the "?" icon). */
  guideEnabled: boolean;
  /** The smart "skip the credits" in the player (header.js: jcInstallOutroSkip). */
  skipOutroEnabled: boolean;
  /** The announcement meant for this member, or null. */
  announcement: Announcement | null;
  /** Playlists and collections in the app (21/10/2026): the administrator turns them on (off by default). */
  playlistsEnabled: boolean;
  collectionsEnabled: boolean;
}

export function announcementLevel(level: string | null | undefined): AnnouncementLevel {
  const l = String(level ?? '').toLowerCase();
  return l === 'yellow' || l === 'red' ? l : 'green';
}

/**
 * The member's settings. The signed-in answer carries the announcement meant for this
 * member (a targeted one is never in the anonymous answer); without it, the anonymous one
 * stands, as header.js does until Visibility answers. Blank text: no announcement; nor one whose end is past
 * (ViewLok's own, 19/10/2026: the server stops serving it then; a page opened before drops it too).
 */
export function memberSettings(language: Partial<LanguageSettingDto> | null, visibility: Partial<VisibilitySettingDto> | null, now = new Date()): MemberSettings {
  const l = language ?? {};
  const v = visibility ?? {};
  const isAdmin = v.IsAdmin === true;
  const isChild = !isAdmin && v.IsChild === true;
  const fromVisibility = visibility !== null && Object.prototype.hasOwnProperty.call(v, 'AnnouncementText');
  const text = String((fromVisibility ? v.AnnouncementText : l.AnnouncementText) ?? '').trim();
  const level = fromVisibility ? v.AnnouncementLevel : l.AnnouncementLevel;
  const endsAt = Date.parse(String((fromVisibility ? v.AnnouncementEndsAt : l.AnnouncementEndsAt) ?? ''));
  const over = !Number.isNaN(endsAt) && endsAt <= now.getTime();
  return {
    isAdmin,
    isChild,
    commentsEnabled: l.CommentsEnabled === true && !isChild,
    allowRetry: isAdmin || l.AllowUserRetrySearch === true,
    guideEnabled: l.GuideEnabled === true,
    skipOutroEnabled: l.SkipOutroEnabled === true,
    announcement: text && !over ? { text, level: announcementLevel(level) } : null,
    playlistsEnabled: l.PlaylistsEnabled === true,
    collectionsEnabled: l.CollectionsEnabled === true,
  };
}
