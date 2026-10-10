// The app's one socket to Jellyfin (/socket) while a member is signed in (01/11/2026). Jellyfin sends a device's
// commands to one socket only, its most recently active (12.1: WebSocketController.SendMessage), so the app keeps a single
// one that every feature listens to: the server's messages (lib/serverMessages.ts) and « Regarder ensemble »
// (lib/playback/together.ts). Dropped (the server restarting, the network gone), it comes back by itself, waiting longer
// each time (1 s, then up to a minute), and at once when the app comes back to the screen or a feature needs it.
//
// A browser cannot put an Authorization header on a WebSocket: Jellyfin 12.1 takes the member's token in the query
// (?ApiKey=), and the device id joins the socket to the app's session.

export interface SocketMessage {
  MessageType: string;
  Data?: unknown;
}

/** What the app uses of a WebSocket (the browser's, React Native's; tests: a fake). */
export interface SocketLike {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export interface ServerSocketDeps {
  /** The socket's address for the open session; null when signed out. */
  url(): string | null;
  open(url: string): SocketLike;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  setRepeat(fn: () => void, ms: number): unknown;
  clearRepeat(handle: unknown): void;
}

interface Listener {
  onMessage(m: SocketMessage): void;
  /** The socket dropped (or could not open): what the server had of this session may be gone. */
  onDrop?(): void;
}

/** Waits before trying again, after each failure in a row. */
export const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000];
const OPEN = 1;

export class ServerSocket {
  private ws: SocketLike | null = null;
  private keepAlive: unknown = null;
  private retry: unknown = null;
  private failures = 0;
  private running = false;
  private readonly listeners = new Set<Listener>();

  constructor(private readonly deps: ServerSocketDeps) {}

  /** Signed in: opens it, and keeps it open until stop(). */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.failures = 0;
    this.connect();
  }

  /** Signed out (or another session): closed, nothing tried again. */
  stop(): void {
    this.running = false;
    this.clearRetry();
    this.drop(false);
  }

  /** Now rather than at the next try: the app is back on the screen, or a feature needs the socket. */
  wake(): void {
    if (!this.running || this.ws) return;
    this.clearRetry();
    this.connect();
  }

  isOpen(): boolean {
    return this.ws?.readyState === OPEN;
  }

  /** Every message but the keep-alives; `onDrop` when the socket drops. Opens it at once if it is waiting to try again. */
  listen(onMessage: (m: SocketMessage) => void, onDrop?: () => void): () => void {
    const listener: Listener = { onMessage, onDrop };
    this.listeners.add(listener);
    this.wake();
    return () => { this.listeners.delete(listener); };
  }

  private connect(): void {
    const url = this.deps.url();
    if (!url) return;
    let ws: SocketLike;
    try {
      ws = this.deps.open(url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => { this.failures = 0; };
    ws.onmessage = (e) => {
      let m: SocketMessage;
      try {
        m = JSON.parse(String(e.data)) as SocketMessage;
      } catch {
        return;
      }
      if (!m || typeof m.MessageType !== 'string') return;
      // Jellyfin says how often it wants to hear from the app (ForceKeepAlive, in seconds): half that, as its apps do.
      if (m.MessageType === 'ForceKeepAlive') {
        if (this.keepAlive !== null) this.deps.clearRepeat(this.keepAlive);
        const every = Math.max(5, Number(m.Data) || 60) * 500;
        this.keepAlive = this.deps.setRepeat(() => { if (ws.readyState === OPEN) ws.send(JSON.stringify({ MessageType: 'KeepAlive' })); }, every);
        return;
      }
      if (m.MessageType === 'KeepAlive') return;
      for (const l of [...this.listeners]) l.onMessage(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.drop(true);
      if (this.running) this.scheduleRetry();
    };
  }

  /** Forgets the socket (closing it); `tell`: the listeners hear it dropped. */
  private drop(tell: boolean): void {
    const ws = this.ws;
    this.ws = null;
    if (this.keepAlive !== null) this.deps.clearRepeat(this.keepAlive);
    this.keepAlive = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = null;
      try {
        ws.close();
      } catch {
        // Already closed.
      }
    }
    if (tell) for (const l of [...this.listeners]) l.onDrop?.();
  }

  private scheduleRetry(): void {
    this.clearRetry();
    const wait = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)]!;
    this.failures += 1;
    this.retry = this.deps.setTimer(() => { this.retry = null; if (this.running && !this.ws) this.connect(); }, wait);
  }

  private clearRetry(): void {
    if (this.retry !== null) this.deps.clearTimer(this.retry);
    this.retry = null;
  }
}
