// The Jellyfin 12.1 endpoints ViewLok uses, checked against the server's source
// (jellyfin/jellyfin, tag v12.1, Jellyfin.Api/Controllers). The user is the token's:
// no userId in the paths (the /Users/{userId}/… forms are kept for compatibility only).
//
// The query builders are pure functions, tested on their own (test/jellyfin.test.ts).

import { adjacentEpisodesQuery } from '../playback/episodes';
import type { SessionInfo } from '../playback/stats';
import type { JellyfinClient } from './client';
import type { BaseItem, CollectionType, ItemKind, MediaSegment, PlaybackInfoResponse, QueryResult, User, UserItemData } from './types';
import type { Query } from './urls';

/** Images and user data every card needs; one image of each type is enough. */
const CARD_QUERY = {
  fields: ['PrimaryImageAspectRatio'],
  enableImageTypes: ['Primary', 'Backdrop', 'Thumb'],
  imageTypeLimit: 1,
  enableUserData: true,
} satisfies Query;

/** Next up ignores series not watched for this long (jellyfin-web's default: a year). */
export const NEXT_UP_WINDOW_DAYS = 365;

/** Libraries ViewLok browses: video ones (no collectionType = mixed films and series). */
const VIDEO_LIBRARIES: ReadonlySet<string> = new Set(['movies', 'tvshows', 'homevideos', 'musicvideos']);

export function isVideoLibrary(view: BaseItem): boolean {
  return !view.CollectionType || VIDEO_LIBRARIES.has(view.CollectionType);
}

/** What a library's page lists: its titles, not their files (episodes stay under their series). */
export function itemTypesFor(collectionType: CollectionType | string | undefined): ItemKind[] {
  switch (collectionType) {
    case 'movies': return ['Movie'];
    case 'tvshows': return ['Series'];
    case 'homevideos': return ['Video'];
    case 'musicvideos': return ['MusicVideo'];
    default: return ['Movie', 'Series', 'Video'];
  }
}

export type LibrarySort = 'title' | 'dateAdded' | 'year' | 'rating';
export const LIBRARY_SORTS: LibrarySort[] = ['title', 'dateAdded', 'year', 'rating'];

/** Each sort in its natural direction, ties broken by title (ItemSortBy, SortOrder). */
const SORTS: Record<LibrarySort, { sortBy: string[]; sortOrder: string[] }> = {
  title: { sortBy: ['SortName'], sortOrder: ['Ascending'] },
  dateAdded: { sortBy: ['DateCreated', 'SortName'], sortOrder: ['Descending', 'Ascending'] },
  year: { sortBy: ['ProductionYear', 'PremiereDate', 'SortName'], sortOrder: ['Descending', 'Descending', 'Ascending'] },
  rating: { sortBy: ['CommunityRating', 'SortName'], sortOrder: ['Descending', 'Ascending'] },
};

export function libraryQuery(o: {
  libraryId: string;
  collectionType?: CollectionType | string;
  sort: LibrarySort;
  startIndex: number;
  limit: number;
}): Query {
  return {
    parentId: o.libraryId,
    recursive: true,
    includeItemTypes: itemTypesFor(o.collectionType),
    ...SORTS[o.sort],
    startIndex: o.startIndex,
    limit: o.limit,
    fields: ['PrimaryImageAspectRatio'],
    enableImageTypes: ['Primary'],
    imageTypeLimit: 1,
    enableUserData: true,
    enableTotalRecordCount: true,
  };
}

export function resumeQuery(limit: number): Query {
  return { ...CARD_QUERY, limit, mediaTypes: ['Video'], enableTotalRecordCount: false };
}

/**
 * Home: the next episodes of the series watched lately; those half seen are in
 * "Reprendre" already. One series (its page's play button): its next episode, half
 * seen or not, however long ago it was watched.
 */
export function nextUpQuery(limit: number, now: number, seriesId?: string): Query {
  const home = seriesId === undefined;
  return {
    ...CARD_QUERY,
    limit,
    seriesId,
    enableResumable: !home,
    enableRewatching: false,
    enableTotalRecordCount: false,
    nextUpDateCutoff: home ? new Date(now - NEXT_UP_WINDOW_DAYS * 86_400_000).toISOString() : undefined,
  };
}

/**
 * The episodes last played, the latest first (DatePlayed: the member's LastPlayedDate), one series' or every one's:
 * what lib/lastWatched.ts weighs, the episode's place and the member's data on it, no images.
 */
export function lastPlayedQuery(limit: number, seriesId?: string): Query {
  return {
    parentId: seriesId,
    recursive: true,
    includeItemTypes: ['Episode'],
    isMissing: false,
    sortBy: ['DatePlayed'],
    sortOrder: ['Descending'],
    enableUserData: true,
    enableImages: false,
    limit,
    enableTotalRecordCount: false,
  };
}

/** A series' episodes from one of them on, in the series' order (TvShowsController.GetEpisodes, startItemId), as cards. */
export function episodesFromQuery(startItemId: string, limit: number): Query {
  return { ...CARD_QUERY, startItemId, limit, isMissing: false };
}

export function latestQuery(parentId: string, limit: number): Query {
  // The dates place a saga's parts among the films (lib/sagaGrid.ts).
  return { ...CARD_QUERY, fields: [...CARD_QUERY.fields, 'DateCreated'], parentId, limit, groupItems: true };
}

export type SearchKind = 'Movie' | 'Series' | 'Episode';

export function searchQuery(term: string, kind: SearchKind, limit: number): Query {
  return { ...CARD_QUERY, searchTerm: term, includeItemTypes: [kind], recursive: true, limit, enableTotalRecordCount: false };
}

export function seasonsQuery(): Query {
  return { enableUserData: true, isMissing: false, enableImageTypes: ['Primary'], imageTypeLimit: 1 };
}

export function episodesQuery(seasonId: string): Query {
  return {
    seasonId,
    isMissing: false,
    fields: ['Overview', 'PrimaryImageAspectRatio'],
    enableImageTypes: ['Primary', 'Thumb'],
    imageTypeLimit: 1,
    enableUserData: true,
  };
}

/**
 * What the member liked (the heart: IsFavorite), of these kinds: "J'aime"'s episodes in series order, the home's row
 * at random (a different handful each visit; the page has them all).
 */
export function likedQuery(kinds: ItemKind[], limit: number, order: 'series' | 'random'): Query {
  return {
    ...CARD_QUERY,
    includeItemTypes: kinds,
    filters: ['IsFavorite'],
    recursive: true,
    collapseBoxSetItems: false,
    sortBy: order === 'random' ? ['Random'] : ['SeriesSortName', 'ParentIndexNumber', 'IndexNumber'],
    limit,
    enableTotalRecordCount: false,
  };
}

/**
 * GET /Persons (PersonsController.GetPersons, 12.1): the people whose name contains the words, among the titles this
 * member may see (its AccessFilter), with their photo.
 */
export function personsQuery(term: string, limit: number): Query {
  return { searchTerm: term, limit, enableImageTypes: ['Primary'], imageTypeLimit: 1, enableUserData: false };
}

/** Similar titles: a poster each, and the member's state on them. */
export function similarQuery(limit: number): Query {
  return { limit, fields: ['PrimaryImageAspectRatio'], enableUserData: true };
}

type Signal = AbortSignal | undefined;
const id = (value: string) => encodeURIComponent(value);

export const api = {
  /** GET /Users/Me: the token's user (also how a stored session is checked). */
  me: (c: JellyfinClient, signal?: Signal) => c.request<User>('GET', '/Users/Me', { signal }),
  /** GET /UserViews: the member's libraries, in their order. */
  views: (c: JellyfinClient, signal?: Signal) => c.request<QueryResult<BaseItem>>('GET', '/UserViews', { signal }),
  /** GET /UserItems/Resume: what was stopped midway, most recent first. */
  resume: (c: JellyfinClient, limit: number, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', '/UserItems/Resume', { query: resumeQuery(limit), signal }),
  /** GET /Shows/NextUp: the next episode of each series being watched. */
  nextUp: (c: JellyfinClient, limit: number, signal?: Signal, seriesId?: string) =>
    c.request<QueryResult<BaseItem>>('GET', '/Shows/NextUp', { query: nextUpQuery(limit, Date.now(), seriesId), signal }),
  /** GET /Items/Latest: a library's newest titles (episodes grouped under their series). */
  latest: (c: JellyfinClient, parentId: string, limit: number, signal?: Signal) =>
    c.request<BaseItem[]>('GET', '/Items/Latest', { query: latestQuery(parentId, limit), signal }),
  /** GET /Items: a page of a library, or search results. */
  /** Cards of these items, those the member may see (Jellyfin leaves the others out): « Tes amis regardent ». */
  cardsByIds: (c: JellyfinClient, ids: readonly string[], signal?: Signal) =>
    api.items(c, { ...CARD_QUERY, ids: [...ids], enableTotalRecordCount: false }, signal),
  items: (c: JellyfinClient, query: Query, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', '/Items', { query, signal }),
  /** GET /Items/{id}: one item, all fields, with the member's user data. */
  persons: (c: JellyfinClient, query: Query, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', '/Persons', { query, signal }),
  item: (c: JellyfinClient, itemId: string, signal?: Signal) =>
    c.request<BaseItem>('GET', `/Items/${id(itemId)}`, { signal }),
  /** GET /Shows/{id}/Seasons */
  seasons: (c: JellyfinClient, seriesId: string, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', `/Shows/${id(seriesId)}/Seasons`, { query: seasonsQuery(), signal }),
  /** GET /Shows/{id}/Episodes?seasonId= */
  episodes: (c: JellyfinClient, seriesId: string, seasonId: string, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', `/Shows/${id(seriesId)}/Episodes`, { query: episodesQuery(seasonId), signal }),
  /** GET /Shows/{id}/Episodes?startItemId=: an episode, then those after it. */
  episodesFrom: (c: JellyfinClient, seriesId: string, startItemId: string, limit: number, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', `/Shows/${id(seriesId)}/Episodes`, { query: episodesFromQuery(startItemId, limit), signal }),
  /** GET /Items, DatePlayed descending: the episodes last played, of one series or all (lib/lastWatched.ts). */
  lastPlayedEpisodes: (c: JellyfinClient, limit: number, signal?: Signal, seriesId?: string) =>
    c.request<QueryResult<BaseItem>>('GET', '/Items', { query: lastPlayedQuery(limit, seriesId), signal }),
  /** GET /Items/{id}/Similar: titles like this one in the member's libraries (LibraryController, GetSimilarItems). */
  similar: (c: JellyfinClient, itemId: string, limit: number, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', `/Items/${id(itemId)}/Similar`, { query: similarQuery(limit), signal }),
  /**
   * POST /UserPlayedItems/{id} (seen) or DELETE (not seen): PlaystateController,
   * MarkPlayedItem / MarkUnplayedItem. A series or a season marks all its episodes.
   */
  setPlayed: (c: JellyfinClient, itemId: string, played: boolean) =>
    c.request<UserItemData>(played ? 'POST' : 'DELETE', `/UserPlayedItems/${id(itemId)}`),
  /**
   * "Remettre à zéro": POST /UserItems/{id}/UserData { PlaybackPositionTicks: 0 } (ItemsController.UpdateItemUserData,
   * Jellyfin 12.1): only the position changes (UserDataManager.SaveUserData sets the fields sent), seen or not stays.
   */
  resetPosition: (c: JellyfinClient, itemId: string) =>
    c.request<UserItemData>('POST', `/UserItems/${id(itemId)}/UserData`, { body: { PlaybackPositionTicks: 0 } }),
  /** POST /UserFavoriteItems/{id} (a favorite: ViewLok's « J'aime ») or DELETE: UserLibraryController, MarkFavoriteItem. */
  setFavorite: (c: JellyfinClient, itemId: string, favorite: boolean) =>
    c.request<UserItemData>(favorite ? 'POST' : 'DELETE', `/UserFavoriteItems/${id(itemId)}`),
  /** POST /Sessions/Logout: ends this token's session on the server. */
  logout: (c: JellyfinClient) => c.request<void>('POST', '/Sessions/Logout'),

  // ---- playback (lib/playback/)
  /** POST /Items/{id}/PlaybackInfo: how to play an item on this device (body: playbackInfoBody). */
  playbackInfo: (c: JellyfinClient, itemId: string, body: Record<string, unknown>, signal?: Signal) =>
    c.request<PlaybackInfoResponse>('POST', `/Items/${id(itemId)}/PlaybackInfo`, { body, signal }),
  /** POST /Sessions/Playing[/Progress|/Stopped] (payloads: lib/playback/progress.ts). */
  reportPlayback: (c: JellyfinClient, kind: 'start' | 'progress' | 'stopped', body: object, keepalive = false) =>
    c.request<void>('POST', kind === 'start' ? '/Sessions/Playing' : kind === 'progress' ? '/Sessions/Playing/Progress' : '/Sessions/Playing/Stopped', { body, keepalive }),
  /** DELETE /Videos/ActiveEncodings: stops the server's ffmpeg for one play session. */
  stopEncoding: (c: JellyfinClient, deviceId: string, playSessionId: string, keepalive = false) =>
    c.request<void>('DELETE', '/Videos/ActiveEncodings', { query: { deviceId, playSessionId }, keepalive }),
  /** GET /LiveTv/Channels: the channels, each with what it shows now (LiveTvController.GetLiveTvChannels). */
  liveChannels: (c: JellyfinClient, query: Query, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', '/LiveTv/Channels', { query, signal }),
  /** GET /LiveTv/Programs: the programmes of a time window (LiveTvController.GetLiveTvPrograms). */
  livePrograms: (c: JellyfinClient, query: Query, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', '/LiveTv/Programs', { query, signal }),
  /** GET /LiveTv/Programs/{id}: one programme, its overview with it. */
  liveProgram: (c: JellyfinClient, programId: string, userId: string, signal?: Signal) =>
    c.request<BaseItem>('GET', `/LiveTv/Programs/${id(programId)}`, { query: { userId }, signal }),
  /** POST /LiveStreams/Close: the live stream PlaybackInfo opened (AutoOpenLiveStream), released (MediaInfoController). */
  closeLiveStream: (c: JellyfinClient, liveStreamId: string, keepalive = false) =>
    c.request<void>('POST', '/LiveStreams/Close', { query: { liveStreamId }, keepalive }),
  /** GET /MediaSegments/{id}: intro, credits… as Jellyfin knows them. */
  mediaSegments: (c: JellyfinClient, itemId: string, signal?: Signal) =>
    c.request<QueryResult<MediaSegment>>('GET', `/MediaSegments/${id(itemId)}`, { signal }),
  /** GET /Items/{id}/Intros: what the server plays before an item ("cinema mode": JellyCrowd's local intros). */
  intros: (c: JellyfinClient, itemId: string, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', `/Items/${id(itemId)}/Intros`, { signal }),
  /** GET /Sessions?deviceId=: this device's sessions (a member gets only their own, conversion included: « Statistiques de lecture »). */
  sessions: (c: JellyfinClient, deviceId: string, signal?: Signal) =>
    c.request<SessionInfo[]>('GET', '/Sessions', { query: { deviceId }, signal }),
  /** GET /Shows/{id}/Episodes?adjacentTo=: an episode and its neighbours. */
  adjacentEpisodes: (c: JellyfinClient, seriesId: string, itemId: string, signal?: Signal) =>
    c.request<QueryResult<BaseItem>>('GET', `/Shows/${id(seriesId)}/Episodes`, { query: adjacentEpisodesQuery(itemId), signal }),
};
