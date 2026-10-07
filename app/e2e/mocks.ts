// Every network call of the app, answered inside the browser (page.route): the ViewLok
// gateway (same origin), Jellyfin (API and images), the bricks' servers (e2e/bricks.ts),
// JellyCrowd on the Jellyfin server and TMDB's images (e2e/jellycrowd-mocks.ts).
// Nothing reaches a real server; anything unexpected is recorded and fails the test.

import { readFileSync } from 'node:fs';
import { badMediaRoute, type BadMediaMock } from './bad-media-mocks';
import { bricksAnswer, CORS, type BrickMock } from './bricks';
import { brickMocks } from './installed';
import type { Page, Request, Route, WebSocketRoute } from '@playwright/test';
import servers from '../src/bricks/servers.json';
import {
  ACCESS_TOKEN, SERVER_ID, allItems, episodeSegments, episodes, latest, mediaSource, movies, nextUp, resume, seasons, severance, user, views,
} from './fixtures';
import type { BaseItem, MediaSegment, MediaSourceInfo, MediaStream, PlaybackInfoResponse } from '../src/lib/jellyfin/types';
import type { LikeEntry } from '../src/lib/likes';
import { serverAdminMock } from './serverAdmin';
import { signInMock, signInRoute, type SignInMock } from './sign-in-mocks';
import { userSettingsMock, userSettingsRoute } from './user-settings-mocks';
import { jellycrowdAdminMock, type JellyCrowdCall, type JellyCrowdMockOptions } from './jellycrowdAdmin';
import { jellycrowdMock, jellycrowdRoute, tmdbPicture, type JellyCrowdMock } from './jellycrowd-mocks';
import { displayPreferencesMock, displayPreferencesRoute, type DisplayPreferencesMock } from './display-preferences-mocks';
import { libraryMock, libraryRoute, libraryTitleName, type LibraryMock } from './library-mocks';
import { jellycrowdSettingsMock, type SettingsMockOptions } from './jellycrowd-settings-mocks';
import { CHILD_TOKEN, kidsMock, kidsRoute, LEA, type KidsMock } from './kids-mocks';
import { logoPicture, portraitPicture, scenePicture } from './pictures';
import { listsGatewayRoute, listsJellyfinRoute, listsMock, type ListsMock } from './lists-mocks';
import { siteBrandMock, siteBrandRoute, type SiteBrandMock } from './site-brand-mocks';

/** The video every item plays (e2e/media/make-clip.sh); Playwright runs from app/. */
const CLIP = readFileSync('e2e/media/clip.mp4');
/** Two lines as pictures (PGS, e2e/media/make-pgs.py): 1 s to 5 s, then 6 s to 10.5 s. */
const PGS_TRACK = readFileSync('e2e/media/subtitles.sup');
// The newest version of the news (public/nouveautes.json): read already unless a test says otherwise.
const NEWS_LATEST = (JSON.parse(readFileSync('public/nouveautes.json', 'utf8')) as { version: string }[])[0]!.version;

/** Subtitles, one cue every 2 s, for an external SRT (served as WebVTT, as Jellyfin does): French, or English. */
const vtt = (line: string) => ['WEBVTT', '', ...Array.from({ length: 6 }, (_, i) => {
  const ts = (s: number) => `00:00:${String(s).padStart(2, '0')}.000`;
  return `${ts(i * 2)} --> ${ts(i * 2 + 2)}\n${line}${i + 1}\n`;
})].join('\n');
const VTT = vtt('Sous-titre français n°');
/** The ASS track ("Panneaux"), as the file has it: its own yellow, font and place, which "Mon style partout" leaves out. */
const ASS_SIGNS = ['[Script Info]', 'ScriptType: v4.00+', '', '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Sign,Comic Sans MS,72,&H0000FFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,2,8,10,10,10,1',
  '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ...Array.from({ length: 6 }, (_, i) => `Dialogue: 0,0:00:${String(i * 10).padStart(2, '0')}.00,0:00:${String(i * 10 + 9).padStart(2, '0')}.00,Sign,,0,0,0,,{\\an8\\pos(320,40)\\c&H00FFFF&}Panneau n°${i + 1}{\\i1} (au loin){\\i0}`),
  ''].join('\n');
const VTT_ENGLISH = vtt('English subtitle no. ');

/** Jellyfin's address: the one the app was built with, else the one its server gives it (sign-in-mocks.ts). */
export const JELLYFIN = servers.jellyfin || 'https://jellyfin.example';
export const TMDB_IMAGES = 'https://image.tmdb.org';

export interface MockOptions {
  /** Signing in with a Jellyfin account, and the app's server before it (e2e/sign-in-mocks.ts). */
  signIn?: SignInMock;
  /** What GET /Users/Me answers (checking a stored session). */
  me?: 'ok' | 401;
  /** The member's "play the next episode by itself" (Jellyfin's default: on). */
  nextEpisodeAutoPlay?: boolean;
  /** The user is a Jellyfin administrator (GET /Users/Me, JellyCrowd's RequiresElevation). */
  admin?: boolean;
  /** How JellyCrowd's admin API behaves (e2e/jellycrowdAdmin.ts). */
  jellycrowdAdmin?: JellyCrowdMockOptions;
  /** JellyCrowd's state and answers (default: visible, a few requests, every request pending). */
  jellycrowd?: JellyCrowdMock;
  /** What GET /Items/{id}/Intros answers (Jellyfin's intros, the member's cinema mode); they play like any item. */
  intros?: BaseItem[];
  /** The media segments of some items (GET /MediaSegments/{id}; default: an intro and credits for every episode). */
  segments?: Record<string, MediaSegment[]>;
  /** The member's display preferences (the home's layout; default: nothing saved yet). */
  displayPreferences?: DisplayPreferencesMock;
  /** Other libraries than the fixtures' (GET /UserViews), and their "latest" (GET /Items/Latest). */
  views?: BaseItem[];
  latest?: Record<string, BaseItem[]>;
  /** Recherche's library and its filter values (e2e/library-mocks.ts; default: sixteen titles). */
  library?: LibraryMock;
  /** GET /lokview-api/Catalog/Sagas (gateway: catalog/saga-registry.ts, 22/10/2026): the sagas of films; default: none. */
  sagas?: { FilmsLibraryId: string | null; Sagas: { SeriesId: string; TmdbId: number; FilmTmdbId: number; Parts: { ItemId: string; Number: number; SeasonNumber: number; EpisodeNumber: number }[] }[] };
  /** The apps released (GET /lokview-api/apps, gateway: releases.ts); default: none. */
  apps?: Record<string, { Version: string; Url: string } | null>;
  /** The films have a PGS track too (index 5, « Images »): beside the video when the profile takes it, else burned in. */
  pictureSubtitles?: boolean;
  /**
   * Jellyfin converts every stream for these reasons (TranscodeReasons in its address, as for Firefox on Windows and
   * HEVC); the HLS playlist is then never answered (the player keeps loading).
   */
  transcodeReasons?: string;
  /** JellyCrowd's settings: plugin configuration and admin tools (e2e/jellycrowd-settings-mocks.ts). */
  jellycrowdSettings?: SettingsMockOptions;
  /** The child accounts on ViewLok's server (e2e/kids-mocks.ts; default: Alice is Léa's parent, no code yet). */
  kids?: KidsMock;
  /**
   * « J'aime » on ViewLok's server (GET|POST Likes, POST Likes/Remove: gateway/src/social/likes.ts), before the
   * changeover too: the member's to start with (default none); a title of `likedOnServer` ("movie:603" → its item)
   * is liked there, as its favorite.
   */
  likes?: LikeEntry[];
  likedOnServer?: Record<string, string>;
  /** The news unread on this device (lib/news.ts: a dot on Réglages, in the sidebar and "Plus"; default: read). */
  newsUnread?: boolean;
  /** The account's EnableContentDownloading (« Télécharger », lib/downloads.ts; default: off). */
  canDownload?: boolean;
  /** What POST /lokview-api/Downloads/Ticket answers: the files left today (null: no limit), or a refusal's status. */
  downloadTicket?: { left: number | null } | { status: 403 | 429 };
  /** Playlists, collections, the player's pictures and stats (e2e/lists-mocks.ts); what the pages did kept in it. */
  lists?: ListsMock;
  /** The bricks' own servers (e2e/bricks.ts), each with its state; they answer before everything else. */
  bricks?: BrickMock[];
  /** « Mauvais média » (gateway: /lokview-api/BadMedia…, e2e/bad-media-mocks.ts); its calls kept in it. */
  badMedia?: BadMediaMock;
  /** The site's own brand (gateway: /lokview-api/Brand…, e2e/site-brand-mocks.ts); default: one its administrator cannot set. */
  siteBrand?: SiteBrandMock;
}

export interface PlaybackCall {
  kind: 'info' | 'start' | 'progress' | 'stopped' | 'stopEncoding';
  itemId?: string;
  body: Record<string, unknown>;
  query?: URLSearchParams;
}

export interface Recorded {
  jellyfin: { method: string; url: URL; authorization: string | undefined; headers: Record<string, string> }[];
  /**
   * Calls to JellyCrowd's API, answered by ViewLok's server (app/src/lib/serverRoute.ts: /lokview-api/…), written as
   * JellyCrowd's own address (/JellyCrowd/…) as the mocks serve them.
   */
  crowd: { method: string; url: URL; authorization: string | undefined; headers: Record<string, string> }[];
  /** PlaybackInfo, the session reports, the stops of an encoding: in order. */
  playback: PlaybackCall[];
  /** Calls to JellyCrowd (/JellyCrowd/…), in order. */
  jellycrowd: JellyCrowdCall[];
  /** JellyCrowd's settings: calls, and the configuration on the "server" (e2e/jellycrowd-settings-mocks.ts). */
  settings: ReturnType<typeof jellycrowdSettingsMock>;
  /** "Vu" / "Non vu": POST or DELETE /UserPlayedItems/{id}, in order; the items served follow them. */
  played: { method: string; itemId: string }[];
  unexpected: string[];
  /** Jellyfin's account routes an administrator's screens called (e2e/jellycrowdAdmin.ts), with their bodies. */
  accounts: import('./jellycrowdAdmin').AccountCall[];
  /** Jellyfin's administration routes the server's pages called (e2e/serverAdmin.ts), with their bodies. */
  server: import('./serverAdmin').ServerCall[];
  /** The member's own settings ("Réglages": e2e/user-settings-mocks.ts), as the pages left them. */
  userSettings: import('./user-settings-mocks').UserSettingsMock;
  /** That small server's state (configuration, tasks, devices, keys), as the pages left it. */
  serverState: ReturnType<typeof import('./serverAdmin').serverAdminMock>['state'];
  /** The app's failure reports (POST /lokview-api/ClientLog, lib/report): their bodies. */
  reports: Record<string, unknown>[];
  /** Calls to ViewLok's server for JellyCrowd's API (backend "lokview"): method and path under /lokview-api. */
  lokview: string[];
  /**
   * The app's socket to Jellyfin (lib/serverSocket.ts), played here: the last one opened (a test sends it messages), and
   * what the app said it can do (POST /Sessions/Capabilities/Full). A test may route /socket itself (e2e/together.spec.ts).
   */
  jellyfinSocket: { socket: WebSocketRoute | null; capabilities: unknown[] };
  /** « Télécharger »: the items a ticket was asked for (gateway: downloads/). */
  downloads: { tickets: string[] };
  /** The bodies of POST Notifications/Mine/Language (ViewLok only: the member's language). */
  languages: unknown[];
  /** ViewLok's Viewing/Mine and AutoRequests/Mine: their state, and what was posted. */
  viewing: { prefs: Record<string, unknown>; posts: unknown[]; autoSeason: { Available: boolean; Enabled: boolean; EpisodesLeft: number }; autoSeasonPosts: string[] };
  /** What the member removed from "Reprendre" and "À suivre" (ViewLok's ContinueWatching/…), newest first. */
  continueHidden: { ItemId: string; SeriesId: string | null; Title: string; HiddenAtUtc: string }[];
  /**
   * « Doublons » (ViewLok's server: Maintenance/Duplicates, 19/10/2026): the titles in more than one file, the files
   * deleted, and the status the next deletion answers instead (409, 503) - set by a test.
   */
  duplicates: { list: Record<string, unknown>[]; deleted: string[]; deleteFails?: number };
  /**
   * Friends (gateway: Friends/…, 20/10/2026): the member's code and friends, what they show, what friends show on a title
   * and watch, the codes used, the recommendations sent (409 the second time the same day).
   */
  friends: {
    code: string;
    list: { UserId: string; Name: string; Since: string }[];
    sharing: { Likes: boolean; Watched: boolean };
    onTitle: Record<string, { Liked: { UserId: string; Name: string }[]; Watched: { UserId: string; Name: string }[] }>;
    watching: Record<string, unknown>[];
    added: string[];
    removed: string[];
    sharingPosts: unknown[];
    recommended: { to: string; body: unknown }[];
    /** « Regarder ensemble »: the invitations sent. */
    invited: { to: string; body: unknown }[];
  };
  /** How long the member keeps their films and series (gateway: Quota/Keep, 11/12/2026), and the choices posted ({Days, Kind}). */
  keep: { view: Record<string, unknown>; posts: unknown[] };
  /** ViewLok's tasks on the dashboard (gateway: Maintenance/Tasks, 20/10/2026), and the ones « Lancer » started. */
  lokviewTasks: { list: Record<string, unknown>[]; runs: string[] };
  /** The child accounts' state and calls (e2e/kids-mocks.ts). */
  kids: KidsMock;
  /** « J'aime »: POST or DELETE /UserFavoriteItems/{id}, in order. */
  favorites: { method: string; itemId: string }[];
  /** « J'aime » on ViewLok's server: the list as the pages left it, and the calls ("add movie:603", "remove tv:1396"). */
  likes: { entries: LikeEntry[]; calls: string[] };
  /** "Remettre à zéro": POST /UserItems/{id}/UserData, the item and the body, in order; the items served follow them. */
  userData: { itemId: string; body: Record<string, unknown> }[];
  /**
   * An administrator's actions (src/lib/jellyfin/itemAdmin.ts, shapes checked on Jellyfin 12.1 by
   * realtest/item_admin_check.py): refreshes (POST /Items/{id}/Refresh, its query), identify searches (POST
   * /Items/RemoteSearch/{type}, its type and body), results applied (POST /Items/RemoteSearch/Apply/{id}).
   */
  itemAdmin: {
    refreshes: { itemId: string; query: Record<string, string> }[];
    searches: { type: string; body: Record<string, unknown> }[];
    applied: { itemId: string; replaceAllImages: string | null; body: Record<string, unknown> }[];
    /** Subtitles uploaded (POST /Videos/{id}/Subtitles, the body without its data) and deleted (DELETE …/{index}). */
    uploads: { itemId: string; body: Record<string, unknown> }[];
    deletes: { itemId: string; index: number }[];
    /** "Éditer les métadonnées": the bodies posted (POST /Items/{id}). */
    saved: { itemId: string; body: Record<string, unknown> }[];
    /** Images: deleted, moved, downloaded from a provider, uploaded (type, content type and length of the base64 text). */
    images: { action: 'delete' | 'move' | 'download' | 'upload'; itemId: string; type: string; index?: number; newIndex?: number; url?: string; contentType?: string; length?: number }[];
    /**
     * « Supprimer partout » (ViewLok's server: Maintenance/Items/{id}/Removal and …/Remove): the items deleted, and
     * the status the next deletion answers instead (502, 409, 503) - set by a test.
     */
    removed: string[];
    removeFails?: number;
  };
  /**
   * ViewLok's subtitle routes (gateway/src/subtitles/): what each track says once read, by "itemId" then stream
   * index; what the providers offer; what was added.
   */
  subtitles: {
    insights: Record<string, { Index: number; Language?: string | null; HearingImpaired: boolean }[]>;
    offered: Record<string, unknown>[];
    searches: string[];
    added: { itemId: string; subtitleId: string }[];
    /** What adding answers instead of 204 (429: the day's ten are used). */
    downloadStatus?: number;
  };
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });

/**
 * A picture of an item, drawn like a photograph (e2e/pictures.ts): a poster (a figure in a
 * landscape), a still or a backdrop (a landscape), a person's portrait, a title's logo.
 */
/** « Doublons »: The Leftovers S01E10 as on 19/10/2026 (Sonarr's file and a copy), and a movie in two files. */
/** ViewLok's tasks as its server lists them (admin/tasks.ts): the genres failed last time, the TV channels never ran. */
function lokviewTasksFixture(): Record<string, unknown>[] {
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  return [
    { Id: 'dispatch', LastRunAt: at(-2), NextRunAt: at(3), Running: false },
    { Id: 'deletion', LastRunAt: at(-12), NextRunAt: at(3), Running: false },
    { Id: 'genres', LastRunAt: at(-40), NextRunAt: at(20), Running: false, LastError: 'OMDb: 401' },
    { Id: 'livetv', NextRunAt: at(1), Running: false },
  ];
}

/** Utilisateurs › Stockage (gateway: requests/storage-routes.ts): the disk, where each member stands. */
export function storageFixture() {
  const GiB = 1024 ** 3;
  return {
    Space: { Enabled: true, Readable: true, TotalBytes: 1374 * GiB, FreeBytes: 650 * GiB, ReservedBytes: 40 * GiB, FreePercent: 10, ThresholdBytes: 137 * GiB, Holding: false },
    Members: [
      { UserId: 'u-alice', Name: 'Alice', Source: 'Default', UsedBytes: 38 * GiB, ReservedBytes: 0, QuotaBytes: 50 * GiB, Unlimited: false },
      { UserId: 'u-bob', Name: 'Bob', Source: 'Group', UsedBytes: 6 * GiB, ReservedBytes: 0, QuotaBytes: 30 * GiB, Unlimited: false },
      { UserId: 'u-chloe', Name: 'Chloé', Source: 'Override', UsedBytes: 120 * GiB, ReservedBytes: 0, QuotaBytes: 200 * GiB, Unlimited: false },
    ],
  };
}

function duplicatesFixture(): Record<string, unknown>[] {
  const season = '/media/tv/The Leftovers (2014) [tvdbid-269689]/Season 01';
  return [
    {
      ItemId: 'dup-copy', Type: 'Episode', Name: 'Le retour du fils prodige', SeriesName: 'The Leftovers', SeasonNumber: 1, EpisodeNumber: 10, Backend: 'Sonarr',
      Files: [
        { ItemId: 'dup-sonarr', Path: `${season}/The.Leftovers.2014.S01E10.The.Prodigal.Son.Returns.WEBDL-1080p.EAC3.5.1.h264-playWEB.mkv`, Size: 4_102_316_654,
          DateCreated: '2026-10-18T22:48:46Z', KnownByBackend: true, Deletable: false },
        { ItemId: 'dup-copy', Path: `${season}/The Leftovers S01E10 1080p AMZN WEB-DL DD 5 1 H 264-playWEB.mkv`, Size: 4_102_316_654,
          DateCreated: '2026-10-18T22:50:21Z', KnownByBackend: false, Deletable: true },
      ],
    },
    {
      ItemId: 'dup-up', Type: 'Movie', Name: 'Là-haut', Backend: 'Radarr',
      Files: [
        { ItemId: 'dup-up', Path: '/media/movies/Up (2009)/Up (2009) - 1080p.mkv', Size: 2_000_000_000, DateCreated: '2026-09-01T10:00:00Z', KnownByBackend: true, Deletable: false },
        { ItemId: 'dup-up-720', Path: '/media/movies/Up (2009)/Up (2009) - 720p.mkv', Size: 1_000_000_000, DateCreated: '2026-09-02T10:00:00Z', KnownByBackend: false, Deletable: false },
      ],
    },
  ];
}

function picture(itemId: string, type: string): string {
  const name = allItems.find((i) => i.Id === itemId)?.Name ?? libraryTitleName(itemId) ?? itemId;
  if (type === 'Logo') return logoPicture(name, itemId);
  if (itemId.startsWith('person-')) return portraitPicture(itemId);
  const poster = type === 'Primary' && !itemId.startsWith('ep-') && !itemId.startsWith('lib-');
  return poster ? scenePicture(`${itemId}:${type}`, 400, 600, true) : scenePicture(`${itemId}:${type}`, 1280, 720);
}

const page = (items: BaseItem[], start = 0, limit = items.length) => ({ Items: items.slice(start, start + limit), TotalRecordCount: items.length, StartIndex: start });

/** GET /Items/{id}/Similar: the other films for a film, the other series for a series. */
function similarTo(itemId: string): BaseItem[] {
  const kind = allItems.find((i) => i.Id === itemId)?.Type;
  return allItems.filter((i) => i.Type === kind && i.Id !== itemId && (kind === 'Movie' || kind === 'Series'));
}

/** An item as the last "Vu" / "Non vu" left it (a series' marks its episodes, as Jellyfin does). */
function withPlayed(item: BaseItem, rec: Recorded): BaseItem {
  const mark = rec.played.findLast((m) => m.itemId === item.Id || m.itemId === item.SeriesId);
  const reset = rec.userData.findLast((u) => u.itemId === item.Id);
  if (!mark && reset) return { ...item, UserData: { ...item.UserData, ...reset.body } };
  if (!mark) return item;
  const on = mark.method === 'POST';
  return { ...item, UserData: { ...item.UserData, Played: on, PlaybackPositionTicks: 0, PlayedPercentage: null } };
}

function sortMovies(sortBy: string): BaseItem[] {
  const list = [...movies];
  if (sortBy.startsWith('ProductionYear')) return list.sort((a, b) => (b.ProductionYear ?? 0) - (a.ProductionYear ?? 0));
  if (sortBy.startsWith('DateCreated')) return list.sort((a, b) => (b.DateCreated ?? '').localeCompare(a.DateCreated ?? ''));
  if (sortBy.startsWith('CommunityRating')) return list.sort((a, b) => (b.CommunityRating ?? 0) - (a.CommunityRating ?? 0));
  return list.sort((a, b) => (a.Name ?? '').localeCompare(b.Name ?? '', 'fr'));
}

/**
 * PlaybackInfo as Jellyfin answers it: the asked tracks as the defaults, every subtitle's
 * delivery for this profile (the SRT as WebVTT beside the video; the ASS as a file beside it
 * when the profile takes ASS - "Mon style partout" -, burned in otherwise), and direct play
 * unless refused or subtitles must be burned in (then an HLS address, never loaded by these tests).
 */
function playbackInfo(itemId: string, body: Record<string, unknown>, playSessionId: string, rec: Recorded, options: MockOptions): PlaybackInfoResponse {
  const source = withAddedSubtitles(itemId, withPictureSubtitles(mediaSource(itemId), options), rec);
  if (options.segments?.[itemId]) source.HasSegments = true;
  const subtitle = Number(body.SubtitleStreamIndex);
  const profiles = (body.DeviceProfile as { SubtitleProfiles?: { Format: string; Method: string }[] } | undefined)?.SubtitleProfiles ?? [];
  const assAsFile = profiles.some((p) => p.Format === 'ass' && p.Method === 'External');
  const pgsAsFile = profiles.some((p) => p.Format === 'pgssub' && p.Method === 'External');
  const chosen = source.MediaStreams!.find((st) => st.Index === subtitle)?.Codec;
  // The ASS or PGS track burned in: no direct play with it.
  const direct = body.EnableDirectPlay !== false && !options.transcodeReasons && (assAsFile || chosen !== 'ass') && (pgsAsFile || chosen !== 'PGSSUB');
  source.DefaultAudioStreamIndex = (body.AudioStreamIndex as number | undefined) ?? source.DefaultAudioStreamIndex;
  source.DefaultSubtitleStreamIndex = subtitle;
  source.SupportsDirectPlay = direct;
  source.SupportsDirectStream = direct;
  for (const stream of source.MediaStreams!) {
    if (stream.Type !== 'Subtitle') continue;
    stream.DeliveryMethod = stream.Codec === 'subrip' || (stream.Codec === 'ass' && assAsFile) || (stream.Codec === 'PGSSUB' && pgsAsFile) ? 'External' : 'Encode';
    const format = stream.Codec === 'ass' ? 'ass' : stream.Codec === 'PGSSUB' ? 'pgssub' : 'vtt';
    if (stream.DeliveryMethod === 'External') stream.DeliveryUrl = `/Videos/${itemId}/${itemId}/Subtitles/${stream.Index}/0/Stream.${format}?ApiKey=${ACCESS_TOKEN}`;
  }
  const reasons = options.transcodeReasons ? `&TranscodeReasons=${encodeURIComponent(options.transcodeReasons)}` : '';
  if (!direct) source.TranscodingUrl = `/videos/${itemId}/master.m3u8?MediaSourceId=${itemId}&PlaySessionId=${playSessionId}${reasons}&ApiKey=${ACCESS_TOKEN}`;
  return { MediaSources: [source], PlaySessionId: playSessionId };
}

/** The source with a PGS track too, when the test asks for one. */
function withPictureSubtitles(source: MediaSourceInfo, options: MockOptions): MediaSourceInfo {
  if (!options.pictureSubtitles) return source;
  const pgs: MediaStream = { Index: 5, Type: 'Subtitle', Codec: 'PGSSUB', Language: 'fre', Title: 'Images', IsTextSubtitleStream: false, SupportsExternalStream: true };
  return { ...source, MediaStreams: [...source.MediaStreams!, pgs] };
}

/**
 * The item's streams once subtitles were added (ViewLok's POST /Subtitles/Download): as Jellyfin 12.1 lists them, the
 * new files first and every stream numbered again (checked on a throwaway 12.1, 12/10/2026).
 */
function withAddedSubtitles(itemId: string, source: MediaSourceInfo, rec: Recorded): MediaSourceInfo {
  const added = rec.subtitles.added.filter((a) => a.itemId === itemId);
  if (!added.length) return source;
  const files = added.map((a, n): MediaStream => {
    const language = String(rec.subtitles.offered.find((o) => o.Id === a.subtitleId)?.Language ?? 'eng');
    return { Index: 0, Type: 'Subtitle', Codec: 'subrip', Language: language, IsExternal: true, IsTextSubtitleStream: true, SupportsExternalStream: true,
      DisplayTitle: `${language} - SUBRIP - External`, Path: `/media/videos/${itemId}.${n}.${language}.srt` };
  });
  return { ...source, MediaStreams: [...files, ...source.MediaStreams!].map((st, i) => ({ ...st, Index: i })) };
}

/** The clip, whole or the byte range asked (as a media element asks). */
function clip(req: Request, route: Route): Promise<void> {
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers().range ?? '');
  const headers = { ...CORS, 'accept-ranges': 'bytes', 'access-control-expose-headers': 'content-range, content-length' };
  if (!range) return route.fulfill({ status: 200, contentType: 'video/mp4', headers, body: CLIP });
  const start = Number(range[1]);
  const end = range[2] ? Math.min(Number(range[2]), CLIP.length - 1) : CLIP.length - 1;
  return route.fulfill({
    status: 206, contentType: 'video/mp4', body: CLIP.subarray(start, end + 1),
    headers: { ...headers, 'content-range': `bytes ${start}-${end}/${CLIP.length}` },
  });
}

/** Jellyfin 12.1, the endpoints ViewLok calls. */
function jellyfin(req: Request, url: URL, options: MockOptions, route: Route, rec: Recorded): Promise<void> {
  const p = url.pathname;
  const q = url.searchParams;
  const brick = bricksAnswer(options.bricks ?? [], 'jellyfin', { req, url, route, rec, json: (body, status) => json(route, body, status) });
  if (brick) return brick;
  if (p.startsWith('/JellyCrowd/')) return jellycrowdRoute(req, url, route, options.jellycrowd!);
  if (p.startsWith('/DisplayPreferences/')) return displayPreferencesRoute(req, url, route, options.displayPreferences!);
  // "Modifier les images" (shapes checked on Jellyfin 12.1: realtest/item_admin_check.py).
  const images = /^\/Items\/([^/]+)\/Images$/.exec(p);
  if (images && req.method() === 'GET') {
    const itemId = decodeURIComponent(images[1]!);
    return json(route, [
      { ImageType: 'Primary', ImageTag: `${itemId}-p`, Width: 600, Height: 900, Path: `/config/metadata/${itemId}/poster.jpg` },
      { ImageType: 'Logo', ImageTag: `${itemId}-l`, Width: 800, Height: 310 },
      { ImageType: 'Backdrop', ImageIndex: 0, ImageTag: `${itemId}-b`, Width: 1920, Height: 1080 },
      { ImageType: 'Backdrop', ImageIndex: 1, ImageTag: `${itemId}-b1`, Width: 1920, Height: 1080 },
    ]);
  }
  const moveImage = /^\/Items\/([^/]+)\/Images\/(\w+)\/(\d+)\/Index$/.exec(p);
  if (moveImage && req.method() === 'POST') {
    rec.itemAdmin.images.push({ action: 'move', itemId: decodeURIComponent(moveImage[1]!), type: moveImage[2]!, index: Number(moveImage[3]), newIndex: Number(q.get('newIndex')) });
    return route.fulfill({ status: 204, headers: CORS });
  }
  const oneImage = /^\/Items\/([^/]+)\/Images\/(\w+)(?:\/(\d+))?$/.exec(p);
  if (oneImage && req.method() === 'DELETE') {
    rec.itemAdmin.images.push({ action: 'delete', itemId: decodeURIComponent(oneImage[1]!), type: oneImage[2]!, ...(oneImage[3] ? { index: Number(oneImage[3]) } : {}) });
    return route.fulfill({ status: 204, headers: CORS });
  }
  if (oneImage && req.method() === 'POST' && !oneImage[3]) {
    rec.itemAdmin.images.push({ action: 'upload', itemId: decodeURIComponent(oneImage[1]!), type: oneImage[2]!, contentType: req.headers()['content-type'], length: (req.postData() ?? '').length });
    return route.fulfill({ status: 204, headers: CORS });
  }
  if (/^\/Items\/[^/]+\/RemoteImages\/Providers$/.test(p)) return json(route, [{ Name: 'TheMovieDb', SupportedImages: ['Primary', 'Backdrop', 'Logo'] }]);
  const download = /^\/Items\/([^/]+)\/RemoteImages\/Download$/.exec(p);
  if (download && req.method() === 'POST') {
    rec.itemAdmin.images.push({ action: 'download', itemId: decodeURIComponent(download[1]!), type: q.get('Type') ?? '', url: q.get('ImageUrl') ?? '' });
    return route.fulfill({ status: 204, headers: CORS });
  }
  if (/^\/Items\/[^/]+\/RemoteImages$/.test(p)) {
    const all = [
      { ProviderName: 'TheMovieDb', Url: `${TMDB_IMAGES}/t/p/original/backdrop-a.jpg`, ThumbnailUrl: `${TMDB_IMAGES}/t/p/w300/backdrop-a.jpg`, Width: 3840, Height: 2160, CommunityRating: 5.8, VoteCount: 12, Language: null, Type: 'Backdrop' },
      { ProviderName: 'TheMovieDb', Url: `${TMDB_IMAGES}/t/p/original/poster-a.jpg`, ThumbnailUrl: `${TMDB_IMAGES}/t/p/w300/poster-a.jpg`, Width: 2000, Height: 3000, CommunityRating: 5.4, VoteCount: 8, Language: 'fr', Type: 'Primary' },
      { ProviderName: 'The Open Movie Database', Url: 'https://m.media-amazon.com/images/M/poster.jpg', Width: 300, Height: 450, Language: 'en', Type: 'Primary' },
    ].filter((i) => !q.get('Type') || i.Type === q.get('Type'));
    return json(route, { Images: all, TotalRecordCount: all.length, Providers: ['TheMovieDb', 'The Open Movie Database'] });
  }
  const image = /^\/Items\/([^/]+)\/Images\/(\w+)(?:\/\d+)?$/.exec(p);
  if (image) return route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: CORS, body: picture(decodeURIComponent(image[1]!), image[2]!) });
  const me = { ...user, Policy: { IsAdministrator: options.admin === true, EnableContentDownloading: options.canDownload === true, ...Object.assign({}, ...(options.bricks ?? []).map((b) => b.policy)) },
    Configuration: { ...user.Configuration, EnableNextEpisodeAutoPlay: options.nextEpisodeAutoPlay ?? true } };
  // A child's session opened by a switch (e2e/kids-mocks.ts) is the child's.
  const child = /Token="([^"]*)"/.exec(req.headers().authorization ?? '')?.[1] === CHILD_TOKEN;
  if (p === '/Users/Me') return options.me === 401 ? json(route, null, 401) : json(route, child ? { ...me, Id: LEA.Id, Name: LEA.Name, Policy: { IsAdministrator: false } } : me);
  const info = /^\/Items\/([^/]+)\/PlaybackInfo$/.exec(p);
  if (info && req.method() === 'POST') {
    const itemId = decodeURIComponent(info[1]!);
    const body = req.postDataJSON() as Record<string, unknown>;
    rec.playback.push({ kind: 'info', itemId, body });
    const count = rec.playback.filter((c) => c.kind === 'info').length;
    return json(route, playbackInfo(itemId, body, `ps-${count}`, rec, options));
  }
  const sessions: Record<string, PlaybackCall['kind']> = { '/Sessions/Playing': 'start', '/Sessions/Playing/Progress': 'progress', '/Sessions/Playing/Stopped': 'stopped' };
  if (sessions[p] && req.method() === 'POST') {
    rec.playback.push({ kind: sessions[p]!, body: req.postDataJSON() as Record<string, unknown> });
    return route.fulfill({ status: 204, headers: CORS });
  }
  if (p === '/Videos/ActiveEncodings' && req.method() === 'DELETE') {
    rec.playback.push({ kind: 'stopEncoding', body: {}, query: q });
    return route.fulfill({ status: 204, headers: CORS });
  }
  if (/^\/Videos\/[^/]+\/stream(\.\w+)?$/.test(p)) return clip(req, route);
  if (/^\/Videos\/[^/]+\/[^/]+\/Subtitles\/\d+\/0\/Stream\.pgssub$/.test(p)) {
    return route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: CORS, body: PGS_TRACK });
  }
  // A converted stream's playlist, with transcodeReasons: left unanswered (the player keeps loading).
  if (options.transcodeReasons && /^\/videos\/[^/]+\/master\.m3u8$/.test(p)) return new Promise<void>(() => {});
  if (/^\/Videos\/[^/]+\/[^/]+\/Subtitles\/\d+\/0\/Stream\.ass$/.test(p)) {
    return route.fulfill({ status: 200, contentType: 'text/x-ssa; charset=utf-8', headers: CORS, body: ASS_SIGNS });
  }
  const subtitleText = /^\/Videos\/([^/]+)\/[^/]+\/Subtitles\/(\d+)\/0\/Stream\.vtt$/.exec(p);
  if (subtitleText) {
    const itemId = decodeURIComponent(subtitleText[1]!);
    const stream = withAddedSubtitles(itemId, mediaSource(itemId), rec).MediaStreams!.find((st) => st.Index === Number(subtitleText[2]));
    return route.fulfill({ status: 200, contentType: 'text/vtt; charset=utf-8', headers: CORS, body: stream?.Language === 'eng' ? VTT_ENGLISH : VTT });
  }
  const segments = /^\/MediaSegments\/([^/]+)$/.exec(p);
  if (segments) {
    const itemId = decodeURIComponent(segments[1]!);
    return json(route, { Items: options.segments?.[itemId] ?? (itemId.startsWith('ep-') ? episodeSegments(itemId) : []), TotalRecordCount: 0, StartIndex: 0 });
  }
  if (p === '/UserViews') return json(route, page(options.views ?? views));
  if (p === '/UserItems/Resume') return json(route, page(resume));
  if (p === '/Shows/NextUp') {
    if (q.get('seriesId') === severance.Id) return json(route, page([episodes['season-s1']![2]!]));
    return json(route, page(q.get('seriesId') ? [] : nextUp));
  }
  if (p === '/Items/Latest') return json(route, { ...latest, ...options.latest }[q.get('parentId') ?? ''] ?? []);
  const browse = libraryRoute(url, options.library!);
  if (browse) return json(route, browse.body, browse.status);
  if (p === '/Items') {
    // Cards by their ids (« Tes amis regardent »): those of the library, in the order asked.
    const ids = (q.get('ids') ?? '').split(',').filter(Boolean);
    if (ids.length) return json(route, page(ids.flatMap((id) => allItems.filter((i) => i.Id === id))));
    const term = q.get('searchTerm');
    if (term) {
      const kind = q.get('includeItemTypes');
      const pool = kind === 'Episode' ? Object.values(episodes).flat() : allItems.filter((i) => i.Type === kind);
      return json(route, page(pool.filter((i) => (i.Name ?? '').toLowerCase().includes(term.toLowerCase()))));
    }
    // "Mon activité"'s pictures by name (lib/historyPictures.ts, JellyCrowd's history): the library's movies and series.
    if (q.get('includeItemTypes') === 'Movie,Series' && !q.get('parentId') && !q.get('filters')) {
      return json(route, page(allItems.filter((i) => i.Type === 'Movie' || i.Type === 'Series')));
    }
    if (q.get('parentId') === 'lib-films') {
      const start = Number(q.get('startIndex') ?? 0);
      return json(route, page(sortMovies(q.get('sortBy') ?? ''), start, Number(q.get('limit') ?? 60)));
    }
    return json(route, page([]));
  }
  const show = /^\/Shows\/([^/]+)\/(Seasons|Episodes)$/.exec(p);
  if (show) {
    if (show[1] !== severance.Id) return json(route, null, 404);
    const adjacentTo = q.get('adjacentTo');
    if (adjacentTo) {
      // The episode and its neighbours, across seasons.
      const all = Object.values(episodes).flat();
      const at = all.findIndex((e) => e.Id === adjacentTo);
      return json(route, page(at === -1 ? [] : all.slice(Math.max(0, at - 1), at + 2)));
    }
    return json(route, show[2] === 'Seasons' ? page(seasons) : page((episodes[q.get('seasonId') ?? ''] ?? []).map((e) => withPlayed(e, rec))));
  }
  if (/^\/Items\/[^/]+\/Intros$/.test(p)) return json(route, page(options.intros ?? []));
  const similar = /^\/Items\/([^/]+)\/Similar$/.exec(p);
  if (similar) return json(route, page(similarTo(decodeURIComponent(similar[1]!))));
  const played = /^\/UserPlayedItems\/([^/]+)$/.exec(p);
  if (played && (req.method() === 'POST' || req.method() === 'DELETE')) {
    const itemId = decodeURIComponent(played[1]!);
    rec.played.push({ method: req.method(), itemId });
    return json(route, { Played: req.method() === 'POST', PlaybackPositionTicks: 0, PlayCount: req.method() === 'POST' ? 1 : 0, IsFavorite: false, Key: itemId, ItemId: itemId });
  }
  if (p === '/Localization/Cultures') {
    return json(route, [
      { Name: 'French', DisplayName: 'French', TwoLetterISOLanguageName: 'fr', ThreeLetterISOLanguageName: 'fra', ThreeLetterISOLanguageNames: ['fra', 'fre'] },
      { Name: 'English', DisplayName: 'English', TwoLetterISOLanguageName: 'en', ThreeLetterISOLanguageName: 'eng', ThreeLetterISOLanguageNames: ['eng'] },
      { Name: 'German', DisplayName: 'German', TwoLetterISOLanguageName: 'de', ThreeLetterISOLanguageName: 'deu', ThreeLetterISOLanguageNames: ['deu', 'ger'] },
    ]);
  }
  const subtitleFile = /^\/Videos\/([^/]+)\/Subtitles(?:\/(\d+))?$/.exec(p);
  if (subtitleFile && req.method() === 'POST' && !subtitleFile[2]) {
    const { Data, ...rest } = req.postDataJSON() as Record<string, unknown>;
    rec.itemAdmin.uploads.push({ itemId: decodeURIComponent(subtitleFile[1]!), body: { ...rest, DataLength: String(Data ?? '').length } });
    return route.fulfill({ status: 204, headers: CORS });
  }
  if (subtitleFile && req.method() === 'DELETE' && subtitleFile[2]) {
    rec.itemAdmin.deletes.push({ itemId: decodeURIComponent(subtitleFile[1]!), index: Number(subtitleFile[2]) });
    return route.fulfill({ status: 204, headers: CORS });
  }
  const refresh = /^\/Items\/([^/]+)\/Refresh$/.exec(p);
  if (refresh && req.method() === 'POST') {
    rec.itemAdmin.refreshes.push({ itemId: decodeURIComponent(refresh[1]!), query: Object.fromEntries(url.searchParams) });
    return route.fulfill({ status: 204, headers: CORS });
  }
  if (/^\/Items\/[^/]+\/ExternalIdInfos$/.test(p)) {
    return json(route, [
      { Name: 'TheMovieDb', Key: 'Tmdb', Type: 'Movie', UrlFormatString: 'https://www.themoviedb.org/movie/{0}' },
      { Name: 'IMDb', Key: 'Imdb', Type: null, UrlFormatString: 'https://www.imdb.com/title/{0}' },
    ]);
  }
  const apply = /^\/Items\/RemoteSearch\/Apply\/([^/]+)$/.exec(p);
  if (apply && req.method() === 'POST') {
    rec.itemAdmin.applied.push({ itemId: decodeURIComponent(apply[1]!), replaceAllImages: url.searchParams.get('ReplaceAllImages'), body: req.postDataJSON() });
    return route.fulfill({ status: 204, headers: CORS });
  }
  const remote = /^\/Items\/RemoteSearch\/([A-Za-z]+)$/.exec(p);
  if (remote && req.method() === 'POST') {
    const body = req.postDataJSON() as Record<string, unknown>;
    rec.itemAdmin.searches.push({ type: remote[1]!, body });
    return json(route, [
      { Name: 'Mad Max: Fury Road', ProductionYear: 2015, ProviderIds: { Tmdb: '76341', Imdb: 'tt1392190' }, SearchProviderName: 'TheMovieDb',
        ImageUrl: `${TMDB_IMAGES}/t/p/original/mm-poster.jpg`, Overview: 'Hanté par un lourd passé, Mad Max estime que le meilleur moyen de survivre est de rester seul.' },
      { Name: 'Mad Max', ProductionYear: 1979, ProviderIds: { Tmdb: '9659' }, SearchProviderName: 'TheMovieDb', ImageUrl: null },
    ]);
  }
  const userData = /^\/UserItems\/([^/]+)\/UserData$/.exec(p);
  if (userData && req.method() === 'POST') {
    const itemId = decodeURIComponent(userData[1]!);
    const body = req.postDataJSON() as Record<string, unknown>;
    rec.userData.push({ itemId, body });
    const found = allItems.find((i) => i.Id === itemId);
    // ItemsController.UpdateItemUserData: only the fields sent change (UserDataManager.SaveUserData).
    return found ? json(route, { ...found.UserData, ...body, Key: itemId, ItemId: itemId }) : json(route, null, 404);
  }
  const favorite = /^\/UserFavoriteItems\/([^/]+)$/.exec(p);
  if (favorite && (req.method() === 'POST' || req.method() === 'DELETE')) {
    const itemId = decodeURIComponent(favorite[1]!);
    rec.favorites.push({ method: req.method(), itemId });
    return json(route, { IsFavorite: req.method() === 'POST', Played: false, PlaybackPositionTicks: 0, Key: itemId, ItemId: itemId });
  }
  if (/^\/Items\/[^/]+\/MetadataEditor$/.test(p)) {
    return json(route, {
      ParentalRatingOptions: [{ Name: 'FR-U', Value: 0 }, { Name: 'FR-12', Value: 12 }, { Name: 'FR-16', Value: 16 }],
      Countries: [{ Name: 'FR', DisplayName: 'France', TwoLetterISORegionName: 'FR' }, { Name: 'US', DisplayName: 'United States', TwoLetterISORegionName: 'US' }],
      Cultures: [{ Name: 'French', DisplayName: 'French', TwoLetterISOLanguageName: 'fr' }, { Name: 'English', DisplayName: 'English', TwoLetterISOLanguageName: 'en' }],
      ExternalIdInfos: [{ Name: 'TheMovieDb', Key: 'Tmdb', Type: 'Movie' }, { Name: 'IMDb', Key: 'Imdb', Type: null }],
      ContentType: null, ContentTypeOptions: [],
    });
  }
  const saveItem = /^\/Items\/([^/]+)$/.exec(p);
  if (saveItem && req.method() === 'POST') {
    rec.itemAdmin.saved.push({ itemId: decodeURIComponent(saveItem[1]!), body: req.postDataJSON() });
    return route.fulfill({ status: 204, headers: CORS });
  }
  const item = /^\/Items\/([^/]+)$/.exec(p);
  if (item) {
    const found = [...allItems, ...(options.intros ?? [])].find((i) => i.Id === decodeURIComponent(item[1]!));
    if (!found) return json(route, null, 404);
    const shown = withPlayed(found, rec);
    return json(route, found.MediaSources ? { ...shown, MediaSources: found.MediaSources.map((m) => withAddedSubtitles(found.Id, withPictureSubtitles(m, options), rec)) } : shown);
  }
  if (p === '/Sessions/Logout' && req.method() === 'POST') return route.fulfill({ status: 204, headers: CORS });
  if (p === '/Sessions/Capabilities/Full' && req.method() === 'POST') {
    rec.jellyfinSocket.capabilities.push(req.postDataJSON());
    return route.fulfill({ status: 204, headers: CORS });
  }
  return Promise.reject(new Error(`unmocked Jellyfin call ${req.method()} ${p}`));
}

export async function installMocks(pw: Page, given: MockOptions = {}): Promise<Recorded> {
  const options: MockOptions = { ...given, jellycrowd: given.jellycrowd ?? jellycrowdMock(), displayPreferences: given.displayPreferences ?? displayPreferencesMock(), library: given.library ?? libraryMock(),
    bricks: [...(given.bricks ?? []), ...brickMocks().filter((b) => !b.name || !given.bricks?.some((g) => g.name === b.name))],
    signIn: given.signIn ?? signInMock(JELLYFIN),
    // No playlist nor collection unless a test gives some: a title's page still asks which collections it is in.
    lists: given.lists ?? listsMock({ playlists: [], collections: [] }), siteBrand: given.siteBrand ?? siteBrandMock() };
  // Read already: the account's button keeps its name without « nouveautés à lire ».
  if (!given.newsUnread) await pw.addInitScript((v) => localStorage.setItem('lokview.newsSeen', v), NEWS_LATEST);
  const jellycrowdAdmin = jellycrowdAdminMock(options.admin === true, options.jellycrowdAdmin);
  const serverAdmin = serverAdminMock(options.admin === true);
  const settings = jellycrowdSettingsMock(options.admin === true, { own: Object.assign({}, ...options.bricks!.map((b) => b.settings)), ...options.jellycrowdSettings });
  const rec: Recorded = { jellyfin: [], crowd: [], playback: [], jellycrowd: jellycrowdAdmin.calls, settings, played: [], unexpected: [], reports: [], accounts: jellycrowdAdmin.state.accountCalls, server: serverAdmin.state.calls, serverState: serverAdmin.state, userSettings: userSettingsMock(), lokview: [], languages: [], continueHidden: [],
    downloads: { tickets: [] },
    duplicates: { list: duplicatesFixture(), deleted: [] },
    lokviewTasks: { list: lokviewTasksFixture(), runs: [] },
    jellyfinSocket: { socket: null, capabilities: [] },
    // Films 30 days, series 45, the longest (11/12/2026).
    keep: {
      view: {
        Days: 30, Default: 30, Min: 7, Max: 30, Choices: [7, 14, 21, 30], CanChoose: true,
        Series: { Days: 45, Default: 45, Choices: [7, 14, 21, 30, 45], CanChoose: true },
      },
      posts: [],
    },
    friends: {
      code: 'K7M2Q-X9PAB', list: [{ UserId: 'u-chloe', Name: 'Chloé', Since: '2026-10-01T10:00:00Z' }], sharing: { Likes: false, Watched: false },
      onTitle: { 'movie:693134': { Liked: [{ UserId: 'u-chloe', Name: 'Chloé' }], Watched: [{ UserId: 'u-chloe', Name: 'Chloé' }] } },
      watching: [{ MediaType: 'movie', TmdbId: 693134, ItemId: 'movie-dune', Title: 'Dune : Deuxième partie', Friends: ['Chloé'], LastAt: '2026-10-19T20:00:00Z' }],
      added: [], removed: [], sharingPosts: [], recommended: [], invited: [],
    },
    kids: given.kids ?? kidsMock(),
    favorites: [],
    likes: { entries: [...(given.likes ?? [])], calls: [] },
    userData: [],
    itemAdmin: { refreshes: [], searches: [], applied: [], uploads: [], deletes: [], images: [], saved: [], removed: [] },
    subtitles: { insights: {}, offered: [], searches: [], added: [] },
    viewing: {
      prefs: { LanguagePreferencesAvailable: true, SubtitleDownloadsAvailable: true, DubLanguage: 'fr', LanguagePreference: '', SubtitleLanguages: [] },
      posts: [], autoSeason: { Available: true, Enabled: false, EpisodesLeft: 2 }, autoSeasonPosts: [],
    } };
  for (const brick of options.bricks!) await brick.install?.(pw, rec);

  await pw.route('**/lokview-api/**', async (route, req) => {
    const url = new URL(req.url());
    const sub = url.pathname.replace(/^\/lokview-api/, '');
    if (sub === '/health') return json(route, { ok: true });
    // What the server says of itself before anyone signs in (gateway: serverinfo.ts).
    if (sub === '/server') return options.signIn!.server ? json(route, { Name: 'ViewLok', Version: '1.0.0', ...options.signIn!.server }) : route.fulfill({ status: 502, body: 'Bad Gateway' });
    // The apps to install, asked without a word of who asks (gateway: releases.ts).
    if (sub === '/apps') return json(route, { Windows: null, Mac: null, Linux: null, Android: null, ...options.apps });
    // The site's own brand, read before anyone signs in (gateway: brand/site-routes.ts).
    if (await siteBrandRoute(req, sub, route, options.siteBrand!, (body, status) => json(route, body, status))) return;
    if (!sub.startsWith('/auth/')) {
      const headers = await req.allHeaders();
      rec.crowd.push({ method: req.method(), url: new URL(`${JELLYFIN}/JellyCrowd${sub}${url.search}`), authorization: headers.authorization, headers });
    }
    const brick = bricksAnswer(options.bricks!, 'gateway', { req, sub, url, route, rec, json: (body, status) => json(route, body, status) });
    if (brick) return brick;
    // An intro's video (gateway: intros/routes.ts): the clip, by ranges.
    if (/^\/Intros\/File\/[^/]+$/.test(sub) && (req.method() === 'GET' || req.method() === 'HEAD')) return clip(req, route);
    // Utilisateurs › Stockage (gateway: requests/storage-routes.ts).
    if (sub === '/Quota/Storage' && req.method() === 'GET') return json(route, storageFixture());
    // No translation of the subtitles here (gateway: subtitles/translation; off by default).
    if (/^\/Subtitles\/Translation\/[^/]+$/.test(sub) && req.method() === 'GET') return json(route, { Possible: false, Reason: 'off' });
    // The sagas of films (gateway: GET Catalog/Sagas).
    if (sub === '/Catalog/Sagas' && req.method() === 'GET') return json(route, options.sagas ?? { FilmsLibraryId: null, Sagas: [] });
    // A title's soundtrack (gateway: GET Catalog/Soundtrack…): none unless a brick gives one.
    if (sub.startsWith('/Catalog/Soundtrack') && req.method() === 'GET') return json(route, {});
    if (sub === '/ClientLog' && req.method() === 'POST') {
      rec.reports.push(req.postDataJSON() as Record<string, unknown>);
      return route.fulfill({ status: 204 });
    }
    if (sub.startsWith('/kids/') && await kidsRoute(req, sub, url, route, rec.kids, () => options.jellycrowd!.visibility)) return;
    if (options.badMedia && await badMediaRoute(req, sub, url, route, options.badMedia, (body, status) => json(route, body, status))) return;
    if (options.lists && await listsGatewayRoute(req, sub, route, options.lists)) return;
    // « J'aime » (gateway: social/likes.ts).
    if (sub === '/Likes' && req.method() === 'GET') return json(route, rec.likes.entries);
    if ((sub === '/Likes' || sub === '/Likes/Remove') && req.method() === 'POST') {
      const b = req.postDataJSON() as { TmdbId: number; MediaType: string; Title: string; PosterPath?: string | null; ReleaseDate?: string | null };
      const key = `${b.MediaType}:${b.TmdbId}`;
      const others = rec.likes.entries.filter((e) => `${e.MediaType}:${e.TmdbId}` !== key);
      if (sub === '/Likes/Remove') {
        rec.likes.calls.push(`remove ${key}`);
        rec.likes.entries = others;
        return route.fulfill({ status: 204 });
      }
      rec.likes.calls.push(`add ${key}`);
      const itemId = options.likedOnServer?.[key];
      const entry: LikeEntry = { TmdbId: b.TmdbId, MediaType: b.MediaType, Title: b.Title, PosterPath: b.PosterPath ?? null, ReleaseDate: b.ReleaseDate ?? null,
        ...(itemId ? { ItemId: itemId } : { AddedAt: '2026-10-15T20:00:00.000Z' }) };
      rec.likes.entries = [entry, ...others];
      return json(route, entry);
    }
    // « Télécharger » (gateway: downloads/): the ticket (its link goes to the browser's downloads, out of these routes).
    if (sub === '/Downloads/Ticket' && req.method() === 'POST') {
      const asked = options.downloadTicket ?? { left: 9 };
      rec.downloads.tickets.push((req.postDataJSON() as { ItemId: string }).ItemId);
      if ('status' in asked) return json(route, 'refused', asked.status);
      return json(route, { Path: `Downloads/File/ticket-${rec.downloads.tickets.length}`, ...(asked.left === null ? {} : { Left: asked.left }) });
    }
    // ViewLok's own subtitle routes.
    const insights = /^\/Subtitles\/Insights\/([^/]+)$/.exec(sub);
    if (insights && req.method() === 'GET') return json(route, { Tracks: rec.subtitles.insights[decodeURIComponent(insights[1]!)] ?? [] });
    // No translation offered: the server's switch off.
    if (/^\/Subtitles\/Translation\/[^/]+$/.test(sub) && req.method() === 'GET') return json(route, { Possible: false, Reason: 'off' });
    const search = /^\/Subtitles\/Search\/([^/]+)$/.exec(sub);
    if (search && req.method() === 'GET') {
      rec.subtitles.searches.push(`${decodeURIComponent(search[1]!)} ${url.searchParams.get('language')}`);
      return json(route, rec.subtitles.offered);
    }
    const download = /^\/Subtitles\/Download\/([^/]+)$/.exec(sub);
    if (download && req.method() === 'POST') {
      if (rec.subtitles.downloadStatus) return json(route, { message: 'refused' }, rec.subtitles.downloadStatus);
      rec.subtitles.added.push({ itemId: decodeURIComponent(download[1]!), subtitleId: (req.postDataJSON() as { SubtitleId: string }).SubtitleId });
      return route.fulfill({ status: 204 });
    }
    // ViewLok's server: JellyCrowd's routes and objects, the same mocks as on Jellyfin.
    rec.lokview.push(`${req.method()} ${sub}`);
    if (await kidsRoute(req, sub, url, route, rec.kids, () => options.jellycrowd!.visibility)) return;
    if (sub === '/Notifications/Mine/Language' && req.method() === 'POST') {
      rec.languages.push(req.postDataJSON() as unknown);
      return route.fulfill({ status: 204 });
    }
    // The member's viewing preferences and the next season (gateway: Viewing/Mine, AutoRequests/Mine).
    if (sub === '/Viewing/Mine' && req.method() === 'GET') return json(route, rec.viewing.prefs);
    if (sub === '/Viewing/Mine' && req.method() === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      rec.viewing.posts.push(body);
      rec.viewing.prefs = { ...rec.viewing.prefs, LanguagePreference: body.LanguagePreference, SubtitleLanguages: body.SubtitleLanguages };
      return json(route, rec.viewing.prefs);
    }
    if (sub === '/AutoRequests/Mine' && req.method() === 'GET') return json(route, rec.viewing.autoSeason);
    if (sub === '/AutoRequests/Mine' && req.method() === 'POST') {
      const enabled = url.searchParams.get('enabled') ?? '';
      rec.viewing.autoSeasonPosts.push(enabled);
      rec.viewing.autoSeason = { ...rec.viewing.autoSeason, Enabled: enabled === 'true' };
      return route.fulfill({ status: 204 });
    }
    // « Supprimer partout » (gateway: Maintenance/Items/{id}/Removal and …/Remove, decided 02/10/2026): Alice's request
    // goes with a film; with a season, Bob's goes and Alice keeps the rest of the series.
    const removal = /^\/Maintenance\/Items\/([^/]+)\/(Removal|Remove)$/.exec(sub);
    if (removal) {
      const id = decodeURIComponent(removal[1]!);
      const item = allItems.find((i) => i.Id === id);
      if (!item) return route.fulfill({ status: 404 });
      if (removal[2] === 'Remove' && req.method() === 'POST') {
        const fails = rec.itemAdmin.removeFails;
        rec.itemAdmin.removeFails = undefined;
        if (fails) return json(route, { title: 'failed', status: fails }, fails);
        rec.itemAdmin.removed.push(id);
        return json(route, { RequestsRemoved: 1 });
      }
      const kind = ({ Movie: 'movie', Series: 'series', Season: 'season', Episode: 'episode' } as Record<string, string>)[String(item.Type)] ?? 'other';
      const tv = kind !== 'movie' && kind !== 'other';
      const partial = kind === 'season' || kind === 'episode';
      return json(route, {
        ItemId: id, Kind: kind, Name: item.Name, ...(partial ? { SeriesName: item.SeriesName, Season: item.Type === 'Season' ? item.IndexNumber : item.ParentIndexNumber } : {}),
        ...(kind === 'episode' ? { Episode: item.IndexNumber } : {}), Backend: tv ? 'sonarr' : 'radarr', Active: true,
        Removed: [{ Id: 'r1', UserId: 'u-bob', UserName: partial ? 'bob' : 'alice', Status: 'Available', ...(partial ? { Season: item.Type === 'Season' ? item.IndexNumber : item.ParentIndexNumber } : {}) }],
        Kept: partial ? [{ Id: 'r2', UserId: 'u-alice', UserName: 'alice', Status: 'Available' }] : [],
      });
    }
    // Friends (gateway: social/friends.ts): Bob's code is BOBBY-CODE2; one's own is refused.
    if (sub === '/Friends/Mine' && req.method() === 'GET') return json(route, { Code: rec.friends.code, Friends: rec.friends.list, Sharing: rec.friends.sharing });
    if (sub === '/Friends' && req.method() === 'POST') {
      const code = String((req.postDataJSON() as { Code: string }).Code);
      rec.friends.added.push(code);
      if (code === rec.friends.code.replace('-', '')) return json(route, 'This is your own code.', 400);
      if (code !== 'BOBBYCODE2') return json(route, 'Unknown friend code.', 404);
      if (!rec.friends.list.some((f) => f.UserId === 'u-bob')) rec.friends.list = [{ UserId: 'u-bob', Name: 'Bob', Since: '2026-10-20T10:00:00Z' }, ...rec.friends.list];
      return json(route, { UserId: 'u-bob', Name: 'Bob' });
    }
    if (sub === '/Friends/Code' && req.method() === 'POST') {
      rec.friends.code = 'NEWCO-DE234';
      return json(route, { Code: rec.friends.code });
    }
    const removeFriend = /^\/Friends\/([^/]+)\/Remove$/.exec(sub);
    if (removeFriend && req.method() === 'POST') {
      rec.friends.removed.push(removeFriend[1]!);
      rec.friends.list = rec.friends.list.filter((f) => f.UserId !== removeFriend[1]);
      return route.fulfill({ status: 204 });
    }
    if (sub === '/Friends/Sharing' && req.method() === 'POST') {
      const change = req.postDataJSON() as { Likes?: boolean; Watched?: boolean };
      rec.friends.sharingPosts.push(change);
      rec.friends.sharing = { ...rec.friends.sharing, ...change };
      return json(route, rec.friends.sharing);
    }
    const onTitle = /^\/Friends\/Title\/(movie|tv)\/(\d+)$/.exec(sub);
    if (onTitle) return json(route, rec.friends.onTitle[`${onTitle[1]}:${onTitle[2]}`] ?? { Liked: [], Watched: [] });
    if (sub === '/Friends/Watching') return json(route, rec.friends.watching);
    const invite = /^\/Friends\/([^/]+)\/Invite$/.exec(sub);
    if (invite && req.method() === 'POST') {
      rec.friends.invited.push({ to: invite[1]!, body: req.postDataJSON() });
      return route.fulfill({ status: 204 });
    }
    const recommend = /^\/Friends\/([^/]+)\/Recommend$/.exec(sub);
    if (recommend && req.method() === 'POST') {
      const body = req.postDataJSON() as { TmdbId: number };
      const again = rec.friends.recommended.some((r) => r.to === recommend[1] && (r.body as { TmdbId: number }).TmdbId === body.TmdbId);
      rec.friends.recommended.push({ to: recommend[1]!, body });
      return again ? json(route, 'Already recommended to this friend today.', 409) : route.fulfill({ status: 204 });
    }
    // The member's keeping time (gateway: Quota/Keep): the general time chosen is no choice of one's own.
    if (sub === '/Quota/Keep' && req.method() === 'GET') return json(route, rec.keep.view);
    if (sub === '/Quota/Keep' && req.method() === 'POST') {
      const { Days: days, Kind: kind = 'movie' } = req.postDataJSON() as { Days: number | null; Kind?: 'movie' | 'tv' };
      rec.keep.posts.push({ Days: days, Kind: kind });
      const pick = (v: Record<string, unknown>) => {
        const general = v.Default as number;
        return { ...v, Days: days ?? general, Chosen: days === null || days === general ? undefined : days };
      };
      rec.keep.view = kind === 'tv' ? { ...rec.keep.view, Series: pick(rec.keep.view.Series as Record<string, unknown>) } : pick(rec.keep.view);
      return json(route, rec.keep.view);
    }
    // ViewLok's tasks (gateway: Maintenance/Tasks): « Lancer » marks it running; one running refuses (409).
    if (sub === '/Maintenance/Tasks') return json(route, rec.lokviewTasks.list);
    const task = /^\/Maintenance\/Tasks\/([^/]+)\/Run$/.exec(sub);
    if (task && req.method() === 'POST') {
      const found = rec.lokviewTasks.list.find((x) => x.Id === task[1]);
      if (!found) return route.fulfill({ status: 404 });
      if (found.Running) return json(route, { title: 'Conflict', status: 409 }, 409);
      found.Running = true;
      rec.lokviewTasks.runs.push(task[1]!);
      return json(route, { Started: true }, 202);
    }
    // « Doublons » (gateway: Maintenance/Duplicates): a deleted copy leaves its title, then a title with one file the list.
    if (sub === '/Maintenance/Duplicates') return json(route, rec.duplicates.list);
    const duplicate = /^\/Maintenance\/Duplicates\/([^/]+)\/Delete$/.exec(sub);
    if (duplicate && req.method() === 'POST') {
      const fails = rec.duplicates.deleteFails;
      rec.duplicates.deleteFails = undefined;
      if (fails) return json(route, { title: 'refused', status: fails }, fails);
      const id = decodeURIComponent(duplicate[1]!);
      rec.duplicates.deleted.push(id);
      rec.duplicates.list = rec.duplicates.list
        .map((d) => ({ ...d, Files: (d.Files as { ItemId: string }[]).filter((f) => f.ItemId !== id) }))
        .filter((d) => d.Files.length > 1);
      return route.fulfill({ status: 204 });
    }
    // What the unowned cleanup would delete now (gateway: Maintenance/Unowned).
    if (sub === '/Maintenance/Unowned') {
      return json(route, {
        Libraries: [{ Id: 'f1', Name: 'Films' }], Considered: 40, Titles: 2, Limit: 4,
        Candidates: [
          { ItemId: 'x1', Kind: 'movie', Name: 'Matrix', Library: 'Films', SizeBytes: 4 * 1024 ** 3, AddedAt: '2026-06-01T00:00:00Z' },
          { ItemId: 'x2', Kind: 'season', Name: 'Saison 3', SeriesName: 'Dead City', Season: 3, Library: 'Séries', SizeBytes: 12 * 1024 ** 3 },
        ],
        Skipped: [{ ItemId: 'x3', Name: 'Nouveau', Library: 'Films', Reason: 'recent' }],
      });
    }
    // "Retirer de Continuer à regarder" (gateway: ContinueWatching/…): an episode removes its show.
    if (sub === '/ContinueWatching/Hidden') return json(route, rec.continueHidden);
    const cw = /^\/ContinueWatching\/(Hide|Unhide)\/([^/]+)$/.exec(sub);
    if (cw && req.method() === 'POST') {
      const id = decodeURIComponent(cw[2]!);
      if (cw[1] === 'Hide') {
        const item = [...allItems, ...Object.values(episodes).flat()].find((i) => i.Id === id);
        if (!item) return route.fulfill({ status: 404 });
        const seriesId = item.Type === 'Episode' ? item.SeriesId ?? null : item.Type === 'Series' ? item.Id : null;
        rec.continueHidden = rec.continueHidden.filter((h) => (seriesId ? h.SeriesId !== seriesId : h.ItemId !== id));
        rec.continueHidden.unshift({ ItemId: id, SeriesId: seriesId, Title: (item.Type === 'Episode' ? item.SeriesName : item.Name) ?? '', HiddenAtUtc: '2026-10-02T08:00:00Z' });
        return route.fulfill({ status: 204 });
      }
      const before = rec.continueHidden.length;
      rec.continueHidden = rec.continueHidden.filter((h) => h.ItemId !== id && h.SeriesId !== id);
      return route.fulfill({ status: before === rec.continueHidden.length ? 404 : 204 });
    }
    const crowd = new URL(`${JELLYFIN}/JellyCrowd${sub}${url.search}`);
    try {
      if (await settings.handle(req, crowd, route)) return;
      if (await jellycrowdAdmin.handle(req, crowd, route)) return;
      await jellycrowdRoute(req, crowd, route, options.jellycrowd!);
    } catch (e) {
      rec.unexpected.push(String(e));
      await route.abort();
    }
  });

  // Jellyfin's socket (lib/serverSocket.ts): never the real one; it asks for a keep-alive a minute, as Jellyfin does.
  await pw.routeWebSocket(/\/socket\?/, (ws) => {
    rec.jellyfinSocket.socket = ws;
    ws.onMessage(() => {});
    ws.send(JSON.stringify({ MessageType: 'ForceKeepAlive', Data: 60 }));
  });

  await pw.route(`${JELLYFIN}/**`, async (route, req) => {
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const headers = await req.allHeaders();
    if (!url.pathname.includes('/Images/')) rec.jellyfin.push({ method: req.method(), url, authorization: headers.authorization, headers });
    try {
      if (await signInRoute(req, url, route, options.signIn!)) return;
      if (await serverAdmin.handle(req, url, route, parseAuthorization(headers.authorization).DeviceId ?? '')) return;
      if (await userSettingsRoute(req, url, route, rec.userSettings)) return;
      if (await settings.handle(req, url, route)) return;
      if (await jellycrowdAdmin.handle(req, url, route)) return;
      if (options.lists && await listsJellyfinRoute(req, url, route, options.lists, CORS)) return;
      await jellyfin(req, url, options, route, rec);
    } catch (e) {
      rec.unexpected.push(String(e));
      await route.abort();
    }
  });

  // TMDB's posters and backdrops (the catalogue's pictures).
  await pw.route(`${TMDB_IMAGES}/**`, (route, req) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: tmdbPicture(new URL(req.url())) }));

  // Anything else that leaves the page (fonts, analytics, another host…) is a mistake.
  await pw.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route, req) => {
    const host = new URL(req.url()).host;
    if (options.bricks!.some((b) => b.hosts?.includes(host)) || host === new URL(JELLYFIN).host || host === 'image.tmdb.org') return route.fallback();
    rec.unexpected.push(`${req.method()} ${req.url()}`);
    return route.abort();
  });

  return rec;
}

/** Starts the page signed in, as after an earlier visit (the stored Jellyfin session). */
export async function seedSession(pw: Page, { isAdmin = false }: { isAdmin?: boolean } = {}): Promise<void> {
  const session = { accessToken: ACCESS_TOKEN, serverId: SERVER_ID, user: { id: user.Id, name: user.Name, isAdmin } };
  await pw.addInitScript((value) => {
    // Once per tab: a reload after signing out must not bring the session back.
    if (sessionStorage.getItem('e2e.seeded')) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem('lokview.session', value);
  }, JSON.stringify(session));
}

/** The Authorization header as Jellyfin reads it: key="value" pairs, URL-decoded. */
export function parseAuthorization(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  const m = /^MediaBrowser (.*)$/.exec(header ?? '');
  if (!m) return out;
  for (const [, k, v] of m[1]!.matchAll(/(\w+)="([^"]*)"/g)) out[k!] = decodeURIComponent(v!.replace(/\+/g, ' '));
  return out;
}
