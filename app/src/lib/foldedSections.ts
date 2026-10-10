// The sections a member folded on a page (« Mes médias », asked 26/10/2026: each section folds, open by default, and
// the choice is kept for each member): kept on their account, in Jellyfin's display preferences under an id of their
// own (jellyfin/displayPreferences.ts: a save replaces every preference of its id, so never the home's), a copy on this
// device showing them at once.

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { jellyfin } from './jellyfin';
import { displayPreferencesApi, displayPreferencesBody } from './jellyfin/displayPreferences';
import { DISPLAY_PREFS_CLIENT } from './homeLayout';
import { useSession } from './session';
import { persistentStore } from './storage';
import { parseFolded, toggleFolded } from './folded';

const PREFS_ID = 'lokview-folds';
const KEY = 'folded';
const localKey = (userId: string) => `lokview.folded.${userId}`;

let state: { userId: string | null; folded: string[] } = { userId: null, folded: [] };
const listeners = new Set<() => void>();
let loadedFor: string | null = null;

function publish(userId: string, folded: string[]) {
  state = { userId, folded };
  listeners.forEach((l) => l());
}

function activate(userId: string) {
  if (loadedFor === userId) return;
  loadedFor = userId;
  publish(userId, parseFolded(persistentStore.get(localKey(userId))));
  displayPreferencesApi.get(jellyfin, PREFS_ID, userId, DISPLAY_PREFS_CLIENT).then(
    (dto) => {
      const raw = dto?.CustomPrefs?.[KEY];
      if (raw == null || state.userId !== userId) return;
      persistentStore.set(localKey(userId), raw);
      publish(userId, parseFolded(raw));
    },
    // Not now: this device's copy stands, asked again next session.
    () => { loadedFor = null; },
  );
}

function save(userId: string, folded: string[]) {
  const raw = JSON.stringify(folded);
  persistentStore.set(localKey(userId), raw);
  publish(userId, folded);
  void displayPreferencesApi.update(jellyfin, PREFS_ID, userId, DISPLAY_PREFS_CLIENT, displayPreferencesBody(DISPLAY_PREFS_CLIENT, { [KEY]: raw })).catch(() => undefined);
}

/** Whether a page's section is folded, and the way to fold or open it. */
export function useFolded(id: string): [boolean, (fold: boolean) => void] {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const s = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => state);
  useEffect(() => {
    if (userId) activate(userId);
  }, [userId]);
  const folded = userId !== null && s.userId === userId && s.folded.includes(id);
  const set = useCallback((fold: boolean) => {
    if (userId) save(userId, toggleFolded(state.userId === userId ? state.folded : [], id, fold));
  }, [userId, id]);
  return [folded, set];
}
