// The server's messages (01/11/2026): what the server's dashboard announces before restarting or updating the server (« Le serveur
// redémarre dans 2 min… »), and what an administrator sends one session (Administration › Serveur, a session's card).
// Jellyfin sends them as the DisplayMessage command on the app's socket (lib/serverSocket.ts), to the sessions that
// declared it (their capabilities); one shows at a time, a newer one in its place, for the time it gives (TimeoutMs),
// or until closed when it gives none. Drawn by ui/ServerMessageCard.tsx, at the top of every screen.

import { useSyncExternalStore } from 'react';
import type { SocketMessage } from './jellyfin/socket';

export interface ServerMessage {
  /** A newer message with the same words still shows again. */
  id: number;
  header: string;
  text: string;
  /** How long it stays; null: until closed. */
  timeoutMs: number | null;
}

/** An hour at most on screen, whatever the sender asks. */
const MAX_TIMEOUT_MS = 3_600_000;

/** The message a socket message carries (GeneralCommand DisplayMessage: Header, Text, TimeoutMs as text), or null. */
export function readDisplayMessage(m: SocketMessage): Omit<ServerMessage, 'id'> | null {
  if (m.MessageType !== 'GeneralCommand') return null;
  const data = m.Data as { Name?: unknown; Arguments?: Record<string, unknown> } | null | undefined;
  if (!data || data.Name !== 'DisplayMessage') return null;
  const words = (key: string) => (typeof data.Arguments?.[key] === 'string' ? (data.Arguments[key] as string).trim() : '');
  const header = words('Header');
  const text = words('Text');
  if (!header && !text) return null;
  const ms = Number(words('TimeoutMs'));
  return { header, text, timeoutMs: Number.isFinite(ms) && ms > 0 ? Math.min(ms, MAX_TIMEOUT_MS) : null };
}

export interface MessageTimers {
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

/** The message on screen, for React and for tests. */
export function createMessageStore(timers: MessageTimers = { setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) }) {
  let current: ServerMessage | null = null;
  let timer: unknown = null;
  let nextId = 1;
  const listeners = new Set<() => void>();
  const set = (next: ServerMessage | null) => {
    if (timer !== null) timers.clearTimer(timer);
    timer = null;
    current = next;
    if (next?.timeoutMs) timer = timers.setTimer(() => { if (current?.id === next.id) set(null); }, next.timeoutMs);
    listeners.forEach((l) => l());
  };
  return {
    get: () => current,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** A socket message: shown if it is a message. */
    receive(m: SocketMessage): void {
      const message = readDisplayMessage(m);
      if (message) set({ ...message, id: nextId++ });
    },
    /** Closed by the member (that one only: a newer one stays). */
    dismiss(id: number): void {
      if (current?.id === id) set(null);
    },
    clear(): void {
      if (current) set(null);
    },
  };
}

export const serverMessages = createMessageStore();

export function useServerMessage(): ServerMessage | null {
  return useSyncExternalStore(serverMessages.subscribe, serverMessages.get, serverMessages.get);
}
