// The settings sub-tabs of JellyCrowd's "Configurations" tab, as its panel lays them out
// (LokLakh-s/JellyCrowd v1.5.0.0, Web/admin.js:367-376): Général (378-395), Requêtes et
// quotas (397-464), Notifications (480-548), Téléchargement (594-681), Apparence
// (1952-2106; here "Menu et intros", only what ViewLok uses), Diagnostics (683-754, its own screen). Same fields,
// same order, same conversions; labels and hints are ViewLok's (i18n `settings.fields.*`, `settings.hints.*`).
//
// "Config mode" (HiddenFromUsers) sits in the emergency card at the top of Général, as the plugin's dashboard page
// has it (Configuration/configPage.html).

import type { StorageSection } from '@/bricks/types';
import type { Choice, Draft, FieldGroup, FieldSpec } from './form';

export const SETTINGS_TABS = ['general', 'requests', 'notifications', 'download', 'appearance', 'diagnostics'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** The tabs that are a form over the configuration (Diagnostics is not). */
export type FormTab = Exclude<SettingsTab, 'diagnostics'>;

const LANGUAGES: Choice[] = [
  { value: 'auto', label: 'settings.choices.languageAuto' },
  { value: 'en', text: 'English' },
  { value: 'fr', text: 'Français' },
];

const HW_ACCEL: Choice[] = [
  { value: 'auto', label: 'settings.choices.gpuAuto' },
  { value: 'none', label: 'settings.choices.cpuOnly' },
  { value: 'vaapi', text: 'Intel / AMD (VAAPI)' },
  { value: 'qsv', text: 'Intel QuickSync (QSV)' },
  { value: 'cuda', text: 'NVIDIA (CUDA)' },
  { value: 'videotoolbox', text: 'macOS (VideoToolbox)' },
];

const PERIODS: Choice[] = [
  { value: 'Day', label: 'settings.choices.day' },
  { value: 'Week', label: 'settings.choices.week' },
  { value: 'Month', label: 'settings.choices.month' },
];

// "webhook" and "script": JellyCrowd's only (ViewLok's server does not port them, decided 02/10/2026).
export const BACKENDS: Choice[] = [
  { value: 'none', label: 'settings.choices.backendNone' },
  { value: 'webhook', label: 'settings.choices.backendWebhook', requires: 'DownloadWebhookUrl' },
  { value: 'servarr', text: 'Radarr / Sonarr (Servarr)' },
  { value: 'script', label: 'settings.choices.backendScript', requires: 'ScriptPath' },
];

/** The fonts JellyCrowd offers (Web/admin.js:1988); a value outside the list stays selectable. */
export const FONTS: Choice[] = [
  { value: '', label: 'settings.choices.fontDefault' },
  { value: 'system-ui, sans-serif', label: 'settings.choices.fontSystem' },
  { value: 'Inter, sans-serif', text: 'Inter' },
  { value: 'Roboto, sans-serif', text: 'Roboto' },
  { value: '"Open Sans", sans-serif', text: 'Open Sans' },
  { value: 'Lato, sans-serif', text: 'Lato' },
  { value: 'Montserrat, sans-serif', text: 'Montserrat' },
  { value: 'Poppins, sans-serif', text: 'Poppins' },
  { value: 'Nunito, sans-serif', text: 'Nunito' },
  { value: 'Georgia, serif', text: 'Georgia (serif)' },
  { value: '"Courier New", monospace', text: 'Courier (mono)' },
];

const backendIs = (value: string) => (draft: Draft) => draft.DownloadBackend === value;

export const TAB_FIELDS: Record<FormTab, FieldGroup[]> = {
  general: [
    {
      id: 'general',
      fields: [
        { kind: 'select', key: 'Language', hint: true, choices: LANGUAGES },
        { kind: 'int', key: 'RateLimitPerMinute', hint: true, min: 0 },
        { kind: 'int', key: 'RateLimitGetPerMinute', hint: true, min: 0 },
        { kind: 'check', key: 'CommentsEnabled' },
        { kind: 'check', key: 'ShowReviewAuthors', hint: true },
        { kind: 'check', key: 'PlaylistsEnabled', hint: true },
        { kind: 'check', key: 'CollectionsEnabled', hint: true },
        { kind: 'check', key: 'SkipOutroEnabled', hint: true },
        { kind: 'check', key: 'SkipIntroEnabled' },
        { kind: 'int', key: 'SegmentMinSeasonCoveragePercent', hint: true, min: 0, max: 100 },
        { kind: 'select', key: 'SegmentHwAccel', hint: true, choices: HW_ACCEL },
        { kind: 'secret', key: 'TmdbApiKey', hint: true },
        { kind: 'check', key: 'AdminTipsEnabled', hint: true },
      ],
    },
    {
      // ViewLok's own (17/11/2026): subtitles translated live by a local LLM (gateway: subtitles/translator.ts).
      id: 'subtitles',
      heading: 'settings.groups.subtitles',
      intro: 'settings.intros.subtitles',
      fields: [
        { kind: 'check', key: 'SubtitleTranslationEnabled', hint: true },
        { kind: 'text', key: 'OllamaUrl', placeholder: 'http://ollama:11434', hint: true },
        { kind: 'text', key: 'OllamaModel', placeholder: 'qwen3.5:4b', hint: true },
      ],
    },
  ],
  requests: [
    {
      id: 'requests',
      heading: 'settings.groups.requests',
      fields: [
        { kind: 'check', key: 'RequireApproval', hint: true },
        { kind: 'check', key: 'AllowUserRetrySearch' },
        { kind: 'int', key: 'MaxRequestsPerPeriod', hint: true, min: 0 },
        { kind: 'select', key: 'RequestPeriod', choices: PERIODS },
        { kind: 'gib', key: 'AutoApproveMaxSizeBytes', hint: true },
        { kind: 'gib', key: 'EstimatedMovieSizeBytes', hint: true },
        { kind: 'gib', key: 'EstimatedEpisodeSizeBytes' },
      ],
    },
    {
      id: 'scope',
      heading: 'settings.groups.scope',
      fields: [
        { kind: 'check', key: 'MoviesEnabled', atLeastOne: 'mediaTypes' },
        { kind: 'check', key: 'SeriesEnabled', atLeastOne: 'mediaTypes', hint: true },
        { kind: 'check', key: 'AllowSeriesRequests', atLeastOne: 'granularity' },
        { kind: 'check', key: 'AllowSeasonRequests', atLeastOne: 'granularity' },
        { kind: 'check', key: 'AllowEpisodeRequests', atLeastOne: 'granularity', hint: true },
        { kind: 'genres', key: 'AutoApproveGenres', hint: true },
      ],
    },
    // The quotas and the keeping times moved to Utilisateurs › Stockage (STORAGE_FIELDS below) on 09/12/2026; what is
    // left here is the deletions' own.
    {
      id: 'retention',
      heading: 'settings.groups.cleanup',
      fields: [
        { kind: 'int', key: 'DeletionRetentionHours', hint: true, min: 0 },
        { kind: 'check', key: 'RemoveEmptySeries' },
        { kind: 'int', key: 'EmptySeriesMinAgeHours', min: 0 },
        { kind: 'int', key: 'PartialAvailabilityGraceHours', hint: true, min: 0 },
      ],
    },
    {
      // ViewLok's own (20/10/2026, gateway/src/downloads/): Jellyfin's « Télécharger » and ViewLok's, per member.
      id: 'downloads',
      heading: 'settings.groups.downloads',
      intro: 'settings.intros.downloads',
      fields: [
        { kind: 'int', key: 'DownloadsPerDay', hint: true, min: 0, max: 10000 },
        { kind: 'int', key: 'DownloadSpeedMBps', hint: true, min: 0, max: 10000 },
      ],
    },
  ],
  notifications: [
    {
      id: 'discord',
      heading: 'settings.groups.discord',
      fields: [
        { kind: 'secret', key: 'DiscordWebhookUrl', hint: true, placeholder: 'https://discord.com/api/webhooks/…' },
        { kind: 'check', key: 'DiscordNotifyCreated' },
        { kind: 'check', key: 'DiscordNotifyApproved' },
        { kind: 'check', key: 'DiscordNotifyDenied' },
        { kind: 'check', key: 'DiscordNotifyAvailable' },
        { kind: 'check', key: 'DiscordNotifyReports' },
        { kind: 'color', key: 'DiscordColorCreated' },
        { kind: 'color', key: 'DiscordColorApproved' },
        { kind: 'color', key: 'DiscordColorDenied' },
        { kind: 'color', key: 'DiscordColorAvailable' },
        { kind: 'check', key: 'DiscordShowPoster' },
        { kind: 'check', key: 'DiscordShowSynopsis' },
        { kind: 'check', key: 'DiscordShowRequestedBy', hint: true },
        { kind: 'check', key: 'DiscordShowStatus' },
        { kind: 'check', key: 'DiscordShowSeason' },
        { kind: 'check', key: 'DiscordShowLink' },
        { kind: 'text', key: 'DiscordMention', hint: true, placeholder: '<@&roleId>' },
      ],
    },
    {
      id: 'email',
      heading: 'settings.groups.email',
      intro: 'settings.intros.email',
      fields: [
        { kind: 'text', key: 'SmtpHost', hint: true },
        { kind: 'int', key: 'SmtpPort', min: 0, max: 65535 },
        { kind: 'check', key: 'SmtpUseSsl' },
        { kind: 'text', key: 'SmtpUsername' },
        { kind: 'secret', key: 'SmtpPassword' },
        { kind: 'text', key: 'SmtpFromAddress' },
        { kind: 'text', key: 'NotificationEmailTo' },
        { kind: 'check', key: 'EmailNotifyCreated' },
        { kind: 'check', key: 'EmailNotifyApproved' },
        { kind: 'check', key: 'EmailNotifyDenied' },
        { kind: 'check', key: 'EmailNotifyAvailable' },
        { kind: 'check', key: 'EmailNotifyReports' },
        { kind: 'check', key: 'SmtpAllowInvalidCertificate' },
      ],
    },
    {
      id: 'channels',
      heading: 'settings.groups.channels',
      intro: 'settings.intros.channels',
      fields: [
        { kind: 'secret', key: 'TelegramBotToken' },
        { kind: 'text', key: 'TelegramChatId' },
        { kind: 'text', key: 'NtfyServer', placeholder: 'https://ntfy.sh' },
        { kind: 'secret', key: 'NtfyTopic' },
        { kind: 'secret', key: 'NtfyToken' },
        { kind: 'text', key: 'GotifyServer' },
        { kind: 'secret', key: 'GotifyToken' },
        { kind: 'secret', key: 'PushoverToken' },
        { kind: 'secret', key: 'PushoverUser' },
        { kind: 'secret', key: 'SlackWebhookUrl' },
        { kind: 'secret', key: 'NotifyWebhookUrl', hint: true },
      ],
    },
    {
      id: 'reports',
      heading: 'settings.groups.reports',
      fields: [
        { kind: 'check', key: 'ReportNotifyBell', hint: true },
        { kind: 'check', key: 'ReportNotifyOtherChannels' },
        { kind: 'int', key: 'ReportReminderDays', hint: true, min: 0 },
      ],
    },
  ],
  download: [
    { id: 'backend', fields: [{ kind: 'select', key: 'DownloadBackend', hint: true, choices: BACKENDS }] },
    {
      id: 'webhook',
      heading: 'settings.groups.webhook',
      fields: [
        { kind: 'secret', key: 'DownloadWebhookUrl' },
        { kind: 'secret', key: 'DownloadWebhookHeaders', multiline: true, hint: true },
      ],
      when: backendIs('webhook'),
    },
    {
      id: 'radarr',
      heading: 'settings.groups.radarr',
      fields: [
        { kind: 'text', key: 'RadarrUrl', placeholder: 'http://localhost:7878' },
        { kind: 'secret', key: 'RadarrApiKey' },
        { kind: 'servarr', key: 'RadarrRootFolderPath', service: 'radarr', resource: 'root' },
        // The bricks' folders come after this one (downloadGroups).
        { kind: 'servarr', key: 'RadarrChildRootFolderPath', service: 'radarr', resource: 'root', hint: true, none: 'settings.download.childRootNone' },
        { kind: 'servarr', key: 'RadarrQualityProfileId', service: 'radarr', resource: 'quality' },
      ],
      when: backendIs('servarr'),
    },
    {
      id: 'sonarr',
      heading: 'settings.groups.sonarr',
      fields: [
        { kind: 'text', key: 'SonarrUrl', placeholder: 'http://localhost:8989' },
        { kind: 'secret', key: 'SonarrApiKey' },
        { kind: 'servarr', key: 'SonarrRootFolderPath', service: 'sonarr', resource: 'root' },
        { kind: 'servarr', key: 'SonarrChildRootFolderPath', service: 'sonarr', resource: 'root', hint: true, none: 'settings.download.childRootNone' },
        { kind: 'servarr', key: 'SonarrQualityProfileId', service: 'sonarr', resource: 'quality' },
        { kind: 'servarr', key: 'SonarrLanguageProfileId', service: 'sonarr', resource: 'language', hint: true },
      ],
      when: backendIs('servarr'),
    },
    {
      id: 'prowlarr',
      heading: 'settings.groups.prowlarr',
      intro: 'settings.intros.prowlarr',
      fields: [
        { kind: 'text', key: 'ProwlarrUrl' },
        { kind: 'secret', key: 'ProwlarrApiKey' },
      ],
      when: backendIs('servarr'),
    },
    {
      // ViewLok's own (28/10/2026): servarr/pack-fallback.ts on its server.
      id: 'packs',
      heading: 'settings.groups.packs',
      intro: 'settings.intros.packs',
      fields: [
        { kind: 'check', key: 'PackFallbackEnabled', hint: true },
        { kind: 'text', key: 'TorrentClientUrl', placeholder: 'http://qbittorrent:8080', hint: true },
        { kind: 'text', key: 'TorrentClientUsername' },
        { kind: 'secret', key: 'TorrentClientPassword' },
      ],
      when: backendIs('servarr'),
    },
    {
      id: 'stalled',
      heading: 'settings.groups.stalled',
      fields: [
        { kind: 'check', key: 'RecoverStalledDownloads', hint: true },
        { kind: 'int', key: 'StalledRecoveryMinutes', min: 0 },
      ],
      when: backendIs('servarr'),
    },
    {
      id: 'script',
      heading: 'settings.groups.script',
      intro: 'settings.intros.script',
      fields: [
        { kind: 'text', key: 'ScriptPath' },
        { kind: 'text', key: 'ScriptArguments' },
      ],
      when: backendIs('script'),
    },
  ],
  // What ViewLok itself uses of JellyCrowd's "Apparence" tab (asked 02/10/2026: the rest only themes jellyfin-web -
  // logo, favicon, avatar, background, colours, font, presets, CSS, hiding its drawer - and is not shown here; the
  // values stay as they are, a save only writes the settings it changed). The intros are the server's own since
  // 29/12/2026: their videos are sent here, no folder to name, every app plays them (no "web only").
  appearance: [
    {
      id: 'drawer',
      intro: 'settings.intros.appearance',
      heading: 'settings.groups.drawer',
      fields: [{ kind: 'links', key: 'BrandingDrawerLinks', hint: true }],
    },
    {
      id: 'icons',
      heading: 'settings.groups.icons',
      fields: [
        { kind: 'check', key: 'DiscordInviteEnabled' },
        { kind: 'text', key: 'DiscordInviteUrl', placeholder: 'https://discord.gg/…', trim: true },
        { kind: 'check', key: 'SupportLinkEnabled' },
        { kind: 'text', key: 'SupportLinkUrl', placeholder: 'https://…', trim: true },
        { kind: 'check', key: 'FeedbackLinkEnabled' },
        { kind: 'text', key: 'FeedbackLinkUrl', placeholder: 'https://…', trim: true },
        { kind: 'check', key: 'GuideLinkEnabled' },
      ],
    },
    {
      id: 'intros',
      heading: 'settings.groups.intros',
      intro: 'settings.intros.localIntros',
      fields: [
        { kind: 'check', key: 'LocalIntrosEnabled', hint: true },
        { kind: 'check', key: 'LocalIntrosOnMovies' },
        { kind: 'check', key: 'LocalIntrosOnFirstEpisode' },
        { kind: 'check', key: 'LocalIntrosRandomizeSingle', hint: true },
        { kind: 'check', key: 'LocalIntrosNonSkippable' },
      ],
      // Its videos (ui/admin/settings/IntrosCard.tsx) come under these switches, sent and changed at once.
    },
  ],
};

/** Every setting a tab's form writes (for the tests: a save touches nothing else). */
export const tabKeys = (tab: FormTab) => TAB_FIELDS[tab].flatMap((g) => g.fields.map((f) => f.key));

/**
 * The emergency switch (Configuration/configPage.html:37-61): "Config mode". The other one there, jellyfin-web's theme,
 * is not ViewLok's (02/10/2026).
 */
export const EMERGENCY_KEYS = ['HiddenFromUsers'] as const;

/** The notification channels JellyCrowd can test (Web/admin.js:542; NotificationsController Test/{channel}). */
export const TEST_CHANNELS: { channel: string; text: string }[] = [
  { channel: 'discord', text: 'Discord' },
  { channel: 'email', text: 'E-mail' },
  { channel: 'telegram', text: 'Telegram' },
  { channel: 'ntfy', text: 'ntfy' },
  { channel: 'gotify', text: 'Gotify' },
  { channel: 'pushover', text: 'Pushover' },
  { channel: 'slack', text: 'Slack' },
  { channel: 'webhook', text: 'Webhook' },
];

/** Général's blocks with the bricks' settings (bricks/types.ts, generalFields) at the end of the first one. */
export function generalGroups(fields: readonly FieldSpec[]): FieldGroup[] {
  if (!fields.length) return TAB_FIELDS.general;
  return TAB_FIELDS.general.map((g) => (g.id === 'general' ? { ...g, fields: [...g.fields, ...fields] } : g));
}

/** Téléchargement's blocks with the bricks' Radarr folders (bricks/types.ts, radarrFolders), after the Enfants one. */
export function downloadGroups(radarrFolders: readonly FieldSpec[]): FieldGroup[] {
  if (!radarrFolders.length) return TAB_FIELDS.download;
  return TAB_FIELDS.download.map((g) => {
    if (g.id !== 'radarr') return g;
    const at = g.fields.findIndex((f) => f.key === 'RadarrChildRootFolderPath') + 1;
    return { ...g, fields: [...g.fields.slice(0, at), ...radarrFolders, ...g.fields.slice(at)] };
  });
}

/**
 * Utilisateurs › Stockage (09/12/2026, ui/admin/settings/StorageScreen.tsx): the storage guard, how long media are kept and
 * the default quota. Where each member stands is that screen's own (Quota/Storage).
 */
export const STORAGE_FIELDS: readonly FieldGroup[] = [
  {
    id: 'guard',
    heading: 'settings.groups.storageGuard',
    fields: [
      { kind: 'check', key: 'StorageGuardEnabled', hint: true },
      { kind: 'int', key: 'StorageGuardFreePercent', hint: true, min: 1, max: 90 },
    ],
  },
  {
    id: 'keep',
    heading: 'settings.groups.keep',
    fields: [
      // Films and series each their time, also the longest a member may choose (Mes médias, 11/12/2026).
      { kind: 'int', key: 'MediaExpiryDays', hint: true, min: 0 },
      { kind: 'int', key: 'SeriesExpiryDays', hint: true, min: 0, max: 3650 },
      { kind: 'int', key: 'ExpiryWarningDays', hint: true, min: 0, max: 365 },
    ],
  },
  {
    id: 'quotas',
    heading: 'settings.groups.quotas',
    fields: [{ kind: 'gib', key: 'DefaultUserQuotaBytes', hint: true }],
  },
];

/** Utilisateurs › Stockage's blocks with the bricks' (bricks/types.ts, StorageSection): their keeping times after the
 * series', their own blocks before the default quota. */
export function storageGroups(bricks: readonly StorageSection[]): FieldGroup[] {
  const keepFields = bricks.flatMap((b) => b.keepFields ?? []);
  return STORAGE_FIELDS.flatMap((g) => {
    if (g.id === 'quotas') return [...bricks.flatMap((b) => b.groups ?? []), g];
    if (g.id !== 'keep' || !keepFields.length) return [g];
    const at = g.fields.findIndex((f) => f.key === 'SeriesExpiryDays') + 1;
    return [{ ...g, fields: [...g.fields.slice(0, at), ...keepFields, ...g.fields.slice(at)] }];
  });
}
