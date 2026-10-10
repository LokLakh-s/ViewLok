// The padlock of a page's filters (lib/search/useKeptFilters.ts) and the word it says once pressed: kept, or no longer.
// The word is a toast, drawn by the screen itself (`toast`, outside its scrolling content: the Android app draws a
// toast over the bottom of what holds it).

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '@/i18n';
import { KeepButton } from '../jellycrowd/filters/FilterBar';
import { Toast, type ToastMessage } from '../Toast';

/** What a page gives its grid: whether its filters are kept, and the way to change it. */
export interface KeepHandle {
  locked: boolean;
  toggle(): void;
}

/** The page's padlock, saying what it did; `toast` goes at the screen's root. */
export function useKeepControl(kept: KeepHandle): { handle: KeepHandle; toast: ReactNode } {
  const [message, setMessage] = useState<ToastMessage | null>(null);
  const id = useRef(0);
  const dismiss = useCallback(() => setMessage(null), []);
  const { locked, toggle } = kept;
  const handle = useMemo<KeepHandle>(() => ({
    locked,
    toggle() {
      setMessage({ text: t(locked ? 'search.keep.released' : 'search.keep.kept'), tone: 'ok', id: ++id.current });
      toggle();
    },
  }), [locked, toggle]);
  return { handle, toast: <Toast message={message} onDismiss={dismiss} dismissLabel={t('search.keep.dismiss')} /> };
}

export function KeepControl({ keep, compact }: { keep: KeepHandle; compact: boolean }) {
  return <KeepButton on={keep.locked} compact={compact} onPress={keep.toggle} />;
}
