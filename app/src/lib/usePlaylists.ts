// The member's playlists for a screen (lib/playlists.ts): Jellyfin's, sorted into theirs (Jellyfin says whose) and
// their friends' (ViewLok's server says which); asked again wherever they show as soon as one changes in the app
// (playlistsChanged: made, added to, renamed, shared, deleted).

import { useSyncExternalStore } from 'react';
import { lokviewServer } from './jellycrowd';
import { jellyfin } from './jellyfin';
import { bareId, ownsPlaylist, playlistsApi, playlistSharesApi, shelve, type PlaylistShelf } from './playlists';
import { useSession } from './session';
import { useAsync, type AsyncState } from './useAsync';

let version = 0;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

/** A playlist changed: every screen showing them asks again. */
export function playlistsChanged(): void {
  version += 1;
  listeners.forEach((l) => l());
}

/** Bumped by playlistsChanged: a screen showing one playlist reloads with it. */
export const usePlaylistsVersion = () => useSyncExternalStore(subscribe, () => version, () => version);

export function usePlaylistShelf(): AsyncState<PlaylistShelf> {
  const v = usePlaylistsVersion();
  const { session } = useSession();
  const userId = session?.user.id ?? '';
  return useAsync(async (signal) => {
    const visible = (await playlistsApi.visible(jellyfin, signal)).Items;
    const owned = new Set<string>();
    await Promise.all(visible.map(async (p) => {
      const permission = await playlistsApi.permission(jellyfin, p.Id, userId, signal).catch(() => null);
      if (ownsPlaylist(permission, userId)) owned.add(bareId(p.Id));
    }));
    // A friend's: through ViewLok's server (never a child's).
    const shared = await playlistSharesApi.shared(lokviewServer, signal).catch(() => []);
    return shelve(visible, owned, shared);
  }, [v, userId]);
}
