// ViewLok's own settings: every JellyCrowd setting classed "LV" in
// docs/sortie-jellycrowd/3-jellyfin-donnees-reglages.md §5, under JellyCrowd's names and with
// JellyCrowd's defaults (JC/Configuration/PluginConfiguration.cs, constructor lines 24-173;
// the line after each key is its property). Stored in the settings table, one JSON value per
// key; a key never written takes its default.
//
// Secrets (keys, passwords, tokens and URLs that carry one: the fields JellyCrowd's own panel
// masks, as app/src/lib/jellycrowd/admin/settings/config.ts lists them) stay on the server:
// publicView() only says whether each one is set; adminView() adds a keyed fingerprint so that
// an administrator's screen can tell a secret changed elsewhere, never its value.
//
// Step 3 added two of ViewLok's own: DeletionTaskIntervalMinutes and ChildLibraryId; step 4 two more, the
// Enfants library's root folders in Radarr and Sonarr (RadarrChildRootFolderPath, SonarrChildRootFolderPath);
// then the libraries where a title nobody owns is deleted (UnownedCleanupLibraryIds) and the notice before an
// ownership lapses (ExpiryWarningDays); on 20/10/2026, a member's downloads (DownloadsPerDay, DownloadSpeedMBps), the
// announcement's end (AnnouncementEndsAt) and the bounds of the time a member keeps their media (MediaKeepMinDays,
// MediaKeepMaxDays); on 21/10/2026, playlists and collections in the app (PlaylistsEnabled, CollectionsEnabled); on
// 11/12/2026, the series' own keeping time (SeriesExpiryDays). The bricks' own settings are theirs, added as their
// modules load (defineSettings, bricks.ts).
//
// Step 2 added three settings classed "JC" or "without object" in the survey: HiddenFromUsers
// (ViewLok's own config mode, which the app already reads), and BrandingEnabled with
// BrandingDrawerLinks (the app shows the drawer links while branding is on: app/src/lib/
// jellycrowd/branding.ts, 0.5.1).

import type { Db } from './db.js';
import { normalizeId } from './jellyfin.js';

type Kind =
  | 'bool'
  | 'int'        // a 32-bit integer
  | 'bytes'      // a byte count (JellyCrowd's long), never negative
  | 'string'
  | 'enum'
  | 'strings'    // a list of strings
  | 'ids'        // a list of Jellyfin/JellyCrowd ids (GUIDs), normalized
  | 'links'      // a list of drawer links (JC/Models/DrawerLink.cs)
  | 'datetime';  // an ISO 8601 UTC time, or null

export interface SettingDefinition {
  key: string;
  kind: Kind;
  default: unknown;
  /** PluginConfiguration.cs line of the property. */
  line: number;
  secret?: boolean;
  /** Kept with the settings but not editable through update(): JellyCrowd's internal state. */
  internal?: boolean;
  values?: readonly string[];
  min?: number;
  max?: number;
}

const GiB = 1024 ** 3;
type Definition = SettingDefinition;

/** A setting's definition; `line`: its PluginConfiguration.cs line (0: ViewLok's own). */
export const setting = (key: string, kind: Kind, value: unknown, line: number, extra: Partial<Definition> = {}): Definition => ({
  key, kind, default: value, line, ...extra,
});
const s = setting;

/** The core's settings, then the bricks' (defineSettings). */
const definitions: Definition[] = [
  // A. Members' access and interface
  // Config mode: the member features answer 403 to members without access (JC/Api/PluginVisibilityFilter.cs:33-52).
  s('HiddenFromUsers', 'bool', false, 335),
  s('RateLimitPerMinute', 'int', 120, 342, { min: 0 }),
  s('RateLimitGetPerMinute', 'int', 600, 350, { min: 0 }),
  s('Language', 'string', 'auto', 911),
  s('CommentsEnabled', 'bool', false, 356),
  s('ShowReviewAuthors', 'bool', false, 362),
  s('AnnouncementText', 'string', '', 367),
  // green, yellow or red (JC/Api/SettingsController.cs:188-190).
  s('AnnouncementLevel', 'enum', 'green', 372, { values: ['green', 'yellow', 'red'] }),
  s('AnnouncementGroupIds', 'ids', [], 704),
  s('DiscordInviteEnabled', 'bool', false, 384),
  s('DiscordInviteUrl', 'string', '', 389),
  s('SupportLinkEnabled', 'bool', false, 395),
  s('SupportLinkUrl', 'string', '', 400),
  // ViewLok's own (09/12/2026, docs/VERSION-PUBLIQUE.md decision 12): the account menu's « Donner mon avis », as
  // « Soutenir » is SupportLinkUrl's; unset, a brick's form, else none.
  s('FeedbackLinkEnabled', 'bool', false, 0),
  s('FeedbackLinkUrl', 'string', '', 0),
  // The tips shown to the administrators, features they could turn on (15/12/2026; the app's lib/jellycrowd/admin/tips.ts).
  s('AdminTipsEnabled', 'bool', true, 0),
  s('GuideLinkEnabled', 'bool', false, 406),
  s('AllowUserRetrySearch', 'bool', false, 281),

  // B. Catalog
  s('TmdbApiKey', 'string', '', 179, { secret: true }),
  s('MoviesEnabled', 'bool', true, 237),
  s('SeriesEnabled', 'bool', true, 243),

  // C. Requests
  s('RequireApproval', 'bool', true, 231),
  s('AllowSeriesRequests', 'bool', true, 249),
  s('AllowSeasonRequests', 'bool', true, 255),
  s('AllowEpisodeRequests', 'bool', true, 261),
  s('MaxRequestsPerPeriod', 'int', 0, 296, { min: 0 }),
  s('RequestPeriod', 'enum', 'Week', 301, { values: ['Day', 'Week', 'Month'] }),
  s('AutoApproveMaxSizeBytes', 'bytes', 0, 327),
  s('AutoApproveGenres', 'strings', [], 678),
  s('AutoNextSeasonEnabled', 'bool', false, 268),
  // "Clamped to 0–10" (PluginConfiguration.cs:270-271).
  s('AutoNextSeasonEpisodesLeft', 'int', 2, 274, { min: 0, max: 10 }),
  s('PartialAvailabilityGraceHours', 'int', 48, 670, { min: 0 }),

  // D. Quotas, expiry, deletion
  s('DefaultUserQuotaBytes', 'bytes', 50 * GiB, 184),
  s('EstimatedMovieSizeBytes', 'bytes', 5 * GiB, 286),
  s('EstimatedEpisodeSizeBytes', 'bytes', 1 * GiB, 291),
  // The adaptive storage quota is not taken over (gone 09/12/2026): its settings are kept only so that an older app may
  // still send them, and for a brick that reads some of its measures.
  s('AdaptiveQuotaEnabled', 'bool', false, 190),
  s('AdaptiveFloorPercent', 'int', 40, 195, { min: 0 }),
  s('AdaptiveCeilingPercent', 'int', 200, 200, { min: 0 }),
  s('AdaptiveWindowDays', 'int', 14, 205, { min: 0 }),
  s('AdaptiveMinMinutes', 'int', 180, 210, { min: 0 }),
  s('AdaptiveMinActiveDays', 'int', 3, 215, { min: 0 }),
  s('AdaptiveInactivityDays', 'int', 30, 220, { min: 0 }),
  s('AdaptiveProbationDays', 'int', 14, 226, { min: 0 }),
  // JellyCrowd's, 90 days there: the films' time since 11/12/2026, and the longest a member may choose for them
  // (requests/keep.ts). 0: never lapses, the default (decided 15/12/2026: an app just installed erases nothing).
  s('MediaExpiryDays', 'int', 0, 656, { min: 0 }),
  // ViewLok's own (11/12/2026, requests/keep.ts): the series' time, and the longest a member may choose for them; 0: never lapses.
  s('SeriesExpiryDays', 'int', 0, 0, { min: 0, max: 3650 }),
  // Internal: no ownership lapses before this (the move from 90 to 30 days, migrations.ts v33); null: none.
  s('ExpiryNotBefore', 'datetime', null, 0, { internal: true }),
  // The storage guard (09/12/2026, quota/space.ts): new requests wait while the disk the media are on, less what the
  // downloads on their way will take, has less than this share of it free; administrators go through.
  s('StorageGuardEnabled', 'bool', true, 0),
  s('StorageGuardFreePercent', 'int', 10, 0, { min: 1, max: 90 }),
  // ViewLok's own (20/10/2026): the bounds of the time each member chose for all their media. Unused since 11/12/2026
  // (requests/keep.ts: the general times are the longest, the choices fixed), kept only so that an older app may still send them.
  s('MediaKeepMinDays', 'int', 30, 0, { min: 1, max: 3650 }),
  s('MediaKeepMaxDays', 'int', 365, 0, { min: 1, max: 3650 }),
  // 90 in JellyCrowd; 0 as the others.
  s('ChildMediaExpiryDays', 'int', 0, 662, { min: 0 }),
  // ViewLok's own (21/10/2026): playlists (social/playlists.ts) and collections in the app, each the administrator's
  // choice, off by default; collections on also has Jellyfin make a saga's collection by itself (library/collections.ts).
  s('PlaylistsEnabled', 'bool', false, 0),
  s('CollectionsEnabled', 'bool', false, 0),
  s('DeletionRetentionHours', 'int', 24, 307, { min: 0 }),
  // Off, where JellyCrowd has it on (decided 15/12/2026): a show whose files Jellyfin reads as no episode counts as
  // empty, and goes with them.
  s('RemoveEmptySeries', 'bool', false, 314),
  s('EmptySeriesMinAgeHours', 'int', 24, 320, { min: 0 }),

  // F. Notifications
  s('DiscordWebhookUrl', 'string', '', 709, { secret: true }),
  s('DiscordNotifyCreated', 'bool', true, 712),
  s('DiscordNotifyApproved', 'bool', true, 715),
  s('DiscordNotifyDenied', 'bool', true, 718),
  s('DiscordNotifyAvailable', 'bool', true, 721),
  s('DiscordColorCreated', 'string', '#3B82F6', 724),
  s('DiscordColorApproved', 'string', '#6366F1', 727),
  s('DiscordColorDenied', 'string', '#EF4444', 730),
  s('DiscordColorAvailable', 'string', '#10B981', 733),
  s('DiscordShowPoster', 'bool', true, 736),
  s('DiscordShowSynopsis', 'bool', true, 739),
  s('DiscordShowRequestedBy', 'bool', true, 742),
  s('DiscordShowStatus', 'bool', true, 745),
  s('DiscordShowSeason', 'bool', true, 748),
  s('DiscordShowLink', 'bool', true, 751),
  s('DiscordMention', 'string', '', 756),
  s('SmtpHost', 'string', '', 761),
  s('SmtpPort', 'int', 587, 766, { min: 0, max: 65535 }),
  s('SmtpUseSsl', 'bool', true, 771),
  s('SmtpUsername', 'string', '', 776),
  s('SmtpPassword', 'string', '', 781, { secret: true }),
  s('SmtpFromAddress', 'string', '', 786),
  s('NotificationEmailTo', 'string', '', 791),
  s('EmailNotifyCreated', 'bool', true, 798),
  s('EmailNotifyApproved', 'bool', false, 803),
  s('EmailNotifyDenied', 'bool', false, 808),
  s('EmailNotifyAvailable', 'bool', false, 813),
  s('SmtpAllowInvalidCertificate', 'bool', false, 818),
  s('TelegramBotToken', 'string', '', 823, { secret: true }),
  s('TelegramChatId', 'string', '', 828),
  s('NtfyServer', 'string', '', 833),
  s('NtfyTopic', 'string', '', 838, { secret: true }),
  s('NtfyToken', 'string', '', 843, { secret: true }),
  s('GotifyServer', 'string', '', 848),
  s('GotifyToken', 'string', '', 853, { secret: true }),
  s('PushoverToken', 'string', '', 858, { secret: true }),
  s('PushoverUser', 'string', '', 863, { secret: true }),
  s('SlackWebhookUrl', 'string', '', 868, { secret: true }),
  s('NotifyWebhookUrl', 'string', '', 873, { secret: true }),
  s('ReportNotifyBell', 'bool', true, 880),
  s('DiscordNotifyReports', 'bool', true, 883),
  s('EmailNotifyReports', 'bool', true, 886),
  s('ReportNotifyOtherChannels', 'bool', true, 892),
  s('ReportReminderDays', 'int', 3, 899, { min: 0 }),
  s('LastReportReminderUtc', 'datetime', null, 905, { internal: true }),

  // G. Download
  // "webhook" and "script" are not ported (decided 02/10): they count as none, and their own settings are not
  // ViewLok's (decided 03/10; the import leaves them out).
  s('DownloadBackend', 'enum', 'none', 918, { values: ['none', 'servarr', 'webhook', 'script'] }),
  s('RadarrUrl', 'string', '', 933),
  s('RadarrApiKey', 'string', '', 938, { secret: true }),
  s('ProwlarrUrl', 'string', '', 944),
  s('ProwlarrApiKey', 'string', '', 949, { secret: true }),
  s('RadarrRootFolderPath', 'string', '', 954),
  s('RadarrQualityProfileId', 'int', 0, 959, { min: 0 }),
  s('SonarrUrl', 'string', '', 964),
  s('SonarrApiKey', 'string', '', 969, { secret: true }),
  s('SonarrRootFolderPath', 'string', '', 974),
  s('SonarrQualityProfileId', 'int', 0, 979, { min: 0 }),
  s('SonarrLanguageProfileId', 'int', 1, 984, { min: 0 }),
  s('RecoverStalledDownloads', 'bool', false, 991),
  s('StalledRecoveryMinutes', 'int', 60, 996, { min: 0 }),

  // H. Languages and subtitles
  s('LanguagePreferencesEnabled', 'bool', false, 1004),
  s('DubbedLanguage', 'string', '', 1010),
  s('RadarrProfileOriginal', 'int', 0, 1015, { min: 0 }),
  s('RadarrProfileDubbed', 'int', 0, 1020, { min: 0 }),
  s('RadarrProfileSubtitled', 'int', 0, 1025, { min: 0 }),
  s('SonarrProfileOriginal', 'int', 0, 1030, { min: 0 }),
  s('SonarrProfileDubbed', 'int', 0, 1035, { min: 0 }),
  s('SonarrProfileSubtitled', 'int', 0, 1040, { min: 0 }),
  s('SubtitleDownloadsEnabled', 'bool', false, 1047),

  // I. Statistics
  s('StatsEnabled', 'bool', true, 419),

  // K. Local intros (ViewLok's own prerolls)
  s('LocalIntrosEnabled', 'bool', false, 470),
  s('LocalIntrosFolderName', 'string', 'intros', 477),
  s('LocalIntrosOnMovies', 'bool', true, 482),
  s('LocalIntrosOnFirstEpisode', 'bool', true, 487),
  s('LocalIntrosRandomizeSingle', 'bool', true, 493),
  s('LocalIntrosNonSkippable', 'bool', true, 505),

  // L. Drawer links: the master switch of JellyCrowd's branding and the links it adds to the navigation.
  s('BrandingEnabled', 'bool', false, 600),
  s('BrandingDrawerLinks', 'links', [], 648),

  // M. ViewLok's own (step 3), line 0: not JellyCrowd settings.
  // How often the deletion task runs: JellyCrowd's default trigger is an hour (JC/Tasks/DeletionTask.cs:254-264);
  // the production instance runs it every 15 min (3-jellyfin-donnees-reglages §2).
  s('DeletionTaskIntervalMinutes', 'int', 60, 0, { min: 1, max: 10080 }),
  // The library a child account sees, alone (docs/COMPTES-ENFANTS.md, decided 01/10); empty: not chosen yet.
  s('ChildLibraryId', 'string', '', 0),
  // The Enfants library's folders (decided 02/10): a title wanted for a child is stored there, moved if it was
  // elsewhere (servarr/download-client.ts). Empty: the usual root folder.
  s('RadarrChildRootFolderPath', 'string', '', 0),
  s('SonarrChildRootFolderPath', 'string', '', 0),
  // A title nobody owns is deleted everywhere, in these libraries only (decided 02/10: Films, Séries and
  // Enfants; requests/unowned.ts). Empty: never (until the changeover).
  s('UnownedCleanupLibraryIds', 'ids', [], 0),
  // The owner is told this many days before an ownership lapses (decided 03/10); 0: never.
  s('ExpiryWarningDays', 'int', 7, 0, { min: 0, max: 365 }),
  // A member's downloads (asked 20/10/2026, downloads/): files a day (Paris time) and their speed together, in MB/s
  // (1 MB = 1 000 000 bytes); 0: no limit. Administrators have none.
  s('DownloadsPerDay', 'int', 10, 0, { min: 0, max: 10000 }),
  s('DownloadSpeedMBps', 'int', 10, 0, { min: 0, max: 10000 }),
  // When the announcement ends (asked 19/10/2026, members/settings-routes.ts): after it, no one sees it; null: never.
  s('AnnouncementEndsAt', 'datetime', null, 0),
  // A season taken out of an integral or a multi-season pack Sonarr will not take (asked 28/10/2026,
  // servarr/pack-fallback.ts): on its own when this is on, and by an administrator's torrent. The torrent client Sonarr
  // uses (qBittorrent's API: the torrent client), where the season's files alone are chosen; Sonarr must have it as a download client.
  s('PackFallbackEnabled', 'bool', true, 0),
  s('TorrentClientUrl', 'string', '', 0),
  s('TorrentClientUsername', 'string', '', 0),
  s('TorrentClientPassword', 'string', '', 0, { secret: true }),
  // Subtitles translated into French by a local LLM while a member watches (asked 17/11/2026, subtitles/translator.ts):
  // off until an administrator turns it on; the Ollama server's address and its model.
  s('SubtitleTranslationEnabled', 'bool', false, 0),
  s('OllamaUrl', 'string', '', 0),
  s('OllamaModel', 'string', 'qwen3.5:4b', 0),
];

export const DEFINITIONS: readonly Definition[] = definitions;

const BY_KEY = new Map(definitions.map((d) => [d.key, d]));

const secretKeys = definitions.filter((d) => d.secret).map((d) => d.key);
export const SECRET_KEYS: readonly string[] = secretKeys;

/**
 * A brick's own settings (bricks.ts), added when its module loads, before any store reads them: a key already defined
 * (the core's, another brick's) stays as it is.
 */
export function defineSettings(defs: readonly Definition[]): void {
  for (const d of defs) {
    if (BY_KEY.has(d.key)) continue;
    definitions.push(d);
    BY_KEY.set(d.key, d);
    if (d.secret) secretKeys.push(d.key);
  }
}

/** Another default for a setting of the core, on the server a brick knows: as its module loads. */
export function setDefault(key: string, value: unknown): void {
  const known = BY_KEY.get(key);
  if (!known) throw new Error(`no such setting: ${key}`);
  known.default = value;
}

/** JC/Models/DrawerLink.cs */
export interface DrawerLink {
  Name: string;
  Url: string;
  Icon: string;
  NewTab: boolean;
}

export type SettingValue = boolean | number | string | string[] | DrawerLink[] | null;
export type Settings = Record<string, SettingValue>;

/** What publicView() shows of a secret. */
export interface SecretState {
  secret: true;
  set: boolean;
}

/**
 * What adminView() shows of a secret: the shape the app's settings screens hold
 * (app/src/lib/jellycrowd/admin/settings/config.ts, RedactedSecret). The fingerprint is keyed
 * by the server, so it tells nothing about the value; empty when the secret is not set.
 */
export interface RedactedSecret {
  redacted: true;
  set: boolean;
  fingerprint: string;
}

export class SettingsError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid settings: ${problems.join('; ')}`);
    this.name = 'SettingsError';
  }
}

export function isSetting(key: string): boolean {
  return BY_KEY.has(key);
}

export function defaultSettings(): Settings {
  return Object.fromEntries(DEFINITIONS.map((d) => [d.key, structuredClone(d.default) as SettingValue]));
}

/**
 * Checks and normalizes one value; returns a problem (never the value itself, which may be
 * a secret) when it does not fit the setting.
 */
export function coerce(key: string, value: unknown): { value: SettingValue } | { problem: string } {
  const def = BY_KEY.get(key);
  if (!def) return { problem: `${key}: unknown setting` };
  const range = (n: number) =>
    (def.min !== undefined && n < def.min) || (def.max !== undefined && n > def.max)
      ? `${key}: must be from ${def.min ?? '-∞'} to ${def.max ?? '∞'}`
      : null;
  switch (def.kind) {
    case 'bool':
      return typeof value === 'boolean' ? { value } : { problem: `${key}: must be true or false` };
    case 'int': {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < -(2 ** 31) || value >= 2 ** 31) return { problem: `${key}: must be an integer` };
      const out = range(value);
      return out ? { problem: out } : { value };
    }
    case 'bytes':
      return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? { value } : { problem: `${key}: must be a whole number of bytes, 0 or more` };
    case 'string':
      return typeof value === 'string' ? { value } : { problem: `${key}: must be text` };
    case 'enum':
      if (key === 'AnnouncementLevel') {
        // Lowercased, and anything unknown stored as green rather than refused (SettingsController.cs:188-190).
        const level = typeof value === 'string' ? value.toLowerCase() : '';
        return { value: def.values!.includes(level) ? level : 'green' };
      }
      return typeof value === 'string' && def.values!.includes(value) ? { value } : { problem: `${key}: must be one of ${def.values!.join(', ')}` };
    case 'strings':
      return Array.isArray(value) && value.every((v) => typeof v === 'string') ? { value: [...value] } : { problem: `${key}: must be a list of texts` };
    case 'ids': {
      if (!Array.isArray(value)) return { problem: `${key}: must be a list of ids` };
      const ids: string[] = [];
      for (const v of value) {
        const id = typeof v === 'string' ? normalizeId(v) : null;
        if (!id) return { problem: `${key}: "${String(v)}" is not an id` };
        // Without duplicates nor empty ids, as JellyCrowd stores announcement groups (SettingsController.cs:192-203).
        if (id !== '00000000000000000000000000000000' && !ids.includes(id)) ids.push(id);
      }
      return { value: ids };
    }
    case 'links': {
      // Stored as posted, as JellyCrowd does (its panel drops links without a name or an address).
      if (!Array.isArray(value)) return { problem: `${key}: must be a list of links` };
      const links: DrawerLink[] = [];
      for (const v of value) {
        const o = typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
        const str = (name: string) => (o && (typeof o[name] === 'string' || o[name] === undefined || o[name] === null) ? String(o[name] ?? '') : null);
        const name = str('Name');
        const url = str('Url');
        const icon = str('Icon');
        const newTab = o?.NewTab ?? false;
        if (!o || name === null || url === null || icon === null || typeof newTab !== 'boolean') return { problem: `${key}: must be a list of links` };
        links.push({ Name: name, Url: url, Icon: icon, NewTab: newTab });
      }
      return { value: links };
    }
    case 'datetime':
      if (value === null) return { value: null };
      return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? { value: new Date(value).toISOString() } : { problem: `${key}: must be a date` };
  }
}

export class SettingsStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /** Every setting, secrets included: for the server's own use only. */
  all(): Settings {
    const out = defaultSettings();
    for (const row of this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]) {
      if (!BY_KEY.has(row.key)) continue; // a setting a later version dropped
      out[row.key] = JSON.parse(row.value) as SettingValue;
    }
    return out;
  }

  get(key: string): SettingValue {
    const def = BY_KEY.get(key);
    if (!def) throw new SettingsError([`${key}: unknown setting`]);
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as SettingValue) : (structuredClone(def.default) as SettingValue);
  }

  /** The secrets' values (4 characters or more), longest first: what scrubSecrets masks in a text going out. */
  secretValues(): string[] {
    const all = this.all();
    const values = DEFINITIONS.filter((d) => d.secret).map((d) => all[d.key]).filter((v): v is string => typeof v === 'string' && v.trim().length >= 4);
    return values.map((v) => v.trim()).sort((a, b) => b.length - a.length);
  }

  /** The settings as an administrator's screen may hold them: each secret is only "set or not". */
  publicView(): Record<string, SettingValue | SecretState> {
    const out: Record<string, SettingValue | SecretState> = {};
    for (const [key, value] of Object.entries(this.all())) {
      out[key] = BY_KEY.get(key)!.secret ? { secret: true, set: typeof value === 'string' && value.length > 0 } : value;
    }
    return out;
  }

  /**
   * The settings as the administration screens hold them: each secret is redacted with a
   * fingerprint made by `fingerprint` (a keyed hash, see admin/settings.ts).
   */
  adminView(fingerprint: (value: string) => string): Record<string, SettingValue | RedactedSecret> {
    const out: Record<string, SettingValue | RedactedSecret> = {};
    for (const [key, value] of Object.entries(this.all())) {
      if (!BY_KEY.get(key)!.secret) {
        out[key] = value;
        continue;
      }
      const text = typeof value === 'string' ? value : '';
      out[key] = { redacted: true, set: text.length > 0, fingerprint: text ? fingerprint(text) : '' };
    }
    return out;
  }

  /**
   * Writes the given settings and leaves the others as they are; all or nothing. A secret is
   * replaced by the new text, or cleared by "". Internal state is refused unless `internal`.
   * Resolves with the keys whose value changed.
   */
  update(patch: Record<string, unknown>, options: { internal?: boolean } = {}): string[] {
    const problems: string[] = [];
    const values: [string, SettingValue][] = [];
    for (const [key, raw] of Object.entries(patch)) {
      const def = BY_KEY.get(key);
      if (def?.internal && !options.internal) {
        problems.push(`${key}: internal state, not a setting`);
        continue;
      }
      const result = coerce(key, raw);
      if ('problem' in result) problems.push(result.problem);
      else values.push([key, result.value]);
    }
    if (problems.length > 0) throw new SettingsError(problems);

    const current = this.all();
    const changed = values.filter(([key, value]) => JSON.stringify(current[key]) !== JSON.stringify(value));
    const at = this.now().toISOString();
    const write = this.db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    );
    this.db.transaction(() => {
      for (const [key, value] of changed) write.run(key, JSON.stringify(value), at);
    })();
    return changed.map(([key]) => key);
  }
}

/**
 * A text going to an administrator's screen (a test's failure, a diagnostic) with every value of `secrets` masked: an
 * error message may quote an address that carries a key. The app masks what is shaped like one on its side.
 */
export function scrubSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) out = out.split(secret).join('•••');
  return out;
}
