// Extensions and backups of the server, as jellyfin-web 12.1 calls them (src/apps/dashboard/features/plugins,
// features/backups; checked on the server's OpenAPI document): the installed plugins (GET /Plugins), the catalogue of
// the repositories (GET /Packages), the repositories (GET|POST /Repositories), install, enable, disable, uninstall;
// the backups (GET /Backup, POST /Backup/Create, POST /Backup/Restore). One list joins the installed plugins and the
// catalogue, by id (pluginDetails), as jellyfin-web's usePluginDetails does.

import type { JellyfinClient } from '../client';

type Signal = AbortSignal | undefined;
const enc = encodeURIComponent;

export type PluginStatus = 'Active' | 'Restart' | 'Deleted' | 'Superseded' | 'Superceded' | 'Malfunctioned' | 'NotSupported' | 'Disabled';

export interface PluginInfo {
  Id: string;
  Name: string;
  Version: string;
  Description?: string | null;
  CanUninstall?: boolean;
  HasImage?: boolean;
  Status: PluginStatus;
}

export interface VersionInfo {
  version: string;
  VersionNumber?: string;
  changelog?: string | null;
  targetAbi?: string | null;
  timestamp?: string | null;
  repositoryName?: string | null;
  repositoryUrl?: string | null;
}

export interface PackageInfo {
  name: string;
  guid: string;
  description?: string | null;
  overview?: string | null;
  owner?: string | null;
  category?: string | null;
  imageUrl?: string | null;
  versions?: VersionInfo[];
}

export interface Repository {
  Name: string;
  Url: string;
  Enabled: boolean;
}

export interface ConfigurationPage {
  Name: string;
  PluginId?: string | null;
  EnableInMainMenu?: boolean;
  DisplayName?: string | null;
}

export interface BackupOptions {
  Metadata: boolean;
  Trickplay: boolean;
  Subtitles: boolean;
  Database: boolean;
}

export interface BackupManifest {
  ServerVersion?: string | null;
  BackupEngineVersion?: string | null;
  DateCreated?: string | null;
  Path: string;
  Options?: Partial<BackupOptions> | null;
}

/** The official repository's address: a plugin from anywhere else is installed after a warning (jellyfin-web's). */
export const TRUSTED_REPO = 'https://repo.jellyfin.org/';

/** jellyfin-web's categories (features/plugins/constants/pluginCategory.ts); any other is "Other". */
export const PLUGIN_CATEGORIES = ['Administration', 'General', 'Anime', 'Books', 'LiveTV', 'MoviesAndShows', 'Music', 'Subtitles', 'Other'] as const;
export type PluginCategory = (typeof PLUGIN_CATEGORIES)[number];

/** The plugins Jellyfin ships, which no repository lists: their category as jellyfin-web gives it. */
const BUILT_IN: Record<string, PluginCategory> = {
  a629c0dafac54c7e931a7174223f14c8: 'Music', // AudioDB
  '8c95c4d2e50c4fb0a4f36c06ff0f9a1a': 'Music', // MusicBrainz
  a628c0dafac54c7e9d1a7134223f14c8: 'MoviesAndShows', // OMDb
  b8715ed16c4745289ad3f72deb539cd4: 'MoviesAndShows', // TMDb
  '872a78491171458da6fb3de3d442ad30': 'General', // Studio Images
};

/** One plugin, installed or offered: what the list and its page show. */
export interface PluginDetails {
  id: string;
  name: string;
  description: string;
  owner: string | null;
  category: PluginCategory;
  /** Installed: its state; null: only in the catalogue. */
  status: PluginStatus | null;
  enabled: boolean;
  canUninstall: boolean;
  /** The installed version, else the newest offered. */
  version: VersionInfo | null;
  /** Every version the repositories offer, newest first. */
  versions: VersionInfo[];
  /** A newer version than the installed one is offered. */
  update: VersionInfo | null;
  hasImage: boolean;
  imageUrl: string | null;
  /** Its settings page in jellyfin-web, by name (configurationpage?name=). */
  settingsPage: string | null;
}

const ids = (id: string) => id.replace(/-/g, '').toLowerCase();

/** Compares "1.2.10.0" and "1.2.9.0" part by part. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

const categoryOf = (raw: string | null | undefined): PluginCategory => {
  const found = PLUGIN_CATEGORIES.find((c) => c.toLowerCase() === (raw ?? '').toLowerCase());
  return found ?? 'Other';
};

/** The installed plugins and the catalogue as one list, by name (jellyfin-web's usePluginDetails). */
export function pluginDetails(plugins: readonly PluginInfo[], packages: readonly PackageInfo[], pages: readonly ConfigurationPage[]): PluginDetails[] {
  const all = new Map<string, { plugin?: PluginInfo; pkg?: PackageInfo }>();
  for (const pkg of packages) if (pkg.guid) all.set(ids(pkg.guid), { ...all.get(ids(pkg.guid)), pkg });
  for (const plugin of plugins) {
    // Several versions of one plugin may be listed (an update waiting for a restart): the active one first.
    const known = all.get(ids(plugin.Id))?.plugin;
    if (known && known.Status === 'Active' && plugin.Status !== 'Active') continue;
    all.set(ids(plugin.Id), { ...all.get(ids(plugin.Id)), plugin });
  }
  return [...all.entries()].map(([id, { plugin, pkg }]): PluginDetails => {
    const versions = [...(pkg?.versions ?? [])].sort((a, b) => compareVersions(b.version, a.version));
    const installed = plugin ? versions.find((v) => v.version === plugin.Version) ?? { version: plugin.Version } : null;
    const newest = versions[0] ?? null;
    const page = pages.filter((p) => p.PluginId && ids(p.PluginId) === id);
    return {
      id: plugin?.Id ?? pkg!.guid,
      name: plugin?.Name || pkg?.name || id,
      description: plugin?.Description || pkg?.description || pkg?.overview || '',
      owner: pkg?.owner ?? null,
      category: pkg ? categoryOf(pkg.category) : BUILT_IN[id] ?? 'Other',
      status: plugin?.Status ?? null,
      enabled: !!plugin && plugin.Status !== 'Disabled',
      canUninstall: !!plugin?.CanUninstall,
      version: installed ?? newest,
      versions,
      update: plugin && newest && compareVersions(newest.version, plugin.Version) > 0 ? newest : null,
      hasImage: !!plugin?.HasImage,
      imageUrl: pkg?.imageUrl || null,
      settingsPage: (page.find((p) => p.EnableInMainMenu) ?? page[0])?.Name ?? null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export const pluginsApi = {
  plugins: (c: JellyfinClient, signal?: Signal) => c.request<PluginInfo[]>('GET', '/Plugins', { signal }),
  packages: (c: JellyfinClient, signal?: Signal) => c.request<PackageInfo[]>('GET', '/Packages', { signal }),
  pages: (c: JellyfinClient, signal?: Signal) => c.request<ConfigurationPage[]>('GET', '/web/ConfigurationPages', { signal }),
  install: (c: JellyfinClient, name: string, guid: string, version: VersionInfo) =>
    c.request<void>('POST', `/Packages/Installed/${enc(name)}`, { query: { assemblyGuid: guid, version: version.version, ...(version.repositoryUrl ? { repositoryUrl: version.repositoryUrl } : {}) } }),
  enable: (c: JellyfinClient, id: string, version: string) => c.request<void>('POST', `/Plugins/${enc(id)}/${enc(version)}/Enable`),
  disable: (c: JellyfinClient, id: string, version: string) => c.request<void>('POST', `/Plugins/${enc(id)}/${enc(version)}/Disable`),
  uninstall: (c: JellyfinClient, id: string, version: string) => c.request<void>('DELETE', `/Plugins/${enc(id)}/${enc(version)}`),
  repositories: (c: JellyfinClient, signal?: Signal) => c.request<Repository[]>('GET', '/Repositories', { signal }),
  saveRepositories: (c: JellyfinClient, list: Repository[]) => c.request<void>('POST', '/Repositories', { body: list }),
  backups: (c: JellyfinClient, signal?: Signal) => c.request<BackupManifest[]>('GET', '/Backup', { signal }),
  createBackup: (c: JellyfinClient, options: BackupOptions) => c.request<BackupManifest>('POST', '/Backup/Create', { body: options }),
  restoreBackup: (c: JellyfinClient, path: string) => c.request<void>('POST', '/Backup/Restore', { body: { ArchiveFileName: path } }),
};
