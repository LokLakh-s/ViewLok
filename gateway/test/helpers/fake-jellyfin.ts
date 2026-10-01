// A fake Jellyfin with what the gateway uses of its API, behaving as Jellyfin 10.11/12
// does where it matters: API key required on administrative calls, case-insensitive
// unique user names, 403 when demoting the last administrator, Quick Connect in three
// steps, one session per device and user (a sign-in replaces the user's previous one on
// the device), DELETE /Devices signing out every user of the device. Every request is
// recorded; faults and delays can be injected per route.
//
// For following Jellyfin (watch/): library items (GET /Items), sessions (GET /Sessions),
// GET /Users/Me, and the WebSocket (/socket) as Jellyfin 12.1 behaves (verified, see
// docs/sortie-jellycrowd/README.md): the token only in the Authorization header,
// ForceKeepAlive on connection, Sessions to subscribed connections, LibraryChanged to the
// connections of users only (never to an API key's).

import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { acceptUpgrade, refuseUpgrade, type WsConnection } from './ws-server.js';

export const API_KEY = 'test-api-key-0123456789'; // gitleaks:allow: made up, for the tests

export type Route =
  | 'listUsers' | 'getUser' | 'createUser' | 'deleteUser' | 'updatePolicy' | 'libraries'
  | 'initiate' | 'authorize' | 'authenticate' | 'authenticateByName' | 'logout'
  | 'listDevices' | 'deviceInfo' | 'deleteDevice'
  | 'items' | 'getItem' | 'sessions' | 'me' | 'deleteItem' | 'parentalRatings' | 'setPassword'
  | 'updateConfiguration' | 'systemConfiguration' | 'publicInfo' | 'ancestors'
  | 'subtitleText' | 'remoteSubtitles' | 'downloadSubtitle' | 'uploadSubtitle' | 'deleteSubtitle' | 'scheduledTasks' | 'setFavorite' | 'clearFavorite' | 'download'
  | 'playlistUsers' | 'sharePlaylist' | 'unsharePlaylist' | 'libraryOptions' | 'setUserImage' | 'removeUserImage' | 'updateItem' | 'setItemImage'
  | 'sessionMessage' | 'mediaUpdated';

/**
 * A status to answer with, 'drop' to cut the connection, or for createUser:
 * 'create-without-password' (the user is created, then 500, as when setting the password fails)
 * and 'name-taken-race' (another sign-in creates the same name just before: 400).
 */
export type Fault = number | 'drop' | 'create-without-password' | 'name-taken-race';

export interface FakeUser {
  Id: string;
  Name: string;
  password: string | null;
  Policy: Record<string, unknown>;
  /** The user's playback settings (UserConfiguration). */
  Configuration: Record<string, unknown>;
  /** When the user last did something, any client (ISO); none: never. */
  LastActivityDate?: string;
}

/** A session: what Jellyfin calls a device (one per DeviceId and user). */
export interface FakeDevice {
  deviceId: string;
  userId: string;
  appName: string;
  accessToken: string;
}

export interface RecordedRequest {
  route: Route | null;
  method: string;
  url: string;
  authorization: string | undefined;
  body: unknown;
}

export const newId = () => randomUUID().replace(/-/g, '');

/** A library item as GET /Items returns it (fields=ProviderIds,MediaSources). */
export interface FakeItem {
  Id: string;
  Type: string;
  Name: string;
  ProviderIds?: Record<string, string>;
  MediaSources?: { Id: string; Size?: number; Path?: string; MediaStreams?: Record<string, unknown>[] }[];
  SeriesId?: string;
  SeasonId?: string;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  /** The last episode of a file holding several (S01E01-E02: 2). */
  IndexNumberEnd?: number;
  LocationType?: string;
  /** ISO time (fields=DateCreated). */
  DateCreated?: string;
  /** ISO time, compared with minDateLastSaved. */
  DateLastSaved: string;
  /** The library holding it: a user limited to some libraries lists only theirs. */
  LibraryId?: string;
  /** What an editor saves (POST /Items/{id}). */
  OriginalTitle?: string;
  Overview?: string;
  ProductionYear?: number;
  Genres?: string[];
  Studios?: { Name: string }[];
  LockData?: boolean;
  /** Another version's id: Jellyfin 12.1 leaves this one out of every listing, ids= included. */
  PrimaryVersionId?: string;
  /** How many files (versions) the item has, when more than one (fields=MediaSourceCount). */
  MediaSourceCount?: number;
  Path?: string;
}

/** A WebSocket connection to the fake: whose (null: the API key) and what it subscribed to. */
export interface FakeSocket {
  conn: WsConnection;
  userId: string | null;
  sessionsSubscribed: boolean;
  received: unknown[];
}

/** The playback settings Jellyfin gives a new user (UserConfiguration, the fields that matter here). */
export function defaultConfiguration(): Record<string, unknown> {
  return {
    AudioLanguagePreference: null, PlayDefaultAudioTrack: true, SubtitleLanguagePreference: '', DisplayMissingEpisodes: false,
    GroupedFolders: [], SubtitleMode: 'Default', OrderedViews: [], LatestItemsExcludes: [], MyMediaExcludes: [], HidePlayedInLatest: true,
    RememberAudioSelections: true, RememberSubtitleSelections: true, EnableNextEpisodeAutoPlay: true,
  };
}

/** The policy Jellyfin gives a new user. */
export function defaultPolicy(): Record<string, unknown> {
  return {
    IsAdministrator: false,
    IsHidden: true,
    IsDisabled: false,
    EnableRemoteAccess: true,
    EnableAllFolders: true,
    EnabledFolders: [],
    AccessSchedules: [],
    MaxActiveSessions: 0,
    BlockedTags: [],
    EnableMediaPlayback: true,
    EnableContentDownloading: true,
    AuthenticationProviderId: 'Jellyfin.Server.Implementations.Users.DefaultAuthenticationProvider',
    PasswordResetProviderId: 'Jellyfin.Server.Implementations.Users.DefaultPasswordResetProvider',
  };
}

const ROUTES: [string, RegExp, Route][] = [
  ['GET', /^\/Users$/, 'listUsers'],
  ['POST', /^\/Users\/New$/, 'createUser'],
  ['POST', /^\/Users\/AuthenticateWithQuickConnect$/, 'authenticate'],
  ['POST', /^\/Users\/AuthenticateByName$/, 'authenticateByName'],
  ['POST', /^\/Sessions\/Logout$/, 'logout'],
  ['POST', /^\/Users\/([^/]+)\/Policy$/, 'updatePolicy'],
  ['GET', /^\/Users\/Me$/, 'me'],
  ['POST', /^\/Users\/Configuration$/, 'updateConfiguration'],
  ['POST', /^\/Users\/Password$/, 'setPassword'],
  ['GET', /^\/Localization\/ParentalRatings$/, 'parentalRatings'],
  ['GET', /^\/System\/Configuration$/, 'systemConfiguration'],
  ['GET', /^\/System\/Info\/Public$/, 'publicInfo'],
  ['GET', /^\/Items\/([^/]+)\/Ancestors$/, 'ancestors'],
  ['GET', /^\/Items\/([^/]+)\/Download$/, 'download'],
  ['HEAD', /^\/Items\/([^/]+)\/Download$/, 'download'],
  ['GET', /^\/Videos\/([^/]+)\/([^/]+)\/Subtitles\/(\d+)\/Stream\.srt$/, 'subtitleText'],
  ['GET', /^\/Items\/([^/]+)\/RemoteSearch\/Subtitles\/([^/]+)$/, 'remoteSubtitles'],
  ['POST', /^\/Items\/([^/]+)\/RemoteSearch\/Subtitles\/([^/]+)$/, 'downloadSubtitle'],
  ['POST', /^\/Videos\/([^/]+)\/Subtitles$/, 'uploadSubtitle'],
  ['DELETE', /^\/Videos\/([^/]+)\/Subtitles\/(\d+)$/, 'deleteSubtitle'],
  ['GET', /^\/Playlists\/([^/]+)\/Users$/, 'playlistUsers'],
  ['POST', /^\/Playlists\/([^/]+)\/Users\/([^/]+)$/, 'sharePlaylist'],
  ['DELETE', /^\/Playlists\/([^/]+)\/Users\/([^/]+)$/, 'unsharePlaylist'],
  ['GET', /^\/Users\/([^/]+)$/, 'getUser'],
  ['GET', /^\/Items$/, 'items'],
  ['GET', /^\/Items\/([^/]+)$/, 'getItem'],
  ['POST', /^\/UserFavoriteItems\/([^/]+)$/, 'setFavorite'],
  ['DELETE', /^\/UserFavoriteItems\/([^/]+)$/, 'clearFavorite'],
  ['DELETE', /^\/Items\/([^/]+)$/, 'deleteItem'],
  ['POST', /^\/Items\/([^/]+)$/, 'updateItem'],
  ['POST', /^\/Items\/([^/]+)\/Images\/Primary$/, 'setItemImage'],
  ['GET', /^\/Sessions$/, 'sessions'],
  ['POST', /^\/Sessions\/([^/]+)\/Message$/, 'sessionMessage'],
  ['GET', /^\/ScheduledTasks$/, 'scheduledTasks'],
  ['DELETE', /^\/Users\/([^/]+)$/, 'deleteUser'],
  ['GET', /^\/Library\/VirtualFolders$/, 'libraries'],
  ['POST', /^\/Library\/VirtualFolders\/LibraryOptions$/, 'libraryOptions'],
  ['POST', /^\/Library\/Media\/Updated$/, 'mediaUpdated'],
  ['POST', /^\/UserImage$/, 'setUserImage'],
  ['DELETE', /^\/UserImage$/, 'removeUserImage'],
  ['POST', /^\/QuickConnect\/Initiate$/, 'initiate'],
  ['POST', /^\/QuickConnect\/Authorize$/, 'authorize'],
  ['GET', /^\/Devices$/, 'listDevices'],
  ['GET', /^\/Devices\/Info$/, 'deviceInfo'],
  ['DELETE', /^\/Devices$/, 'deleteDevice'],
];
const ADMIN_ROUTES: Route[] = [
  'listUsers', 'getUser', 'createUser', 'deleteUser', 'updatePolicy', 'libraries', 'authorize',
  'listDevices', 'deviceInfo', 'deleteDevice', 'items', 'getItem', 'deleteItem', 'parentalRatings', 'setPassword', 'sessions', 'updateConfiguration', 'systemConfiguration', 'ancestors', 'libraryOptions',
  'setUserImage', 'removeUserImage', 'updateItem', 'setItemImage', 'sessionMessage', 'mediaUpdated',
  'subtitleText', 'remoteSubtitles', 'downloadSubtitle', 'uploadSubtitle', 'deleteSubtitle', 'scheduledTasks', 'setFavorite', 'clearFavorite',
];

const sameId = (a: string, b: string) => a.replace(/-/g, '').toLowerCase() === b.replace(/-/g, '').toLowerCase();

// Jellyfin reads the header's values URL-decoded.
function headerValue(header: string, name: string): string {
  const raw = new RegExp(`${name}="([^"]*)"`).exec(header)?.[1] ?? '';
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '));
  } catch {
    return raw;
  }
}

export async function startFakeJellyfin() {
  const users = new Map<string, FakeUser>();
  const quickConnect = new Map<string, { secret: string; device: string; userId: string | null; token: string | null; result: string | null }>();
  const state = {
    libraries: [
      { Name: 'Movies', ItemId: newId(), CollectionType: 'movies' },
      { Name: 'Shows', ItemId: newId(), CollectionType: 'tvshows' },
    ],
    requests: [] as RecordedRequest[],
    faults: {} as Partial<Record<Route, Fault>>,
    delays: {} as Partial<Record<Route, number>>,
    /** Raw bodies of the AuthenticationResults handed out, in order. */
    sessions: [] as string[],
    /** The sessions Jellyfin holds, whatever the client. */
    devices: [] as FakeDevice[],
    /** DELETE /Devices for an unknown device: 404 as Jellyfin 10.11, 400 as Jellyfin 12. */
    unknownDeviceStatus: 404,
    /** GET /Localization/ParentalRatings: the French list's names and values. */
    parentalRatings: [{ Name: 'TP', Value: 0 }, { Name: '10', Value: 10 }, { Name: '12', Value: 12 }, { Name: '16', Value: 16 }, { Name: '18', Value: 18 }] as { Name: string; Value: number | null }[],
    /** GET /System/Configuration. */
    serverConfiguration: { MetadataCountryCode: 'FR', PreferredMetadataLanguage: 'fr', UICulture: 'en-US' } as Record<string, unknown>,
    /** GET /Items/{id}/Ancestors, by item id (nearest first). */
    ancestry: {} as Record<string, { Id: string; Type: string; Name: string }[]>,
    /** The files GET /Items/{id}/Download sends, by item id (32 hex): their name and bytes. */
    files: {} as Record<string, { name: string; bytes: Buffer }>,
    /** Subtitle tracks' text, by "itemId|index" (GET /Videos/…/Subtitles/{index}/Stream.srt). */
    subtitleTexts: {} as Record<string, string>,
    /** What the subtitle providers offer (GET /Items/{id}/RemoteSearch/Subtitles/{lang}), and what was added. */
    remoteSubtitles: [] as Record<string, unknown>[],
    downloadedSubtitles: [] as { itemId: string; subtitleId: string }[],
    /**
     * Subtitle files put beside a video (POST /Videos/{id}/Subtitles: the text decoded) and removed (DELETE …/{index}).
     * As Jellyfin once it read the item again: an external track "<video>.<language>.srt" on its first media source
     * (`uploadListed` false: not listed, as when Jellyfin is slow).
     */
    uploadedSubtitles: [] as { itemId: string; language: string; format: string; text: string }[],
    deletedSubtitles: [] as { itemId: string; index: number }[],
    uploadListed: true,
    /** The library, in creation order. */
    items: [] as FakeItem[],
    /** Ids a listing leaves out (as a page that shifted would) while a lookup by id finds them. */
    listingHides: [] as string[],
    /** Each user's favorites (« J'aime »): item ids, normalized, by user id normalized. */
    favorites: {} as Record<string, string[]>,
    /** Playlists (their item is in `items`, Type "Playlist"): the owner and the shares, as PlaylistsController keeps them. */
    playlists: [] as { Id: string; OwnerUserId: string; Shares: { UserId: string; CanEdit: boolean }[] }[],
    /** Whether "Scan Media Library" (RefreshLibrary) runs, as GET /ScheduledTasks says. */
    scanRunning: false,
    /** What GET /Sessions answers (and what pushSessions sends by default). */
    liveSessions: [] as unknown[],
    sockets: [] as FakeSocket[],
    /** A status refusing every WebSocket upgrade; null: accepted. */
    socketRefusal: null as number | null,
    /** ForceKeepAlive's Data on connection; null: none sent. */
    keepAliveSeconds: 60 as number | null,
    /** When false, KeepAlive messages get no answer (a silent server). */
    answerKeepAlive: true,
  };

  const dto = (u: FakeUser) => ({
    Name: u.Name,
    ServerId: 'fake-server',
    Id: u.Id,
    HasPassword: u.password !== null,
    HasConfiguredPassword: u.password !== null,
    EnableAutoLogin: false,
    Policy: structuredClone(u.Policy),
    Configuration: structuredClone(u.Configuration),
    ...(u.LastActivityDate ? { LastActivityDate: u.LastActivityDate } : {}),
  });
  const findUser = (id: string) => [...users.values()].find((u) => sameId(u.Id, id));
  const byName = (name: string) => [...users.values()].find((u) => u.Name.toLowerCase() === name.toLowerCase());

  function addUser(name: string, policy: Record<string, unknown> = {}, password: string | null = 'secret'): FakeUser {
    const user: FakeUser = { Id: newId(), Name: name, password, Policy: { ...defaultPolicy(), ...policy }, Configuration: defaultConfiguration() };
    users.set(user.Id, user);
    return user;
  }

  /** Opens a session of the user on the device, replacing the user's previous one there. */
  function addDevice(deviceId: string, userId: string, appName = 'Jellyfin Web'): FakeDevice {
    state.devices = state.devices.filter((d) => !(d.deviceId === deviceId && sameId(d.userId, userId)));
    const device = { deviceId, userId, appName, accessToken: randomBytes(16).toString('hex') };
    state.devices.push(device);
    return device;
  }

  const deviceDto = (d: FakeDevice) => ({
    Name: 'Device', CustomName: null, AccessToken: null, Id: d.deviceId,
    LastUserName: findUser(d.userId)?.Name ?? null, AppName: d.appName, AppVersion: '1.0.0',
    LastUserId: d.userId, DateLastActivity: new Date().toISOString(), Capabilities: {}, IconUrl: null,
  });

  function handle(route: Route, match: RegExpExecArray, req: IncomingMessage, url: URL, body: unknown, res: ServerResponse) {
    const send = (status: number, payload?: unknown, raw?: string) => {
      res.statusCode = status;
      if (raw !== undefined || payload !== undefined) res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(raw ?? (payload === undefined ? '' : JSON.stringify(payload)));
    };
    const text = (status: number, message: string) => {
      res.statusCode = status;
      res.setHeader('content-type', 'text/plain');
      res.end(message);
    };

    switch (route) {
      case 'listUsers':
        return send(200, [...users.values()].map(dto));
      case 'getUser': {
        const user = findUser(match[1]!);
        return user ? send(200, dto(user)) : text(404, 'User not found');
      }
      case 'createUser': {
        const { Name: name, Password: password } = body as { Name?: string; Password?: string };
        const fault = state.faults.createUser;
        if (fault === 'name-taken-race' && name) addUser(name);
        if (typeof name !== 'string' || !/^(?!\s)[\w '._@+-]+(?<!\s)$/u.test(name)) {
          return text(400, 'Usernames can contain unicode symbols, numbers (0-9), dashes (-), underscores (_), apostrophes (\'), and periods (.)');
        }
        if (byName(name)) return text(400, `A user with the name '${name}' already exists.`);
        if (fault === 'create-without-password') {
          addUser(name, {}, null);
          return text(500, 'Error processing request.');
        }
        return send(200, dto(addUser(name, {}, typeof password === 'string' ? password : null)));
      }
      case 'deleteUser': {
        const user = findUser(match[1]!);
        if (!user) return text(404, 'User not found');
        users.delete(user.Id);
        return send(204);
      }
      case 'updatePolicy': {
        const user = findUser(match[1]!);
        if (!user) return text(404, 'User not found');
        const policy = body as Record<string, unknown>;
        const admins = [...users.values()].filter((u) => u.Policy.IsAdministrator === true);
        if (policy.IsAdministrator !== true && user.Policy.IsAdministrator === true && admins.length === 1) {
          return text(403, 'There must be at least one user in the system with administrative access.');
        }
        user.Policy = structuredClone(policy);
        return send(204);
      }
      // A message to a session (SessionController.SendMessageCommand): an unknown session is a 404, as
      // SessionManager.GetSessionToRemoteControl answers; a known one, recorded (calls('sessionMessage')).
      case 'sessionMessage':
        return state.liveSessions.some((s) => (s as { Id?: string }).Id === match[1]) ? send(204) : text(404, `Session ${match[1]} not found.`);
      case 'libraries':
        return send(200, state.libraries.map((l) => ({ Locations: [], LibraryOptions: {}, ...l })));
      // A user's picture (ImageController), an item's poster: recorded only (calls('setUserImage')).
      case 'setUserImage':
      case 'removeUserImage':
      case 'setItemImage':
      // Files Jellyfin is told of (Library/Media/Updated): recorded only (calls('mediaUpdated')).
      case 'mediaUpdated':
        return send(204);
      // An item saved as an editor saves it (ItemUpdateController.UpdateItem): what ViewLok's cards change.
      case 'updateItem': {
        const item = state.items.find((i) => sameId(i.Id, match[1]!));
        if (!item) return text(404, 'Item not found');
        const b = body as Partial<FakeItem>;
        for (const key of ['Name', 'OriginalTitle', 'Overview', 'ProductionYear', 'Genres', 'Studios', 'ProviderIds', 'LockData'] as const) {
          if (b[key] !== undefined) (item as unknown as Record<string, unknown>)[key] = structuredClone(b[key]);
        }
        return send(204);
      }
      case 'libraryOptions': {
        const b = body as { Id?: string; LibraryOptions?: Record<string, unknown> };
        const library = state.libraries.find((l) => sameId(l.ItemId, b.Id ?? ''));
        if (!library || !b.LibraryOptions) return text(400, 'Id and LibraryOptions');
        (library as { LibraryOptions?: Record<string, unknown> }).LibraryOptions = b.LibraryOptions;
        return send(204);
      }
      case 'initiate': {
        if (!/DeviceId="[^"]+"/.test(req.headers.authorization ?? '')) return text(400, 'DeviceId is required');
        const code = String(100000 + Math.floor(Math.random() * 900000));
        const secret = randomBytes(32).toString('hex');
        quickConnect.set(code, { secret, device: req.headers.authorization!, userId: null, token: null, result: null });
        return send(200, { Authenticated: false, Secret: secret, Code: code, DeviceId: 'x', DeviceName: 'x', AppName: 'x', AppVersion: 'x', DateAdded: new Date().toISOString() });
      }
      case 'authorize': {
        const request = quickConnect.get(url.searchParams.get('code') ?? '');
        const user = findUser(url.searchParams.get('userId') ?? '');
        if (!request || !user) return text(404, 'Unable to find request with provided code');
        request.userId = user.Id;
        request.token = randomBytes(16).toString('hex');
        // Unusual spacing and key order: the gateway must hand this body over byte for byte.
        request.result = JSON.stringify({
          User: dto(user),
          SessionInfo: {
            Id: newId(), UserId: user.Id, UserName: user.Name,
            DeviceId: headerValue(request.device, 'DeviceId'), Client: headerValue(request.device, 'Client'),
          },
          AccessToken: request.token,
          ServerId: 'fake-server',
        }, null, 3);
        return send(200, true);
      }
      case 'authenticate': {
        const secret = (body as { Secret?: string } | null)?.Secret;
        const entry = [...quickConnect.entries()].find(([, r]) => r.secret === secret);
        if (!entry || !entry[1].result) return text(403, 'Unknown secret');
        quickConnect.delete(entry[0]);
        const { device, userId, token, result } = entry[1];
        addDevice(headerValue(device, 'DeviceId'), userId!, headerValue(device, 'Client')).accessToken = token!;
        state.sessions.push(result);
        return send(200, undefined, result);
      }
      case 'authenticateByName': {
        // As Jellyfin 12.1: a user created without a password accepts the empty one (verified
        // 01/10/2026, docs/COMPTES-ENFANTS.md); a wrong password is a 401.
        const { Username: name, Pw: pw } = (body ?? {}) as { Username?: string; Pw?: string };
        const user = typeof name === 'string' ? byName(name) : undefined;
        if (!/DeviceId="[^"]+"/.test(req.headers.authorization ?? '')) return text(400, 'DeviceId is required');
        if (!user || (user.password ?? '') !== (pw ?? '')) return text(401, 'Invalid username or password entered.');
        const device = addDevice(headerValue(req.headers.authorization!, 'DeviceId'), user.Id, headerValue(req.headers.authorization!, 'Client'));
        return send(200, { User: dto(user), SessionInfo: { Id: newId(), UserId: user.Id, DeviceId: device.deviceId }, AccessToken: device.accessToken, ServerId: 'fake-server' });
      }
      case 'logout': {
        const token = /Token="([^"]*)"/.exec(req.headers.authorization ?? '')?.[1];
        const device = token ? state.devices.find((d) => d.accessToken === token) : undefined;
        if (!device) return text(401, 'Unauthorized');
        state.devices = state.devices.filter((d) => d !== device);
        return send(204);
      }
      // Playlists (PlaylistsController, 12.1): the owner sees and changes the shares; a member with an editing share
      // may take one away; anyone else 403. An API key is no one: 403.
      case 'playlistUsers':
      case 'sharePlaylist':
      case 'unsharePlaylist': {
        const token = /Token="([^"]*)"/.exec(req.headers.authorization ?? '')?.[1];
        const caller = token ? state.devices.find((d) => d.accessToken === token)?.userId ?? '' : '';
        const playlist = state.playlists.find((p) => sameId(p.Id, match[1]!));
        if (!playlist) return text(404, 'Playlist not found');
        const owner = !!caller && sameId(playlist.OwnerUserId, caller);
        const editor = !!caller && playlist.Shares.some((s) => s.CanEdit && sameId(s.UserId, caller));
        if (route === 'playlistUsers') return owner ? send(200, playlist.Shares) : send(403);
        const target = match[2]!.replace(/-/g, '').toLowerCase();
        if (route === 'sharePlaylist') {
          if (!owner) return send(403);
          playlist.Shares = [...playlist.Shares.filter((s) => !sameId(s.UserId, target)), { UserId: target, CanEdit: (body as { CanEdit?: boolean } | null)?.CanEdit === true }];
          return send(204);
        }
        if (!owner && !editor) return send(403);
        if (!playlist.Shares.some((s) => sameId(s.UserId, target))) return text(404, 'User permissions not found');
        playlist.Shares = playlist.Shares.filter((s) => !sameId(s.UserId, target));
        return send(204);
      }
      case 'me': {
        const token = /Token="([^"]*)"/.exec(req.headers.authorization ?? '')?.[1];
        const device = token ? state.devices.find((d) => d.accessToken === token) : undefined;
        const user = device ? findUser(device.userId) : undefined;
        return user ? send(200, dto(user)) : text(401, 'Unauthorized');
      }
      case 'items': {
        const q = url.searchParams;
        const list = (name: string) => (q.get(name) ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        const types = list('includeItemTypes');
        const excluded = list('excludeLocationTypes');
        const ids = list('ids').map((i) => i.replace(/-/g, '').toLowerCase());
        const since = q.get('minDateLastSaved');
        const parent = (q.get('parentId') ?? '').replace(/-/g, '').toLowerCase();
        // Jellyfin 12.1 (checked): a user's listing holds their libraries only; with ids=, access is not checked.
        const viewer = ids.length === 0 && q.has('userId') ? findUser(q.get('userId')!) : undefined;
        const norm = (v: string | undefined) => (v ?? '').replace(/-/g, '').toLowerCase();
        // filters=IsFavorite: the user's (Jellyfin 12.1 answers 500 without userId, checked 15/10/2026).
        const favorites = list('filters').includes('IsFavorite') ? state.favorites[norm(q.get('userId') ?? '')] : undefined;
        if (list('filters').includes('IsFavorite') && !q.has('userId')) return text(500, 'Error processing request.');
        const sees = (i: FakeItem) => !viewer || viewer.Policy.EnableAllFolders !== false
          || (viewer.Policy.EnabledFolders as string[] | undefined ?? []).map(norm).includes(norm(i.LibraryId));
        const matching = state.items.filter((i) => sees(i) &&
          (!parent || (i.SeriesId ?? '').toLowerCase() === parent || (i.SeasonId ?? '').toLowerCase() === parent || norm(i.LibraryId) === parent) &&
          (types.length === 0 || types.includes(i.Type))
          && !excluded.includes(i.LocationType ?? 'FileSystem')
          && (ids.length === 0 || ids.includes(i.Id.toLowerCase()))
          && (ids.length > 0 || !state.listingHides.includes(i.Id))
          && !i.PrimaryVersionId
          && (!since || Date.parse(i.DateLastSaved) >= Date.parse(since))
          && (!list('filters').includes('IsFavorite') || (favorites ?? []).includes(norm(i.Id))));
        const start = Number(q.get('startIndex') ?? 0);
        const limit = q.has('limit') ? Number(q.get('limit')) : matching.length;
        const page = matching.slice(start, start + limit).map((i) => {
          const { DateLastSaved: _saved, ...item } = i;
          return item;
        });
        return send(200, { Items: page, TotalRecordCount: matching.length, StartIndex: start });
      }
      case 'getItem': {
        // Jellyfin 12.1 (UserLibraryController.GetItem): a user is required with the API key; an item they do not see is not found.
        if (!url.searchParams.has('userId')) return text(400, 'userId is required');
        const viewer = findUser(url.searchParams.get('userId')!);
        const item = state.items.find((i) => sameId(i.Id, match[1]!));
        const norm = (v: string | undefined) => (v ?? '').replace(/-/g, '').toLowerCase();
        const sees = !!viewer && !!item && (viewer.Policy.EnableAllFolders !== false
          || (viewer.Policy.EnabledFolders as string[] | undefined ?? []).map(norm).includes(norm(item.LibraryId)));
        if (!sees) return text(404, 'Item not found');
        const { DateLastSaved: _saved, ...dto } = item!;
        return send(200, dto);
      }
      case 'setFavorite':
      case 'clearFavorite': {
        // An administrator's call for another user (?userId=), as ViewLok makes it.
        const user = findUser(url.searchParams.get('userId') ?? '');
        if (!user) return text(400, 'userId is required');
        const id = match[1]!.replace(/-/g, '').toLowerCase();
        if (!state.items.some((i) => sameId(i.Id, id))) return text(404, 'Item not found');
        const key = user.Id.replace(/-/g, '').toLowerCase();
        const mine = (state.favorites[key] ?? []).filter((f) => f !== id);
        state.favorites[key] = route === 'setFavorite' ? [...mine, id] : mine;
        return send(200, { IsFavorite: route === 'setFavorite', Played: false, PlaybackPositionTicks: 0, PlayCount: 0, Key: id });
      }
      case 'scheduledTasks':
        return send(200, [
          { Name: 'Scan Media Library', Key: 'RefreshLibrary', State: state.scanRunning ? 'Running' : 'Idle', IsHidden: false },
          { Name: 'Clean Cache Directory', Key: 'DeleteCacheFiles', State: 'Idle', IsHidden: false },
        ]);
      case 'sessions':
        return send(200, state.liveSessions);
      case 'parentalRatings':
        return send(200, state.parentalRatings);
      case 'setPassword': {
        // An administrator's reset: the new password replaces whatever there was.
        const user = findUser(url.searchParams.get('userId') ?? '');
        if (!user) return text(404, 'User not found');
        const { NewPw: pw } = (body ?? {}) as { NewPw?: string };
        user.password = typeof pw === 'string' && pw ? pw : null;
        return send(204);
      }
      case 'deleteItem': {
        const id = match[1]!.replace(/-/g, '').toLowerCase();
        if (!state.items.some((i) => i.Id.toLowerCase() === id)) return text(404, 'Item not found');
        state.items = state.items.filter((i) => i.Id.toLowerCase() !== id);
        // As Jellyfin 12.1 (LibraryManager.DeleteItem): the other versions lose that file; the first of a deleted
        // version's alternates becomes the version listed.
        const alternates = state.items.filter((i) => i.PrimaryVersionId && sameId(i.PrimaryVersionId, id));
        if (alternates[0]) {
          delete alternates[0].PrimaryVersionId;
          for (const a of alternates.slice(1)) a.PrimaryVersionId = alternates[0].Id;
        }
        for (const i of state.items) {
          if (!i.MediaSources?.some((m) => sameId(m.Id, id))) continue;
          i.MediaSources = i.MediaSources.filter((m) => !sameId(m.Id, id));
          if (i.MediaSources.length > 1) i.MediaSourceCount = i.MediaSources.length;
          else delete i.MediaSourceCount;
        }
        return send(204);
      }
      case 'updateConfiguration': {
        const user = findUser(url.searchParams.get('userId') ?? '');
        if (!user) return text(404, 'User not found');
        user.Configuration = structuredClone(body as Record<string, unknown>);
        return send(204);
      }
      case 'systemConfiguration':
        return send(200, state.serverConfiguration);
      case 'publicInfo':
        return send(200, { Id: '5e7e0000000000000000000000000001', ServerName: 'Test', Version: '12.1.0', ProductName: 'Jellyfin Server', StartupWizardCompleted: true });
      case 'download': {
        // As Jellyfin 12.1 (checked 20/10/2026): GET only (HEAD: 405); the user's token (header or ApiKey), their
        // EnableContentDownloading, then the file, ranges served.
        if (req.method === 'HEAD') return text(405, '');
        const token = /Token="([^"]*)"/.exec(req.headers.authorization ?? '')?.[1] ?? url.searchParams.get('ApiKey') ?? undefined;
        const device = token ? state.devices.find((d) => d.accessToken === token) : undefined;
        const user = device ? findUser(device.userId) : undefined;
        if (!user) return text(401, 'Unauthorized');
        if (user.Policy.EnableContentDownloading !== true && user.Policy.IsAdministrator !== true) return text(403, 'Forbidden');
        const file = state.files[match[1]!.replace(/-/g, '').toLowerCase()];
        if (!file) return text(404, 'Item not found');
        const size = file.bytes.length;
        const range = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range ?? ''));
        const start = range ? Number(range[1]) : 0;
        const end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (range && start >= size) {
          res.statusCode = 416;
          res.setHeader('content-range', `bytes */${size}`);
          return res.end();
        }
        res.statusCode = range ? 206 : 200;
        res.setHeader('content-type', 'video/x-matroska');
        res.setHeader('content-disposition', `attachment; filename="${file.name}"`);
        res.setHeader('accept-ranges', 'bytes');
        res.setHeader('content-length', String(end - start + 1));
        if (range) res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
        return res.end(file.bytes.subarray(start, end + 1));
      }
      case 'ancestors': {
        const id = match[1]!.replace(/-/g, '').toLowerCase();
        const list = state.ancestry[id];
        // As Jellyfin 12.1: without a user, the library is its physical folder (verified, members_e2e.py).
        const view = url.searchParams.has('userId') ? list : list?.map((a) => (a.Type === 'CollectionFolder' ? { ...a, Type: 'Folder' } : a));
        // As Jellyfin 12.1 (checked): an item the user does not see is not found for them.
        const viewer = url.searchParams.has('userId') ? findUser(url.searchParams.get('userId')!) : undefined;
        const library = list?.find((a) => a.Type === 'CollectionFolder')?.Id.replace(/-/g, '').toLowerCase();
        const hidden = !!viewer && viewer.Policy.EnableAllFolders === false && !!library
          && !(viewer.Policy.EnabledFolders as string[] | undefined ?? []).map((f) => f.replace(/-/g, '').toLowerCase()).includes(library);
        return view && !hidden ? send(200, view) : text(404, 'Item not found');
      }
      case 'subtitleText': {
        const body = state.subtitleTexts[`${match[1]!.replace(/-/g, '').toLowerCase()}|${match[3]}`];
        return body === undefined ? text(404, '') : text(200, body);
      }
      case 'remoteSubtitles':
        return send(200, state.remoteSubtitles);
      case 'downloadSubtitle': {
        state.downloadedSubtitles.push({ itemId: match[1]!, subtitleId: decodeURIComponent(match[2]!) });
        return text(204, '');
      }
      case 'uploadSubtitle': {
        const id = match[1]!.replace(/-/g, '').toLowerCase();
        const dto = (body ?? {}) as { Language?: string; Format?: string; Data?: string };
        const item = state.items.find((i) => sameId(i.Id, id));
        if (!item) return text(404, '');
        state.uploadedSubtitles.push({ itemId: id, language: dto.Language ?? '', format: dto.Format ?? '', text: Buffer.from(dto.Data ?? '', 'base64').toString('utf8') });
        const source = item.MediaSources?.[0];
        if (source && state.uploadListed) {
          const streams = source.MediaStreams ?? (source.MediaStreams = []);
          const taken = streams.filter((x) => typeof x.Path === 'string' && (x.Path as string).includes(`.${dto.Language}.`)).length;
          const index = Math.max(-1, ...streams.map((x) => Number(x.Index))) + 1;
          streams.push({
            Index: index, Type: 'Subtitle', Codec: 'subrip', Language: dto.Language,
            IsExternal: true, IsTextSubtitleStream: true, Path: `/media/${id}.${dto.Language}${taken ? `.${taken}` : ''}.${dto.Format}`,
          });
          // Its text, as Jellyfin would serve it.
          state.subtitleTexts[`${id}|${index}`] = Buffer.from(dto.Data ?? '', 'base64').toString('utf8');
        }
        return text(204, '');
      }
      case 'deleteSubtitle': {
        const id = match[1]!.replace(/-/g, '').toLowerCase();
        const index = Number(match[2]);
        const item = state.items.find((i) => sameId(i.Id, id));
        if (!item) return text(404, '');
        state.deletedSubtitles.push({ itemId: id, index });
        for (const source of item.MediaSources ?? []) source.MediaStreams = (source.MediaStreams ?? []).filter((x) => Number(x.Index) !== index);
        return text(204, '');
      }
      case 'listDevices':
        return send(200, { Items: state.devices.map(deviceDto), TotalRecordCount: state.devices.length, StartIndex: 0 });
      case 'deviceInfo': {
        const device = state.devices.find((d) => d.deviceId === url.searchParams.get('id'));
        return device ? send(200, deviceDto(device)) : text(404, '');
      }
      case 'deleteDevice': {
        const ids = url.searchParams.getAll('id');
        if (ids.length === 0) return text(400, 'id is required');
        if (ids.some((id) => !state.devices.some((d) => d.deviceId === id))) return text(state.unknownDeviceStatus, '');
        state.devices = state.devices.filter((d) => !ids.includes(d.deviceId));
        return send(204);
      }
    }
  }

  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://fake');
      let route: Route | null = null;
      let match: RegExpExecArray | null = null;
      for (const [method, pattern, name] of ROUTES) {
        const m = method === req.method ? pattern.exec(url.pathname) : null;
        if (m) {
          route = name;
          match = m;
          break;
        }
      }
      let body: unknown = null;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {
        body = raw;
      }
      state.requests.push({ route, method: req.method ?? '', url: req.url ?? '', authorization: req.headers.authorization, body });

      const respond = () => {
        if (!route || !match) {
          res.statusCode = 404;
          return res.end();
        }
        if (ADMIN_ROUTES.includes(route) && req.headers.authorization !== `MediaBrowser Token="${API_KEY}"`) {
          res.statusCode = 401;
          return res.end('Unauthorized');
        }
        const fault = state.faults[route];
        if (fault === 'drop') return req.socket.destroy();
        if (typeof fault === 'number') {
          res.statusCode = fault;
          return res.end('Injected fault');
        }
        handle(route, match, req, url, body, res);
      };
      const delay = route ? state.delays[route] : undefined;
      if (delay) setTimeout(respond, delay);
      else respond();
    });
  });
  // The WebSocket: the token in the Authorization header only (Jellyfin 12.1 refuses it in the query).
  server.on('upgrade', (req: IncomingMessage, socket: Duplex) => {
    // An upgraded socket is no longer the HTTP server's: its errors (a client resetting a refused
    // connection) are ours to swallow, or they crash the test process.
    socket.on('error', () => undefined);
    const url = new URL(req.url ?? '/', 'http://fake');
    if (url.pathname !== '/socket') return refuseUpgrade(socket, 404, 'Not Found');
    if (state.socketRefusal !== null) return refuseUpgrade(socket, state.socketRefusal, 'Refused');
    const token = /Token="([^"]*)"/.exec(req.headers.authorization ?? '')?.[1];
    let userId: string | null = null;
    if (token !== API_KEY) {
      const device = token ? state.devices.find((d) => d.accessToken === token) : undefined;
      if (!device) return refuseUpgrade(socket, 401, 'Unauthorized');
      userId = device.userId;
    }
    const conn = acceptUpgrade(req, socket);
    const entry: FakeSocket = { conn, userId, sessionsSubscribed: false, received: [] };
    state.sockets.push(entry);
    conn.onMessage((text) => {
      let message: { MessageType?: string; Data?: unknown };
      try {
        message = JSON.parse(text);
      } catch {
        return;
      }
      entry.received.push(message);
      if (message.MessageType === 'KeepAlive' && state.answerKeepAlive) conn.send(JSON.stringify({ MessageType: 'KeepAlive' }));
      if (message.MessageType === 'SessionsStart') entry.sessionsSubscribed = true;
      if (message.MessageType === 'SessionsStop') entry.sessionsSubscribed = false;
    });
    conn.onClose(() => {
      state.sockets = state.sockets.filter((s) => s !== entry);
    });
    if (state.keepAliveSeconds !== null) conn.send(JSON.stringify({ MessageType: 'ForceKeepAlive', Data: state.keepAliveSeconds }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return Object.assign(state, {
    url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
    users,
    addUser,
    byName,
    addDevice,
    /** Adds a library item; DateLastSaved defaults to now. */
    addItem(item: Omit<FakeItem, 'DateLastSaved'> & { DateLastSaved?: string }): FakeItem {
      const full: FakeItem = { DateLastSaved: new Date().toISOString(), ...item };
      state.items.push(full);
      return full;
    },
    removeItem(id: string): void {
      state.items = state.items.filter((i) => i.Id !== id);
    },
    /** Sends a Sessions message to the connections that subscribed (SessionsStart). */
    pushSessions(data: unknown = state.liveSessions): number {
      const targets = state.sockets.filter((s) => s.sessionsSubscribed);
      for (const s of targets) s.conn.send(JSON.stringify({ MessageType: 'Sessions', Data: data }));
      return targets.length;
    },
    /** Sends LibraryChanged to the users' connections only, as Jellyfin 12.1 does. */
    libraryChanged(info: Record<string, unknown>): number {
      const targets = state.sockets.filter((s) => s.userId !== null);
      const data = { ItemsAdded: [], ItemsRemoved: [], ItemsUpdated: [], FoldersAddedTo: [], FoldersRemovedFrom: [], CollectionFolders: [], IsEmpty: false, ...info };
      for (const s of targets) s.conn.send(JSON.stringify({ MessageType: 'LibraryChanged', Data: data }));
      return targets.length;
    },
    /** Cuts every WebSocket connection (as a restart would). */
    dropSockets(): void {
      for (const s of [...state.sockets]) s.conn.destroy();
    },
    /** Whether Jellyfin is scanning the library (GET /ScheduledTasks). */
    setScanRunning(running: boolean): void {
      state.scanRunning = running;
    },
    /** The recorded requests of one route. */
    calls(route: Route): RecordedRequest[] {
      return state.requests.filter((r) => r.route === route);
    },
    /** Forgets users, devices, requests, faults and delays (the libraries stay). */
    reset(): void {
      users.clear();
      quickConnect.clear();
      state.requests.length = 0;
      state.sessions.length = 0;
      state.devices = [];
      state.unknownDeviceStatus = 404;
      state.faults = {};
      state.delays = {};
      state.items = [];
      state.ancestry = {};
      state.files = {};
      state.serverConfiguration = { MetadataCountryCode: 'FR', PreferredMetadataLanguage: 'fr', UICulture: 'en-US' };
      state.listingHides = [];
      state.scanRunning = false;
      state.liveSessions = [];
      state.socketRefusal = null;
      state.keepAliveSeconds = 60;
      state.answerKeepAlive = true;
      for (const s of [...state.sockets]) s.conn.destroy();
      state.sockets = [];
    },
    async close(): Promise<void> {
      for (const s of [...state.sockets]) s.conn.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  });
}

export type FakeJellyfin = Awaited<ReturnType<typeof startFakeJellyfin>>;
