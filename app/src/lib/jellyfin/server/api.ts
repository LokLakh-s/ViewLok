// Jellyfin's administration routes, as jellyfin-web 12.1's dashboard calls them (src/apps/dashboard/), for ViewLok's
// own administration (docs/PARITE-TABLEAU-DE-BORD.md). Checked on the server's OpenAPI document. All need an
// administrator's session; a configuration is always read again before it is written (lib/jellyfin/server/form.ts).

import type { JellyfinClient } from '../client';
import type {
  ActivityEntry, BrandingOptions, Config, Country, Culture, FileSystemEntry, ItemCounts, LocalizationOption, LogLevel, Paged, Session, SystemInfo, SystemStorage, TaskInfo, TaskTrigger,
} from './types';

type Signal = AbortSignal | undefined;
const enc = encodeURIComponent;

/** A device as GET /Devices lists it (its access token is never read). */
export interface DeviceInfo {
  Id: string;
  Name?: string | null;
  CustomName?: string | null;
  AppName?: string | null;
  AppVersion?: string | null;
  LastUserName?: string | null;
  LastUserId?: string | null;
  DateLastActivity?: string | null;
  IconUrl?: string | null;
}

/** An API key (GET /Auth/Keys): the key itself is what the page is for, shown to the administrator. */
export interface ApiKey {
  Id?: number;
  AccessToken: string;
  AppName?: string | null;
  DateCreated?: string | null;
  DateLastActivity?: string | null;
}

/** A server log file (GET /System/Logs). */
export interface LogFile {
  Name: string;
  DateCreated?: string;
  DateModified?: string;
  Size?: number;
}

/** What the activity log can be filtered on (GET /System/ActivityLog/Entries). */
export interface ActivityQuery {
  startIndex?: number;
  limit?: number;
  minDate?: string;
  maxDate?: string;
  /** true: the members' entries; false: the server's own (jellyfin-web's "Alertes"). */
  hasUserId?: boolean;
  name?: string;
  type?: string;
  shortOverview?: string;
  username?: string;
  severity?: LogLevel;
  sortBy?: ActivitySort[];
  sortOrder?: ('Ascending' | 'Descending')[];
}

/** ActivityLogSortBy, its spelling kept ("Overiew"). */
export type ActivitySort = 'Name' | 'Overiew' | 'ShortOverview' | 'Type' | 'DateCreated' | 'Username' | 'LogSeverity';

export const serverApi = {
  info: (c: JellyfinClient, signal?: Signal) => c.request<SystemInfo>('GET', '/System/Info', { signal }),
  storage: (c: JellyfinClient, signal?: Signal) => c.request<SystemStorage>('GET', '/System/Info/Storage', { signal }),
  counts: (c: JellyfinClient, signal?: Signal) => c.request<ItemCounts>('GET', '/Items/Counts', { signal }),
  /** Whether the server answers at all (after a restart). */
  ping: (c: JellyfinClient, signal?: Signal) => c.request<unknown>('GET', '/System/Info/Public', { signal }),
  restart: (c: JellyfinClient) => c.request<void>('POST', '/System/Restart'),
  shutdown: (c: JellyfinClient) => c.request<void>('POST', '/System/Shutdown'),
  /** "Scanner toutes les bibliothèques". */
  scanAll: (c: JellyfinClient) => c.request<void>('POST', '/Library/Refresh'),

  /** The server's configuration, whole (POST sends it back whole). */
  config: (c: JellyfinClient, signal?: Signal) => c.request<Config>('GET', '/System/Configuration', { signal }),
  saveConfig: (c: JellyfinClient, config: Config) => c.request<void>('POST', '/System/Configuration', { body: config }),
  /** A named part of it: "branding", "encoding", "network", "metadata", "xbmcmetadata", "livetv"… */
  named: <T extends Config = Config>(c: JellyfinClient, key: string, signal?: Signal) => c.request<T>('GET', `/System/Configuration/${enc(key)}`, { signal }),
  saveNamed: (c: JellyfinClient, key: string, config: Config) => c.request<void>('POST', `/System/Configuration/${enc(key)}`, { body: config }),

  branding: (c: JellyfinClient, signal?: Signal) => serverApi.named<BrandingOptions>(c, 'branding', signal),
  /** The splash screen, as base64 text with the file's type (jellyfin-web sends it so). */
  uploadSplash: (c: JellyfinClient, base64: string, contentType: string) => c.request<void>('POST', '/Branding/Splashscreen', { raw: { text: base64, contentType } }),
  deleteSplash: (c: JellyfinClient) => c.request<void>('DELETE', '/Branding/Splashscreen'),

  languages: (c: JellyfinClient, signal?: Signal) => c.request<LocalizationOption[]>('GET', '/Localization/Options', { signal }),
  cultures: (c: JellyfinClient, signal?: Signal) => c.request<Culture[]>('GET', '/Localization/Cultures', { signal }),
  countries: (c: JellyfinClient, signal?: Signal) => c.request<Country[]>('GET', '/Localization/Countries', { signal }),

  /** Folders (and files) on the server, for a path field's browser. */
  directory: (c: JellyfinClient, path: string, files: boolean, signal?: Signal) =>
    c.request<FileSystemEntry[]>('GET', '/Environment/DirectoryContents', { query: { path, includeFiles: files, includeDirectories: true }, signal }),
  drives: (c: JellyfinClient, signal?: Signal) => c.request<FileSystemEntry[]>('GET', '/Environment/Drives', { signal }),
  parent: (c: JellyfinClient, path: string, signal?: Signal) => c.request<string | null>('GET', '/Environment/ParentPath', { query: { path }, signal }),
  defaultDirectory: (c: JellyfinClient, signal?: Signal) =>
    c.request<{ Path?: string | null }>('GET', '/Environment/DefaultDirectoryBrowser', { signal }).then((r) => r?.Path ?? null),

  sessions: (c: JellyfinClient, signal?: Signal) => c.request<Session[]>('GET', '/Sessions', { query: { activeWithinSeconds: 960 }, signal }),
  sendMessage: (c: JellyfinClient, sessionId: string, text: string) =>
    c.request<void>('POST', `/Sessions/${enc(sessionId)}/Message`, { body: { Header: '', Text: text, TimeoutMs: 5000 } }),
  /** "PlayPause", "Stop"… on a session that can be controlled. */
  playing: (c: JellyfinClient, sessionId: string, command: 'PlayPause' | 'Stop') => c.request<void>('POST', `/Sessions/${enc(sessionId)}/Playing/${command}`),

  activity: (c: JellyfinClient, q: ActivityQuery, signal?: Signal) =>
    c.request<Paged<ActivityEntry>>('GET', '/System/ActivityLog/Entries', { query: { ...q }, signal }),

  tasks: (c: JellyfinClient, signal?: Signal) => c.request<TaskInfo[]>('GET', '/ScheduledTasks', { query: { isHidden: false }, signal }),
  task: (c: JellyfinClient, id: string, signal?: Signal) => c.request<TaskInfo>('GET', `/ScheduledTasks/${enc(id)}`, { signal }),
  startTask: (c: JellyfinClient, id: string) => c.request<void>('POST', `/ScheduledTasks/Running/${enc(id)}`),
  stopTask: (c: JellyfinClient, id: string) => c.request<void>('DELETE', `/ScheduledTasks/Running/${enc(id)}`),
  /** A task's triggers, all of them (the list replaces the one on the server). */
  setTriggers: (c: JellyfinClient, id: string, triggers: TaskTrigger[]) => c.request<void>('POST', `/ScheduledTasks/${enc(id)}/Triggers`, { body: triggers }),

  devices: (c: JellyfinClient, signal?: Signal) =>
    c.request<{ Items?: DeviceInfo[] }>('GET', '/Devices', { signal }).then((r) => (r?.Items ?? []).map(({ Id, Name, CustomName, AppName, AppVersion, LastUserName, LastUserId, DateLastActivity, IconUrl }) =>
      ({ Id, Name, CustomName, AppName, AppVersion, LastUserName, LastUserId, DateLastActivity, IconUrl }))),
  renameDevice: (c: JellyfinClient, id: string, name: string) => c.request<void>('POST', '/Devices/Options', { query: { id }, body: { DeviceId: id, CustomName: name } }),
  deleteDevice: (c: JellyfinClient, id: string) => c.request<void>('DELETE', '/Devices', { query: { id } }),

  keys: (c: JellyfinClient, signal?: Signal) => c.request<Paged<ApiKey>>('GET', '/Auth/Keys', { signal }).then((r) => r?.Items ?? []),
  createKey: (c: JellyfinClient, app: string) => c.request<void>('POST', '/Auth/Keys', { query: { app } }),
  revokeKey: (c: JellyfinClient, key: string) => c.request<void>('DELETE', `/Auth/Keys/${enc(key)}`),

  logs: (c: JellyfinClient, signal?: Signal) => c.request<LogFile[]>('GET', '/System/Logs', { signal }),
  log: (c: JellyfinClient, name: string, signal?: Signal) => c.request<string>('GET', '/System/Logs/Log', { query: { name }, signal, text: true }),
};
