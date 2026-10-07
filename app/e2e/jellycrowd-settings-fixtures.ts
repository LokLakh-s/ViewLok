// JellyCrowd's plugin configuration as Jellyfin 12.1 serves it on
// GET /Plugins/a1994160-4ea2-4d81-bd3c-ffe825700d98/Configuration, for the e2e tests.
//
// Shape: LokLakh-s/JellyCrowd v1.5.0.0, Jellyfin.Plugin.JellyCrowd/
// Configuration/PluginConfiguration.cs - every public property, in declaration order
// (lines 173-976), plus Models/UserQuotaOverride.cs, Models/UserGroup.cs and
// Models/DrawerLink.cs for the collections. Written as Jellyfin's JsonDefaults write it
// (src/Jellyfin.Extensions/Json/JsonDefaults.cs): PascalCase, the RequestPeriod enum by
// name, Guids as 32 hex characters (JsonGuidConverter "N"), nulls left out
// (WhenWritingNull: an override's unset fields are absent), DateTime with seven decimals
// and a Z. Values look like a production server's; every secret is a fake one that the
// tests look for in the page (it must never be there).

import { brand } from '../src/brand';
import { MEMBERS } from './jellycrowdAdmin';

const GIB = 1024 ** 3;
const hex = (seed: string) => seed.repeat(32).slice(0, 32);

/** Plugin.cs:32 */
export const PLUGIN_ID = 'a1994160-4ea2-4d81-bd3c-ffe825700d98';
/** PluginsController.cs:164 and :188 (route "Plugins" from BaseJellyfinApiController's [Route("[controller]")]). */
export const CONFIG_PATH = `/Plugins/${PLUGIN_ID}/Configuration`;

/** The libraries (GET /Library/VirtualFolders, VirtualFolderInfo.cs, the fields read). */
export const LIBRARIES = [
  { Name: 'Films', ItemId: hex('f1'), CollectionType: 'movies', Locations: ['/data/films'] },
  { Name: 'Séries', ItemId: hex('f2'), CollectionType: 'tvshows', Locations: ['/data/series'] },
  { Name: 'Animés', ItemId: hex('f3'), CollectionType: 'tvshows', Locations: ['/data/animes'] },
];

/** Every secret of the configuration below: none may ever show in the page. */
export const SECRETS = {
  TmdbApiKey: 'e2e-tmdb-key-5f1c0a9b7d3e', // gitleaks:allow: made up, for the tests
  DiscordWebhookUrl: 'https://discord.com/api/webhooks/123456789012345678/e2e-discord-secret-token',
  SmtpPassword: 'e2e-smtp-password-42',
  TelegramBotToken: '123456789:AAE2eTelegramSecretTokenValue000000', // gitleaks:allow: made up, for the tests
  NtfyTopic: 'lokview-e2e-secret-topic',
  RadarrApiKey: 'e2e-radarr-api-key-0001',
  SonarrApiKey: 'e2e-sonarr-api-key-0002', // gitleaks:allow: made up, for the tests
  ProwlarrApiKey: 'e2e-prowlarr-api-key-0003', // gitleaks:allow: made up, for the tests
} as const;

/** The configuration in production-like shape (a fresh copy per call). */
export function liveConfiguration(): Record<string, unknown> {
  return {
    TmdbApiKey: SECRETS.TmdbApiKey,
    DefaultUserQuotaBytes: 200 * GIB,
    AdaptiveQuotaEnabled: false,
    AdaptiveFloorPercent: 40,
    AdaptiveCeilingPercent: 200,
    AdaptiveWindowDays: 14,
    AdaptiveMinMinutes: 180,
    AdaptiveMinActiveDays: 3,
    AdaptiveInactivityDays: 30,
    AdaptiveProbationDays: 14,
    RequireApproval: true,
    MoviesEnabled: true,
    SeriesEnabled: true,
    AllowSeriesRequests: true,
    AllowSeasonRequests: true,
    AllowEpisodeRequests: true,
    AllowUserRetrySearch: false,
    EstimatedMovieSizeBytes: 5 * GIB,
    EstimatedEpisodeSizeBytes: 1 * GIB,
    MaxRequestsPerPeriod: 10,
    RequestPeriod: 'Week',
    DeletionRetentionHours: 24,
    RemoveEmptySeries: true,
    EmptySeriesMinAgeHours: 24,
    AutoApproveMaxSizeBytes: 0,
    HiddenFromUsers: false,
    RateLimitPerMinute: 120,
    RateLimitGetPerMinute: 600,
    CommentsEnabled: true,
    ShowReviewAuthors: false,
    AnnouncementText: 'Maintenance du serveur samedi à 22 h.',
    AnnouncementLevel: 'yellow',
    HideNativeDrawerForNonAdmins: false,
    DiscordInviteEnabled: true,
    DiscordInviteUrl: 'https://discord.gg/lokview-e2e',
    SupportLinkEnabled: false,
    SupportLinkUrl: '',
    GuideLinkEnabled: true,
    GuideLinkUrl: '',
    StatsEnabled: true,
    SkipOutroEnabled: true,
    SkipIntroEnabled: true,
    IntroAnalyzeSeconds: 600,
    IntroAnalyzeTimeoutSeconds: 120,
    IntroMinDurationSeconds: 15,
    IntroMinConfirmations: 1,
    SegmentMinSeasonCoveragePercent: 50,
    LocalIntrosEnabled: false,
    LocalIntrosFolderName: 'intros',
    LocalIntrosOnMovies: true,
    LocalIntrosOnFirstEpisode: true,
    LocalIntrosRandomizeSingle: true,
    LocalIntrosForceCinemaMode: true,
    LocalIntrosNonSkippable: true,
    LocalIntrosWebOnly: true,
    OutroAnalyzeMaxSeconds: 720,
    OutroFingerprintSeconds: 300,
    OutroAnalyzeTimeoutSeconds: 180,
    SegmentHwAccel: 'vaapi',
    OutroMinCreditsSeconds: 20,
    OutroMaxCreditsSeconds: 900,
    OutroDarkFraction: 0.25,
    OutroMinCreditRunSeconds: 15,
    OutroMinBonusRunSeconds: 10,
    OutroMaxBonusGapSeconds: 90,
    OutroMaxTrailingBonusSeconds: 150,
    OutroMinTrailingSilenceSeconds: 20,
    OutroSilenceEndToleranceSeconds: 15,
    BrandingEnabled: true,
    BrandingLogoUrl: `JellyCrowd/Branding/Image/${hex('0a')}.png`,
    BrandingFaviconUrl: '',
    BrandingDefaultAvatarUrl: '',
    BrandingBackgroundUrl: '',
    BrandingBackgroundColor: '#070d0a',
    BrandingAccentColor: '#12c46a',
    BrandingFontFamily: 'Inter, sans-serif',
    BrandingFontUrl: 'https://fonts.googleapis.com/css2?family=Inter',
    BrandingCustomCss: '.skinHeader { backdrop-filter: blur(8px); }',
    BrandingPresetCompactEpisodes: true,
    BrandingPresetDarkIndicators: false,
    BrandingPresetNarrowChannels: false,
    BrandingPresetHideBackdrop: false,
    BrandingPresetButtonTweaks: false,
    BrandingDrawerLinks: [{ Name: brand.name, Url: 'https://video.example', Icon: 'tv', NewTab: true }],
    MediaExpiryDays: 90,
    PartialAvailabilityGraceHours: 48,
    AutoApproveGenres: ['Animation', 'Documentary'],
    // Models/UserQuotaOverride.cs: unset (null) fields are left out.
    QuotaOverrides: [
      { UserId: MEMBERS.bob, AutoApprove: true },
      { UserId: MEMBERS.chloe, MaxRequestsPerPeriod: 3 },
      { UserId: MEMBERS.djamel, QuotaBytes: 0 },
      { UserId: MEMBERS.emma, QuotaBytes: 300 * GIB },
    ],
    // Models/UserGroup.cs
    UserGroups: [
      { Id: hex('91'), Name: 'Famille', Members: [MEMBERS.chloe], CanRequest: false, LibraryIds: [hex('f1'), hex('f2')], ChildMode: true, ChildMaxAge: 12 },
      { Id: hex('92'), Name: 'Amis', Members: [MEMBERS.bob, MEMBERS.djamel], QuotaBytes: 250 * GIB, MaxRequestsPerPeriod: 5, LibraryIds: [hex('f1')], ChildMode: false, ChildMaxAge: 0 },
    ],
    AnnouncementGroupIds: [],
    DiscordWebhookUrl: SECRETS.DiscordWebhookUrl,
    DiscordNotifyCreated: true,
    DiscordNotifyApproved: true,
    DiscordNotifyDenied: true,
    DiscordNotifyAvailable: true,
    DiscordColorCreated: '#3B82F6',
    DiscordColorApproved: '#6366F1',
    DiscordColorDenied: '#EF4444',
    DiscordColorAvailable: '#10B981',
    DiscordShowPoster: true,
    DiscordShowSynopsis: true,
    DiscordShowRequestedBy: true,
    DiscordShowStatus: true,
    DiscordShowSeason: true,
    DiscordShowLink: true,
    DiscordMention: '',
    SmtpHost: 'smtp.e2e.test',
    SmtpPort: 587,
    SmtpUseSsl: true,
    SmtpUsername: 'lokview@e2e.test',
    SmtpPassword: SECRETS.SmtpPassword,
    SmtpFromAddress: 'lokview@e2e.test',
    NotificationEmailTo: 'admin@e2e.test',
    EmailNotifyCreated: true,
    EmailNotifyApproved: false,
    EmailNotifyDenied: false,
    EmailNotifyAvailable: false,
    SmtpAllowInvalidCertificate: false,
    TelegramBotToken: SECRETS.TelegramBotToken,
    TelegramChatId: '-1001234567890',
    NtfyServer: 'https://ntfy.sh',
    NtfyTopic: SECRETS.NtfyTopic,
    NtfyToken: '',
    GotifyServer: '',
    GotifyToken: '',
    PushoverToken: '',
    PushoverUser: '',
    SlackWebhookUrl: '',
    NotifyWebhookUrl: '',
    ReportNotifyBell: true,
    DiscordNotifyReports: true,
    EmailNotifyReports: true,
    ReportNotifyOtherChannels: true,
    ReportReminderDays: 3,
    LastReportReminderUtc: '2026-09-30T08:00:00.0000000Z',
    Language: 'fr',
    DownloadBackend: 'servarr',
    DownloadWebhookUrl: '',
    DownloadWebhookHeaders: '',
    RadarrUrl: 'http://radarr:7878',
    RadarrApiKey: SECRETS.RadarrApiKey,
    ProwlarrUrl: 'http://prowlarr:9696',
    ProwlarrApiKey: SECRETS.ProwlarrApiKey,
    RadarrRootFolderPath: '/data/films',
    RadarrQualityProfileId: 4,
    SonarrUrl: 'http://sonarr:8989',
    SonarrApiKey: SECRETS.SonarrApiKey,
    SonarrRootFolderPath: '/data/series',
    SonarrQualityProfileId: 5,
    SonarrLanguageProfileId: 1,
    RecoverStalledDownloads: true,
    StalledRecoveryMinutes: 60,
    ScriptPath: '',
    ScriptArguments: '',
  };
}

/** Models/ActivityEntry.cs, newest first (LogsController.Get). */
export const ACTIVITY = [
  { Id: hex('c1'), Timestamp: '2026-10-01T09:58:00.0000000Z', Level: 'info', Category: 'admin', User: 'Alice', Message: 'Plugin configuration saved' },
  { Id: hex('c2'), Timestamp: '2026-10-01T09:30:00.0000000Z', Level: 'error', Category: 'download', User: 'Djamel', Message: 'Sonarr: no release found for The Bear S03E05' },
  { Id: hex('c3'), Timestamp: '2026-10-01T08:12:00.0000000Z', Level: 'info', Category: 'request', User: 'Bob', Message: 'Bob requested Dune : Deuxième partie' },
  { Id: hex('c4'), Timestamp: '2026-09-30T21:00:00.0000000Z', Level: 'warning', Category: 'system', Message: 'TMDB answered slowly (4.2 s)' },
  { Id: hex('c5'), Timestamp: '2026-09-30T18:00:00.0000000Z', Level: 'info', Category: 'report', User: 'Emma', Message: 'Emma reported an account problem' },
  { Id: hex('c6'), Timestamp: '2026-09-30T10:00:00.0000000Z', Level: 'info', Category: 'user', User: 'Chloé', Message: 'Chloé renewed Intouchables' },
];

/** Models/DiagnosticResult.cs (DiagnosticsService.RunAsync). */
export const DIAGNOSTICS = [
  { Name: 'TMDB', Status: 'ok', Detail: 'Connected (fetched trending titles).' },
  { Name: 'Download backend', Status: 'ok', Detail: 'servarr: reachable.' },
  { Name: 'Indexers', Status: 'warning', Detail: `2 of 5 indexers failing in Prowlarr (http://prowlarr:9696/api/v1/indexer?apikey=${SECRETS.ProwlarrApiKey}).` },
  { Name: 'Segments', Status: 'ok', Detail: 'Skip Intro and Skip Outro are on; the companion plugin is loaded.' },
  { Name: 'Data folder', Status: 'ok', Detail: 'Writable: /config/data/jellycrowd' },
  { Name: 'Storage footprint', Status: 'info', Detail: 'requests 1.2 MiB · history 4.8 MiB · total 6.3 MiB' },
];
