// The member's notifications (the bell) and how JellyCrowd reaches them outside ViewLok
// (e-mail, ntfy). Api/UserNotificationsController.cs. As JellyCrowd's own header does
// (Web/header.js: insertBell, renderBellList, openBellPanel): an unread counter refreshed
// every 15 s, a list (opening it marks everything read), "Tout effacer", one cleared at
// a time, and a poll notification opens its poll. The delivery settings are JellyCrowd's
// preferences page (Web/preferences.js) plus the e-mail field it adds to Jellyfin's
// profile page (Web/header.js, buildProfileEmailBlock): no e-mail, no external delivery.
// Every notification that concerns something opens it (asked 09/10/2026; JellyCrowd only opened polls):
// notificationTarget.

import type { BrickNotificationPlace } from '@/bricks/types';
import type { Key } from '@/i18n';
import type { Href } from 'expo-router';
import { friendsHref } from '../friends';
import { itemHref, playlistHref, togetherHref } from '../routes';
import { adminHref } from './admin/routes';
import type { JellyCrowdClient } from './client';
import { myMediaHref, requestFocusHref, titleHref } from './routes';
import { normalizeStatus } from './status';
import type { RequestRecord } from './types';

/** Models/UserNotification.cs. */
export interface UserNotification {
  Id: string;
  UserId: string;
  /** Created, Approved, Denied, Available, Failed (NotificationEvent), AvailableReleased, AvailableUnreleased, Decision, QuotaExpiry (PersonalNotifyKind), Report, Poll;
   * ViewLok's own: Friend, Recommendation, WatchTogether, PlaylistShared, a brick…, LikedRelease. */
  Event: string;
  /** Usually the title concerned. */
  Title: string;
  /** Written by the server, in JellyCrowd's configured language. */
  Message: string;
  PosterPath?: string;
  /** What it points to: the poll of a Poll notification. */
  RefId?: string;
  /** UTC. */
  CreatedAt: string;
  Read: boolean;
}

/** Models/UserNotificationsDto.cs: GET Notifications/Mine. */
export interface UserNotificationsDto {
  /** Newest first. */
  Items: UserNotification[];
  Unread: number;
}

/** Models/UserNotificationPrefs.cs: GET / POST Notifications/Mine/Prefs. */
export interface UserNotificationPrefs {
  UserId?: string;
  /** External delivery on (the bell works regardless). */
  Enabled: boolean;
  Email?: string | null;
  NtfyTopic?: string | null;
  NotifyAvailableUnreleased: boolean;
  NotifyAvailableReleased: boolean;
  NotifyDecisions: boolean;
  NotifyQuotaExpiry: boolean;
  /** Owned by the history page (the server keeps the stored value on save). */
  HistoryHidden?: boolean;
  /** ViewLok's server only: e-mails at all (false: ntfy and the bell only). */
  ByEmail?: boolean;
  /** ViewLok's server only, read-only: the provider account's e-mail, where e-mails go when Email is blank. */
  AccountEmail?: string | null;
  /** ViewLok's server only (10/11/2026): told of the releases of what the member likes, bell included; on unless turned off. */
  LikedReleases?: boolean;
  /** ViewLok's server only: those releases by e-mail and ntfy too, like the four kinds above. */
  NotifyLikedReleases?: boolean;
}

/** How a notification reads at a glance (Web/header.js, notifEmoji): good, bad, a warning, a report, a poll; `bricks`:
 * how the bricks' own read (bricks/installed.ts, brickNotificationPlaces). */
export type NotificationTone = 'good' | 'bad' | 'warn' | 'report' | 'poll' | 'friend' | 'liked' | 'other';

export function notificationTone(event: string, bricks: Readonly<Record<string, BrickNotificationPlace>> = {}): NotificationTone {
  switch (event) {
    case 'Approved': case 'Available': case 'AvailableReleased': case 'AvailableUnreleased': return 'good';
    case 'Denied': case 'Failed': return 'bad';
    case 'QuotaExpiry': return 'warn';
    case 'Report': return 'report';
    case 'Poll': return 'poll';
    // ViewLok's friends (20/10/2026): a new friend, a title recommended, a playlist shared.
    case 'Friend': case 'Recommendation': case 'WatchTogether': case 'PlaylistShared': return 'friend';
    // A bad media reported (12/11/2026): a warning, for its owner as for an administrator.
    case 'BadMedia': case 'BadMediaMine': return 'warn';
    // A download Sonarr or Radarr would not import, left for an administrator (15/11/2026, servarr/import-blocked.ts).
    case 'ImportBlocked': return 'warn';
    // A title Jellyfin took for another one, left for an administrator (10/12/2026, the gateway's library/identity.ts).
    case 'Misidentified': return 'warn';
    case 'AccountEmail': return 'warn';
    // A release of a title the member likes (10/11/2026): the heart of « J'aime ».
    case 'LikedRelease': return 'liked';
    default: return bricks[event]?.tone ?? 'other';
  }
}

/** The counter's text: "3", "99+"; null when nothing is unread. */
export function badgeText(unread: number | null | undefined, max = 99): string | null {
  const n = Math.max(0, Math.floor(Number(unread) || 0));
  if (!n) return null;
  return n > max ? `${max}+` : String(n);
}

/** The poll a notification opens, if it is a poll's and the poll is still there. */
export function notificationPollId(n: UserNotification): string | null {
  return n.Event === 'Poll' && n.RefId ? n.RefId : null;
}

/**
 * Where a notification leads: its poll, or a page - the title in the library once it is there, the request in
 * "Mes demandes" for a decision, "Mes médias" for the storage, the reports for an administrator. null: nothing
 * to open (a general notice).
 */
export type NotificationTarget =
  | { kind: 'poll'; pollId: string }
  /** Out of the app, in the browser: a brick's place elsewhere (its href an https:// address). */
  | { kind: 'outside'; url: string }
  | { kind: 'page'; href: Href; place: 'item' | 'title' | 'requests' | 'myMedia' | 'reports' | 'friends' | 'together' | 'badMedia' | 'playlist' | 'torrents' | 'emailSettings' | (string & {});
      /** A brick's place: the bell's words for the way (else member.bell.open.<place>). */ label?: Key };

/** A title arrived (NotificationEvent.Available; PersonalNotifyKind.AvailableReleased / AvailableUnreleased). */
const ARRIVALS = new Set(['Available', 'AvailableReleased', 'AvailableUnreleased']);
/** A request decided or stuck (NotificationEvent; PersonalNotifyKind.Decision): read in "Mes demandes". */
const DECISIONS = new Set(['Created', 'Approved', 'Denied', 'Failed', 'Decision']);

const same = (a: string | undefined, b: string | undefined) => !!a && !!b && a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
const at = (iso: string | undefined) => (iso ? Date.parse(iso) : NaN);

/**
 * The member's request a notification is about. The server keeps no reference to it (JellyCrowd's
 * UserNotification has the request's title and poster only, copied from it: NotificationService.NotifyUserAsync),
 * so: the request with that poster (a TMDB path, one per title), else with that title; among several (a series'
 * seasons or episodes), one whose status fits the event, then the one decided or arrived nearest the notification.
 */
export function notificationRequest(n: UserNotification, requests: readonly RequestRecord[]): RequestRecord | null {
  let found = n.PosterPath ? requests.filter((r) => r.PosterPath === n.PosterPath) : [];
  if (!found.length) found = requests.filter((r) => same(r.Title, n.Title));
  if (found.length <= 1) return found[0] ?? null;
  const wanted = ARRIVALS.has(n.Event) ? 'Available' : n.Event === 'Denied' ? 'Denied' : n.Event === 'Approved' ? 'Approved' : null;
  const fitting = wanted ? found.filter((r) => normalizeStatus(r.Status) === wanted) : [];
  if (fitting.length) found = fitting;
  const when = at(n.CreatedAt);
  const moment = (r: RequestRecord) => at(r.AvailableAt ?? r.DecidedAt ?? r.RequestedAt);
  const distance = (r: RequestRecord) => (Number.isNaN(when) || Number.isNaN(moment(r)) ? Infinity : Math.abs(when - moment(r)));
  return [...found].sort((a, b) => distance(a) - distance(b) || (moment(b) || 0) - (moment(a) || 0))[0]!;
}

/** The request's own place: the title in the library once there, else its page in the catalogue. */
function titlePlace(r: RequestRecord): NotificationTarget {
  return r.JellyfinItemId
    ? { kind: 'page', href: itemHref(r.JellyfinItemId), place: 'item' }
    : { kind: 'page', href: titleHref(String(r.MediaType), r.TmdbId), place: 'title' };
}

/** A recommended title: its item in the library (32 hex), else its page in the catalogue ("tv:1396"); null when neither. */
export function recommendedPlace(refId: string | null | undefined): NotificationTarget | null {
  const ref = (refId ?? '').trim();
  if (/^[0-9a-f]{32}$/i.test(ref)) return { kind: 'page', href: itemHref(ref), place: 'item' };
  const m = /^(movie|tv):(\d+)$/.exec(ref);
  return m ? { kind: 'page', href: titleHref(m[1]!, Number(m[2])), place: 'title' } : null;
}

/** `bricks`: where the bricks' own notifications lead, by event or "event:kind" (bricks/installed.ts, brickNotificationPlaces). */
export function notificationTarget(n: UserNotification, requests: readonly RequestRecord[],
  bricks: Readonly<Record<string, { href: string; place: string; label?: Key }>> = {}): NotificationTarget | null {
  const pollId = notificationPollId(n);
  if (pollId) return { kind: 'poll', pollId };
  // A report came in (administrators only receive these): the open reports.
  if (n.Event === 'Report') return { kind: 'page', href: adminHref('moderation'), place: 'reports' };
  // Media leaving, a request held by a full quota: where storage is managed.
  if (n.Event === 'QuotaExpiry') return { kind: 'page', href: myMediaHref, place: 'myMedia' };
  // ViewLok's friends: a new friend, their page; a title recommended, the title (its item, else "movie:603").
  if (n.Event === 'Friend') return { kind: 'page', href: friendsHref, place: 'friends' };
  // A brick's own event (a brick's, the audiobooks'…), or a core event about a brick's thing (its RefId's kind,
  // "Decision" with "audiobook:12"): its page.
  const kind = /^([a-z]+):/.exec(n.RefId ?? '')?.[1];
  const brick = (kind && bricks[`${n.Event}:${kind}`]) || bricks[n.Event];
  if (brick?.href.startsWith('https://')) return { kind: 'outside', url: brick.href };
  if (brick) return { kind: 'page', href: brick.href as Href, place: brick.place, ...(brick.label ? { label: brick.label } : {}) };
  // A bad media reported (12/11/2026, lib/badMedia.ts): Modération's signalements for an administrator, Réglages › Médias
  // signalés for a member (theirs reported by another, their report undone by another).
  if (n.Event === 'BadMedia') return { kind: 'page', href: adminHref('moderation'), place: 'reports' };
  if (n.Event === 'BadMediaMine') return { kind: 'page', href: '/settings/bad-media' as Href, place: 'badMedia' };
  // A download done that Sonarr or Radarr would not import, for an hour (15/11/2026): Demandes › Torrents, where it is listed.
  if (n.Event === 'ImportBlocked') return { kind: 'page', href: '/admin/requests/torrents' as Href, place: 'torrents' };
  // A title Jellyfin took for another one (10/12/2026): its page, where « … › Identifier » is.
  if (n.Event === 'Misidentified') return n.RefId && /^[0-9a-f]{32}$/i.test(n.RefId) ? { kind: 'page', href: itemHref(n.RefId), place: 'item' } : null;
  // The account has no e-mail (gateway's notify/email-reminder.ts, every 14 days): the field that gives it one.
  if (n.Event === 'AccountEmail') return { kind: 'page', href: '/settings/notifications' as Href, place: 'emailSettings' };
  if (n.Event === 'Recommendation') return recommendedPlace(n.RefId);
  // A release of a title the member likes (10/11/2026): the title on ViewLok, else its page where « Demander » is ("tv:1399").
  if (n.Event === 'LikedRelease') return recommendedPlace(n.RefId);
  // A friend's playlist shared with the member (20/10/2026): its page.
  if (n.Event === 'PlaylistShared') return /^[0-9a-f]{32}$/i.test(n.RefId ?? '') ? { kind: 'page', href: playlistHref(n.RefId!), place: 'playlist' } : null;
  // « Regarder ensemble »: the player, in the friend's group ("<group>:<item>").
  if (n.Event === 'WatchTogether') {
    const m = /^([0-9a-f]{32}):([0-9a-f]{32})$/i.exec(n.RefId ?? '');
    return m ? { kind: 'page', href: togetherHref(m[2]!, m[1]!), place: 'together' } : null;
  }
  // An arrival naming an item (its RefId; a request's is a GUID with dashes): that item (an audiobook, 11/11/2026).
  if (ARRIVALS.has(n.Event) && /^[0-9a-f]{32}$/i.test(n.RefId ?? '')) return { kind: 'page', href: itemHref(n.RefId!), place: 'item' };
  const request = notificationRequest(n, requests);
  if (ARRIVALS.has(n.Event)) return request ? titlePlace(request) : { kind: 'page', href: myMediaHref, place: 'requests' };
  if (DECISIONS.has(n.Event)) return { kind: 'page', href: requestFocusHref(request?.Id ?? null), place: 'requests' };
  // Anything else about a title (a title given by an administrator…): that title; a general notice: nothing.
  return request ? titlePlace(request) : null;
}

/**
 * A loose "looks like an address" check, to catch a typo before the round trip
 * (Web/catalog.lib.js, isEmailish); the server checks for real (400 otherwise).
 */
export function isEmailish(value: string): boolean {
  const v = value.trim();
  if (!v || v.length > 254 || /\s/.test(v)) return false;
  const at = v.indexOf('@');
  if (at < 1 || at !== v.lastIndexOf('@')) return false;
  const domain = v.slice(at + 1);
  return domain.length > 2 && domain.indexOf('.') > 0 && !domain.endsWith('.');
}

/**
 * The form's state from the stored preferences (Enabled is on unless turned off). `accountEmail`: the provider account's,
 * where ViewLok's server sends e-mails when the member gives none (since 16/10/2026; JellyCrowd's says nothing of it).
 */
export function prefsForm(p: Partial<UserNotificationPrefs> | null | undefined) {
  const email = (p?.Email ?? '').trim();
  return {
    email,
    accountEmail: (p?.AccountEmail ?? '').trim(),
    /** ViewLok's server answers (it says ByEmail, JellyCrowd's does not): its own rules apply. */
    lokview: typeof p?.ByEmail === 'boolean',
    /** E-mails at all (ViewLok's server; false: ntfy and the bell only). */
    byEmail: p?.ByEmail !== false,
    enabled: p?.Enabled !== false,
    ntfyTopic: p?.NtfyTopic ?? '',
    unreleased: p?.NotifyAvailableUnreleased === true,
    released: p?.NotifyAvailableReleased === true,
    decisions: p?.NotifyDecisions === true,
    quota: p?.NotifyQuotaExpiry === true,
    /** The releases of what the member likes (ViewLok's server): on unless turned off, bell included. */
    likedReleases: p?.LikedReleases !== false,
    /** …by e-mail and ntfy too. */
    likedNotify: p?.NotifyLikedReleases === true,
  };
}

export type PrefsForm = ReturnType<typeof prefsForm>;

/**
 * Whether the main switch reads on: without an e-mail nothing can be sent, so it is off
 * and locked, as JellyCrowd's page does (ntfy alone does not turn it on: Web/preferences.js).
 * On ViewLok's server, any channel will do: e-mail (their own address or the account's) while on, or ntfy.
 */
export const deliveryOn = (f: PrefsForm) =>
  f.lokview ? f.enabled && ((f.byEmail && !!(f.email.trim() || f.accountEmail)) || !!f.ntfyTopic.trim()) : f.enabled && !!f.email.trim();

/** What the form saves. A blank e-mail: the account's on ViewLok's server, none on JellyCrowd's; the switch is kept as set. */
export function prefsPayload(f: PrefsForm): UserNotificationPrefs {
  const email = f.email.trim();
  return {
    Enabled: f.enabled,
    Email: email,
    NtfyTopic: f.ntfyTopic.trim(),
    NotifyAvailableUnreleased: f.unreleased,
    NotifyAvailableReleased: f.released,
    NotifyDecisions: f.decisions,
    NotifyQuotaExpiry: f.quota,
    // ViewLok's own, sent to ViewLok's server only.
    ...(f.lokview ? { ByEmail: f.byEmail, LikedReleases: f.likedReleases, NotifyLikedReleases: f.likedNotify } : {}),
  };
}

type Signal = AbortSignal | undefined;

export const notificationsApi = {
  /** GET Notifications/Mine: the list and the unread count. */
  mine: (c: JellyCrowdClient, signal?: Signal) => c.get<UserNotificationsDto>('/Notifications/Mine', undefined, signal),
  /** POST Notifications/Mine/Read: all read (204). */
  markAllRead: (c: JellyCrowdClient, signal?: Signal) => c.post<void>('/Notifications/Mine/Read', undefined, signal),
  /** POST Notifications/Mine/Read/{id}: one read (204, there or not): a phone's notification tapped (app/notification/[id]). */
  markRead: (c: JellyCrowdClient, id: string, signal?: Signal) =>
    c.post<void>(`/Notifications/Mine/Read/${encodeURIComponent(id)}`, undefined, signal),
  /** POST Notifications/Mine/Clear: all gone (204). */
  clearAll: (c: JellyCrowdClient, signal?: Signal) => c.post<void>('/Notifications/Mine/Clear', undefined, signal),
  /** POST Notifications/Mine/Clear/{id}: one gone (204, there or not). */
  clearOne: (c: JellyCrowdClient, id: string, signal?: Signal) =>
    c.post<void>(`/Notifications/Mine/Clear/${encodeURIComponent(id)}`, undefined, signal),
  /** GET Notifications/Mine/Prefs */
  prefs: (c: JellyCrowdClient, signal?: Signal) => c.get<UserNotificationPrefs>('/Notifications/Mine/Prefs', undefined, signal),
  /** POST Notifications/Mine/Prefs: the saved preferences; 400 for an address that is not one. */
  savePrefs: (c: JellyCrowdClient, body: UserNotificationPrefs, signal?: Signal) =>
    c.post<UserNotificationPrefs>('/Notifications/Mine/Prefs', body, signal),
};
