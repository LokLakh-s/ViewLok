// The app's one socket to Jellyfin (lib/jellyfin/socket.ts) and the server's messages it brings (lib/serverMessages.ts):
// kept alive as Jellyfin asks, back by itself after a drop (later each time, at once when needed), closed signed out; a
// DisplayMessage shown for its time, a newer one in its place, closed by the member.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RETRY_MS, ServerSocket, type SocketLike } from '@/lib/jellyfin/socket';
import { createMessageStore, readDisplayMessage } from '@/lib/serverMessages';

class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  sent: string[] = [];
  closed = false;
  constructor(readonly url: string) {}
  send(data: string) { this.sent.push(data); }
  close() { this.closed = true; this.readyState = 3; }
  // The server's side.
  accept() { this.readyState = 1; this.onopen?.(); }
  push(m: unknown) { this.onmessage?.({ data: JSON.stringify(m) }); }
  drop() { this.readyState = 3; this.onclose?.(); }
}

/** Timers run by hand; a token that may be taken away. */
function harness() {
  let clock = 0;
  let nextId = 1;
  const timers: { at: number; every: number | null; fn: () => void; id: number }[] = [];
  const sockets: FakeSocket[] = [];
  const auth = { token: 'tok' as string | null };
  const socket = new ServerSocket({
    url: () => (auth.token ? `wss://tv.test/socket?ApiKey=${auth.token}&deviceId=dev` : null),
    open: (url) => { const s = new FakeSocket(url); sockets.push(s); return s; },
    setTimer: (fn, ms) => { timers.push({ at: clock + ms, every: null, fn, id: nextId }); return nextId++; },
    clearTimer: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    setRepeat: (fn, ms) => { timers.push({ at: clock + ms, every: ms, fn, id: nextId }); return nextId++; },
    clearRepeat: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
  });
  const advance = (ms: number) => {
    const end = clock + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      clock = due.at;
      if (due.every) due.at += due.every;
      else timers.splice(timers.indexOf(due), 1);
      due.fn();
    }
    clock = end;
  };
  return { socket, sockets, auth, advance, last: () => sockets.at(-1)! };
}

test('opened with the session, kept alive as Jellyfin asks, every other message to the listeners', () => {
  const h = harness();
  const got: string[] = [];
  h.socket.listen((m) => got.push(m.MessageType));
  assert.equal(h.sockets.length, 0, 'nothing before start');
  h.socket.start();
  h.socket.start();
  assert.equal(h.sockets.length, 1);
  assert.equal(h.last().url, 'wss://tv.test/socket?ApiKey=tok&deviceId=dev');
  h.last().accept();
  assert.equal(h.socket.isOpen(), true);
  // ForceKeepAlive 60 s: a KeepAlive every 30 s.
  h.last().push({ MessageType: 'ForceKeepAlive', Data: 60 });
  h.advance(29_000);
  assert.deepEqual(h.last().sent, []);
  h.advance(1_000);
  assert.deepEqual(h.last().sent, ['{"MessageType":"KeepAlive"}']);
  h.advance(30_000);
  assert.equal(h.last().sent.length, 2);
  h.last().push({ MessageType: 'KeepAlive' });
  h.last().push({ MessageType: 'GeneralCommand', Data: { Name: 'DisplayMessage', Arguments: {} } });
  h.last().onmessage?.({ data: 'not json' });
  assert.deepEqual(got, ['GeneralCommand']);
});

test('dropped: the listeners hear it, then it comes back later each time, at once when a feature needs it', () => {
  const h = harness();
  let drops = 0;
  h.socket.listen(() => {}, () => { drops += 1; });
  h.socket.start();
  h.last().accept();
  h.last().drop();
  assert.equal(drops, 1);
  assert.equal(h.socket.isOpen(), false);
  // Failures in a row: 1 s, 2 s, 5 s…
  h.advance(RETRY_MS[0]! - 1);
  assert.equal(h.sockets.length, 1);
  h.advance(1);
  assert.equal(h.sockets.length, 2);
  h.last().drop();
  h.advance(RETRY_MS[1]!);
  assert.equal(h.sockets.length, 3);
  h.last().drop();
  h.advance(RETRY_MS[2]! - 1);
  assert.equal(h.sockets.length, 3);
  // « Regarder ensemble » starts meanwhile: now, not in a few seconds.
  const off = h.socket.listen(() => {});
  assert.equal(h.sockets.length, 4);
  off();
  // Open again: the next drop waits a second again.
  h.last().accept();
  h.last().drop();
  h.advance(RETRY_MS[0]!);
  assert.equal(h.sockets.length, 5);
  // Back on the screen: at once.
  h.last().drop();
  h.socket.wake();
  assert.equal(h.sockets.length, 6);
});

test('signed out: closed, nothing tried again, nothing opened without a token', () => {
  const h = harness();
  let drops = 0;
  h.socket.listen(() => {}, () => { drops += 1; });
  h.socket.start();
  h.last().accept();
  h.last().push({ MessageType: 'ForceKeepAlive', Data: 60 });
  h.socket.stop();
  assert.equal(h.sockets[0]!.closed, true);
  assert.equal(drops, 0, 'a close asked for is not a drop');
  h.advance(600_000);
  assert.equal(h.sockets.length, 1);
  assert.deepEqual(h.sockets[0]!.sent, [], 'no keep-alive after closing');
  h.socket.wake();
  assert.equal(h.sockets.length, 1);
  h.auth.token = null;
  h.socket.start();
  assert.equal(h.sockets.length, 1);
});

const display = (Arguments: Record<string, string>) => ({ MessageType: 'GeneralCommand', Data: { Name: 'DisplayMessage', Arguments } });

test('a DisplayMessage read as Jellyfin sends it: header, text, time on screen as text', () => {
  assert.deepEqual(readDisplayMessage(display({ Header: ' Redémarrage du serveur ', Text: 'Dans 2 min.', TimeoutMs: '120000' })),
    { header: 'Redémarrage du serveur', text: 'Dans 2 min.', timeoutMs: 120_000 });
  assert.deepEqual(readDisplayMessage(display({ Header: '', Text: 'Coucou' })), { header: '', text: 'Coucou', timeoutMs: null });
  assert.deepEqual(readDisplayMessage(display({ Header: 'x', Text: 'y', TimeoutMs: '99999999' }))?.timeoutMs, 3_600_000);
  assert.equal(readDisplayMessage(display({ Header: ' ', Text: '' })), null);
  assert.equal(readDisplayMessage({ MessageType: 'GeneralCommand', Data: { Name: 'SetVolume', Arguments: { Volume: '50' } } }), null);
  assert.equal(readDisplayMessage({ MessageType: 'UserDataChanged', Data: {} }), null);
});

test('one message at a time: shown for its time, a newer one in its place, closed by the member', () => {
  let clock = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const store = createMessageStore({
    setTimer: (fn, ms) => { timers.push({ at: clock + ms, fn, id: nextId }); return nextId++; },
    clearTimer: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
  });
  const advance = (ms: number) => {
    clock += ms;
    for (const t of timers.filter((x) => x.at <= clock)) { timers.splice(timers.indexOf(t), 1); t.fn(); }
  };
  let changes = 0;
  store.subscribe(() => { changes += 1; });
  store.receive({ MessageType: 'Play', Data: {} });
  assert.equal(store.get(), null);
  store.receive(display({ Header: 'Redémarrage du serveur', Text: 'Dans 2 min.', TimeoutMs: '120000' }));
  const first = store.get()!;
  assert.equal(first.header, 'Redémarrage du serveur');
  advance(60_000);
  // A newer one: in its place, for its own time; the first one's end does not close it.
  store.receive(display({ Header: 'Redémarrage du serveur', Text: 'Dans 10 s.', TimeoutMs: '10000' }));
  const second = store.get()!;
  assert.notEqual(second.id, first.id);
  store.dismiss(first.id);
  assert.equal(store.get(), second);
  advance(10_000);
  assert.equal(store.get(), null);
  // No time given: until closed.
  store.receive(display({ Header: '', Text: 'Bonne soirée !' }));
  advance(3_600_000);
  assert.equal(store.get()?.text, 'Bonne soirée !');
  store.dismiss(store.get()!.id);
  assert.equal(store.get(), null);
  assert.equal(changes, 5);
});
