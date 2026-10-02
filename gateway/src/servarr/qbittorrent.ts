// The torrent client Sonarr sends its torrents to, through qBittorrent's web API: a torrent
// added stopped, to choose its files first, which of them to fetch, then started; one removed with its files. Signed in
// once (a cookie), again when the session is gone. The password never appears in a message.

export interface ClientFile {
  /** qBittorrent's file id. */
  index: number;
  /** Its path in the torrent, the torrent's name first. */
  name: string;
  size: number;
  /** 0: not fetched. */
  priority: number;
}

export class TorrentClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TorrentClientError';
  }
}

export class QbittorrentClient {
  private cookie: string | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly username: string,
    private readonly password: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly timeoutMs = 60_000,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async signIn(): Promise<void> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}/api/v2/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', referer: this.baseUrl },
        body: new URLSearchParams({ username: this.username, password: this.password }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new TorrentClientError(`unreachable: ${(err as Error).message}`);
    }
    // The session's cookie: SID up to qBittorrent 5.1, QBT_SID_<its port> since 5.2 (and SID at clients that copy its API).
    const session = /(?:^|,\s*)((?:QBT_)?SID(?:_\d+)?)=([^;,\s]+)/.exec(res.headers.get('set-cookie') ?? '');
    if (!res.ok || !session) throw new TorrentClientError(`sign-in refused (HTTP ${res.status})`);
    this.cookie = `${session[1]}=${session[2]}`;
  }

  private async call(path: string, init: RequestInit = {}, again = true): Promise<Response> {
    if (!this.cookie) await this.signIn();
    let res: Response;
    try {
      res = await this.fetchFn(`${this.baseUrl}${path}`, {
        ...init,
        headers: { ...(init.headers as Record<string, string> | undefined), cookie: this.cookie!, referer: this.baseUrl },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new TorrentClientError(`unreachable: ${(err as Error).message}`);
    }
    if ((res.status === 401 || res.status === 403) && again) {
      this.cookie = null;
      return this.call(path, init, false);
    }
    if (!res.ok) throw new TorrentClientError(`${path}: HTTP ${res.status}`);
    return res;
  }

  private form(fields: Record<string, string>): RequestInit {
    return { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) };
  }

  /** Whether the client has this torrent (any category). */
  async has(hash: string): Promise<boolean> {
    const res = await this.call(`/api/v2/torrents/info?${new URLSearchParams({ hashes: hash })}`);
    const list = await res.json() as unknown;
    return Array.isArray(list) && list.some((t) => typeof t === 'object' && t !== null && String((t as { hash?: unknown }).hash ?? '').toLowerCase() === hash);
  }

  /** A .torrent file for the client, stopped: it waits for its files to be chosen (filePriority, start). */
  async addStopped(torrent: Buffer, category: string): Promise<void> {
    const form = new FormData();
    if (category) form.set('category', category);
    form.set('stopped', 'true');
    form.set('paused', 'true');
    form.set('torrents', new Blob([new Uint8Array(torrent)], { type: 'application/x-bittorrent' }), 'pack.torrent');
    const res = await this.call('/api/v2/torrents/add', { method: 'POST', body: form });
    if (/^fails/i.test((await res.text()).trim())) throw new TorrentClientError('the client refused the torrent');
  }

  /** A magnet link for the client (audiobooks/, 11/11/2026: an indexer giving no .torrent): its files are all fetched. */
  async addUrl(url: string, category: string): Promise<void> {
    const form = new FormData();
    form.set('urls', url);
    if (category) form.set('category', category);
    const res = await this.call('/api/v2/torrents/add', { method: 'POST', body: form });
    if (/^fails/i.test((await res.text()).trim())) throw new TorrentClientError('the client refused the link');
  }

  /** One torrent as torrents/info gives it, or null when the client has it not. */
  async torrent(hash: string): Promise<Record<string, unknown> | null> {
    const res = await this.call(`/api/v2/torrents/info?${new URLSearchParams({ hashes: hash })}`);
    const list = (await res.json()) as unknown;
    if (!Array.isArray(list)) return null;
    const found = list.find((t) => typeof t === 'object' && t !== null && String((t as { hash?: unknown }).hash ?? '').toLowerCase() === hash);
    return (found as Record<string, unknown> | undefined) ?? null;
  }

  async files(hash: string): Promise<ClientFile[]> {
    const res = await this.call(`/api/v2/torrents/files?${new URLSearchParams({ hash })}`);
    const list = await res.json() as Record<string, unknown>[];
    return (Array.isArray(list) ? list : []).map((f, i) => ({
      index: typeof f.index === 'number' ? f.index : i,
      name: String(f.name ?? ''),
      size: Number(f.size ?? 0),
      priority: Number(f.priority ?? 1),
    }));
  }

  /** Which of a torrent's files to fetch (priority 0: not that one). */
  async filePriority(hash: string, indexes: readonly number[], priority: number): Promise<void> {
    if (!indexes.length) return;
    await this.call('/api/v2/torrents/filePrio', this.form({ hash, id: indexes.join('|'), priority: String(priority) }));
  }

  /** A stopped torrent started ("start" since qBittorrent 5, "resume" before). */
  async start(hash: string): Promise<void> {
    try {
      await this.call('/api/v2/torrents/start', this.form({ hashes: hash }));
    } catch (err) {
      if (!(err instanceof TorrentClientError) || !/HTTP 404/.test(err.message)) throw err;
      await this.call('/api/v2/torrents/resume', this.form({ hashes: hash }));
    }
  }

  async remove(hash: string): Promise<void> {
    await this.call('/api/v2/torrents/delete', this.form({ hashes: hash, deleteFiles: 'true' }));
  }

  /** A torrent stopped ("stop" since qBittorrent 5, "pause" before). */
  async stop(hash: string): Promise<void> {
    try {
      await this.call('/api/v2/torrents/stop', this.form({ hashes: hash }));
    } catch (err) {
      if (!(err instanceof TorrentClientError) || !/HTTP 404/.test(err.message)) throw err;
      await this.call('/api/v2/torrents/pause', this.form({ hashes: hash }));
    }
  }

  /** Every torrent the account sees (the torrent client: its app's categories alone), as torrents/info gives them. */
  async torrents(): Promise<Record<string, unknown>[]> {
    const res = await this.call('/api/v2/torrents/info');
    const list = (await res.json()) as unknown;
    return Array.isArray(list) ? list.filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null) : [];
  }
}
