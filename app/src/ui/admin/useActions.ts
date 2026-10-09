// Runs a section's actions: marks the row busy while the server works, then says how it
// went (useNotice). Nothing changes on screen before the server agrees: the caller
// applies the server's answer in `done`.

import { useCallback, useState } from 'react';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import type { NoticeTone } from './Notice';

export function useActions(show: (text: string, tone?: NoticeTone) => void) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const run = useCallback(async <T,>(key: string, action: () => Promise<T>, done: (result: T) => string | null): Promise<boolean> => {
    setBusy((b) => new Set(b).add(key));
    try {
      const result = await action();
      const message = done(result);
      if (message) show(message);
      return true;
    } catch (e) {
      show(adminErrorMessage(e, true), 'error');
      return false;
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(key);
        return next;
      });
    }
  }, [show]);

  return { busy, run, isBusy: (key: string) => busy.has(key) };
}
