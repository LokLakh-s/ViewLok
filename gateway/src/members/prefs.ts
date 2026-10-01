// A member's preferences, one record shared by several screens (notifications, history, next
// season, version and subtitles), as JellyCrowd's user-prefs.json (JC/Models/UserNotificationPrefs.cs,
// JC/Services/JsonUserPrefsStore.cs): no row means the defaults, enabled and everything else off
// (:31-43); a write replaces the whole record (:46-62).
//
// ViewLok adds `language`: the language the member's app declared, for their notifications; and `byEmail`: whether
// anything goes by e-mail at all (16/10/2026: a member without an address of their own gets their account's, so
// "blank" no longer turns e-mail off as in JellyCrowd); `keepDays` and `keepSeriesDays`: how long their films and their
// series are kept (20/10/2026, one time for all until 11/12/2026, requests/keep.ts); `likedReleases` and `notifyLikedReleases`: the releases of what they like (10/11/2026,
// social/liked-releases.ts), on for everyone in the bell, by e-mail or ntfy when ticked like the other kinds.

import type { Db } from '../db.js';

export type LanguagePreference = '' | 'original' | 'dubbed' | 'subtitled';

export interface MemberPrefs {
  userId: string;
  enabled: boolean;
  email: string | null;
  ntfyTopic: string | null;
  notifyAvailableUnreleased: boolean;
  notifyAvailableReleased: boolean;
  notifyDecisions: boolean;
  notifyQuotaExpiry: boolean;
  historyHidden: boolean;
  autoRequestNextSeason: boolean;
  languagePreference: LanguagePreference;
  subtitleLanguages: string[];
  /** Two letters, or null when the app never declared it. */
  language: string | null;
  /** The Jellyfin SubtitleMode the member had before the VOSTFR set it to Always; null: none kept. */
  subtitleModeBefore: string | null;
  /** E-mails at all (their own address, or their account's); false: ntfy and the bell only. */
  byEmail: boolean;
  /** How long their films are kept, in days; null: the general time. */
  keepDays: number | null;
  /** How long their series are kept, in days; null: the series' general time. */
  keepSeriesDays: number | null;
  /** Told of the releases of what they like (a new season, its date, a saga's new film): on unless turned off, bell included. */
  likedReleases: boolean;
  /** Those releases by e-mail and ntfy too (a kind like the four above, off unless ticked). */
  notifyLikedReleases: boolean;
}

interface Row {
  user_id: string;
  enabled: number;
  email: string | null;
  ntfy_topic: string | null;
  notify_available_unreleased: number;
  notify_available_released: number;
  notify_decisions: number;
  notify_quota_expiry: number;
  history_hidden: number;
  auto_request_next_season: number;
  language_preference: string;
  subtitle_languages: string;
  language: string | null;
  subtitle_mode_before: string | null;
  by_email: number;
  keep_days: number | null;
  keep_series_days: number | null;
  liked_releases: number;
  notify_liked_releases: number;
}

export function defaultPrefs(userId: string): MemberPrefs {
  return {
    userId, enabled: true, email: null, ntfyTopic: null, notifyAvailableUnreleased: false, notifyAvailableReleased: false,
    notifyDecisions: false, notifyQuotaExpiry: false, historyHidden: false, autoRequestNextSeason: false, languagePreference: '',
    subtitleLanguages: [], language: null, subtitleModeBefore: null, byEmail: true, keepDays: null, keepSeriesDays: null, likedReleases: true, notifyLikedReleases: false,
  };
}

/** LanguagePolicy.Normalize (JC/Services/LanguagePolicy.cs:46-50). */
export function normalizeLanguagePreference(value: string | null | undefined): LanguagePreference {
  const p = (value ?? '').trim().toLowerCase();
  return p === 'original' || p === 'dubbed' || p === 'subtitled' ? p : '';
}

export class PrefsStore {
  constructor(private readonly db: Db) {}

  get(userId: string): MemberPrefs {
    const r = this.db.prepare('SELECT * FROM member_prefs WHERE user_id = ?').get(userId) as Row | undefined;
    if (!r) return defaultPrefs(userId);
    return {
      userId: r.user_id, enabled: r.enabled !== 0, email: r.email, ntfyTopic: r.ntfy_topic,
      notifyAvailableUnreleased: r.notify_available_unreleased !== 0, notifyAvailableReleased: r.notify_available_released !== 0,
      notifyDecisions: r.notify_decisions !== 0, notifyQuotaExpiry: r.notify_quota_expiry !== 0, historyHidden: r.history_hidden !== 0,
      autoRequestNextSeason: r.auto_request_next_season !== 0, languagePreference: normalizeLanguagePreference(r.language_preference),
      subtitleLanguages: JSON.parse(r.subtitle_languages) as string[], language: r.language, subtitleModeBefore: r.subtitle_mode_before ?? null,
      byEmail: r.by_email !== 0, keepDays: r.keep_days ?? null, keepSeriesDays: r.keep_series_days ?? null,
      likedReleases: r.liked_releases !== 0, notifyLikedReleases: r.notify_liked_releases !== 0,
    };
  }

  /** Replaces the member's whole record. */
  set(p: MemberPrefs): MemberPrefs {
    this.db.prepare(`
      INSERT INTO member_prefs (user_id, enabled, email, ntfy_topic, notify_available_unreleased, notify_available_released, notify_decisions,
        notify_quota_expiry, history_hidden, auto_request_next_season, language_preference, subtitle_languages, language, subtitle_mode_before, by_email,
        keep_days, keep_series_days, liked_releases, notify_liked_releases)
      VALUES (@userId, @enabled, @email, @ntfyTopic, @a, @b, @c, @d, @e, @f, @languagePreference, @subtitles, @language, @subtitleModeBefore, @byEmail,
        @keepDays, @keepSeriesDays, @likedReleases, @notifyLikedReleases)
      ON CONFLICT (user_id) DO UPDATE SET enabled = excluded.enabled, email = excluded.email, ntfy_topic = excluded.ntfy_topic,
        notify_available_unreleased = excluded.notify_available_unreleased, notify_available_released = excluded.notify_available_released,
        notify_decisions = excluded.notify_decisions, notify_quota_expiry = excluded.notify_quota_expiry, history_hidden = excluded.history_hidden,
        auto_request_next_season = excluded.auto_request_next_season, language_preference = excluded.language_preference,
        subtitle_languages = excluded.subtitle_languages, language = excluded.language, subtitle_mode_before = excluded.subtitle_mode_before,
        by_email = excluded.by_email, keep_days = excluded.keep_days, keep_series_days = excluded.keep_series_days,
        liked_releases = excluded.liked_releases,
        notify_liked_releases = excluded.notify_liked_releases`).run({
      userId: p.userId, enabled: p.enabled ? 1 : 0, email: p.email, ntfyTopic: p.ntfyTopic, a: p.notifyAvailableUnreleased ? 1 : 0,
      b: p.notifyAvailableReleased ? 1 : 0, c: p.notifyDecisions ? 1 : 0, d: p.notifyQuotaExpiry ? 1 : 0, e: p.historyHidden ? 1 : 0,
      f: p.autoRequestNextSeason ? 1 : 0, languagePreference: p.languagePreference, subtitles: JSON.stringify(p.subtitleLanguages), language: p.language,
      subtitleModeBefore: p.subtitleModeBefore, byEmail: p.byEmail ? 1 : 0, keepDays: p.keepDays, keepSeriesDays: p.keepSeriesDays,
      likedReleases: p.likedReleases ? 1 : 0,
      notifyLikedReleases: p.notifyLikedReleases ? 1 : 0,
    });
    return p;
  }

  /** Read-modify-write of some fields, in one transaction (JellyCrowd had no lock: 2-membres §6.1). */
  update(userId: string, change: (p: MemberPrefs) => void): MemberPrefs {
    return this.db.transaction(() => {
      const p = this.get(userId);
      change(p);
      return this.set(p);
    })();
  }

  /** The record as JellyCrowd's API serialized it (UserNotificationPrefs, PascalCase), plus ViewLok's Language, ByEmail and liked releases. */
  static toDto(p: MemberPrefs): Record<string, unknown> {
    return {
      UserId: p.userId, Enabled: p.enabled, Email: p.email, NtfyTopic: p.ntfyTopic, NotifyAvailableUnreleased: p.notifyAvailableUnreleased,
      NotifyAvailableReleased: p.notifyAvailableReleased, NotifyDecisions: p.notifyDecisions, NotifyQuotaExpiry: p.notifyQuotaExpiry,
      HistoryHidden: p.historyHidden, AutoRequestNextSeason: p.autoRequestNextSeason, LanguagePreference: p.languagePreference,
      SubtitleLanguages: p.subtitleLanguages, Language: p.language, ByEmail: p.byEmail, LikedReleases: p.likedReleases,
      NotifyLikedReleases: p.notifyLikedReleases,
    };
  }
}
