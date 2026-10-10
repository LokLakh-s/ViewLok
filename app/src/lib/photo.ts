// The member's profile photo (asked 21/10/2026): the Jellyfin account's picture (decided 14/11/2026 for the public
// version; GET /Users/{id} for its tag, POST / DELETE /UserImage), unless a brick keeps one for other apps too
// (bricks/types.ts, PhotoSource; the administrator's server: a brick's). Without one, the brick's picture for the
// member's name, else the name's initial (decided 09/12/2026). One store for the app: the avatar of the sidebar and of the
// phone's header, the account's menu and Réglages show the same picture, and a change shows at once everywhere.

import { useEffect, useSyncExternalStore } from 'react';
import type { ImageSourcePropType } from 'react-native';
import { brickPhoto } from '@/bricks/installed';
import type { PhotoSource } from '@/bricks/types';
import { sessionStore } from './auth/store';
import { jellyfinUrl } from './config';
import { jellyfin } from './jellyfin';
import { userSettingsApi } from './jellyfin/userSettings';
import { initialOf } from './initial';

const enc = encodeURIComponent;

/** The Jellyfin account's picture: its tag is its version, its address needs no header. */
function jellyfinPhoto(): PhotoSource {
  const userId = () => sessionStore.get()?.user.id ?? '';
  return {
    mine: async (signal) => ({ version: await userSettingsApi.imageTag(jellyfin, userId(), signal) }),
    image: async (version) => ({ uri: `${jellyfinUrl()}/UserImage?userId=${enc(userId())}&tag=${enc(version)}&fillWidth=256&fillHeight=256&quality=90` }),
    set: (base64, type) => userSettingsApi.uploadImage(jellyfin, userId(), base64, type),
    remove: () => userSettingsApi.deleteImage(jellyfin, userId()),
    types: ['image/jpeg', 'image/png', 'image/webp'],
    words: { changeHint: 'prefs.photo.changeHint', uploaded: 'prefs.photo.uploaded', removed: 'prefs.photo.removed', notAPicture: 'prefs.photo.notAPicture' },
  };
}

let jellyfinSource: PhotoSource | null = null;

/** Where the photo is kept: a brick's, else the Jellyfin account's. */
export const photoSource = (): PhotoSource => brickPhoto() ?? (jellyfinSource ??= jellyfinPhoto());

interface Snapshot {
  token: string | null;
  /** The photo's version (null: none). */
  version: string | null;
  /** The picture to draw: the photo when it has come, else nothing yet. */
  source: ImageSourcePropType | null;
}

let snapshot: Snapshot = { token: null, version: null, source: null };
let loading: string | null = null;
const listeners = new Set<() => void>();

function publish(next: Snapshot): void {
  snapshot = next;
  listeners.forEach((l) => l());
}

/** Asks where the member's photo stands (again). */
export async function refreshPhoto(): Promise<void> {
  const token = sessionStore.token();
  if (!token) return;
  loading = token;
  const source = photoSource();
  try {
    const mine = await source.mine();
    const picture = mine.version ? await source.image(mine.version) : null;
    if (sessionStore.token() === token) publish({ token, version: mine.version, source: picture });
  } catch {
    // Out of reach: what showed stays (the initial, at first).
    if (sessionStore.token() === token) publish({ ...snapshot, token });
  } finally {
    if (loading === token) loading = null;
  }
}


/** The member's photo for a screen: its picture (null: the initial shows), and the initial. */
export function useMyPhoto(name: string): { source: ImageSourcePropType | null; initial: string; hasPhoto: boolean; version: string | null } {
  const token = sessionStore.token();
  const current = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => snapshot, () => snapshot);
  useEffect(() => {
    if (token && current.token !== token && loading !== token) void refreshPhoto();
  }, [token, current.token]);
  const fresh = current.token === token;
  return {
    source: (fresh && current.source) || photoSource().fallback?.(name) || null,
    initial: initialOf(name),
    hasPhoto: fresh && !!current.source,
    version: fresh ? current.version : null,
  };
}
