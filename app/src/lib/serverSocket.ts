// The app's link with the server while a member is signed in (01/11/2026): the one socket (lib/jellyfin/socket.ts),
// opened with the session and closed with it, awake again as soon as the app is back on the screen; and what the app
// says it can do (POST /Sessions/Capabilities/Full): show a message (DisplayMessage), nothing else. Jellyfin keeps that
// for the device and gives it to its next sessions; it does not make the app a player others can drive
// (SupportsMediaControl stays off).

import { useEffect } from 'react';
import { AppState } from 'react-native';
import { sessionStore } from './auth/store';
import { jellyfinUrl } from './config';
import { deviceInfo } from './device';
import { jellyfin } from './jellyfin';
import { ServerSocket, type SocketLike } from './jellyfin/socket';
import { serverMessages } from './serverMessages';

/** What ViewLok tells Jellyfin it can do. */
export const CAPABILITIES = {
  PlayableMediaTypes: [] as string[],
  SupportedCommands: ['DisplayMessage'],
  SupportsMediaControl: false,
  SupportsPersistentIdentifier: true,
};

export const serverSocket = new ServerSocket({
  url: () => {
    const token = sessionStore.token();
    return token
      ? `${jellyfinUrl().replace(/^http/, 'ws')}/socket?ApiKey=${encodeURIComponent(token)}&deviceId=${encodeURIComponent(deviceInfo().deviceId)}`
      : null;
  },
  open: (url) => new WebSocket(url) as unknown as SocketLike,
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  setRepeat: (fn, ms) => setInterval(fn, ms),
  clearRepeat: (h) => clearInterval(h as ReturnType<typeof setInterval>),
});

serverSocket.listen((m) => serverMessages.receive(m));

/** The link, for the open session (`token`: another session, another link); none signed out. */
export function useServerLink(token: string | null): void {
  useEffect(() => {
    if (!token) return;
    serverSocket.start();
    void jellyfin.request('POST', '/Sessions/Capabilities/Full', { body: CAPABILITIES }).catch(() => undefined);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') serverSocket.wake(); });
    return () => {
      sub.remove();
      serverSocket.stop();
      serverMessages.clear();
    };
  }, [token]);
}
