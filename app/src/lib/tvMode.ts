// The TV mode of the page (01/12/2026, a member's ticket: ViewLok on a Steam Deck docked to the TV; ROADMAP « ViewLok
// sur un Steam Deck », palier 2): the interface of the Android app on a TV - its layout, its size, the ring around what
// is chosen, the sign-in with the phone - moved with a controller. In the desktop app only: when Steam's Game Mode
// launched it (a Steam Deck or a Steam Machine on the TV: desktop/steam.js, its bridge says so), or with « Mode télé »
// on in Réglages › Affichage. Decided once, when the page loads: changing the setting loads it again.

import { persistentStore, type KeyValueStore } from './storage';

/** « Mode télé »: Automatique (in Steam's Game Mode), Activé, Désactivé. */
export type TvModeChoice = 'auto' | 'on' | 'off';

const KEY = 'lokview.tvMode';

export function readTvModeChoice(store: KeyValueStore = persistentStore): TvModeChoice {
  const value = store.get(KEY);
  return value === 'on' || value === 'off' ? value : 'auto';
}

export function writeTvModeChoice(choice: TvModeChoice, store: KeyValueStore = persistentStore): void {
  if (choice === 'auto') store.remove(KEY); else store.set(KEY, choice);
}

/** What the desktop app tells the page (desktop/preload.js); null in a browser. */
export interface DesktopBridge {
  gameMode?: unknown;
  openKeyboard?: () => void;
  /** An app that asks for its server's address only (desktop/setup.js): asks again. */
  changeServer?: () => void;
}

export function desktopBridge(): DesktopBridge | null {
  const bridge = (globalThis as { lokviewDesktop?: DesktopBridge }).lokviewDesktop;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

/**
 * Whether a page shows the TV mode: in the desktop app only (its bridge, never in a browser nor in the native app); in
 * Steam's Game Mode unless the member chose.
 */
export function webTvMode(choice: TvModeChoice, bridge: DesktopBridge | null): boolean {
  if (!bridge) return false;
  return choice === 'on' || (choice === 'auto' && bridge.gameMode === true);
}

/** This page's, decided when it loaded. */
export const WEB_TV = webTvMode(readTvModeChoice(), desktopBridge());
