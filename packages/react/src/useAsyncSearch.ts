import { useCallback, useEffect, useRef, useState } from 'react';

/** The search a control runs: resolve with results for `query`, and stop when `signal` aborts. */
export type AsyncSearch<T> = (query: string, options: { signal: AbortSignal }) => Promise<readonly T[]>;

export interface AsyncSearchOptions {
  /** How long typing must pause before a request is sent. Defaults to 300. */
  delayMs?: number;
}

export type AsyncSearchStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface AsyncSearchState<T> {
  /** What the user has typed; bind it to the input. */
  query: string;
  setQuery(query: string): void;
  /** The latest results. They are kept while a newer request is loading and when it fails. */
  results: readonly T[];
  /** `idle` before anything is typed; `loading` from a keystroke until its reply; `ready` or `error` after. */
  status: AsyncSearchStatus;
  /** What the last failed request rejected with, until the next keystroke or retry. Log it; don't show it to users, as it may carry server text. */
  error: unknown;
  /** Runs the current query again at once, for a "Try again" button. */
  retry(): void;
}

/**
 * Debounced, abortable search for remote-backed controls (a user picker, say).
 * One request is sent after typing pauses for `delayMs`. A newer request
 * aborts the previous one through its `AbortSignal`, replies that arrive out
 * of order are ignored, and the previous results stay when a request fails.
 * An empty query sends nothing and returns to `idle`.
 *
 * The latest `search` is always used for the next request, so it needs no
 * memoizing, and a new function restarts nothing by itself. A reply that is
 * not an array counts as an error.
 */
export function useAsyncSearch<T>(search: AsyncSearch<T>, { delayMs = 300 }: AsyncSearchOptions = {}): AsyncSearchState<T> {
  const [query, setQueryState] = useState('');
  const [results, setResults] = useState<readonly T[]>([]);
  const [status, setStatus] = useState<AsyncSearchStatus>('idle');
  const [error, setError] = useState<unknown>(undefined);
  const searchRef = useRef(search);
  searchRef.current = search;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const controller = useRef<AbortController | undefined>(undefined);
  const latest = useRef(0);
  const current = useRef('');

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    controller.current?.abort();
    controller.current = undefined;
    latest.current += 1;
  }, []);

  const run = useCallback(
    (text: string) => {
      cancel();
      const id = latest.current;
      const abort = new AbortController();
      controller.current = abort;
      setError(undefined);
      setStatus('loading');
      let pending: Promise<readonly T[]>;
      try {
        pending = Promise.resolve(searchRef.current(text, { signal: abort.signal }));
      } catch (failure) {
        pending = Promise.reject(failure);
      }
      pending.then(
        (found) => {
          if (id !== latest.current || abort.signal.aborted) return;
          if (!Array.isArray(found)) {
            // Like a rejection: the previous results stay.
            setError(new TypeError('search must resolve with an array'));
            setStatus('error');
            return;
          }
          setResults(found);
          setError(undefined);
          setStatus('ready');
        },
        (failure: unknown) => {
          if (id !== latest.current || abort.signal.aborted) return;
          setError(failure);
          setStatus('error');
        },
      );
    },
    [cancel],
  );

  const setQuery = useCallback(
    (text: string) => {
      current.current = text;
      setQueryState(text);
      cancel();
      if (text.trim() === '') {
        setStatus('idle');
        setResults([]);
        setError(undefined);
        return;
      }
      setError(undefined);
      setStatus('loading');
      timer.current = setTimeout(() => {
        timer.current = undefined;
        run(text);
      }, delayMs);
    },
    [cancel, delayMs, run],
  );

  const retry = useCallback(() => {
    if (current.current.trim() !== '') run(current.current);
  }, [run]);

  // Stop any pending or running request when the component unmounts.
  useEffect(() => cancel, [cancel]);

  return { query, setQuery, results, status, error, retry };
}
