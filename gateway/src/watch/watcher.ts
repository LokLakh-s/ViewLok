// Follows Jellyfin for the rest of ViewLok: what enters and leaves the library, and what every
// member plays, as one stream of events. It replaces what JellyCrowd got inside Jellyfin
// (ILibraryManager.ItemAdded/ItemRemoved, ISessionManager.PlaybackStart/Progress/Stopped).
//
//   - sessions: a WebSocket opened with the API key and subscribed with SessionsStart; while
//     it is down, GET /Sessions is polled instead;
//   - library: a full sweep at start and periodically, an incremental sweep in between
//     (minDateLastSaved), and, when an account is configured for it, the LibraryChanged
//     messages of a WebSocket opened in that account's name. Jellyfin 12.1 sends
//     LibraryChanged to the sessions of users only, never to an API key's (verified, see
//     docs/sortie-jellycrowd/README.md); its session is opened through Quick Connect, as
//     the sign-in does, and renewed when Jellyfin no longer accepts it.

import type { FastifyBaseLogger } from 'fastify';
import { brand } from '../brand/index.js';
import type { Db } from '../db.js';
import { deviceAuthorization, JellyfinError, normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import { LibrarySync, type SyncResult, type TitleRef } from '../library/sync.js';
import { PlaybackTracker, type PlaybackEvent } from './playback.js';
import { JellyfinSocket, type SocketMessage } from './socket.js';

export interface TitleEvent {
  kind: 'title-added' | 'title-removed' | 'title-updated';
  at: string;
  /** full-sweep, sweep (incremental) or socket (LibraryChanged). */
  source: 'full-sweep' | 'sweep' | 'socket';
  title: TitleRef;
}

/** A WebSocket connection made or lost. */
export interface ConnectionEvent {
  kind: 'connection';
  at: string;
  socket: 'sessions' | 'library';
  connected: boolean;
}

export type WatchEvent = TitleEvent | PlaybackEvent | ConnectionEvent;

/** The identity the gateway's own Jellyfin sessions carry. */
export const WATCH_DEVICE = { client: `${brand.name} server`, device: `${brand.name} server`, version: '1' } as const;

export interface WatcherOptions {
  jellyfin: JellyfinClient;
  index: LibraryIndex;
  db: Db;
  log: FastifyBaseLogger;
  now?: () => Date;
  /** Jellyfin user (name or id) whose WebSocket receives LibraryChanged; null: sweeps only. */
  libraryUser?: string | null;
  sweepMinutes?: number;
  fullSweepMinutes?: number;
  /** Seconds between two GET /Sessions while the sessions socket is down. */
  sessionsPollSeconds?: number;
  /** Sessions snapshot interval asked to Jellyfin, in ms (SessionsStart "0,<ms>"). */
  sessionsIntervalMs?: number;
  /** Socket tuning, for tests. */
  socket?: { backoffMs?: number[]; silenceMs?: number; watchdogEveryMs?: number };
  /** Progress events at most this often per playback (default 60 s). */
  progressEveryMs?: number;
}

/** Margin taken before the last sweep's start: DateLastSaved is Jellyfin's clock, not ours. */
const SWEEP_MARGIN_MS = 2 * 60_000;

export class JellyfinWatcher {
  readonly sync: LibrarySync;
  readonly tracker: PlaybackTracker;
  readonly sessionsSocket: JellyfinSocket;
  readonly librarySocket: JellyfinSocket | null;
  private readonly listeners = new Set<(e: WatchEvent) => void>();
  private readonly now: () => Date;
  private timers: NodeJS.Timeout[] = [];
  private pollTimer: NodeJS.Timeout | null = null;
  private libraryToken: string | null = null;
  private started = false;
  /** Whether a full sweep succeeded since this process started: the index can then be trusted. */
  ready = false;

  constructor(private readonly options: WatcherOptions) {
    this.now = options.now ?? (() => new Date());
    this.sync = new LibrarySync({ jellyfin: options.jellyfin, index: options.index, log: options.log, now: this.now });
    this.tracker = new PlaybackTracker({ now: () => this.now().getTime(), progressEveryMs: options.progressEveryMs });
    const base = options.jellyfin.baseUrl;
    this.sessionsSocket = new JellyfinSocket({
      ...options.socket,
      url: base,
      name: 'sessions',
      log: options.log,
      authorization: () => options.jellyfin.socketAuthorization({ ...WATCH_DEVICE, deviceId: 'lokview-server-sessions' }),
      subscriptions: [{ MessageType: 'SessionsStart', Data: `0,${options.sessionsIntervalMs ?? 1500}` }],
      onMessage: (m) => this.onSessionsMessage(m),
      onConnected: (up) => {
        this.emitConnection('sessions', up);
        this.onSessionsConnected(up);
      },
    });
    this.librarySocket = options.libraryUser
      ? new JellyfinSocket({
        ...options.socket,
        url: base,
        name: 'library',
        log: options.log,
        authorization: () => this.libraryAuthorization(),
        onMessage: (m) => this.onLibraryMessage(m),
        onConnected: (up) => {
          this.emitConnection('library', up);
          // Whatever happened while disconnected: catch up at once.
          if (up) void this.incrementalSweep();
        },
      })
      : null;
  }

  on(listener: (e: WatchEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(events: readonly WatchEvent[]): void {
    for (const e of events) {
      for (const l of this.listeners) {
        try {
          l(e);
        } catch (err) {
          this.options.log.error({ err }, 'watch: an event listener failed');
        }
      }
    }
  }

  private emitConnection(socket: ConnectionEvent['socket'], connected: boolean): void {
    this.emit([{ kind: 'connection', at: this.now().toISOString(), socket, connected }]);
  }

  private emitSync(result: SyncResult, source: TitleEvent['source']): void {
    const at = this.now().toISOString();
    this.emit([
      ...result.added.map((title): TitleEvent => ({ kind: 'title-added', at, source, title })),
      ...result.updated.map((title): TitleEvent => ({ kind: 'title-updated', at, source, title })),
      ...result.removed.map((title): TitleEvent => ({ kind: 'title-removed', at, source, title })),
    ]);
  }

  private state(key: string): string | null {
    const row = this.options.db.prepare('SELECT value FROM watch_state WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  private setState(key: string, value: string): void {
    this.options.db.prepare('INSERT INTO watch_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  /** A full sweep; never rejects (a failure is logged and the next one retries). */
  async fullSweep(): Promise<SyncResult | null> {
    const startedAt = this.now();
    try {
      const result = await this.sync.fullSweep();
      this.setState('lastSweepStartedAt', startedAt.toISOString());
      this.setState('lastFullSweepAt', startedAt.toISOString());
      this.ready = true;
      this.emitSync(result, 'full-sweep');
      this.options.log.info({ items: this.options.index.count(), added: result.added.length, removed: result.removed.length, updated: result.updated.length }, 'library full sweep done');
      return result;
    } catch (err) {
      this.options.log.warn({ err: (err as Error).message }, 'library full sweep failed; the next one retries');
      return null;
    }
  }

  /** What Jellyfin saved since the last sweep (minus a margin); falls back to a full sweep the first time. */
  async incrementalSweep(): Promise<SyncResult | null> {
    const last = this.state('lastSweepStartedAt');
    if (!last) return this.fullSweep();
    const startedAt = this.now();
    try {
      const result = await this.sync.incrementalSweep(new Date(Date.parse(last) - SWEEP_MARGIN_MS));
      this.setState('lastSweepStartedAt', startedAt.toISOString());
      this.emitSync(result, 'sweep');
      return result;
    } catch (err) {
      this.options.log.warn({ err: (err as Error).message }, 'library sweep failed; the next one retries');
      return null;
    }
  }

  private onSessionsMessage(message: SocketMessage): void {
    if (message.MessageType === 'Sessions') this.emit(this.tracker.update(message.Data));
  }

  private onSessionsConnected(up: boolean): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (up || !this.started) return;
    // While the socket is down, the session list is read instead.
    const every = (this.options.sessionsPollSeconds ?? 15) * 1000;
    this.pollTimer = setInterval(() => void this.pollSessions(), every);
  }

  async pollSessions(): Promise<void> {
    try {
      this.emit(this.tracker.update(await this.options.jellyfin.sessions()));
    } catch (err) {
      this.options.log.debug({ err: (err as Error).message }, 'sessions poll failed');
    }
  }

  private onLibraryMessage(message: SocketMessage): void {
    if (message.MessageType !== 'LibraryChanged') return;
    this.sync.applyLibraryChanged(message.Data).then(
      (result) => this.emitSync(result, 'socket'),
      (err) => this.options.log.warn({ err: (err as Error).message }, 'LibraryChanged could not be applied; the next sweep catches up'),
    );
  }

  /** The library account's header: its session is opened through Quick Connect when needed. */
  private async libraryAuthorization(): Promise<string> {
    const { jellyfin } = this.options;
    const device = { ...WATCH_DEVICE, deviceId: 'lokview-server-library' };
    if (this.libraryToken) {
      const header = jellyfin.socketAuthorization(device, this.libraryToken);
      if (await jellyfin.tokenWorks(header)) return header;
      this.libraryToken = null;
    }
    const wanted = this.options.libraryUser!;
    const id = normalizeId(wanted);
    const user = (await jellyfin.listUsers()).find((u) => (id ? normalizeId(u.Id) === id : u.Name.toLowerCase() === wanted.toLowerCase()));
    if (!user) throw new JellyfinError(`no Jellyfin user "${wanted}" for the library events`, 'response');
    // The header of the gateway's own device, without a token, opens the Quick Connect request.
    const deviceHeader = deviceAuthorization(device);
    const { code, secret } = await jellyfin.initiateQuickConnect(deviceHeader);
    await jellyfin.authorizeQuickConnect(code, user.Id);
    const { body } = await jellyfin.authenticateWithQuickConnect(secret, deviceHeader);
    this.libraryToken = (JSON.parse(body) as { AccessToken: string }).AccessToken;
    this.options.log.info({ user: user.Name }, 'library events: session opened for the account');
    return jellyfin.socketAuthorization(device, this.libraryToken);
  }

  /** Initial full sweep, sockets, and the sweep schedule. */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await this.fullSweep();
    this.sessionsSocket.start();
    this.librarySocket?.start();
    const minutes = (m: number) => m * 60_000;
    this.timers.push(setInterval(() => void this.incrementalSweep(), minutes(this.options.sweepMinutes ?? 5)));
    this.timers.push(setInterval(() => void this.fullSweep(), minutes(this.options.fullSweepMinutes ?? 60)));
    // Until the sessions socket is up, poll.
    if (!this.sessionsSocket.connected) this.onSessionsConnected(false);
  }

  stop(): void {
    this.started = false;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.sessionsSocket.stop();
    this.librarySocket?.stop();
  }
}
