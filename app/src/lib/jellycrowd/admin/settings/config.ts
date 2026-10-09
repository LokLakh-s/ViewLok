// JellyCrowd's settings: the plugin configuration, as Jellyfin's generic plugin API
// serves and takes it. Mirrored from LokLakh-s/JellyCrowd v1.5.0.0 (the version in
// production), Jellyfin.Plugin.JellyCrowd/Configuration/PluginConfiguration.cs; the
// defaults are its constructor's (lines 22-170).
//
// The route (Jellyfin 12.1, Jellyfin.Api/Controllers/PluginsController.cs):
//   - GET  /Plugins/{pluginId}/Configuration (lines 164-176): the whole object;
//   - POST /Plugins/{pluginId}/Configuration (lines 188-208): 204. The body is deserialised
//     into a NEW PluginConfiguration (JsonSerializer.DeserializeAsync with
//     ConfigurationType), so a field left out gets the constructor's default: a partial body
//     would reset every other setting. Hence read-modify-write (./merge.ts).
//   - both [Authorize(Policy = Policies.RequiresElevation)] (line 25): administrators only.
//
// On the wire (src/Jellyfin.Extensions/Json/JsonDefaults.cs): PascalCase names, read
// case-sensitively; enums by name; Guids as 32 hex characters ("N", JsonGuidConverter);
// nulls left out of answers (WhenWritingNull).


/** Models/RequestPeriod.cs */
export type RequestPeriod = 'Day' | 'Week' | 'Month';

/** Models/UserQuotaOverride.cs: a per-user override; a null (absent) field falls back to the group, then the global default. */
export interface UserQuotaOverride {
  UserId: string;
  /** 0: unlimited. */
  QuotaBytes?: number | null;
  CanRequest?: boolean | null;
  AutoApprove?: boolean | null;
  MaxRequestsPerPeriod?: number | null;
  /** true: always, false: never, absent: follow the "config mode". */
  PluginAccess?: boolean | null;
}

/** Models/UserGroup.cs */
export interface UserGroup {
  Id: string;
  Name: string;
  Members: string[];
  QuotaBytes?: number | null;
  CanRequest?: boolean | null;
  AutoApprove?: boolean | null;
  MaxRequestsPerPeriod?: number | null;
  PluginAccess?: boolean | null;
  /** Jellyfin library item ids (Library/VirtualFolders ItemId). */
  LibraryIds: string[];
  ChildMode?: boolean;
  /** 0 (all ages), 10, 12 or 16; ignored unless ChildMode. */
  ChildMaxAge?: number;
}

/** Models/DrawerLink.cs */
export interface DrawerLink {
  Name: string;
  Url: string;
  Icon: string;
  NewTab: boolean;
}

/** Configuration/PluginConfiguration.cs, every property (line of its declaration). */
/** The bricks' settings: each brick adds its own here (declare module), read and saved with the rest. */
export interface BrickConfiguration {} // eslint-disable-line @typescript-eslint/no-empty-object-type

export interface PluginConfiguration extends BrickConfiguration {
  TmdbApiKey: string; // 173
  DefaultUserQuotaBytes: number; // 178
  AdaptiveQuotaEnabled: boolean; // 184
  AdaptiveFloorPercent: number; // 189
  AdaptiveCeilingPercent: number; // 194
  AdaptiveWindowDays: number; // 199
  AdaptiveMinMinutes: number; // 204
  AdaptiveMinActiveDays: number; // 209
  AdaptiveInactivityDays: number; // 214
  AdaptiveProbationDays: number; // 220
  RequireApproval: boolean; // 225
  MoviesEnabled: boolean; // 231
  SeriesEnabled: boolean; // 237
  AllowSeriesRequests: boolean; // 243
  AllowSeasonRequests: boolean; // 249
  AllowEpisodeRequests: boolean; // 255
  AllowUserRetrySearch: boolean; // 262
  EstimatedMovieSizeBytes: number; // 267
  EstimatedEpisodeSizeBytes: number; // 272
  MaxRequestsPerPeriod: number; // 277
  RequestPeriod: RequestPeriod; // 282
  DeletionRetentionHours: number; // 288
  RemoveEmptySeries: boolean; // 295
  EmptySeriesMinAgeHours: number; // 301
  AutoApproveMaxSizeBytes: number; // 308
  HiddenFromUsers: boolean; // 316
  RateLimitPerMinute: number; // 323
  RateLimitGetPerMinute: number; // 331
  CommentsEnabled: boolean; // 337
  ShowReviewAuthors: boolean; // 343
  AnnouncementText: string; // 348
  AnnouncementLevel: string; // 353
  HideNativeDrawerForNonAdmins: boolean; // 359
  DiscordInviteEnabled: boolean; // 365
  DiscordInviteUrl: string; // 370
  SupportLinkEnabled: boolean; // 376
  SupportLinkUrl: string; // 381
  GuideLinkEnabled: boolean; // 387
  GuideLinkUrl: string; // 394
  StatsEnabled: boolean; // 400
  SkipOutroEnabled: boolean; // 408
  SkipIntroEnabled: boolean; // 414
  IntroAnalyzeSeconds: number; // 420
  IntroAnalyzeTimeoutSeconds: number; // 425
  IntroMinDurationSeconds: number; // 430
  IntroMinConfirmations: number; // 435
  SegmentMinSeasonCoveragePercent: number; // 444
  LocalIntrosEnabled: boolean; // 451
  LocalIntrosFolderName: string; // 458
  LocalIntrosOnMovies: boolean; // 463
  LocalIntrosOnFirstEpisode: boolean; // 468
  LocalIntrosRandomizeSingle: boolean; // 474
  LocalIntrosForceCinemaMode: boolean; // 480
  LocalIntrosNonSkippable: boolean; // 486
  LocalIntrosWebOnly: boolean; // 494
  OutroAnalyzeMaxSeconds: number; // 500
  OutroFingerprintSeconds: number; // 508
  OutroAnalyzeTimeoutSeconds: number; // 513
  SegmentHwAccel: string; // 520
  OutroMinCreditsSeconds: number; // 526
  OutroMaxCreditsSeconds: number; // 531
  OutroDarkFraction: number; // 537
  OutroMinCreditRunSeconds: number; // 543
  OutroMinBonusRunSeconds: number; // 549
  OutroMaxBonusGapSeconds: number; // 555
  OutroMaxTrailingBonusSeconds: number; // 562
  OutroMinTrailingSilenceSeconds: number; // 568
  OutroSilenceEndToleranceSeconds: number; // 573
  BrandingEnabled: boolean; // 581
  BrandingLogoUrl: string; // 584
  BrandingFaviconUrl: string; // 587
  BrandingDefaultAvatarUrl: string; // 590
  BrandingBackgroundUrl: string; // 593
  BrandingBackgroundColor: string; // 596
  BrandingAccentColor: string; // 599
  BrandingFontFamily: string; // 602
  BrandingFontUrl: string; // 605
  BrandingCustomCss: string; // 608
  BrandingPresetCompactEpisodes: boolean; // 611
  BrandingPresetDarkIndicators: boolean; // 614
  BrandingPresetNarrowChannels: boolean; // 617
  BrandingPresetHideBackdrop: boolean; // 620
  BrandingPresetButtonTweaks: boolean; // 623
  BrandingDrawerLinks: DrawerLink[]; // 629
  MediaExpiryDays: number; // 637
  PartialAvailabilityGraceHours: number; // 645
  AutoApproveGenres: string[]; // 653
  QuotaOverrides: UserQuotaOverride[]; // 659
  UserGroups: UserGroup[]; // 666
  AnnouncementGroupIds: string[]; // 673
  DiscordWebhookUrl: string; // 678
  DiscordNotifyCreated: boolean; // 681
  DiscordNotifyApproved: boolean; // 684
  DiscordNotifyDenied: boolean; // 687
  DiscordNotifyAvailable: boolean; // 690
  DiscordColorCreated: string; // 693
  DiscordColorApproved: string; // 696
  DiscordColorDenied: string; // 699
  DiscordColorAvailable: string; // 702
  DiscordShowPoster: boolean; // 705
  DiscordShowSynopsis: boolean; // 708
  DiscordShowRequestedBy: boolean; // 711
  DiscordShowStatus: boolean; // 714
  DiscordShowSeason: boolean; // 717
  DiscordShowLink: boolean; // 720
  DiscordMention: string; // 725
  SmtpHost: string; // 730
  SmtpPort: number; // 735
  SmtpUseSsl: boolean; // 740
  SmtpUsername: string; // 745
  SmtpPassword: string; // 750
  SmtpFromAddress: string; // 755
  NotificationEmailTo: string; // 760
  EmailNotifyCreated: boolean; // 767
  EmailNotifyApproved: boolean; // 772
  EmailNotifyDenied: boolean; // 777
  EmailNotifyAvailable: boolean; // 782
  SmtpAllowInvalidCertificate: boolean; // 787
  TelegramBotToken: string; // 792
  TelegramChatId: string; // 797
  NtfyServer: string; // 802
  NtfyTopic: string; // 807
  NtfyToken: string; // 812
  GotifyServer: string; // 817
  GotifyToken: string; // 822
  PushoverToken: string; // 827
  PushoverUser: string; // 832
  SlackWebhookUrl: string; // 837
  NotifyWebhookUrl: string; // 842
  ReportNotifyBell: boolean; // 849
  DiscordNotifyReports: boolean; // 852
  EmailNotifyReports: boolean; // 855
  ReportNotifyOtherChannels: boolean; // 861
  ReportReminderDays: number; // 868
  /** Internal state written by the reminder task; absent while null. */
  LastReportReminderUtc?: string; // 874
  Language: string; // 880
  DownloadBackend: string; // 887
  DownloadWebhookUrl: string; // 892
  DownloadWebhookHeaders: string; // 897
  RadarrUrl: string; // 902
  RadarrApiKey: string; // 907
  ProwlarrUrl: string; // 913
  ProwlarrApiKey: string; // 918
  RadarrRootFolderPath: string; // 923
  RadarrQualityProfileId: number; // 928
  SonarrUrl: string; // 933
  SonarrApiKey: string; // 938
  SonarrRootFolderPath: string; // 943
  /** ViewLok's own (its server only): the Enfants library's root folders, where a title wanted for a child goes. */
  RadarrChildRootFolderPath?: string;
  SonarrChildRootFolderPath?: string;
  /** ViewLok's own (its server only): the libraries where a title nobody owns is deleted everywhere (decided 02/10). */
  UnownedCleanupLibraryIds?: string[];
  /** ViewLok's own (its server only): days before a lapse the owner is told (decided 03/10); 0: never. */
  ExpiryWarningDays?: number;
  /** ViewLok's own (its server only, 20/10/2026): a member's downloads a day, and their speed together (MB/s); 0: no limit. */
  DownloadsPerDay?: number;
  DownloadSpeedMBps?: number;
  /** ViewLok's own (its server only, 11/12/2026): the series' keeping time, also the longest a member may choose (MediaExpiryDays: the films'). */
  SeriesExpiryDays?: number;
  /** ViewLok's own (its server only, 09/12/2026: Utilisateurs › Stockage): the storage guard (a share of the disk kept free). */
  StorageGuardEnabled?: boolean;
  StorageGuardFreePercent?: number;
  /** ViewLok's own (its server only, 21/10/2026): playlists and collections in the app, off by default. */
  PlaylistsEnabled?: boolean;
  CollectionsEnabled?: boolean;
  /**
   * ViewLok's own (its server only, 28/10/2026): a season taken out of an integral or a multi-season pack Sonarr will not
   * take, on its own; the torrent client Sonarr uses (qBittorrent's API: the torrent client), where its files alone are chosen.
   */
  PackFallbackEnabled?: boolean;
  TorrentClientUrl?: string;
  TorrentClientUsername?: string;
  TorrentClientPassword?: string;
  /** ViewLok's own (its server only, 11/11/2026): the library whose titles open the audio player, by its name. */
  AudiobookLibraryName?: string;
  /** ViewLok's own (its server only, 17/11/2026): subtitles translated live by a local LLM, its Ollama server and model. */
  SubtitleTranslationEnabled?: boolean;
  OllamaUrl?: string;
  OllamaModel?: string;
  /** ViewLok's own (its server only, 09/12/2026): the account menu's « Donner mon avis », as SupportLinkUrl is « Soutenir ». */
  FeedbackLinkEnabled?: boolean;
  FeedbackLinkUrl?: string;
  /** ViewLok's own (its server only, 15/12/2026): the administrators' tips (admin/tips.ts). */
  AdminTipsEnabled?: boolean;
  SonarrQualityProfileId: number; // 948
  SonarrLanguageProfileId: number; // 953
  RecoverStalledDownloads: boolean; // 960
  StalledRecoveryMinutes: number; // 965
  ScriptPath: string; // 971
  ScriptArguments: string; // 976
}

export type ConfigKey = keyof PluginConfiguration;

const GIB = 1024 ** 3;

/** The constructor's defaults (PluginConfiguration.cs:22-170), as a fresh install serves them. */
/** ViewLok's own settings, absent from JellyCrowd's configuration: shown only when ViewLok's server answers (form.ts, fieldsIn). */
export const LOKVIEW_ONLY_KEYS = [
  'RadarrChildRootFolderPath', 'SonarrChildRootFolderPath', 'UnownedCleanupLibraryIds', 'ExpiryWarningDays', 'DownloadsPerDay', 'DownloadSpeedMBps',
  'SeriesExpiryDays', 'PlaylistsEnabled', 'CollectionsEnabled', 'PackFallbackEnabled', 'TorrentClientUrl', 'TorrentClientUsername',
  'TorrentClientPassword', 'AudiobookLibraryName', 'SubtitleTranslationEnabled', 'OllamaUrl', 'OllamaModel',
  'FeedbackLinkEnabled', 'FeedbackLinkUrl', 'StorageGuardEnabled', 'StorageGuardFreePercent', 'AdminTipsEnabled',
] as const;

export function defaultConfiguration(): PluginConfiguration {
  return {
    TmdbApiKey: '', DefaultUserQuotaBytes: 50 * GIB, AdaptiveQuotaEnabled: false, AdaptiveFloorPercent: 40, AdaptiveCeilingPercent: 200,
    AdaptiveWindowDays: 14, AdaptiveMinMinutes: 180, AdaptiveMinActiveDays: 3, AdaptiveInactivityDays: 30, AdaptiveProbationDays: 14,
    RequireApproval: true, MoviesEnabled: true, SeriesEnabled: true, AllowSeriesRequests: true, AllowSeasonRequests: true, AllowEpisodeRequests: true,
    AllowUserRetrySearch: false, EstimatedMovieSizeBytes: 5 * GIB, EstimatedEpisodeSizeBytes: 1 * GIB, MaxRequestsPerPeriod: 0, RequestPeriod: 'Week',
    DeletionRetentionHours: 24, RemoveEmptySeries: true, EmptySeriesMinAgeHours: 24, AutoApproveMaxSizeBytes: 0, HiddenFromUsers: false,
    RateLimitPerMinute: 120, RateLimitGetPerMinute: 600, CommentsEnabled: false, ShowReviewAuthors: false, AnnouncementText: '', AnnouncementLevel: 'green',
    HideNativeDrawerForNonAdmins: false, DiscordInviteEnabled: false, DiscordInviteUrl: '', SupportLinkEnabled: false, SupportLinkUrl: '',
    GuideLinkEnabled: false, GuideLinkUrl: '', StatsEnabled: true, SkipOutroEnabled: false, SkipIntroEnabled: false, IntroAnalyzeSeconds: 600,
    IntroAnalyzeTimeoutSeconds: 120, IntroMinDurationSeconds: 15, IntroMinConfirmations: 1, SegmentMinSeasonCoveragePercent: 50,
    LocalIntrosEnabled: false, LocalIntrosFolderName: 'intros', LocalIntrosOnMovies: true, LocalIntrosOnFirstEpisode: true,
    LocalIntrosRandomizeSingle: true, LocalIntrosForceCinemaMode: true, LocalIntrosNonSkippable: true, LocalIntrosWebOnly: true,
    OutroAnalyzeMaxSeconds: 720, OutroFingerprintSeconds: 300, OutroAnalyzeTimeoutSeconds: 180, SegmentHwAccel: 'auto', OutroMinCreditsSeconds: 20,
    OutroMaxCreditsSeconds: 900, OutroDarkFraction: 0.25, OutroMinCreditRunSeconds: 15, OutroMinBonusRunSeconds: 10, OutroMaxBonusGapSeconds: 90,
    OutroMaxTrailingBonusSeconds: 150, OutroMinTrailingSilenceSeconds: 20, OutroSilenceEndToleranceSeconds: 15,
    BrandingEnabled: false, BrandingLogoUrl: '', BrandingFaviconUrl: '', BrandingDefaultAvatarUrl: '', BrandingBackgroundUrl: '',
    BrandingBackgroundColor: '', BrandingAccentColor: '', BrandingFontFamily: '', BrandingFontUrl: '', BrandingCustomCss: '',
    BrandingPresetCompactEpisodes: false, BrandingPresetDarkIndicators: false, BrandingPresetNarrowChannels: false, BrandingPresetHideBackdrop: false,
    BrandingPresetButtonTweaks: false, BrandingDrawerLinks: [], MediaExpiryDays: 90, PartialAvailabilityGraceHours: 48, AutoApproveGenres: [],
    QuotaOverrides: [], UserGroups: [], AnnouncementGroupIds: [],
    DiscordWebhookUrl: '', DiscordNotifyCreated: true, DiscordNotifyApproved: true, DiscordNotifyDenied: true, DiscordNotifyAvailable: true,
    DiscordColorCreated: '#3B82F6', DiscordColorApproved: '#6366F1', DiscordColorDenied: '#EF4444', DiscordColorAvailable: '#10B981',
    DiscordShowPoster: true, DiscordShowSynopsis: true, DiscordShowRequestedBy: true, DiscordShowStatus: true, DiscordShowSeason: true,
    DiscordShowLink: true, DiscordMention: '', SmtpHost: '', SmtpPort: 587, SmtpUseSsl: true, SmtpUsername: '', SmtpPassword: '',
    SmtpFromAddress: '', NotificationEmailTo: '', EmailNotifyCreated: true, EmailNotifyApproved: false, EmailNotifyDenied: false,
    EmailNotifyAvailable: false, SmtpAllowInvalidCertificate: false, TelegramBotToken: '', TelegramChatId: '', NtfyServer: '', NtfyTopic: '',
    NtfyToken: '', GotifyServer: '', GotifyToken: '', PushoverToken: '', PushoverUser: '', SlackWebhookUrl: '', NotifyWebhookUrl: '',
    ReportNotifyBell: true, DiscordNotifyReports: true, EmailNotifyReports: true, ReportNotifyOtherChannels: true, ReportReminderDays: 3,
    Language: 'auto', DownloadBackend: 'none', DownloadWebhookUrl: '', DownloadWebhookHeaders: '', RadarrUrl: '', RadarrApiKey: '',
    ProwlarrUrl: '', ProwlarrApiKey: '', RadarrRootFolderPath: '', RadarrQualityProfileId: 0, SonarrUrl: '', SonarrApiKey: '',
    SonarrRootFolderPath: '', SonarrQualityProfileId: 0, SonarrLanguageProfileId: 1, RecoverStalledDownloads: false, StalledRecoveryMinutes: 60,
    ScriptPath: '', ScriptArguments: '',
  };
}

/**
 * The settings JellyCrowd's panel masks (Web/admin.js, the 'secret' and 'secretArea'
 * fields): keys, tokens, passwords, and URLs that carry a token. ViewLok never shows
 * them; they are replaced or cleared, never read on screen.
 */
export const SECRET_KEYS = [
  'TmdbApiKey', 'DiscordWebhookUrl', 'SmtpPassword', 'TelegramBotToken', 'NtfyTopic', 'NtfyToken', 'GotifyToken', 'PushoverToken',
  'PushoverUser', 'SlackWebhookUrl', 'NotifyWebhookUrl', 'DownloadWebhookUrl', 'DownloadWebhookHeaders', 'RadarrApiKey', 'SonarrApiKey',
  'ProwlarrApiKey', 'TorrentClientPassword',
] as const satisfies readonly ConfigKey[];

export type SecretKey = (typeof SECRET_KEYS)[number];

export const isSecretKey = (key: string): key is SecretKey => (SECRET_KEYS as readonly string[]).includes(key);

/** A secret as ViewLok keeps it: whether it is set, and a short fingerprint to notice a change elsewhere. */
export interface RedactedSecret {
  readonly redacted: true;
  readonly set: boolean;
  readonly fingerprint: string;
}

/** The configuration with its secrets replaced: what the screens hold. */
export type ConfigSnapshot = Omit<PluginConfiguration, SecretKey> & { [K in SecretKey]: RedactedSecret } & Record<string, unknown>;
