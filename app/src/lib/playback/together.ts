// « Regarder ensemble » (asked 19/10/2026, decided 20/10/2026): Jellyfin's SyncPlay, ViewLok giving it its own screens
// (invite a friend, join from the bell). The server holds the group: who is in it, what plays, and when each member
// plays, pauses or seeks; every member's app asks it (Unpause, Pause, Seek) rather than doing it, and does what it
// orders, at the moment it says (its clock: GetUtcTime). Read from jellyfin-web 12.1's own client
// (src/plugins/syncPlay/core: Manager, PlaybackCore, QueueCore, TimeSync), checked on a throwaway Jellyfin 12.1
// (spikes/regarder-ensemble). What it keeps: a command scheduled at its time, in the device's clock; Ready once the
// video stands where the group is (paused), Buffering while it loads during play. What it leaves out: correcting a
// drift while playing (jellyfin-web leaves it off by default), queues of several items (one title at a time here).
//
// The socket: the app's own (lib/serverSocket.ts, since 01/11/2026 shared with the server's messages: Jellyfin sends a
// device's orders to its most recently active socket only). A browser cannot put an Authorization header on a WebSocket;
// Jellyfin 12.1 takes the member's token in the query (?ApiKey=, legacy authorization off as in production:
// Jellyfin.Server.Implementations/Security/AuthorizationContext.cs), and the socket joins the app's session (its
// device), the one SyncPlay sends orders to.

export const TICKS_PER_SECOND = 10_000_000;

/** The video, as the session drives it: the player's own actions, never asking the group. */
export interface TogetherPlayer {
  itemId(): string | null;
  /** Seconds. */
  position(): number;
  paused(): boolean;
  /** The video stands still waiting for data (or is not loaded yet). */
  waiting(): boolean;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  /** Another title (the group's): loaded paused at that place. */
  load(itemId: string, startSeconds: number): void;
  /** Called on each change of `waiting`/`paused`/the item. */
  subscribe(listener: () => void): () => void;
}

export interface TogetherSocket {
  close(): void;
}

export interface TogetherDeps {
  /** Jellyfin, as the member (their token): GET /GetUtcTime, POST /SyncPlay/…. */
  request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T>;
  /** Jellyfin's /socket for this app's session; each message parsed; `onClose` when it drops. */
  openSocket(onMessage: (message: { MessageType: string; Data?: unknown }) => void, onClose: () => void): TogetherSocket;
  player: TogetherPlayer;
  onChange(state: TogetherState): void;
  /** The device's clock (ms) and timers: tests replace them. */
  now?(): number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
}

export type TogetherPhase = 'connecting' | 'joining' | 'waiting' | 'playing' | 'paused' | 'left' | 'error';

export interface TogetherState {
  phase: TogetherPhase;
  groupId: string | null;
  groupName: string | null;
  /** The members' names, as Jellyfin gives them. */
  participants: string[];
  /** The last thing worth saying: who joined or left, why it failed. */
  notice: { kind: 'joined' | 'left' | 'error'; name?: string; reason?: string } | null;
}

interface GroupUpdate {
  GroupId?: string;
  Type: string;
  Data?: unknown;
}

interface PlayQueue {
  Reason: string;
  LastUpdate: string;
  Playlist: { ItemId: string; PlaylistItemId: string }[];
  PlayingItemIndex: number;
  StartPositionTicks: number;
  IsPlaying: boolean;
}

interface Command {
  GroupId: string;
  PlaylistItemId: string;
  When: string;
  PositionTicks?: number | null;
  Command: 'Unpause' | 'Pause' | 'Stop' | 'Seek';
  EmittedAt: string;
}

interface GroupInfo {
  GroupId: string;
  GroupName: string;
  State: string;
  Participants: string[];
  LastUpdatedAt: string;
}

/** A drift below this is not worth a seek before playing (jellyfin-web's minDelaySkipToSync). */
const SKIP_THRESHOLD_S = 0.4;
/** Clock measures at the start, the best (shortest round trip) kept; again every minute. */
const PINGS = 5;
const RESYNC_MS = 60_000;
/** How long joining or creating may take before giving up. */
const JOIN_TIMEOUT_MS = 15_000;

const toTicks = (seconds: number) => Math.round(seconds * TICKS_PER_SECOND);
const toSeconds = (ticks: number | null | undefined) => (Number(ticks) || 0) / TICKS_PER_SECOND;

export class TogetherSession {
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private socket: TogetherSocket | null = null;
  /** Server time minus device time (ms). */
  private offset = 0;
  private enabledAt = 0;
  private playlistItemId: string | null = null;
  private lastQueueUpdate = 0;
  /** Waiting for the video to stand still at the group's place, then « Ready ». */
  private readyPending = false;
  private scheduled: unknown = null;
  private resync: unknown = null;
  private unsubscribe: (() => void) | null = null;
  private wasWaiting = false;
  private groupPlaying = false;
  private joined: ((group: GroupInfo | null, reason?: string) => void) | null = null;
  private state: TogetherState = { phase: 'connecting', groupId: null, groupName: null, participants: [], notice: null };

  constructor(private readonly deps: TogetherDeps) {
    this.now = deps.now ?? Date.now;
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  snapshot(): TogetherState {
    return this.state;
  }

  private set(patch: Partial<TogetherState>) {
    this.state = { ...this.state, ...patch };
    this.deps.onChange(this.state);
  }

  /** The server's time for a device time (ms). */
  private remote(ms = this.now()) {
    return ms + this.offset;
  }

  /** The device's time for a server time (ms). */
  private local(serverMs: number) {
    return serverMs - this.offset;
  }

  /** NTP-like (TimeSyncCore): the offset of the shortest round trip; then the ping told to the group. */
  async syncClock(count = PINGS): Promise<void> {
    let best: { rtt: number; offset: number } | null = null;
    for (let i = 0; i < count; i++) {
      const sent = this.now();
      const r = await this.deps.request<{ RequestReceptionTime: string; ResponseTransmissionTime: string }>('GET', '/GetUtcTime');
      const received = this.now();
      const atServer = Date.parse(r.RequestReceptionTime);
      const leftServer = Date.parse(r.ResponseTransmissionTime);
      const rtt = (received - sent) - (leftServer - atServer);
      const offset = ((atServer - sent) + (leftServer - received)) / 2;
      if (!best || rtt < best.rtt) best = { rtt, offset };
    }
    if (best) this.offset = best.offset;
    if (best && this.state.groupId) await this.deps.request('POST', '/SyncPlay/Ping', { Ping: Math.max(0, Math.round(best.rtt)) }).catch(() => undefined);
  }

  /** Makes a group named after the title, the member's video its queue, from where it stands. */
  async create(groupName: string, itemId: string): Promise<boolean> {
    if (!(await this.open())) return false;
    const group = await this.join(() => this.deps.request('POST', '/SyncPlay/New', { GroupName: groupName }));
    if (!group) return false;
    await this.deps.request('POST', '/SyncPlay/SetNewQueue', {
      PlayingQueue: [itemId], PlayingItemPosition: 0, StartPositionTicks: toTicks(this.deps.player.position()),
    });
    return true;
  }

  /** Joins a friend's group (from their invitation). */
  async enter(groupId: string): Promise<boolean> {
    if (!(await this.open())) return false;
    return (await this.join(() => this.deps.request('POST', '/SyncPlay/Join', { GroupId: groupId }))) !== null;
  }

  private async open(): Promise<boolean> {
    try {
      this.socket = this.deps.openSocket((m) => this.onMessage(m), () => {
        if (this.state.phase !== 'left') this.fail('socket');
      });
      await this.syncClock();
      this.resync = this.setTimer(() => this.keepClock(), RESYNC_MS);
      this.unsubscribe = this.deps.player.subscribe(() => this.onPlayer());
      return true;
    } catch {
      this.fail('network');
      return false;
    }
  }

  private keepClock() {
    void this.syncClock(3).catch(() => undefined).finally(() => {
      if (this.state.phase !== 'left' && this.state.phase !== 'error') this.resync = this.setTimer(() => this.keepClock(), RESYNC_MS);
    });
  }

  /** Asks to make or join, then waits for GroupJoined on the socket (or the reason it was refused). */
  private join(ask: () => Promise<unknown>): Promise<GroupInfo | null> {
    this.set({ phase: 'joining' });
    return new Promise((resolve) => {
      const timer = this.setTimer(() => done(null, 'timeout'), JOIN_TIMEOUT_MS);
      const done = (group: GroupInfo | null, reason?: string) => {
        if (!this.joined) return;
        this.joined = null;
        this.clearTimer(timer);
        if (!group) this.fail(reason ?? 'refused');
        resolve(group);
      };
      this.joined = done;
      ask().catch(() => done(null, 'refused'));
    });
  }

  private fail(reason: string) {
    this.set({ phase: 'error', notice: { kind: 'error', reason } });
    this.teardown();
  }

  // ------------------------------------------------------------ the server's messages

  private onMessage(m: { MessageType: string; Data?: unknown }) {
    if (m.MessageType === 'SyncPlayGroupUpdate') this.onGroupUpdate(m.Data as GroupUpdate);
    else if (m.MessageType === 'SyncPlayCommand') this.onCommand(m.Data as Command);
  }

  private onGroupUpdate(u: GroupUpdate) {
    switch (u.Type) {
      case 'GroupJoined': {
        const g = u.Data as GroupInfo;
        this.enabledAt = Date.parse(g.LastUpdatedAt);
        this.set({ phase: 'waiting', groupId: g.GroupId, groupName: g.GroupName, participants: g.Participants ?? [] });
        this.joined?.(g);
        break;
      }
      case 'GroupUpdate': {
        const g = u.Data as GroupInfo;
        this.set({ participants: g.Participants ?? this.state.participants, groupName: g.GroupName ?? this.state.groupName });
        break;
      }
      case 'UserJoined':
        this.set({ participants: [...this.state.participants, String(u.Data)], notice: { kind: 'joined', name: String(u.Data) } });
        break;
      case 'UserLeft':
        this.set({ participants: this.state.participants.filter((p) => p !== u.Data), notice: { kind: 'left', name: String(u.Data) } });
        break;
      case 'PlayQueue':
        this.onQueue(u.Data as PlayQueue);
        break;
      case 'StateUpdate': {
        const s = (u.Data as { State: string }).State;
        this.groupPlaying = s === 'Playing';
        this.set({ phase: s === 'Playing' ? 'playing' : s === 'Paused' ? 'paused' : 'waiting' });
        break;
      }
      case 'GroupLeft':
      case 'NotInGroup':
        this.set({ phase: 'left' });
        this.teardown();
        break;
      case 'GroupDoesNotExist':
      case 'JoinGroupDenied':
      case 'CreateGroupDenied':
      case 'LibraryAccessDenied':
      case 'SyncPlayIsDisabled':
        if (this.joined) this.joined(null, u.Type);
        else this.fail(u.Type);
        break;
    }
  }

  /** A new queue (or another item of it): the group's title at its place, paused, then « Ready ». */
  private onQueue(q: PlayQueue) {
    const at = Date.parse(q.LastUpdate);
    if (at <= this.lastQueueUpdate) return;
    this.lastQueueUpdate = at;
    const entry = q.Playlist[q.PlayingItemIndex];
    if (!entry) return;
    this.playlistItemId = entry.PlaylistItemId;
    const start = toSeconds(q.StartPositionTicks);
    const player = this.deps.player;
    this.clearScheduled();
    if (player.itemId() !== entry.ItemId) player.load(entry.ItemId, start);
    else {
      player.pause();
      player.seek(start);
    }
    this.readyPending = true;
    this.onPlayer();
  }

  /** A command at its time (PlaybackCore.applyCommand), for this queue's item and not older than joining. */
  private onCommand(c: Command) {
    if (Date.parse(c.EmittedAt) < this.enabledAt) return;
    if (c.Command !== 'Stop' && c.PlaylistItemId !== this.playlistItemId) return;
    const player = this.deps.player;
    const target = toSeconds(c.PositionTicks);
    const at = this.local(Date.parse(c.When));
    const wait = at - this.now();
    this.clearScheduled();
    switch (c.Command) {
      case 'Unpause':
        if (wait > 0) {
          if (Math.abs(player.position() - target) > SKIP_THRESHOLD_S) player.seek(target);
          this.scheduled = this.setTimer(() => player.play(), wait);
        } else {
          // The group plays already: where it is now.
          player.seek(target + (this.now() - at) / 1000);
          player.play();
        }
        break;
      case 'Pause':
        this.later(wait, () => {
          player.pause();
          player.seek(target);
        });
        break;
      case 'Seek':
        // At the new place, paused; « Ready » once it stands there (the group plays on only when all are).
        this.later(wait, () => {
          player.pause();
          player.seek(target);
          this.readyPending = true;
          this.onPlayer();
        });
        break;
      case 'Stop':
        this.later(wait, () => player.pause());
        break;
    }
  }

  private later(wait: number, fn: () => void) {
    if (wait > 0) this.scheduled = this.setTimer(fn, wait);
    else fn();
  }

  private clearScheduled() {
    if (this.scheduled !== null) this.clearTimer(this.scheduled);
    this.scheduled = null;
  }

  // ------------------------------------------------------------ the video's own changes

  /** Where the video stands, for the group; `playing`: whether it plays (the engine may not have said it yet). */
  private report(kind: 'Ready' | 'Buffering', playing: boolean) {
    if (!this.playlistItemId || !this.state.groupId) return;
    void this.deps.request('POST', `/SyncPlay/${kind}`, {
      When: new Date(this.remote()).toISOString(), PositionTicks: toTicks(this.deps.player.position()), IsPlaying: playing, PlaylistItemId: this.playlistItemId,
    }).catch(() => undefined);
  }

  private onPlayer() {
    const player = this.deps.player;
    const waiting = player.waiting();
    if (this.readyPending && !waiting && player.itemId() !== null) {
      this.readyPending = false;
      this.wasWaiting = false;
      // Standing still where the group is: the server starts everyone together.
      if (!player.paused()) player.pause();
      this.report('Ready', false);
      return;
    }
    if (this.readyPending) return;
    // While the group plays: the video stalls (Buffering), then goes on (Ready).
    if (waiting && !this.wasWaiting && this.groupPlaying) this.report('Buffering', true);
    if (!waiting && this.wasWaiting && this.groupPlaying) this.report('Ready', true);
    this.wasWaiting = waiting;
  }

  // ------------------------------------------------------------ the member's gestures: asked of the group

  requestPlay() {
    void this.deps.request('POST', '/SyncPlay/Unpause').catch(() => undefined);
  }

  requestPause() {
    void this.deps.request('POST', '/SyncPlay/Pause').catch(() => undefined);
  }

  requestSeek(seconds: number) {
    void this.deps.request('POST', '/SyncPlay/Seek', { PositionTicks: toTicks(Math.max(0, seconds)) }).catch(() => undefined);
  }

  /** Leaves the group (the others go on). */
  async leave(): Promise<void> {
    if (this.state.phase === 'left') return;
    const inGroup = this.state.groupId !== null && this.state.phase !== 'error';
    this.set({ phase: 'left' });
    this.teardown();
    if (inGroup) await this.deps.request('POST', '/SyncPlay/Leave').catch(() => undefined);
  }

  private teardown() {
    this.clearScheduled();
    if (this.resync !== null) this.clearTimer(this.resync);
    this.resync = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.socket?.close();
    this.socket = null;
  }
}
