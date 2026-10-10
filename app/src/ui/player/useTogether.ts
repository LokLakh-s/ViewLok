// « Regarder ensemble » in the player (lib/playback/together.ts): `together` from the address - "new" to make a group
// with this video, or a friend's group id from their invitation (the bell). Once the controller plays, the session
// listens to the app's socket (lib/serverSocket.ts: Jellyfin sends a device's orders to one socket only), makes or
// joins the group, and the controller's play, pause and seek go to the group (controller.setRemote); leaving the
// player leaves the group. Shared by the web and Android players.

import { useCallback, useEffect, useRef, useState } from 'react';
import { friendsApi } from '@/lib/friends';
import { jellyfin } from '@/lib/jellyfin';
import { jellycrowd } from '@/lib/jellycrowd';
import type { PlaybackController, PlayerSnapshot } from '@/lib/playback/controller';
import { serverSocket } from '@/lib/serverSocket';
import { TogetherSession, type TogetherPlayer, type TogetherSocket, type TogetherState } from '@/lib/playback/together';

/** The app's socket to Jellyfin (lib/serverSocket.ts): its messages, and its drop; closing stops listening, the socket
 * stays (the server's messages use it too). */
function openJellyfinSocket(onMessage: (m: { MessageType: string; Data?: unknown }) => void, onClose: () => void): TogetherSocket {
  return { close: serverSocket.listen(onMessage, onClose) };
}

/** The controller as the session drives it: its own actions, never asking the group. */
function playerOf(c: PlaybackController): TogetherPlayer {
  const snap = (): PlayerSnapshot => c.getSnapshot();
  return {
    itemId: () => snap().item?.Id ?? null,
    position: () => snap().position,
    paused: () => snap().paused,
    waiting: () => snap().phase !== 'playing' || !snap().ready || snap().waiting || snap().switching,
    play: () => c.localPlay(),
    pause: () => c.localPause(),
    seek: (s) => c.localSeek(s),
    load: (itemId, startSeconds) => void c.start({ itemId, startSeconds }),
    subscribe: (l) => c.subscribe(l),
  };
}

export interface Together {
  state: TogetherState;
  /** A friend invited: their bell opens this group. */
  invite(friendId: string, title: string): Promise<boolean>;
  leave(): void;
}

/**
 * `mode`: "new" (make a group), a group id (join it), or null (alone). Starts once the video plays (its place is the
 * group's start). Returns null while alone.
 */
export function useTogether(controller: PlaybackController | null, snap: PlayerSnapshot, mode: string | null, title: string): Together | null {
  const [state, setState] = useState<TogetherState | null>(null);
  const session = useRef<TogetherSession | null>(null);
  const started = useRef(false);
  const ready = snap.phase === 'playing' && snap.ready && snap.item !== null;

  useEffect(() => {
    if (!controller || !mode || started.current || !ready) return;
    started.current = true;
    const s = new TogetherSession({
      request: (method, path, body) => jellyfin.request(method, path, body === undefined ? undefined : { body }),
      openSocket: openJellyfinSocket,
      player: playerOf(controller),
      onChange: (next) => {
        setState(next);
        // The member's gestures go to the group while in it.
        const inGroup = next.groupId !== null && next.phase !== 'left' && next.phase !== 'error';
        controller.setRemote(inGroup ? { play: () => s.requestPlay(), pause: () => s.requestPause(), seek: (x) => s.requestSeek(x) } : null);
      },
    });
    session.current = s;
    const itemId = controller.getSnapshot().item?.Id ?? '';
    void (mode === 'new' ? s.create(title, itemId) : s.enter(mode));
  }, [controller, mode, ready, title]);

  // Leaving the player leaves the group (the others go on).
  useEffect(() => () => {
    void session.current?.leave();
    controller?.setRemote(null);
  }, [controller]);

  const invite = useCallback(async (friendId: string, what: string) => {
    const s = session.current?.snapshot();
    const itemId = controller?.getSnapshot().item?.Id;
    if (!s?.groupId || !itemId) return false;
    return friendsApi.invite(jellycrowd, friendId, { GroupId: s.groupId, ItemId: itemId, Title: what }).then(() => true, () => false);
  }, [controller]);

  const leave = useCallback(() => {
    void session.current?.leave();
    controller?.setRemote(null);
  }, [controller]);

  return state ? { state, invite, leave } : null;
}
