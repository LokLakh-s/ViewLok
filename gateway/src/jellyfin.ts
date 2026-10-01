// Jellyfin's HTTP API, as far as the sign-in and the revocation check need it.
//
// Administrative calls carry the gateway's API key (Jellyfin counts an API key as an
// administrator). The Quick Connect calls that open the session carry the app's own
// Authorization header instead, so that the session belongs to the app's device.
// Jellyfin 12 only reads the standard Authorization header (not X-Emby-Authorization).

const TIMEOUT_MS = 10_000;

/** The part of Jellyfin's UserPolicy the sign-in reads; every other field is kept as is on writes. */
export interface UserPolicy {
  IsAdministrator?: boolean;
  IsDisabled?: boolean;
  EnableRemoteAccess?: boolean;
  EnableAllFolders?: boolean;
  EnabledFolders?: string[];
  AccessSchedules?: unknown;
  [field: string]: unknown;
}

/** The part of Jellyfin's UserDto the sign-in reads. */
export interface JellyfinUser {
  Id: string;
  Name: string;
  HasPassword?: boolean;
  Policy: UserPolicy;
  [field: string]: unknown;
}

/** A session Jellyfin holds: a device (any client) signed in as a user. */
export interface JellyfinDevice {
  deviceId: string;
  /** Normalized when a GUID. */
  userId: string;
}

export class JellyfinError extends Error {
  /**
   * @param kind  network: no answer (refused, timed out); http: an error status; response: a 2xx
   *              answer the gateway cannot use.
   * @param detail  The start of Jellyfin's error body, for the logs.
   */
  constructor(
    message: string,
    readonly kind: 'network' | 'http' | 'response',
    readonly status: number | null = null,
    readonly detail = '',
  ) {
    super(message);
    this.name = 'JellyfinError';
  }

  /** Jellyfin answered and refused (4xx), as opposed to being unreachable or failing. */
  get refused(): boolean {
    return this.kind === 'http' && this.status !== null && this.status >= 400 && this.status < 500;
  }
}

/**
 * Jellyfin ids are GUIDs, which its JSON writes as 32 hexadecimal digits without dashes;
 * they are stored and compared in that form. Null when the value is not a GUID.
 */
export function normalizeId(id: string): string | null {
  const value = id.trim().toLowerCase();
  if (/^[0-9a-f]{32}$/.test(value)) return value;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) return value.replace(/-/g, '');
  return null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function asUser(value: unknown, what: string): JellyfinUser {
  if (isObject(value) && typeof value.Id === 'string' && typeof value.Name === 'string' && isObject(value.Policy)) {
    return value as JellyfinUser;
  }
  throw new JellyfinError(`${what}: unexpected user object`, 'response');
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new JellyfinError(`${what}: the answer is not JSON`, 'response');
  }
}

/** A request body sent as is, with its content type (a picture's base64), not as JSON. */
class RawBody {
  constructor(readonly text: string, readonly type: string) {}
}

export class JellyfinClient {
  private readonly base: string;

  constructor(url: string, private readonly apiKey: string, private readonly timeoutMs = TIMEOUT_MS) {
    this.base = url.replace(/\/+$/, '');
  }

  /**
   * One call; resolves with the body of a 2xx answer.
   * @param what  Names the call in errors: never the path, which may hold a Quick Connect code.
   */
  private async call(
    what: string,
    method: string,
    path: string,
    auth: 'admin' | { device: string },
    body?: unknown,
    timeoutMs = this.timeoutMs,
  ): Promise<string> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: auth === 'admin' ? `MediaBrowser Token="${this.apiKey}"` : auth.device,
    };
    // A picture goes as base64 text with its own type (ImageController); everything else as JSON.
    const raw = body instanceof RawBody ? body : null;
    if (body !== undefined) headers['content-type'] = raw ? raw.type : 'application/json';

    let response: Response;
    let text: string;
    try {
      response = await fetch(this.base + path, {
        method,
        headers,
        body: body === undefined ? undefined : raw ? raw.text : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      text = await response.text();
    } catch (err) {
      const cause = (err as { cause?: { code?: string } }).cause?.code;
      const reason = (err as Error).name === 'TimeoutError' ? `no answer within ${timeoutMs} ms` : (cause ?? (err as Error).message);
      throw new JellyfinError(`${what}: ${reason}`, 'network');
    }
    if (!response.ok) {
      throw new JellyfinError(`${what}: HTTP ${response.status}`, 'http', response.status, text.slice(0, 200));
    }
    return text;
  }

  /**
   * A playlist's shares, asked as the member (their header): Jellyfin answers its owner only (PlaylistsController,
   * GetPlaylistUsers); null when the member does not own it (403) or it is gone (404).
   */
  async playlistShares(playlistId: string, memberHeader: string): Promise<{ userId: string; canEdit: boolean }[] | null> {
    try {
      const list = parseJson(await this.call('playlist shares', 'GET', `/Playlists/${encodeURIComponent(playlistId)}/Users`, { device: memberHeader }), 'playlist shares');
      if (!Array.isArray(list)) throw new JellyfinError('playlist shares: not a list', 'response');
      return list.flatMap((u) => (isObject(u) && typeof u.UserId === 'string' ? [{ userId: normalizeId(u.UserId) ?? u.UserId, canEdit: u.CanEdit === true }] : []));
    } catch (err) {
      if (err instanceof JellyfinError && (err.status === 403 || err.status === 404)) return null;
      throw err;
    }
  }

  /** Shares a playlist with a user, read only, as its owner (their header); false when they do not own it. */
  async sharePlaylist(playlistId: string, userId: string, memberHeader: string): Promise<boolean> {
    try {
      await this.call('share playlist', 'POST', `/Playlists/${encodeURIComponent(playlistId)}/Users/${encodeURIComponent(userId)}`, { device: memberHeader }, { CanEdit: false });
      return true;
    } catch (err) {
      if (err instanceof JellyfinError && (err.status === 403 || err.status === 404)) return false;
      throw err;
    }
  }

  /** Takes a share back, as the playlist's owner (their header); a share already gone counts as taken back. */
  async unsharePlaylist(playlistId: string, userId: string, memberHeader: string): Promise<boolean> {
    try {
      await this.call('unshare playlist', 'DELETE', `/Playlists/${encodeURIComponent(playlistId)}/Users/${encodeURIComponent(userId)}`, { device: memberHeader });
      return true;
    } catch (err) {
      if (err instanceof JellyfinError && err.status === 404) return true;
      if (err instanceof JellyfinError && err.status === 403) return false;
      throw err;
    }
  }

  /** Of these items, those that still exist, with their names (normalized ids). */
  async itemNames(ids: readonly string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    if (!ids.length) return found;
    const query = new URLSearchParams({ ids: ids.join(','), enableTotalRecordCount: 'false' });
    const result = parseJson(await this.call('item names', 'GET', `/Items?${query}`, 'admin'), 'item names');
    const items = isObject(result) ? result.Items : undefined;
    if (!Array.isArray(items)) throw new JellyfinError('item names: no Items list', 'response');
    for (const i of items) {
      const id = isObject(i) && typeof i.Id === 'string' ? normalizeId(i.Id) : null;
      if (id) found.set(id, isObject(i) && typeof i.Name === 'string' ? i.Name : '');
    }
    return found;
  }

  /** The server as it presents itself to anyone (GET /System/Info/Public): its id, normalized, and its version. */
  async publicInfo(): Promise<{ id: string; version: string }> {
    const info = parseJson(await this.call('public info', 'GET', '/System/Info/Public', 'admin'), 'public info');
    if (!isObject(info) || typeof info.Id !== 'string' || typeof info.Version !== 'string') throw new JellyfinError('public info: no id nor version', 'response');
    return { id: normalizeId(info.Id) ?? info.Id, version: info.Version };
  }

  /** The user, or null when Jellyfin has none with that id. */
  async getUser(id: string): Promise<JellyfinUser | null> {
    try {
      const text = await this.call('get user', 'GET', `/Users/${encodeURIComponent(id)}`, 'admin');
      return asUser(parseJson(text, 'get user'), 'get user');
    } catch (err) {
      if (err instanceof JellyfinError && err.status === 404) return null;
      throw err;
    }
  }

  async listUsers(): Promise<JellyfinUser[]> {
    const list = parseJson(await this.call('list users', 'GET', '/Users', 'admin'), 'list users');
    if (!Array.isArray(list)) throw new JellyfinError('list users: not a list', 'response');
    return list.map((u) => asUser(u, 'list users'));
  }

  /** Creates the user with its password in the same call; resolves with its id. */
  async createUser(name: string, password: string): Promise<string> {
    const created = parseJson(await this.call('create user', 'POST', '/Users/New', 'admin', { Name: name, Password: password }), 'create user');
    if (!isObject(created) || typeof created.Id !== 'string') throw new JellyfinError('create user: no user id in the answer', 'response');
    return created.Id;
  }

  async deleteUser(id: string): Promise<void> {
    await this.call('delete user', 'DELETE', `/Users/${encodeURIComponent(id)}`, 'admin');
  }

  /** Replaces the whole policy: callers send back what they read, with their changes. */
  async updatePolicy(id: string, policy: UserPolicy): Promise<void> {
    await this.call('update policy', 'POST', `/Users/${encodeURIComponent(id)}/Policy`, 'admin', policy);
  }

  /** The ItemId of every library. */
  async libraryIds(): Promise<string[]> {
    const list = parseJson(await this.call('list libraries', 'GET', '/Library/VirtualFolders', 'admin'), 'list libraries');
    if (!Array.isArray(list)) throw new JellyfinError('list libraries: not a list', 'response');
    return list.flatMap((f) => (isObject(f) && typeof f.ItemId === 'string' ? [f.ItemId] : []));
  }

  /** Step 1: a Quick Connect request in the name of the app's device. */
  async initiateQuickConnect(deviceHeader: string): Promise<{ code: string; secret: string }> {
    const result = parseJson(await this.call('quick connect initiate', 'POST', '/QuickConnect/Initiate', { device: deviceHeader }), 'quick connect initiate');
    if (!isObject(result) || typeof result.Code !== 'string' || typeof result.Secret !== 'string' || !result.Code || !result.Secret) {
      throw new JellyfinError('quick connect initiate: no code or secret in the answer', 'response');
    }
    return { code: result.Code, secret: result.Secret };
  }

  /** Step 2: the gateway, as administrator, authorizes the request for the user. */
  async authorizeQuickConnect(code: string, userId: string): Promise<void> {
    const query = new URLSearchParams({ code, userId });
    const result = parseJson(await this.call('quick connect authorize', 'POST', `/QuickConnect/Authorize?${query}`, 'admin'), 'quick connect authorize');
    if (result !== true) throw new JellyfinError('quick connect authorize: the request was not authorized', 'response');
  }

  /**
   * Step 3: the app's device trades the secret for its session. Resolves with Jellyfin's
   * body, unchanged, and the DeviceId Jellyfin tied the session to (null if not given).
   */
  async authenticateWithQuickConnect(secret: string, deviceHeader: string): Promise<{ body: string; deviceId: string | null }> {
    const text = await this.call('quick connect authenticate', 'POST', '/Users/AuthenticateWithQuickConnect', { device: deviceHeader }, { Secret: secret });
    const session = parseJson(text, 'quick connect authenticate');
    if (!isObject(session) || typeof session.AccessToken !== 'string' || !session.AccessToken) {
      throw new JellyfinError('quick connect authenticate: no access token in the answer', 'response');
    }
    const info = session.SessionInfo;
    const deviceId = isObject(info) && typeof info.DeviceId === 'string' && info.DeviceId ? info.DeviceId : null;
    return { body: text, deviceId };
  }

  /** Every session Jellyfin holds, whatever the client: one per device and user. */
  async listDevices(): Promise<JellyfinDevice[]> {
    const result = parseJson(await this.call('list devices', 'GET', '/Devices', 'admin'), 'list devices');
    const items = isObject(result) ? result.Items : undefined;
    if (!Array.isArray(items)) throw new JellyfinError('list devices: no Items list', 'response');
    return items.map((d) => {
      // One entry the gateway cannot read makes the whole list unusable: a session missing
      // from it would be taken for ended.
      if (!isObject(d) || typeof d.Id !== 'string' || !d.Id || typeof d.LastUserId !== 'string') {
        throw new JellyfinError('list devices: unexpected device object', 'response');
      }
      return { deviceId: d.Id, userId: normalizeId(d.LastUserId) ?? d.LastUserId };
    });
  }

  /**
   * One member's devices, as an administrator sees them: their name, their app and when last used. Read
   * leniently: an entry it cannot read is left out (nothing is decided on this list).
   */
  async devicesOf(userId: string): Promise<{ id: string; name: string; app: string; lastActivity: number | null }[]> {
    const result = parseJson(await this.call('list devices', 'GET', `/Devices?${new URLSearchParams({ userId })}`, 'admin'), 'list devices');
    const items = isObject(result) && Array.isArray(result.Items) ? result.Items : [];
    const id = normalizeId(userId) ?? userId;
    return items.flatMap((d) => {
      if (!isObject(d) || typeof d.Id !== 'string' || typeof d.LastUserId !== 'string' || (normalizeId(d.LastUserId) ?? d.LastUserId) !== id) return [];
      const str = (v: unknown) => (typeof v === 'string' ? v : '');
      const last = Date.parse(str(d.DateLastActivity));
      return [{ id: d.Id, name: str(d.CustomName) || str(d.Name) || d.Id, app: [str(d.AppName), str(d.AppVersion)].filter(Boolean).join(' '), lastActivity: Number.isFinite(last) ? last : null }];
    });
  }

  /**
   * Signs out every session of the device, whatever its user. An unknown device is refused:
   * 404 from Jellyfin 10.11, 400 from Jellyfin 12.
   */
  async deleteDevice(deviceId: string): Promise<void> {
    await this.call('delete device', 'DELETE', `/Devices?${new URLSearchParams({ id: deviceId })}`, 'admin');
  }

  /** Whether Jellyfin holds any session of the device. */
  async deviceExists(deviceId: string): Promise<boolean> {
    try {
      await this.call('get device', 'GET', `/Devices/Info?${new URLSearchParams({ id: deviceId })}`, 'admin');
      return true;
    } catch (err) {
      if (err instanceof JellyfinError && err.status === 404) return false;
      throw err;
    }
  }

  /** The server address the gateway uses, without a trailing slash (for the WebSocket). */
  get baseUrl(): string {
    return this.base;
  }

  /**
   * The Authorization header of a WebSocket connection (/socket): Jellyfin 12.1 refuses the
   * key in the query string (api_key, ApiKey), so it travels in the header with the identity
   * of the connection's device. Without `token`, the gateway's API key.
   */
  socketAuthorization(device: DeviceIdentity, token?: string): string {
    return `${deviceAuthorization(device)}, Token="${token ?? this.apiKey}"`;
  }

  /** One page of GET /Items, all users' view (API key). */
  async items(query: URLSearchParams): Promise<{ items: JellyfinItem[]; total: number }> {
    const result = parseJson(await this.call('list items', 'GET', `/Items?${query}`, 'admin'), 'list items');
    if (!isObject(result) || !Array.isArray(result.Items)) throw new JellyfinError('list items: no Items list', 'response');
    const items = result.Items.map((i) => {
      if (!isObject(i) || typeof i.Id !== 'string' || typeof i.Type !== 'string') throw new JellyfinError('list items: unexpected item object', 'response');
      return i as JellyfinItem;
    });
    const total = typeof result.TotalRecordCount === 'number' ? result.TotalRecordCount : items.length;
    return { items, total };
  }

  /**
   * Sets or clears a member's favorite (ViewLok's « J'aime ») as administrator: POST or DELETE
   * /UserFavoriteItems/{itemId}?userId= (Jellyfin 12.1 takes another user's id from an API key).
   */
  async setFavorite(userId: string, itemId: string, favorite: boolean): Promise<void> {
    await this.call('set favorite', favorite ? 'POST' : 'DELETE', `/UserFavoriteItems/${encodeURIComponent(itemId)}?${new URLSearchParams({ userId })}`, 'admin');
  }

  /** Every session Jellyfin holds, playing or not (GET /Sessions). */
  async sessions(): Promise<unknown[]> {
    const result = parseJson(await this.call('list sessions', 'GET', '/Sessions', 'admin'), 'list sessions');
    if (!Array.isArray(result)) throw new JellyfinError('list sessions: not a list', 'response');
    return result;
  }

  /**
   * A message shown by one session's app (POST /Sessions/{id}/Message): Jellyfin sends it as the DisplayMessage
   * command on that app's socket, and nowhere when it has none.
   */
  async sendMessage(sessionId: string, message: { Header: string; Text: string; TimeoutMs: number }): Promise<void> {
    await this.call('send message', 'POST', `/Sessions/${encodeURIComponent(sessionId)}/Message`, 'admin', message);
  }

  /**
   * The user an app's Authorization header (MediaBrowser scheme, with its Token) belongs to
   * (GET /Users/Me, sent as the app sent it); null when Jellyfin refuses the token (401, 403).
   * Throws when Jellyfin fails or cannot be reached.
   */
  async me(authorization: string): Promise<JellyfinUser | null> {
    try {
      return asUser(parseJson(await this.call('who is calling', 'GET', '/Users/Me', { device: authorization }), 'who is calling'), 'who is calling');
    } catch (err) {
      if (err instanceof JellyfinError && (err.status === 401 || err.status === 403)) return null;
      throw err;
    }
  }

  /**
   * An item's file as Jellyfin's "Télécharger" sends it (GET /Items/{id}/Download: the user's EnableContentDownloading
   * and access to the item checked by Jellyfin, ranges served), asked with the member's own Authorization header: the
   * answer itself, its body left to the caller (downloads/). Throws a JellyfinError when Jellyfin cannot be reached.
   */
  async download(itemId: string, authorization: string, o: { method: 'GET' | 'HEAD'; range?: string; ifRange?: string; signal?: AbortSignal }): Promise<Response> {
    // The bytes as Jellyfin has them: fetch would otherwise ask for, and undo, a compression.
    const headers: Record<string, string> = { authorization, 'accept-encoding': 'identity' };
    if (o.range) headers.range = o.range;
    if (o.ifRange) headers['if-range'] = o.ifRange;
    try {
      return await fetch(`${this.base}/Items/${encodeURIComponent(itemId)}/Download`, { method: o.method, headers, redirect: 'manual', signal: o.signal });
    } catch (err) {
      const cause = (err as { cause?: { code?: string } }).cause?.code;
      throw new JellyfinError(`download: ${cause ?? (err as Error).message}`, 'network');
    }
  }

  /**
   * Replaces a user's whole configuration (POST /Users/Configuration?userId=, Jellyfin 12.1
   * UserController.cs:467-490): callers send back what they read, with their changes.
   */
  async updateUserConfiguration(userId: string, configuration: Record<string, unknown>): Promise<void> {
    await this.call('update user configuration', 'POST', `/Users/Configuration?${new URLSearchParams({ userId })}`, 'admin', configuration);
  }

  /** The server's configuration (GET /System/Configuration): metadata country and language. */
  async systemConfiguration(): Promise<Record<string, unknown>> {
    const result = parseJson(await this.call('server configuration', 'GET', '/System/Configuration', 'admin'), 'server configuration');
    if (!isObject(result)) throw new JellyfinError('server configuration: not an object', 'response');
    return result;
  }

  /**
   * One library item by id, all users' view (GET /Items?ids=); null when Jellyfin has none. Jellyfin 12.1 leaves a
   * second version of a file out of every listing, ids= included (BaseItemRepository ApplyAlternateVersionFiltering,
   * no query parameter to keep it): with a user, such an item is read directly, as that user sees it.
   */
  async item(id: string, fields = '', userId?: string): Promise<JellyfinItem | null> {
    const query = new URLSearchParams({ ids: id, recursive: 'true' });
    if (fields) query.set('fields', fields);
    const { items } = await this.items(query);
    const listed = items.find((i) => normalizeId(i.Id) === normalizeId(id)) ?? items[0] ?? null;
    if (listed || !userId) return listed;
    const item = await this.fullItem(id, userId);
    return item && typeof item.Type === 'string' ? (item as JellyfinItem) : null;
  }

  /**
   * One item with every field, as an editor reads it (GET /Items/{id}?userId=: Jellyfin 12.1 wants a user with an
   * API key, and fills all fields, UserLibraryController.GetItem); null when Jellyfin has none. Fields Jellyfin left
   * out are empty on the item (it writes no null).
   */
  async fullItem(id: string, userId: string): Promise<Record<string, unknown> | null> {
    try {
      const item = parseJson(await this.call('read item', 'GET', `/Items/${encodeURIComponent(id)}?${new URLSearchParams({ userId })}`, 'admin'), 'read item');
      if (!isObject(item) || typeof item.Id !== 'string') throw new JellyfinError('read item: not an item', 'response');
      return item;
    } catch (err) {
      if (err instanceof JellyfinError && err.status === 404) return null;
      throw err;
    }
  }

  /**
   * Saves an item's metadata (POST /Items/{id}, Jellyfin 12.1 ItemUpdateController.UpdateItem). Most fields are set
   * from the body whatever it holds: send back what fullItem read, with the changes. A series' rating also reaches
   * its seasons and episodes that do not lock theirs; People left out (null) are left as they are.
   *
   * Trickplay is never sent: Jellyfin 12.1 writes it on a video it answers but cannot read it back, and refuses the whole
   * item (HTTP 500, TrickplayInfoDto's constructor; seen 20/12/2026). It is not among what it saves.
   */
  async updateItem(id: string, item: Record<string, unknown>): Promise<void> {
    const { Trickplay: _unreadable, ...body } = item;
    await this.call('save item', 'POST', `/Items/${encodeURIComponent(id)}`, 'admin', body);
  }

  /**
   * Identifies an item anew as a remote search result (POST /Items/RemoteSearch/Apply/{id}, ItemLookupController): its
   * provider ids replaced by the result's, then a full refresh replacing its metadata (and its images, when asked).
   */
  async applySearchResult(id: string, result: Record<string, unknown>, replaceAllImages = true): Promise<void> {
    await this.call('identify item', 'POST', `/Items/RemoteSearch/Apply/${encodeURIComponent(id)}?${new URLSearchParams({ ReplaceAllImages: String(replaceAllImages) })}`, 'admin', result);
  }

  /**
   * Has Jellyfin fetch a picture and put it on an item (POST /Items/{id}/RemoteImages/Download): in place of the one it
   * has, but a backdrop, added after the others.
   */
  async downloadImage(id: string, type: string, imageUrl: string): Promise<void> {
    await this.call('download image', 'POST', `/Items/${encodeURIComponent(id)}/RemoteImages/Download?${new URLSearchParams({ type, imageUrl })}`, 'admin', undefined, 60_000);
  }

  /** Takes a picture off an item (DELETE /Items/{id}/Images/{type}); the others of its kind move up. */
  async deleteImage(id: string, type: string, index?: number): Promise<void> {
    const query = index === undefined ? '' : `?${new URLSearchParams({ imageIndex: String(index) })}`;
    await this.call('delete image', 'DELETE', `/Items/${encodeURIComponent(id)}/Images/${encodeURIComponent(type)}${query}`, 'admin');
  }

  /**
   * The folders above an item, nearest first (GET /Items/{id}/Ancestors); [] when unknown. With a
   * user, Jellyfin turns the library's physical folder into that user's view of it, the library
   * (CollectionFolder) itself (LibraryController.cs:487-529, TranslateParentItem :989-995).
   */
  async ancestors(itemId: string, userId?: string): Promise<JellyfinItem[]> {
    const query = userId ? `?${new URLSearchParams({ userId })}` : '';
    try {
      const list = parseJson(await this.call('item ancestors', 'GET', `/Items/${encodeURIComponent(itemId)}/Ancestors${query}`, 'admin'), 'item ancestors');
      return Array.isArray(list) ? list.filter((i): i is JellyfinItem => isObject(i) && typeof i.Id === 'string' && typeof i.Type === 'string') : [];
    } catch (err) {
      if (err instanceof JellyfinError && err.status === 404) return [];
      throw err;
    }
  }

  /**
   * A subtitle track's text, as SubRip (GET /Videos/{id}/{source}/Subtitles/{index}/Stream.srt, checked on 12.1).
   * An embedded track is extracted by Jellyfin first (ffmpeg, then kept in its cache): up to two minutes.
   */
  subtitleText(itemId: string, mediaSourceId: string, index: number): Promise<string> {
    const path = `/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${index}/Stream.srt`;
    return this.call('subtitle text', 'GET', path, 'admin', undefined, 120_000);
  }

  /** Subtitles the subtitle providers offer for an item, in a language (GET /Items/{id}/RemoteSearch/Subtitles/{lang}). */
  async remoteSubtitles(itemId: string, language: string): Promise<unknown[]> {
    const path = `/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(language)}?isPerfectMatch=false`;
    const list = parseJson(await this.call('search subtitles', 'GET', path, 'admin', undefined, 60_000), 'search subtitles');
    if (!Array.isArray(list)) throw new JellyfinError('search subtitles: not a list', 'response');
    return list;
  }

  /** Downloads one of them next to the item (POST /Items/{id}/RemoteSearch/Subtitles/{subtitleId}). */
  async downloadRemoteSubtitle(itemId: string, subtitleId: string): Promise<void> {
    await this.call('download subtitles', 'POST', `/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(subtitleId)}`, 'admin', undefined, 60_000);
  }

  /**
   * A subtitle file put beside the video (POST /Videos/{id}/Subtitles, Jellyfin 12.1 SubtitleController.UploadSubtitle:
   * the text in base64). Jellyfin names it "<video>.<language>.<format>" (".<n>" before the format when taken: no title
   * of ours) and reads the item again on its own, soon after.
   */
  async uploadSubtitle(itemId: string, o: { language: string; format: string; text: string }): Promise<void> {
    await this.call('upload subtitle', 'POST', `/Videos/${encodeURIComponent(itemId)}/Subtitles`, 'admin', {
      Language: o.language, Format: o.format, IsForced: false, IsHearingImpaired: false, Data: Buffer.from(o.text, 'utf8').toString('base64'),
    }, 60_000);
  }

  /** Removes an external subtitle file by its stream index (DELETE /Videos/{id}/Subtitles/{index}); a missing item: 404. */
  async deleteSubtitle(itemId: string, index: number): Promise<void> {
    await this.call('delete subtitle', 'DELETE', `/Videos/${encodeURIComponent(itemId)}/Subtitles/${index}`, 'admin');
  }

  /** How many items of a type the library holds, all users' view (GET /Items?limit=0). */
  async itemCount(type: string): Promise<number> {
    const { total } = await this.items(new URLSearchParams({ includeItemTypes: type, recursive: 'true', limit: '0' }));
    return total;
  }

  /** Every page of GET /Items for a query (300 a page), all users' view. */
  async allItems(query: URLSearchParams, pageSize = 300): Promise<JellyfinItem[]> {
    const out: JellyfinItem[] = [];
    for (let start = 0; ; start += pageSize) {
      const page = new URLSearchParams(query);
      page.set('startIndex', String(start));
      page.set('limit', String(pageSize));
      const { items, total } = await this.items(page);
      out.push(...items);
      if (items.length === 0 || start + pageSize >= total) return out;
    }
  }

  /**
   * A user's picture, which Jellyfin's own apps show (POST /UserImage, ImageController: the bytes in base64, their type
   * as content type): ViewLok's server keeps it the same as the member's profile photo in their other apps.
   */
  async setUserImage(userId: string, image: Buffer, type: string): Promise<void> {
    await this.call('set user image', 'POST', `/UserImage?userId=${encodeURIComponent(userId)}`, 'admin', new RawBody(image.toString('base64'), type));
  }

  /**
   * An item's poster (POST /Items/{id}/Images/Primary, ImageController: the bytes in base64, their type as content type).
   * Jellyfin keeps it in its own metadata folder: a poster file beside the video wins at the next scan.
   */
  async setItemImage(itemId: string, image: Buffer, type: string): Promise<void> {
    await this.call('set item image', 'POST', `/Items/${encodeURIComponent(itemId)}/Images/Primary`, 'admin', new RawBody(image.toString('base64'), type));
  }

  /** Removes a user's picture (DELETE /UserImage); none already is no error. */
  async removeUserImage(userId: string): Promise<void> {
    try {
      await this.call('remove user image', 'DELETE', `/UserImage?userId=${encodeURIComponent(userId)}`, 'admin');
    } catch (err) {
      if (!(err instanceof JellyfinError && err.status === 404)) throw err;
    }
  }

  /**
   * Deletes a library item with its files (DELETE /Items/{id}, Jellyfin 12.1 LibraryController:
   * DeleteItem with DeleteFileLocation). A missing item: a JellyfinError with status 404.
   */
  async deleteItem(itemId: string): Promise<void> {
    await this.call('delete item', 'DELETE', `/Items/${encodeURIComponent(itemId)}`, 'admin');
  }

  /**
   * Files Jellyfin is told of (POST /Library/Media/Updated, audiobooks/, 11/11/2026): the NAS tells it nothing itself.
   * It looks at them a minute or so later.
   */
  async mediaUpdated(updates: readonly { path: string; kind: 'Created' | 'Modified' | 'Deleted' }[]): Promise<void> {
    await this.call('media updated', 'POST', '/Library/Media/Updated', 'admin', { Updates: updates.map((u) => ({ Path: u.path, UpdateType: u.kind })) });
  }

  /**
   * The subtitles Jellyfin's providers offer for an item in a language (three letters):
   * GET /Items/{id}/RemoteSearch/Subtitles/{language}.
   */
  async searchSubtitles(itemId: string, language: string): Promise<Record<string, unknown>[]> {
    const list = parseJson(await this.call('search subtitles', 'GET', `/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(language)}`, 'admin'), 'search subtitles');
    return Array.isArray(list) ? list.filter(isObject) : [];
  }

  /** Downloads one of those subtitles to the item (POST /Items/{id}/RemoteSearch/Subtitles/{subtitleId}). */
  async downloadSubtitle(itemId: string, subtitleId: string): Promise<void> {
    await this.call('download subtitle', 'POST', `/Items/${encodeURIComponent(itemId)}/RemoteSearch/Subtitles/${encodeURIComponent(subtitleId)}`, 'admin');
  }

  /** The parental ratings the server lists (GET /Localization/ParentalRatings). */
  async parentalRatings(): Promise<{ Name?: string; Value?: number | null; RatingScore?: unknown }[]> {
    const list = parseJson(await this.call('list parental ratings', 'GET', '/Localization/ParentalRatings', 'admin'), 'list parental ratings');
    if (!Array.isArray(list)) throw new JellyfinError('list parental ratings: not a list', 'response');
    return list.filter(isObject) as { Name?: string; Value?: number | null }[];
  }

  /** Sets a user's password as administrator (POST /Users/Password?userId=). */
  async setPassword(id: string, password: string): Promise<void> {
    await this.call('set password', 'POST', `/Users/Password?${new URLSearchParams({ userId: id })}`, 'admin', { CurrentPw: '', NewPw: password, ResetPassword: false });
  }

  /** Ends the session of that header's token (POST /Sessions/Logout). */
  async logout(sessionHeader: string): Promise<void> {
    await this.call('sign out', 'POST', '/Sessions/Logout', { device: sessionHeader });
  }

  /**
   * Signs in by name and password (POST /Users/AuthenticateByName) on the given device; resolves
   * with the session's access token, or null when Jellyfin refuses the password (401).
   */
  async authenticateByName(name: string, password: string, deviceHeader: string): Promise<string | null> {
    try {
      const result = parseJson(await this.call('authenticate by name', 'POST', '/Users/AuthenticateByName', { device: deviceHeader }, { Username: name, Pw: password }), 'authenticate by name');
      const token = isObject(result) && typeof result.AccessToken === 'string' ? result.AccessToken : '';
      if (!token) throw new JellyfinError('authenticate by name: no access token in the answer', 'response');
      return token;
    } catch (err) {
      if (err instanceof JellyfinError && err.status === 401) return null;
      throw err;
    }
  }

  /**
   * Whether Jellyfin's "Scan Media Library" task runs (GET /ScheduledTasks, key RefreshLibrary): a scan that
   * listed a folder before it was deleted puts the item back, as an empty shell (seen in production 07/10/2026).
   */
  async libraryScanRunning(): Promise<boolean> {
    const list = parseJson(await this.call('scheduled tasks', 'GET', '/ScheduledTasks?isHidden=false', 'admin'), 'scheduled tasks');
    return Array.isArray(list) && list.some((t) => isObject(t) && t.Key === 'RefreshLibrary' && t.State === 'Running');
  }

  /**
   * Jellyfin's "Automatically add to collection" (a saga's films gathered in a collection after a scan) on or off for every
   * library of films; resolves with the names of those changed. The rest of each library's options is sent back as it was.
   */
  async setAutoCollections(on: boolean): Promise<string[]> {
    const list = parseJson(await this.call('list libraries', 'GET', '/Library/VirtualFolders', 'admin'), 'list libraries');
    if (!Array.isArray(list)) throw new JellyfinError('list libraries: not a list', 'response');
    const changed: string[] = [];
    for (const f of list) {
      if (!isObject(f) || f.CollectionType !== 'movies' || typeof f.ItemId !== 'string' || !isObject(f.LibraryOptions)) continue;
      if ((f.LibraryOptions.AutomaticallyAddToCollection === true) === on) continue;
      await this.call('library options', 'POST', '/Library/VirtualFolders/LibraryOptions', 'admin',
        { Id: f.ItemId, LibraryOptions: { ...f.LibraryOptions, AutomaticallyAddToCollection: on } });
      changed.push(typeof f.Name === 'string' ? f.Name : f.ItemId);
    }
    return changed;
  }

  /** Every library: its ItemId, name, kind (movies, tvshows…; null: mixed) and folders. */
  async libraries(): Promise<{ id: string; name: string; collectionType: string | null; locations?: string[] }[]> {
    const list = parseJson(await this.call('list libraries', 'GET', '/Library/VirtualFolders', 'admin'), 'list libraries');
    if (!Array.isArray(list)) throw new JellyfinError('list libraries: not a list', 'response');
    return list.flatMap((f) => (isObject(f) && typeof f.ItemId === 'string'
      ? [{
        id: f.ItemId, name: typeof f.Name === 'string' ? f.Name : '', collectionType: typeof f.CollectionType === 'string' ? f.CollectionType : null,
        locations: Array.isArray(f.Locations) ? f.Locations.filter((l): l is string => typeof l === 'string') : [],
      }]
      : []));
  }

  /** Whether a user's access token is still accepted (GET /Users/Me); throws when Jellyfin fails. */
  async tokenWorks(authorization: string): Promise<boolean> {
    try {
      await this.call('check token', 'GET', '/Users/Me', { device: authorization });
      return true;
    } catch (err) {
      if (err instanceof JellyfinError && err.status === 401) return false;
      throw err;
    }
  }
}

/** How one of the gateway's own Jellyfin sessions presents itself. */
export interface DeviceIdentity {
  client: string;
  device: string;
  deviceId: string;
  version: string;
}

/** The Authorization header of a device, without a token (e.g. to start Quick Connect). */
export function deviceAuthorization(device: DeviceIdentity): string {
  const q = (v: string) => v.replace(/["\\]/g, '');
  return `MediaBrowser Client="${q(device.client)}", Device="${q(device.device)}", DeviceId="${q(device.deviceId)}", Version="${q(device.version)}"`;
}

/** The part of Jellyfin's BaseItemDto the library index reads. */
export interface JellyfinItem {
  Id: string;
  Type: string;
  Name?: string;
  ProviderIds?: Record<string, string>;
  MediaSources?: { Id?: string; Size?: number | null }[];
  SeriesId?: string | null;
  SeasonId?: string | null;
  ParentIndexNumber?: number | null;
  IndexNumber?: number | null;
  /** The last episode of a file holding several (S01E01-E02: 2). */
  IndexNumberEnd?: number | null;
  LocationType?: string;
  [field: string]: unknown;
}
