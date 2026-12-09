import {
  createRepeatItem,
  formRepeats,
  repeatItems,
  resolveInitialValues,
  setPath,
  validateForm,
  type FieldErrors,
  type FormDef,
  type FormValues,
  type CoreMessages,
  type RepeatDef,
} from '@loom-forms/core';
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { afterPress, isPressActive, retainPressTracking } from './pointerPress';
import type { ReactFieldRegistry } from './types';

/** Stable identities for the items of each repeating group, by group ID, in item order. */
type ItemKeys = Readonly<Record<string, readonly string[]>>;

interface State {
  values: FormValues;
  /** Value paths the user has left at least once; their errors become visible. */
  touched: Readonly<Record<string, true>>;
  itemKeys: ItemKeys;
  submitCount: number;
  isSubmitting: boolean;
}

type Action =
  | { type: 'setValues'; values: FormValues }
  | { type: 'setItems'; values: FormValues; itemKeys: ItemKeys; touched: Readonly<Record<string, true>> }
  | { type: 'blur'; id: string }
  | { type: 'blurMany'; ids: readonly string[] }
  | { type: 'submitAttempt' }
  | { type: 'submitting'; isSubmitting: boolean };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'setValues':
      return { ...state, values: action.values };
    case 'setItems':
      return { ...state, values: action.values, itemKeys: action.itemKeys, touched: action.touched };
    case 'blur':
      return state.touched[action.id] ? state : { ...state, touched: { ...state.touched, [action.id]: true } };
    case 'blurMany': {
      const fresh = action.ids.filter((id) => !state.touched[id]);
      if (fresh.length === 0) return state;
      return { ...state, touched: { ...state.touched, ...Object.fromEntries(fresh.map((id) => [id, true as const])) } };
    }
    case 'submitAttempt':
      return { ...state, submitCount: state.submitCount + 1 };
    case 'submitting':
      return { ...state, isSubmitting: action.isSubmitting };
  }
}

export interface FormState {
  values: FormValues;
  /** Every current error by value path, whether or not it is shown yet. */
  errors: FieldErrors;
  isSubmitting: boolean;
  /** The error to display at a value path: shown once it is touched or a submit was attempted. */
  visibleError(path: string): string | undefined;
  setValue(path: string, value: unknown): void;
  /**
   * Marks a value path as left, which makes its error visible. While a pointer
   * press is in progress the mark is held until the press ends, so an error
   * that appears because the press moved focus cannot shift the layout out
   * from under the pointer and lose the click (see `pointerPress.ts`).
   */
  blur(path: string): void;
  /** Marks value paths as left straight away (a wizard's Next), so their errors show. */
  touch(paths: readonly string[]): void;
  /** Stable keys for a repeating group's items, in item order; they follow items when others are removed or moved. */
  itemKeys(repeatId: string): readonly string[];
  /** Appends a new item (with its fields' defaults) and returns its key. */
  addItem(repeat: RepeatDef): string;
  removeItem(repeat: RepeatDef, index: number): void;
  /** Moves the item at `from` to `to`; the items in between shift by one. */
  moveItem(repeat: RepeatDef, from: number, to: number): void;
  /** Marks a submit attempt and returns the latest values and errors. */
  attemptSubmit(): { values: FormValues; errors: FieldErrors };
  setSubmitting(isSubmitting: boolean): void;
}

/** Splits `children[2].name` into the group, the index and the rest (`.name`, or `''` for the item itself). */
const ITEM_PATH = /^([^[\]]+)\[(\d+)\](.*)$/;

/**
 * Touched paths after a group's items were reordered: `order[newIndex]` is the
 * item's old index, or `undefined` for a new item. Paths of removed items are dropped.
 */
function remapTouched(touched: Readonly<Record<string, true>>, repeatId: string, order: ReadonlyArray<number | undefined>) {
  const newIndexOf = new Map<number, number>();
  order.forEach((oldIndex, newIndex) => {
    if (oldIndex !== undefined) newIndexOf.set(oldIndex, newIndex);
  });
  const out: Record<string, true> = {};
  for (const path of Object.keys(touched)) {
    const match = ITEM_PATH.exec(path);
    if (!match || match[1] !== repeatId) {
      out[path] = true;
      continue;
    }
    const newIndex = newIndexOf.get(Number(match[2]));
    if (newIndex !== undefined) out[`${repeatId}[${newIndex}]${match[3]}`] = true;
  }
  // The group itself counts as touched once its items have been changed.
  out[repeatId] = true;
  return out;
}

/**
 * Form state with no dependencies. Errors are derived from values on every
 * render instead of stored, so they can never go stale. Items of repeating
 * groups carry stable keys beside the values (never in them), so DOM IDs,
 * touched state and focus follow an item when another is removed or moved.
 */
export function useFormState(
  definition: FormDef,
  registry: ReactFieldRegistry,
  initialValues: FormValues | undefined,
  onChange: ((values: FormValues) => void) | undefined,
  messages?: CoreMessages,
): FormState {
  const nextKey = useRef(0);
  const newKey = () => `i${(nextKey.current += 1)}`;
  const [state, dispatch] = useReducer(reducer, undefined, (): State => {
    const values = resolveInitialValues(definition, registry, initialValues);
    const itemKeys: Record<string, string[]> = {};
    for (const { repeat } of formRepeats(definition)) itemKeys[repeat.id] = repeatItems(values, repeat).map(() => newKey());
    return { values, touched: {}, itemKeys, submitCount: 0, isSubmitting: false };
  });

  // Event handlers read and write these refs so several changes in one tick
  // each see the previous one, and so onChange runs in the handler (once, with
  // the new values) rather than in an effect.
  const valuesRef = useRef(state.values);
  const keysRef = useRef(state.itemKeys);
  const touchedRef = useRef(state.touched);
  const onChangeRef = useRef(onChange);
  // Paths left during a pointer press, whose touched marks wait for its end.
  const heldRef = useRef(new Set<string>());
  const cancelHoldRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
    touchedRef.current = state.touched;
  });

  useEffect(() => {
    const release = retainPressTracking();
    const held = heldRef.current;
    return () => {
      release();
      cancelHoldRef.current?.();
      cancelHoldRef.current = null;
      held.clear();
    };
  }, []);

  const errors = useMemo(
    () => validateForm(definition, state.values, registry, messages),
    [definition, state.values, registry, messages],
  );

  const setValue = useCallback((path: string, value: unknown) => {
    const next = setPath(valuesRef.current, path, value);
    valuesRef.current = next;
    dispatch({ type: 'setValues', values: next });
    onChangeRef.current?.(next);
  }, []);

  /** Replaces a group's items and keys; `order[newIndex]` is each item's old index (`undefined` if new). */
  const setItems = useCallback(
    (repeat: RepeatDef, items: unknown[], keys: string[], order: ReadonlyArray<number | undefined>) => {
      const values = setPath(valuesRef.current, repeat.id, items);
      const itemKeys = { ...keysRef.current, [repeat.id]: keys };
      // A press on Remove or Move ends the hold here: apply the held marks
      // before the paths are renumbered, so each follows its own item.
      const held = heldRef.current;
      const marked = held.size ? { ...touchedRef.current, ...Object.fromEntries([...held].map((path) => [path, true as const])) } : touchedRef.current;
      held.clear();
      cancelHoldRef.current?.();
      cancelHoldRef.current = null;
      const touched = remapTouched(marked, repeat.id, order);
      valuesRef.current = values;
      keysRef.current = itemKeys;
      touchedRef.current = touched;
      dispatch({ type: 'setItems', values, itemKeys, touched });
      onChangeRef.current?.(values);
    },
    [],
  );

  /** The group's current items and keys, with keys made up for items that have none (never expected). */
  const current = (repeat: RepeatDef) => {
    const items = [...repeatItems(valuesRef.current, repeat)];
    const known = keysRef.current[repeat.id] ?? [];
    const keys = items.map((_item, index) => known[index] ?? newKey());
    return { items, keys, order: items.map((_item, index) => index as number | undefined) };
  };

  const addItem = useCallback(
    (repeat: RepeatDef) => {
      const { items, keys, order } = current(repeat);
      const key = newKey();
      setItems(repeat, [...items, createRepeatItem(repeat, registry)], [...keys, key], [...order, undefined]);
      return key;
    },
    [registry, setItems],
  );

  const removeItem = useCallback(
    (repeat: RepeatDef, index: number) => {
      const { items, keys, order } = current(repeat);
      const keep = (_item: unknown, at: number) => at !== index;
      setItems(repeat, items.filter(keep), keys.filter(keep), order.filter(keep));
    },
    [setItems],
  );

  const moveItem = useCallback(
    (repeat: RepeatDef, from: number, to: number) => {
      const { items, keys, order } = current(repeat);
      if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
      const move = <T,>(list: T[]) => {
        const out = [...list];
        const [moved] = out.splice(from, 1);
        out.splice(to, 0, moved!);
        return out;
      };
      setItems(repeat, move(items), move(keys), move(order));
    },
    [setItems],
  );

  const itemKeys = useCallback((repeatId: string) => state.itemKeys[repeatId] ?? [], [state.itemKeys]);

  const applyHeld = useCallback(() => {
    cancelHoldRef.current = null;
    const ids = [...heldRef.current];
    heldRef.current.clear();
    if (ids.length > 0) dispatch({ type: 'blurMany', ids });
  }, []);

  const blur = useCallback(
    (path: string) => {
      if (!isPressActive()) {
        dispatch({ type: 'blur', id: path });
        return;
      }
      heldRef.current.add(path);
      cancelHoldRef.current ??= afterPress(applyHeld);
    },
    [applyHeld],
  );

  const touch = useCallback((ids: readonly string[]) => dispatch({ type: 'blurMany', ids }), []);

  const attemptSubmit = useCallback(() => {
    dispatch({ type: 'submitAttempt' });
    const values = valuesRef.current;
    return { values, errors: validateForm(definition, values, registry, messages) };
  }, [definition, registry, messages]);

  const setSubmitting = useCallback((isSubmitting: boolean) => dispatch({ type: 'submitting', isSubmitting }), []);

  const { touched, submitCount } = state;
  const visibleError = useCallback(
    (path: string) => (touched[path] || submitCount > 0 ? errors[path] : undefined),
    [touched, submitCount, errors],
  );

  return {
    values: state.values,
    errors,
    isSubmitting: state.isSubmitting,
    visibleError,
    setValue,
    blur,
    touch,
    itemKeys,
    addItem,
    removeItem,
    moveItem,
    attemptSubmit,
    setSubmitting,
  };
}
