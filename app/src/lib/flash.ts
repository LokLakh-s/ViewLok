// A word said once the page that asked for it is gone (« Mauvais média », 12/11/2026: the media's page leaves for its
// series or home, its own message with it): the app's frame shows it (ui/nav/AppFrame.tsx), as its own toast.

import { useSyncExternalStore } from 'react';

export interface Flash { text: string; tone: 'ok' | 'error'; id: number }

let current: Flash | null = null;
let next = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

/** Says `text` in the app's frame, whatever page comes next. */
export function flash(text: string, tone: Flash['tone'] = 'ok'): void {
  current = { text, tone, id: ++next };
  tell();
}

export function dismissFlash(): void {
  current = null;
  tell();
}

export function useFlash(): Flash | null {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, () => current, () => null);
}
