import { useCallback, useEffect, useState } from 'react';

export type Load<T> =
  | { status: 'loading' }
  | { status: 'error'; error: unknown; retry(): void }
  | { status: 'done'; data: T };

/** Runs `load` when `key` changes, and again on `retry()`. Results of superseded runs are ignored. */
export function useLoad<T>(key: string, load: (signal: AbortSignal) => Promise<T>): Load<T> {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    load(controller.signal).then(
      (data) => !controller.signal.aborted && setState({ status: 'done', data }),
      (error: unknown) => !controller.signal.aborted && setState({ status: 'error', error, retry }),
    );
    return () => controller.abort();
    // `load` is a new function every render on purpose; `key` says when the data changes.
  }, [key, attempt, retry]);

  return state;
}
