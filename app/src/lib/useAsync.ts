// Loads data for a screen: the result, the error, and a way to try again. A new load
// (other arguments, a retry, the screen leaving) cancels the one in flight, so a slow
// answer never overwrites a newer one.

import { useCallback, useEffect, useState, type DependencyList } from 'react';
import { isAbort } from './jellyfin/client';

export interface AsyncState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload(): void;
}

export function useAsync<T>(load: (signal: AbortSignal) => Promise<T>, deps: DependencyList): AsyncState<T> {
  const [state, setState] = useState<{ data: T | undefined; error: unknown; loading: boolean }>({ data: undefined, error: null, loading: true });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, error: null, loading: true }));
    load(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setState({ data, error: null, loading: false }); },
      (error: unknown) => { if (!controller.signal.aborted && !isAbort(error)) setState((s) => ({ ...s, error, loading: false })); },
    );
    return () => controller.abort();
  }, [...deps, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload };
}
