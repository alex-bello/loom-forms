import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAsyncSearch } from './useAsyncSearch';

interface Call {
  query: string;
  signal: AbortSignal;
  resolve(results: string[]): void;
  reject(error: unknown): void;
}

function setup(delayMs?: number) {
  const calls: Call[] = [];
  const search = (query: string, { signal }: { signal: AbortSignal }) =>
    new Promise<string[]>((resolve, reject) => {
      calls.push({ query, signal, resolve, reject });
    });
  const hook = renderHook(() => useAsyncSearch(search, delayMs === undefined ? undefined : { delayMs }));
  return { calls, hook };
}

const type = (hook: ReturnType<typeof setup>['hook'], text: string) => act(() => hook.result.current.setQuery(text));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useAsyncSearch', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts idle with no results', () => {
    const { hook, calls } = setup();
    expect(hook.result.current).toMatchObject({ query: '', results: [], status: 'idle', error: undefined });
    expect(calls).toHaveLength(0);
  });

  it('sends one request after typing stops', async () => {
    const { hook, calls } = setup();
    type(hook, 'a');
    await wait(100);
    type(hook, 'al');
    await wait(100);
    type(hook, 'ali');
    expect(hook.result.current.status).toBe('loading');
    await wait(299);
    expect(calls).toHaveLength(0);
    await wait(1);
    expect(calls.map((call) => call.query)).toEqual(['ali']);
    await act(async () => calls[0]!.resolve(['Alice']));
    expect(hook.result.current).toMatchObject({ query: 'ali', results: ['Alice'], status: 'ready' });
  });

  it('honours delayMs', async () => {
    const { hook, calls } = setup(50);
    type(hook, 'a');
    await wait(49);
    expect(calls).toHaveLength(0);
    await wait(1);
    expect(calls).toHaveLength(1);
  });

  it('aborts the previous request when a new one starts', async () => {
    const { hook, calls } = setup();
    type(hook, 'a');
    await wait(300);
    expect(calls[0]!.signal.aborted).toBe(false);
    type(hook, 'ab');
    expect(calls[0]!.signal.aborted).toBe(true);
    await wait(300);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.signal.aborted).toBe(false);
  });

  it('ignores a reply that arrives after a newer one', async () => {
    const { hook, calls } = setup();
    type(hook, 'a');
    await wait(300);
    type(hook, 'ab');
    await wait(300);
    await act(async () => calls[1]!.resolve(['second']));
    await act(async () => calls[0]!.resolve(['first']));
    expect(hook.result.current).toMatchObject({ results: ['second'], status: 'ready' });
  });

  it('ignores a failure from a request that was replaced', async () => {
    const { hook, calls } = setup();
    type(hook, 'a');
    await wait(300);
    type(hook, 'ab');
    await wait(300);
    await act(async () => calls[0]!.reject(new DOMException('aborted', 'AbortError')));
    expect(hook.result.current.status).toBe('loading');
  });

  it('keeps the previous results on error, then retry runs the same query', async () => {
    const { hook, calls } = setup();
    type(hook, 'a');
    await wait(300);
    await act(async () => calls[0]!.resolve(['Alice']));
    type(hook, 'ab');
    await wait(300);
    const failure = new Error('offline');
    await act(async () => calls[1]!.reject(failure));
    expect(hook.result.current).toMatchObject({ results: ['Alice'], status: 'error', error: failure });
    act(() => hook.result.current.retry());
    expect(hook.result.current.status).toBe('loading');
    expect(calls.map((call) => call.query)).toEqual(['a', 'ab', 'ab']);
    await act(async () => calls[2]!.resolve(['Abe']));
    expect(hook.result.current).toMatchObject({ results: ['Abe'], status: 'ready', error: undefined });
  });

  it('treats a reply that is not an array as an error and clears the error when the next request starts', async () => {
    const { hook, calls } = setup();
    type(hook, 'a');
    await wait(300);
    await act(async () => calls[0]!.resolve(['Alice']));
    type(hook, 'ab');
    await wait(300);
    await act(async () => calls[1]!.resolve({ people: [] } as never));
    expect(hook.result.current).toMatchObject({ results: ['Alice'], status: 'error' });
    expect(hook.result.current.error).toBeInstanceOf(TypeError);
    type(hook, 'abc');
    expect(hook.result.current).toMatchObject({ status: 'loading', error: undefined });
  });

  it('keeps the previous results while the next request loads', async () => {
    const { hook, calls } = setup();
    type(hook, 'a');
    await wait(300);
    await act(async () => calls[0]!.resolve(['Alice']));
    type(hook, 'al');
    expect(hook.result.current).toMatchObject({ results: ['Alice'], status: 'loading' });
  });

  it('returns to idle, sending nothing, when the query is cleared', async () => {
    const { hook, calls } = setup();
    type(hook, 'a');
    await wait(300);
    await act(async () => calls[0]!.resolve(['Alice']));
    type(hook, '  ');
    expect(hook.result.current).toMatchObject({ results: [], status: 'idle' });
    await wait(1000);
    expect(calls).toHaveLength(1);
  });

  it('does nothing on retry with no query', () => {
    const { hook, calls } = setup();
    act(() => hook.result.current.retry());
    expect(calls).toHaveLength(0);
    expect(hook.result.current.status).toBe('idle');
  });

  it('cancels a pending timer and aborts a running request on unmount', async () => {
    const { hook, calls } = setup();
    type(hook, 'a');
    await wait(300);
    hook.unmount();
    expect(calls[0]!.signal.aborted).toBe(true);

    const second = setup();
    type(second.hook, 'a');
    second.hook.unmount();
    await wait(1000);
    expect(second.calls).toHaveLength(0);
  });

  it('uses the latest search function', async () => {
    const first = vi.fn(async () => ['one']);
    const second = vi.fn(async () => ['two']);
    const hook = renderHook(({ search }) => useAsyncSearch(search), { initialProps: { search: first } });
    hook.rerender({ search: second });
    act(() => hook.result.current.setQuery('x'));
    await wait(300);
    expect(first).not.toHaveBeenCalled();
    expect(hook.result.current.results).toEqual(['two']);
  });
});
