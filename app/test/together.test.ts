// « Regarder ensemble » (lib/playback/together.ts): Jellyfin's SyncPlay as checked on a throwaway Jellyfin 12.1
// (spikes/regarder-ensemble): the clock, making and joining a group, the queue put where the group is then « Ready »,
// commands at their time, Buffering and Ready while playing, the member's gestures asked of the group, leaving.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TICKS_PER_SECOND, TogetherSession, type TogetherPlayer, type TogetherState } from '@/lib/playback/together';

/** A device whose clock is 5 s behind the server's, timers it runs by hand. */
function harness(o: { itemId?: string; position?: number } = {}) {
  let clock = 1_000_000;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const SERVER_AHEAD = 5_000;
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const listeners = new Set<() => void>();
  const state = { itemId: o.itemId ?? 'dune', position: o.position ?? 12, paused: false, waiting: false };
  const actions: string[] = [];
  const player: TogetherPlayer = {
    itemId: () => state.itemId,
    position: () => state.position,
    paused: () => state.paused,
    waiting: () => state.waiting,
    play: () => { actions.push('play'); state.paused = false; listeners.forEach((l) => l()); },
    pause: () => { actions.push('pause'); state.paused = true; listeners.forEach((l) => l()); },
    seek: (s) => { actions.push(`seek ${s}`); state.position = s; },
    load: (id, s) => { actions.push(`load ${id} ${s}`); state.itemId = id; state.position = s; state.paused = true; state.waiting = true; },
    subscribe: (l) => { listeners.add(l); return () => listeners.delete(l); },
  };
  let onMessage: (m: { MessageType: string; Data?: unknown }) => void = () => {};
  let closed = false;
  const states: TogetherState[] = [];
  const session = new TogetherSession({
    request: async <T,>(method: 'GET' | 'POST', path: string, body?: unknown) => {
      calls.push({ method, path, body });
      if (path === '/GetUtcTime') {
        const at = new Date(clock + SERVER_AHEAD + 10).toISOString();
        clock += 20;
        return { RequestReceptionTime: at, ResponseTransmissionTime: at } as T;
      }
      return undefined as T;
    },
    openSocket: (m) => { onMessage = m; return { close: () => { closed = true; } }; },
    player,
    onChange: (s) => states.push(s),
    now: () => clock,
    setTimer: (fn, ms) => { const id = nextId++; timers.push({ at: clock + ms, fn, id }); return id; },
    clearTimer: (id) => { const i = timers.findIndex((t) => t.id === id); if (i !== -1) timers.splice(i, 1); },
  });
  const serverIso = (deviceMs: number) => new Date(deviceMs + SERVER_AHEAD).toISOString();
  return {
    session, calls, actions, states, state,
    send: (MessageType: string, Data: unknown) => onMessage({ MessageType, Data }),
    group: (Type: string, Data?: unknown) => onMessage({ MessageType: 'SyncPlayGroupUpdate', Data: { GroupId: 'g1', Type, Data } }),
    joined: (participants = ['alice']) => onMessage({ MessageType: 'SyncPlayGroupUpdate', Data: { GroupId: 'g1', Type: 'GroupJoined',
      Data: { GroupId: 'g1', GroupName: 'Dune', State: 'Idle', Participants: participants, LastUpdatedAt: serverIso(clock) } } }),
    advance: (ms: number) => {
      clock += ms;
      for (const t of [...timers].sort((a, b) => a.at - b.at)) {
        if (t.at <= clock && timers.includes(t)) { timers.splice(timers.indexOf(t), 1); t.fn(); }
      }
    },
    notify: () => listeners.forEach((l) => l()),
    clock: () => clock,
    serverIso,
    closed: () => closed,
    posted: (path: string) => calls.filter((c) => c.method === 'POST' && c.path === path),
  };
}

const flush = () => new Promise((r) => setImmediate(r));

test('making a group: the clock first, then New; once joined, the member\'s video as the queue, from where it stands', async () => {
  const h = harness({ position: 12 });
  const made = h.session.create('Dune avec Alice', 'dune');
  await flush();
  assert.equal(h.calls.filter((c) => c.path === '/GetUtcTime').length, 5, 'five clock measures');
  assert.deepEqual(h.posted('/SyncPlay/New').map((c) => c.body), [{ GroupName: 'Dune avec Alice' }]);
  h.joined();
  assert.equal(await made, true);
  assert.deepEqual(h.posted('/SyncPlay/SetNewQueue').map((c) => c.body), [{ PlayingQueue: ['dune'], PlayingItemPosition: 0, StartPositionTicks: 12 * TICKS_PER_SECOND }]);
  assert.equal(h.session.snapshot().phase, 'waiting');
  assert.deepEqual(h.session.snapshot().participants, ['alice']);
});

test('the queue: the same video paused where the group starts, then « Ready » (not playing); an Unpause plays at its time, the clock\'s offset applied', async () => {
  const h = harness({ position: 40 });
  const made = h.session.create('Dune', 'dune');
  await flush();
  h.joined();
  await made;
  h.group('PlayQueue', { Reason: 'NewPlaylist', LastUpdate: h.serverIso(h.clock()), Playlist: [{ ItemId: 'dune', PlaylistItemId: 'p1' }], PlayingItemIndex: 0,
    StartPositionTicks: 40 * TICKS_PER_SECOND, IsPlaying: false });
  assert.deepEqual(h.actions, ['pause', 'seek 40']);
  const ready = h.posted('/SyncPlay/Ready');
  assert.equal(ready.length, 1);
  assert.deepEqual({ ...(ready[0]!.body as object), When: 'x' }, { When: 'x', PositionTicks: 40 * TICKS_PER_SECOND, IsPlaying: false, PlaylistItemId: 'p1' });
  // Unpause one second from now in the server's time: played then, not before.
  const emitted = h.serverIso(h.clock());
  h.send('SyncPlayCommand', { GroupId: 'g1', PlaylistItemId: 'p1', When: h.serverIso(h.clock() + 1000), PositionTicks: 40 * TICKS_PER_SECOND, Command: 'Unpause', EmittedAt: emitted });
  assert.ok(!h.actions.includes('play'));
  h.advance(999);
  assert.ok(!h.actions.includes('play'));
  h.advance(1);
  assert.deepEqual(h.actions.slice(-1), ['play']);
});

test('joining a friend\'s group on another video: that one loaded; « Ready » once it can play; old commands and other items ignored', async () => {
  const h = harness({ itemId: 'other', position: 0 });
  const entered = h.session.enter('g1');
  await flush();
  assert.deepEqual(h.posted('/SyncPlay/Join').map((c) => c.body), [{ GroupId: 'g1' }]);
  h.joined(['alice', 'bob']);
  assert.equal(await entered, true);
  // A command of the group's state, emitted before joining: ignored.
  h.send('SyncPlayCommand', { GroupId: 'g1', PlaylistItemId: 'p1', When: h.serverIso(h.clock() - 60_000), PositionTicks: 0, Command: 'Pause', EmittedAt: h.serverIso(h.clock() - 60_000) });
  assert.deepEqual(h.actions, []);
  h.group('PlayQueue', { Reason: 'NewPlaylist', LastUpdate: h.serverIso(h.clock()), Playlist: [{ ItemId: 'dune', PlaylistItemId: 'p1' }], PlayingItemIndex: 0,
    StartPositionTicks: 600 * TICKS_PER_SECOND, IsPlaying: true });
  assert.deepEqual(h.actions, ['load dune 600']);
  assert.equal(h.posted('/SyncPlay/Ready').length, 0, 'still loading');
  h.state.waiting = false;
  h.notify();
  assert.equal(h.posted('/SyncPlay/Ready').length, 1);
  // Another queue item's command: ignored.
  h.send('SyncPlayCommand', { GroupId: 'g1', PlaylistItemId: 'p9', When: h.serverIso(h.clock()), PositionTicks: 0, Command: 'Pause', EmittedAt: h.serverIso(h.clock()) });
  assert.deepEqual(h.actions, ['load dune 600']);
});

test('commands: Pause stops at the place said; Seek goes there paused then « Ready »; an Unpause already past plays where the group is now', async () => {
  const h = harness();
  const made = h.session.create('Dune', 'dune');
  await flush();
  h.joined();
  await made;
  h.group('PlayQueue', { Reason: 'NewPlaylist', LastUpdate: h.serverIso(h.clock()), Playlist: [{ ItemId: 'dune', PlaylistItemId: 'p1' }], PlayingItemIndex: 0,
    StartPositionTicks: 0, IsPlaying: false });
  h.actions.length = 0;
  const now = () => h.serverIso(h.clock());
  h.send('SyncPlayCommand', { GroupId: 'g1', PlaylistItemId: 'p1', When: now(), PositionTicks: 95 * TICKS_PER_SECOND, Command: 'Pause', EmittedAt: now() });
  assert.deepEqual(h.actions, ['pause', 'seek 95']);
  h.actions.length = 0;
  const readyBefore = h.posted('/SyncPlay/Ready').length;
  h.send('SyncPlayCommand', { GroupId: 'g1', PlaylistItemId: 'p1', When: now(), PositionTicks: 300 * TICKS_PER_SECOND, Command: 'Seek', EmittedAt: now() });
  assert.deepEqual(h.actions, ['pause', 'seek 300']);
  assert.equal(h.posted('/SyncPlay/Ready').length, readyBefore + 1, 'ready at the new place');
  h.actions.length = 0;
  // An Unpause two seconds old: the group is two seconds further.
  h.send('SyncPlayCommand', { GroupId: 'g1', PlaylistItemId: 'p1', When: h.serverIso(h.clock() - 2000), PositionTicks: 300 * TICKS_PER_SECOND, Command: 'Unpause', EmittedAt: now() });
  assert.deepEqual(h.actions, ['seek 302', 'play']);
});

test('while the group plays: the video stalls, Buffering; it goes on, Ready (playing); the member\'s gestures are asked of the group', async () => {
  const h = harness();
  const made = h.session.create('Dune', 'dune');
  await flush();
  h.joined();
  await made;
  h.group('PlayQueue', { Reason: 'NewPlaylist', LastUpdate: h.serverIso(h.clock()), Playlist: [{ ItemId: 'dune', PlaylistItemId: 'p1' }], PlayingItemIndex: 0,
    StartPositionTicks: 0, IsPlaying: false });
  h.group('StateUpdate', { State: 'Playing', Reason: 'Unpause' });
  assert.equal(h.session.snapshot().phase, 'playing');
  h.state.waiting = true;
  h.notify();
  assert.equal(h.posted('/SyncPlay/Buffering').length, 1);
  h.state.waiting = false;
  h.notify();
  const last = h.posted('/SyncPlay/Ready').at(-1)!.body as { IsPlaying: boolean };
  assert.equal(last.IsPlaying, true);
  h.session.requestPause();
  h.session.requestSeek(30);
  h.session.requestPlay();
  await flush();
  assert.equal(h.posted('/SyncPlay/Pause').length, 1);
  assert.deepEqual(h.posted('/SyncPlay/Seek').map((c) => c.body), [{ PositionTicks: 30 * TICKS_PER_SECOND }]);
  assert.equal(h.posted('/SyncPlay/Unpause').length, 1);
});

test('who comes and goes; leaving: Leave asked, the socket closed; a group gone: an error, nothing else', async () => {
  const h = harness();
  const made = h.session.create('Dune', 'dune');
  await flush();
  h.joined();
  await made;
  h.group('UserJoined', 'bob');
  assert.deepEqual(h.session.snapshot().participants, ['alice', 'bob']);
  assert.deepEqual(h.session.snapshot().notice, { kind: 'joined', name: 'bob' });
  h.group('UserLeft', 'bob');
  assert.deepEqual(h.session.snapshot().participants, ['alice']);
  await h.session.leave();
  assert.equal(h.posted('/SyncPlay/Leave').length, 1);
  assert.equal(h.closed(), true);
  assert.equal(h.session.snapshot().phase, 'left');

  const other = harness();
  const entered = other.session.enter('gone');
  await flush();
  other.group('GroupDoesNotExist');
  assert.equal(await entered, false);
  assert.deepEqual(other.session.snapshot().notice, { kind: 'error', reason: 'GroupDoesNotExist' });
  assert.equal(other.closed(), true);
});
