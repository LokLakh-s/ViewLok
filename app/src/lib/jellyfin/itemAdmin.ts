// An administrator's actions on a library item, as jellyfin-web 12.1 does them (asked 02/10/2026: « je n'ai pas
// toutes les options sur les médias »), each through Jellyfin alone:
//   - "Actualiser les métadonnées" (src/components/refreshdialog/refreshdialog.js): POST /Items/{id}/Refresh with a
//     mode - scan for new and updated files (Default), search for missing metadata (FullRefresh), or replace all
//     metadata (FullRefresh + ReplaceAllMetadata) - and, with FullRefresh, replace the images, regenerate trickplay;
//   - "Identifier" (src/components/itemidentifier/itemidentifier.js): the item's external ids (GET
//     /Items/{id}/ExternalIdInfos), a search by name, year or id (POST /Items/RemoteSearch/{type}), then the result
//     chosen applied (POST /Items/RemoteSearch/Apply/{id}?ReplaceAllImages=…).
//   - "Modifier les sous-titres" (src/components/subtitleeditor/, subtitleuploader/): the subtitle tracks, those that
//     are files beside the video deleted (DELETE /Videos/{id}/Subtitles/{index}), a file uploaded (POST
//     /Videos/{id}/Subtitles: its text in base64, language, forced, for the deaf; .srt .vtt .ass .ssa .sub .mks).
//   - "Modifier les images" (src/components/imageeditor/, imageDownloader/, imageUploader/): the item's images (GET
//     /Items/{id}/Images), one deleted (DELETE /Items/{id}/Images/{type}/{index}), a backdrop moved (POST
//     …/{index}/Index?newIndex=), the providers' images (GET /Items/{id}/RemoteImages, 30 a page) one downloaded
//     (POST /Items/{id}/RemoteImages/Download?type=&imageUrl=), a file uploaded (POST /Items/{id}/Images/{type}: its
//     base64 text, sent as image/<extension>).
//   - "Éditer les métadonnées" (src/components/metadataEditor/): GET /Items/{id}/MetadataEditor (the choices), POST
//     /Items/{id} (the whole item: lib/jellyfin/metadataEdit.ts).
// Who sees them: an administrator (itemHelper.js canRefreshMetadata, canIdentify, canEditSubtitles, canEditImages).

import type { BaseItem, MediaStream } from './types';
import type { MetadataEditorInfo } from './metadataEdit';
import type { JellyfinClient } from './client';

const id = (v: string) => encodeURIComponent(v);

// ------------------------------------------------------------------ refresh

export type RefreshMode = 'scan' | 'missing' | 'all';

/** The query jellyfin-web sends (refreshdialog.js onSubmit): images replaced and trickplay only with a full refresh. */
export function refreshQuery(mode: RefreshMode, replaceImages: boolean, replaceTrickplay: boolean): Record<string, string> {
  const full = mode !== 'scan';
  const refresh = full ? 'FullRefresh' : 'Default';
  return {
    Recursive: 'true',
    ImageRefreshMode: refresh,
    MetadataRefreshMode: refresh,
    ReplaceAllImages: String(full && replaceImages),
    RegenerateTrickplay: String(full && replaceTrickplay),
    ReplaceAllMetadata: String(mode === 'all'),
  };
}

// ------------------------------------------------------------------ identify

/** What Identify searches on (ItemLookupInfo). */
export interface LookupInfo {
  Name?: string;
  Year?: number;
  ProviderIds: Record<string, string>;
}

/** One external id the item can carry (ExternalIdInfo: "TheMovieDb", key "Tmdb"). */
export interface ExternalIdInfo {
  Name: string;
  Key: string;
  /** "Movie", "Series", "Person"… when the provider has several kinds. */
  Type?: string | null;
  UrlFormatString?: string | null;
}

/** One answer of a remote search (RemoteSearchResult). */
export interface RemoteSearchResult {
  Name?: string | null;
  ProviderIds?: Record<string, string> | null;
  ProductionYear?: number | null;
  PremiereDate?: string | null;
  ImageUrl?: string | null;
  SearchProviderName?: string | null;
  Overview?: string | null;
}

/** The kinds Identify is offered for (canIdentify, the video ones ViewLok shows). */
export const IDENTIFIABLE = ['Movie', 'Series', 'BoxSet', 'Trailer', 'MusicVideo'] as const;

export const canIdentify = (item: BaseItem, admin: boolean) => admin && (IDENTIFIABLE as readonly string[]).includes(String(item.Type));

/**
 * The search's body (searchForIdentificationResults): the name, the year, the ids typed (empty ones too, as there);
 * null when there is neither a name nor an id ("PleaseEnterNameOrId").
 */
export function identifyLookup(o: { itemId: string; name: string; year: string; ids: Record<string, string> }): { SearchInfo: LookupInfo; ItemId: string } | null {
  const info: LookupInfo = { ProviderIds: {} };
  const name = o.name.trim();
  if (name) info.Name = name;
  const year = Number.parseInt(o.year, 10);
  if (Number.isFinite(year)) info.Year = year;
  let hasId = false;
  for (const [key, value] of Object.entries(o.ids)) {
    const v = value.trim();
    if (v) hasId = true;
    info.ProviderIds[key] = v;
  }
  if (!hasId && !info.Name) return null;
  return { SearchInfo: info, ItemId: o.itemId };
}

// ------------------------------------------------------------------ subtitles

/** The extensions jellyfin-web's uploader takes (isValidSubtitleFile). */
export const SUBTITLE_EXTENSIONS = ['.sub', '.srt', '.vtt', '.ass', '.ssa', '.mks'] as const;

/** A file's subtitle format (its extension, lower case, as jellyfin-web sends it), or null when not taken. */
export function subtitleFormat(fileName: string): string | null {
  const name = fileName.toLowerCase();
  const ext = SUBTITLE_EXTENSIONS.find((e) => name.endsWith(e));
  return ext ? ext.slice(1) : null;
}

/** "Mes sous-titres": the subtitle tracks; a track that is a file beside the video (it has a path) can be deleted. */
export function subtitleTracks(streams: readonly MediaStream[]): { index: number; title: string; path: string | null; deletable: boolean }[] {
  return streams.filter((s) => s.Type === 'Subtitle').map((s) => ({
    index: s.Index, title: s.DisplayTitle ?? s.Title ?? s.Language ?? '', path: s.Path ?? null, deletable: !!s.Path,
  }));
}

/** UploadSubtitleDto. */
export interface UploadSubtitle {
  /** The file's content, base64 (without the data: prefix). */
  Data: string;
  /** Three letters (ISO 639-2), as Jellyfin's cultures give them. */
  Language: string;
  Format: string;
  IsForced: boolean;
  IsHearingImpaired: boolean;
}

/** One language Jellyfin knows (CultureDto). */
export interface Culture {
  DisplayName: string;
  Name?: string;
  ThreeLetterISOLanguageName: string;
  TwoLetterISOLanguageName?: string;
}

// ------------------------------------------------------------------ images

/** The kinds an image can be uploaded or downloaded as (jellyfin-web's lists, in their order). */
export const IMAGE_KINDS = ['Primary', 'Art', 'Backdrop', 'Banner', 'Box', 'BoxRear', 'Disc', 'Logo', 'Menu', 'Thumb'] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

/** One of the item's images (ImageInfo). */
export interface ImageInfo {
  ImageType: string;
  ImageIndex?: number | null;
  ImageTag?: string | null;
  Path?: string | null;
  Height?: number | null;
  Width?: number | null;
  Size?: number | null;
}

/** jellyfin-web's two lists: the images (chapter pictures left out), then the backdrops in their order. */
export function imageGroups(infos: readonly ImageInfo[]): { images: ImageInfo[]; backdrops: ImageInfo[] } {
  return {
    images: infos.filter((i) => i.ImageType !== 'Backdrop' && i.ImageType !== 'Chapter'),
    backdrops: infos.filter((i) => i.ImageType === 'Backdrop').slice().sort((a, b) => (a.ImageIndex ?? 0) - (b.ImageIndex ?? 0)),
  };
}

/** One image a provider offers (RemoteImageInfo). */
export interface RemoteImageInfo {
  ProviderName?: string | null;
  Url?: string | null;
  ThumbnailUrl?: string | null;
  Height?: number | null;
  Width?: number | null;
  CommunityRating?: number | null;
  VoteCount?: number | null;
  Language?: string | null;
  Type?: string | null;
}

export interface RemoteImageResult {
  Images: RemoteImageInfo[];
  TotalRecordCount: number;
  Providers: string[];
}

/** The providers' images a page shows (imageDownloader.js browsableImagePageSize). */
export const REMOTE_PAGE = 30;

/** The query of a page of providers' images (empty type or provider: all). */
export function remoteImagesQuery(o: { type: string; provider: string; allLanguages: boolean; startIndex: number }): Record<string, string> {
  return {
    ...(o.type ? { Type: o.type } : {}),
    ...(o.provider ? { ProviderName: o.provider } : {}),
    StartIndex: String(o.startIndex),
    Limit: String(REMOTE_PAGE),
    IncludeAllLanguages: String(o.allLanguages),
  };
}

/**
 * An uploaded file's content type: the browser's own (image/jpeg), else, as jellyfin-apiclient sends it, image/<its
 * extension>.
 */
export function imageContentType(fileName: string, fileType?: string): string {
  if (fileType?.startsWith('image/')) return fileType;
  const dot = fileName.lastIndexOf('.');
  return `image/${dot === -1 ? 'jpeg' : fileName.slice(dot + 1).toLowerCase()}`;
}

export const itemAdminApi = {
  editorInfo: (c: JellyfinClient, itemId: string, signal?: AbortSignal) =>
    c.request<MetadataEditorInfo>('GET', `/Items/${id(itemId)}/MetadataEditor`, { signal }),
  saveItem: (c: JellyfinClient, itemId: string, body: Record<string, unknown>) => c.request<void>('POST', `/Items/${id(itemId)}`, { body }),
  images: (c: JellyfinClient, itemId: string, signal?: AbortSignal) => c.request<ImageInfo[]>('GET', `/Items/${id(itemId)}/Images`, { signal }),
  deleteImage: (c: JellyfinClient, itemId: string, type: string, index?: number | null) =>
    c.request<void>('DELETE', `/Items/${id(itemId)}/Images/${id(type)}${index == null ? '' : `/${index}`}`),
  moveImage: (c: JellyfinClient, itemId: string, type: string, index: number, newIndex: number) =>
    c.request<void>('POST', `/Items/${id(itemId)}/Images/${id(type)}/${index}/Index`, { query: { newIndex: String(newIndex) } }),
  remoteImages: (c: JellyfinClient, itemId: string, query: Record<string, string>, signal?: AbortSignal) =>
    c.request<RemoteImageResult>('GET', `/Items/${id(itemId)}/RemoteImages`, { query, signal }),
  remoteProviders: (c: JellyfinClient, itemId: string, signal?: AbortSignal) =>
    c.request<{ Name: string; SupportedImages?: string[] }[]>('GET', `/Items/${id(itemId)}/RemoteImages/Providers`, { signal }),
  downloadRemote: (c: JellyfinClient, itemId: string, type: string, imageUrl: string, providerName?: string | null) =>
    c.request<void>('POST', `/Items/${id(itemId)}/RemoteImages/Download`, { query: { Type: type, ImageUrl: imageUrl, ...(providerName ? { ProviderName: providerName } : {}) } }),
  uploadImage: (c: JellyfinClient, itemId: string, type: string, base64: string, contentType: string) =>
    c.request<void>('POST', `/Items/${id(itemId)}/Images/${id(type)}`, { raw: { text: base64, contentType } }),
  deleteSubtitle: (c: JellyfinClient, itemId: string, index: number) =>
    c.request<void>('DELETE', `/Videos/${id(itemId)}/Subtitles/${index}`),
  uploadSubtitle: (c: JellyfinClient, itemId: string, dto: UploadSubtitle) =>
    c.request<void>('POST', `/Videos/${id(itemId)}/Subtitles`, { body: dto }),
  cultures: (c: JellyfinClient, signal?: AbortSignal) => c.request<Culture[]>('GET', '/Localization/Cultures', { signal }),
  refresh: (c: JellyfinClient, itemId: string, query: Record<string, string>) =>
    c.request<void>('POST', `/Items/${id(itemId)}/Refresh`, { query }),
  externalIds: (c: JellyfinClient, itemId: string, signal?: AbortSignal) =>
    c.request<ExternalIdInfo[]>('GET', `/Items/${id(itemId)}/ExternalIdInfos`, { signal }),
  remoteSearch: (c: JellyfinClient, itemType: string, body: { SearchInfo: LookupInfo; ItemId: string }) =>
    c.request<RemoteSearchResult[]>('POST', `/Items/RemoteSearch/${id(itemType)}`, { body }),
  applySearch: (c: JellyfinClient, itemId: string, result: RemoteSearchResult, replaceAllImages: boolean) =>
    c.request<void>('POST', `/Items/RemoteSearch/Apply/${id(itemId)}`, { query: { ReplaceAllImages: String(replaceAllImages) }, body: result }),
};
