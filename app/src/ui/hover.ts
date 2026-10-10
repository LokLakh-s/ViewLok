// Whether this device points with something that hovers (a mouse, a trackpad): jellyfin-web shows its card buttons
// on a computer only (cardBuilder.js: layoutManager.desktop). Follows the device as it changes (a tablet's mouse).

import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

const QUERY = '(hover: hover) and (pointer: fine)';
const list = Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;

const subscribe = (fn: () => void) => {
  list?.addEventListener('change', fn);
  return () => list?.removeEventListener('change', fn);
};

export function useCanHover(): boolean {
  return useSyncExternalStore(subscribe, () => list?.matches === true, () => false);
}
