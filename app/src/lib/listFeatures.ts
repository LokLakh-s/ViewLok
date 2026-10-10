// Playlists and collections in the app (21/10/2026: the administrator's choice, off by default; Administration ›
// Réglages › Général): off, nothing of them shows - no entry, no "…" item, no page.

import { useJellyCrowdSettings } from './jellycrowd/useAccess';

/** `ready`: the settings are known (before, both read off). */
export function useListFeatures(): { ready: boolean; playlists: boolean; collections: boolean } {
  const settings = useJellyCrowdSettings();
  return { ready: settings !== null, playlists: settings?.playlistsEnabled === true, collections: settings?.collectionsEnabled === true };
}
