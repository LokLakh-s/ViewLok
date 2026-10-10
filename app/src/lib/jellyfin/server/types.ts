// What Jellyfin 12.1's administration routes answer, the fields ViewLok reads (checked on the server's OpenAPI
// document, /api-docs/openapi.json). A configuration is kept whole (index signature): a save sends back every field
// it read, ViewLok's changes put over them (lib/jellyfin/server/form.ts).

import type { BaseItem, PlayMethod } from '../types';

/** GET /System/Info. */
export interface SystemInfo {
  ServerName?: string | null;
  Version?: string | null;
  Id?: string | null;
  OperatingSystemDisplayName?: string | null;
  SystemArchitecture?: string | null;
  HasPendingRestart?: boolean;
  IsShuttingDown?: boolean;
  CanSelfRestart?: boolean;
  HasUpdateAvailable?: boolean;
  LocalAddress?: string | null;
}

/** A folder of the server and the disk it is on (GET /System/Info/Storage). Sizes in bytes; -1 or absent: unknown. */
export interface FolderStorage {
  Path: string;
  FreeSpace?: number;
  UsedSpace?: number;
  StorageType?: string | null;
  DeviceId?: string | null;
}

export interface SystemStorage {
  ProgramDataFolder?: FolderStorage;
  WebFolder?: FolderStorage;
  ImageCacheFolder?: FolderStorage;
  CacheFolder?: FolderStorage;
  LogFolder?: FolderStorage;
  InternalMetadataFolder?: FolderStorage;
  TranscodingTempFolder?: FolderStorage;
  Libraries?: { Id: string; Name?: string | null; Folders?: FolderStorage[] }[];
}

/** GET /Items/Counts. */
export interface ItemCounts {
  MovieCount?: number;
  SeriesCount?: number;
  EpisodeCount?: number;
  ArtistCount?: number;
  ProgramCount?: number;
  TrailerCount?: number;
  SongCount?: number;
  AlbumCount?: number;
  MusicVideoCount?: number;
  BoxSetCount?: number;
  BookCount?: number;
  ItemCount?: number;
}

export type TaskState = 'Idle' | 'Cancelling' | 'Running';
export type TaskCompletionStatus = 'Completed' | 'Failed' | 'Cancelled' | 'Aborted';
export type TaskTriggerType = 'DailyTrigger' | 'WeeklyTrigger' | 'IntervalTrigger' | 'StartupTrigger';
export type DayOfWeek = 'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';

export interface TaskTrigger {
  Type: TaskTriggerType;
  /** Ticks after midnight (daily and weekly). */
  TimeOfDayTicks?: number | null;
  IntervalTicks?: number | null;
  DayOfWeek?: DayOfWeek | null;
  MaxRuntimeTicks?: number | null;
}

export interface TaskResult {
  StartTimeUtc?: string;
  EndTimeUtc?: string;
  Status?: TaskCompletionStatus;
  ErrorMessage?: string | null;
  LongErrorMessage?: string | null;
}

/** GET /ScheduledTasks. */
export interface TaskInfo {
  Id: string;
  Name?: string | null;
  State?: TaskState;
  CurrentProgressPercentage?: number | null;
  LastExecutionResult?: TaskResult | null;
  Triggers?: TaskTrigger[] | null;
  Description?: string | null;
  Category?: string | null;
  IsHidden?: boolean;
  Key?: string | null;
}

export type LogLevel = 'Trace' | 'Debug' | 'Information' | 'Warning' | 'Error' | 'Critical' | 'None';

/** GET /System/ActivityLog/Entries. */
export interface ActivityEntry {
  Id: number;
  Name?: string | null;
  Overview?: string | null;
  ShortOverview?: string | null;
  Type?: string | null;
  ItemId?: string | null;
  Date: string;
  /** The empty guid for the server's own entries. */
  UserId?: string | null;
  UserPrimaryImageTag?: string | null;
  Severity?: LogLevel;
}

export interface Paged<T> {
  Items?: T[];
  TotalRecordCount?: number;
  StartIndex?: number;
}

export type TranscodeReason = string;

/** A session (GET /Sessions): an app signed in, and what it plays. */
export interface Session {
  Id: string;
  UserId?: string | null;
  UserName?: string | null;
  UserPrimaryImageTag?: string | null;
  Client?: string | null;
  DeviceName?: string | null;
  DeviceId?: string | null;
  ApplicationVersion?: string | null;
  LastActivityDate?: string;
  RemoteEndPoint?: string | null;
  IsActive?: boolean;
  SupportsRemoteControl?: boolean;
  SupportsMediaControl?: boolean;
  NowPlayingItem?: BaseItem | null;
  PlayState?: {
    PositionTicks?: number | null;
    IsPaused?: boolean;
    PlayMethod?: PlayMethod | null;
    MediaSourceId?: string | null;
  } | null;
  TranscodingInfo?: {
    AudioCodec?: string | null;
    VideoCodec?: string | null;
    Container?: string | null;
    IsVideoDirect?: boolean;
    IsAudioDirect?: boolean;
    Bitrate?: number | null;
    Framerate?: number | null;
    CompletionPercentage?: number | null;
    Width?: number | null;
    Height?: number | null;
    AudioChannels?: number | null;
    HardwareAccelerationType?: string | null;
    TranscodeReasons?: TranscodeReason[] | null;
  } | null;
  SupportedCommands?: string[] | null;
}

/** GET /Localization/Options: the interface languages. */
export interface LocalizationOption {
  Name?: string | null;
  Value?: string | null;
}

/** GET /Localization/Cultures. */
export interface Culture {
  DisplayName?: string | null;
  Name?: string | null;
  TwoLetterISOLanguageName?: string | null;
  ThreeLetterISOLanguageName?: string | null;
}

/** GET /Localization/Countries. */
export interface Country {
  DisplayName?: string | null;
  Name?: string | null;
  TwoLetterISORegionName?: string | null;
}

/** A configuration as read: every field kept, ViewLok reading some. */
export type Config = Record<string, unknown>;

/** GET /System/Configuration/branding. */
export interface BrandingOptions extends Config {
  LoginDisclaimer?: string | null;
  CustomCss?: string | null;
  SplashscreenEnabled?: boolean;
}

/** An entry of a folder (GET /Environment/DirectoryContents, /Environment/Drives). */
export interface FileSystemEntry {
  Name: string;
  Path: string;
  Type: 'File' | 'Directory' | 'NetworkComputer' | 'NetworkShare';
}
