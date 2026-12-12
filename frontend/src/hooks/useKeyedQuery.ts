import { useEffect, useState } from 'react';
import { isAbortError, toPlatformApiError, type PlatformApiError } from '../api/errors';

type QueryState<T> =
  | { status: 'loading'; data: null; error: null }
  | { status: 'ready'; data: T; error: null }
  | { status: 'error'; data: null; error: PlatformApiError };

const loading = { status: 'loading', data: null, error: null } as const;

// The key includes the actor and filters. Keep load stable with useCallback.
export function useKeyedQuery<T>(key: string, load: (signal: AbortSignal) => Promise<T>): QueryState<T> {
  const [state, setState] = useState<{ key: string; result: QueryState<T> }>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState({ key, result: loading });

    async function run() {
      try {
        const data = await load(signal);
        if (!signal.aborted) setState({ key, result: { status: 'ready', data, error: null } });
      } catch (err) {
        if (!signal.aborted && !isAbortError(err)) {
          setState({ key, result: { status: 'error', data: null, error: toPlatformApiError(err) } });
        }
      }
    }

    void run();
    return () => controller.abort();
  }, [key, load]);

  return state?.key === key ? state.result : loading;
}
