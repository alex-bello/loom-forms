import type { FormDef } from '@loom-forms/core';
import { useCallback, useRef, useState } from 'react';

/** Undo steps kept; older ones are dropped. */
export const MAX_HISTORY = 100;

interface HistoryState {
  past: FormDef[];
  future: FormDef[];
  /** Consecutive commits with the same key merge into one undo step (typing in one property). */
  lastKey: string | undefined;
  /** The definition this builder last emitted; anything else arriving as a prop is an outside change. */
  emitted: FormDef | undefined;
}

export interface BuilderHistory {
  /** Emits `next` and records the current definition as an undo step (unless `mergeKey` continues the last one). */
  commit(next: FormDef, mergeKey?: string): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  /**
   * Changes whenever the definition changes other than by typing into the
   * property panel (undo, redo, outside changes), so uncontrolled panel forms
   * can be re-mounted with fresh values.
   */
  epoch: number;
}

/**
 * Undo and redo around a controlled `definition`. The builder never keeps its
 * own copy of the definition: the prop is always the present, and history
 * holds the definitions before and after it.
 */
export function useBuilderHistory(definition: FormDef, onChange: (definition: FormDef) => void): BuilderHistory {
  const state = useRef<HistoryState>({ past: [], future: [], lastKey: undefined, emitted: undefined });
  const [epoch, setEpoch] = useState(0);
  const [, rerender] = useState(0);
  const seen = useRef(definition);

  // A definition we did not emit (loaded, imported by the host, reset) starts a fresh merge and re-mounts panels.
  if (seen.current !== definition) {
    seen.current = definition;
    if (definition !== state.current.emitted) {
      state.current.lastKey = undefined;
      state.current.emitted = undefined;
      setEpoch((value) => value + 1);
    }
  }

  const emit = useCallback(
    (next: FormDef) => {
      state.current.emitted = next;
      onChange(next);
    },
    [onChange],
  );

  const commit = useCallback(
    (next: FormDef, mergeKey?: string) => {
      const history = state.current;
      if (mergeKey === undefined || mergeKey !== history.lastKey) {
        history.past = [...history.past, seen.current].slice(-MAX_HISTORY);
      }
      history.future = [];
      history.lastKey = mergeKey;
      emit(next);
      rerender((value) => value + 1);
    },
    [emit],
  );

  const step = useCallback(
    (from: 'past' | 'future') => {
      const history = state.current;
      const source = history[from];
      const target = source.at(-1);
      if (!target) return;
      history[from] = source.slice(0, -1);
      const other = from === 'past' ? 'future' : 'past';
      history[other] = [...history[other], seen.current].slice(-MAX_HISTORY);
      history.lastKey = undefined;
      emit(target);
      setEpoch((value) => value + 1);
    },
    [emit],
  );

  return {
    commit,
    undo: useCallback(() => step('past'), [step]),
    redo: useCallback(() => step('future'), [step]),
    canUndo: state.current.past.length > 0,
    canRedo: state.current.future.length > 0,
    epoch,
  };
}
