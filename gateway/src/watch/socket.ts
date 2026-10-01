// A connection to Jellyfin's WebSocket (/socket) that stays up: it reconnects with a growing
// delay, answers Jellyfin's keep-alive, and renews its subscriptions after each reconnection.
//
// Verified on Jellyfin 12.1 (docs/sortie-jellycrowd/README.md, « Vérifications »):
//   - the key must be in the Authorization header: the api_key and ApiKey query parameters are
//     refused (no 101);
//   - right after the upgrade Jellyfin sends ForceKeepAlive (Data: 60, in seconds); a client
//     must then send {"MessageType":"KeepAlive"} regularly (Jellyfin answers KeepAlive);
//   - a client that does not is dropped silently after about a minute: the connection stays
//     open but receives nothing more. Hence the watchdog: a connection silent for longer than
//     it should be is closed and opened again.

import type { FastifyBaseLogger } from 'fastify';

export interface SocketMessage {
  MessageType: string;
  Data?: unknown;
  MessageId?: string;
}

export interface JellyfinSocketOptions {
  /** Jellyfin's http(s) address, without a trailing slash. */
  url: string;
  /** The Authorization header, asked before every connection (a token may have been renewed). */
  authorization: () => string | Promise<string>;
  /** Sent after every successful connection, e.g. SessionsStart. */
  subscriptions?: readonly SocketMessage[];
  onMessage: (message: SocketMessage) => void;
  /** Called on every connection (true) and loss of it (false). */
  onConnected?: (connected: boolean) => void;
  log: FastifyBaseLogger;
  /** Names the connection in the logs. */
  name: string;
  /** Delays between attempts; the last one repeats. */
  backoffMs?: readonly number[];
  /** A connection silent for longer is considered lost (default 150 s: 2.5 keep-alive periods). */
  silenceMs?: number;
  /** How often the watchdog looks (default 10 s). */
  watchdogEveryMs?: number;
}

const DEFAULT_BACKOFF = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000];

type Ws = InstanceType<typeof WebSocket>;

export class JellyfinSocket {
  private ws: Ws | null = null;
  private stopped = true;
  private attempt = 0;
  private retryTimer: NodeJS.Timeout | null = null;
  private keepAliveTimer: NodeJS.Timeout | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private lastMessageAt = 0;
  private open = false;
  /** Number of connections made, for tests and logs. */
  connections = 0;

  constructor(private readonly options: JellyfinSocketOptions) {}

  get connected(): boolean {
    return this.open;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.closeSocket();
  }

  /** Sends a message when connected; false otherwise. */
  send(message: SocketMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(message));
    return true;
  }

  private clearTimers(): void {
    if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.keepAliveTimer = null;
    this.watchdogTimer = null;
  }

  private closeSocket(): void {
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        // already closing
      }
    }
    this.setOpen(false);
  }

  private setOpen(open: boolean): void {
    if (this.open === open) return;
    this.open = open;
    this.options.onConnected?.(open);
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retryTimer) return;
    const delays = this.options.backoffMs ?? DEFAULT_BACKOFF;
    const delay = delays[Math.min(this.attempt, delays.length - 1)]!;
    this.attempt++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, delay);
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    const { log, name } = this.options;
    let authorization: string;
    try {
      authorization = await this.options.authorization();
    } catch (err) {
      log.warn({ socket: name, err: (err as Error).message }, 'Jellyfin socket: no credentials yet, retrying');
      this.scheduleRetry();
      return;
    }
    if (this.stopped) return;

    const url = `${this.options.url.replace(/^http/, 'ws')}/socket`;
    let ws: Ws;
    try {
      // Node's WebSocket (undici) takes headers; the key never goes in the URL.
      ws = new WebSocket(url, { headers: { authorization } });
    } catch (err) {
      log.warn({ socket: name, err: (err as Error).message }, 'Jellyfin socket: cannot connect');
      this.scheduleRetry();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.connections++;
      this.lastMessageAt = Date.now();
      this.setOpen(true);
      log.info({ socket: name, connection: this.connections }, 'Jellyfin socket connected');
      for (const message of this.options.subscriptions ?? []) ws.send(JSON.stringify(message));
      const silence = this.options.silenceMs ?? 150_000;
      this.watchdogTimer = setInterval(() => {
        if (Date.now() - this.lastMessageAt > silence) {
          log.warn({ socket: name, silentMs: Date.now() - this.lastMessageAt }, 'Jellyfin socket silent for too long: reconnecting');
          this.closeSocket();
          this.scheduleRetry();
        }
      }, this.options.watchdogEveryMs ?? 10_000);
    };

    ws.onmessage = (event) => {
      this.lastMessageAt = Date.now();
      // A message after a successful connection: the next loss starts the delays again.
      this.attempt = 0;
      let message: SocketMessage;
      try {
        message = JSON.parse(String(event.data)) as SocketMessage;
      } catch {
        return;
      }
      if (typeof message?.MessageType !== 'string') return;
      if (message.MessageType === 'ForceKeepAlive') {
        // Data: Jellyfin's timeout in seconds; answer at half of it, as jellyfin-web does.
        const seconds = typeof message.Data === 'number' && message.Data > 0 ? message.Data : 60;
        if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
        this.send({ MessageType: 'KeepAlive' });
        this.keepAliveTimer = setInterval(() => this.send({ MessageType: 'KeepAlive' }), (seconds * 1000) / 2);
        return;
      }
      if (message.MessageType === 'KeepAlive') return;
      try {
        this.options.onMessage(message);
      } catch (err) {
        log.error({ socket: name, err }, 'Jellyfin socket: message handler failed');
      }
    };

    // A refused upgrade may end with an error, a close, or both: one retry either way.
    const lost = (code: number | null) => {
      if (this.ws !== ws) return;
      const wasOpen = this.open;
      this.ws = null;
      this.clearTimers();
      this.setOpen(false);
      if (this.stopped) return;
      if (wasOpen) log.warn({ socket: name, code }, 'Jellyfin socket lost: reconnecting');
      else log.debug({ socket: name, code }, 'Jellyfin socket: connection refused or failed');
      this.scheduleRetry();
    };
    ws.onerror = () => lost(null);
    ws.onclose = (event) => lost(event.code);
  }
}
