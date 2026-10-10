// The server's libraries, as jellyfin-web 12.1's dashboard manages them (src/apps/dashboard/routes/libraries,
// components/mediaLibraryCreator, mediaLibraryEditor, libraryoptionseditor), on Jellyfin 12.1's routes (checked on
// its OpenAPI document). A library's options are sent whole (UpdateLibraryOptionsDto): always read again first, the
// changed fields put over them (lib/jellyfin/server/form.ts).

import type { JellyfinClient } from '../client';
import type { Config } from './types';

type Signal = AbortSignal | undefined;
const enc = encodeURIComponent;

export type CollectionType = 'movies' | 'tvshows' | 'music' | 'musicvideos' | 'homevideos' | 'boxsets' | 'books' | 'mixed';
/** jellyfin-web's choice of content type, in its order (features/libraries/utils/collectionTypeOptions.ts). */
export const COLLECTION_TYPES: CollectionType[] = ['movies', 'music', 'tvshows', 'books', 'homevideos', 'musicvideos', 'mixed'];

/** A library (GET /Library/VirtualFolders). */
export interface VirtualFolder {
  Name: string;
  Locations?: string[];
  /** Absent for "Films et séries mélangés". */
  CollectionType?: CollectionType | null;
  LibraryOptions?: Config;
  ItemId: string;
  PrimaryImageItemId?: string | null;
  RefreshProgress?: number | null;
  RefreshStatus?: string | null;
}

export interface PluginOption { Name: string; DefaultEnabled: boolean }
export interface ImageOption { Type: string; Limit: number; MinWidth: number }

/** What the server offers for a kind of library (GET /Libraries/AvailableOptions). */
export interface AvailableOptions {
  MetadataSavers: PluginOption[];
  MetadataReaders: PluginOption[];
  SubtitleFetchers: PluginOption[];
  LyricFetchers: PluginOption[];
  MediaSegmentProviders: PluginOption[];
  TypeOptions: {
    Type: string;
    MetadataFetchers: PluginOption[];
    ImageFetchers: PluginOption[];
    SimilarItemProviders: PluginOption[];
    SupportedImageTypes: string[];
    DefaultImageOptions: ImageOption[];
  }[];
}

export const librariesApi = {
  list: (c: JellyfinClient, signal?: Signal) => c.request<VirtualFolder[]>('GET', '/Library/VirtualFolders', { signal }),
  available: (c: JellyfinClient, contentType: CollectionType | '', isNew: boolean, signal?: Signal) =>
    c.request<AvailableOptions>('GET', '/Libraries/AvailableOptions', { query: { libraryContentType: contentType || undefined, isNewLibrary: isNew }, signal }),
  /** A new library: its name, kind and folders, scanned at once (as jellyfin-web asks). */
  add: (c: JellyfinClient, name: string, type: CollectionType, paths: string[], options: Config) =>
    c.request<void>('POST', '/Library/VirtualFolders', {
      query: { name, collectionType: type === 'mixed' ? undefined : type, paths, refreshLibrary: true },
      body: { LibraryOptions: { ...options, PathInfos: paths.map((Path) => ({ Path })) } },
    }),
  remove: (c: JellyfinClient, name: string) => c.request<void>('DELETE', '/Library/VirtualFolders', { query: { name, refreshLibrary: true } }),
  rename: (c: JellyfinClient, name: string, newName: string) =>
    c.request<void>('POST', '/Library/VirtualFolders/Name', { query: { name, newName, refreshLibrary: true } }),
  addPath: (c: JellyfinClient, name: string, path: string) =>
    c.request<void>('POST', '/Library/VirtualFolders/Paths', { query: { refreshLibrary: true }, body: { Name: name, PathInfo: { Path: path } } }),
  removePath: (c: JellyfinClient, name: string, path: string) =>
    c.request<void>('DELETE', '/Library/VirtualFolders/Paths', { query: { name, path, refreshLibrary: true } }),
  saveOptions: (c: JellyfinClient, id: string, options: Config) =>
    c.request<void>('POST', '/Library/VirtualFolders/LibraryOptions', { body: { Id: id, LibraryOptions: options } }),
  /** "Scanner la bibliothèque": its files looked at again (jellyfin-web's refresh dialog, default mode). */
  scan: (c: JellyfinClient, itemId: string, mode: 'Default' | 'FullRefresh' = 'Default', replace = false) =>
    c.request<void>('POST', `/Items/${enc(itemId)}/Refresh`, {
      query: { metadataRefreshMode: mode, imageRefreshMode: mode, replaceAllMetadata: replace, replaceAllImages: replace },
    }),
};

/** jellyfin-web's sections of the options, by kind of library (libraryoptionseditor.js setContentType). */
export function optionSections(type: CollectionType | '') {
  const mixed = type === '' || type === 'mixed';
  return {
    photos: type === 'homevideos',
    chapters: mixed || ['movies', 'tvshows', 'musicvideos', 'homevideos'].includes(type),
    series: type === 'tvshows',
    embeddedTitles: !['books', 'boxsets', 'music'].includes(type),
    episodeInfos: type === 'tvshows',
    embeddedSubtitles: mixed || ['tvshows', 'movies', 'musicvideos'].includes(type),
    music: type === 'music',
    collections: type === 'movies' || mixed,
  };
}

/** Plugins in the library's order, any not in it first, as jellyfin-web sorts them (getOrderedPlugins: indexOf). */
export function orderedPlugins<T extends { Name: string }>(plugins: readonly T[], order: readonly string[] | undefined): T[] {
  const rank = (name: string) => (order ?? []).indexOf(name);
  return [...plugins].sort((a, b) => rank(a.Name) - rank(b.Name));
}
