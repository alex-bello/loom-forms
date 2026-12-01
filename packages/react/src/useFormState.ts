import {
  resolveInitialValues,
  setPath,
  validateForm,
  type FieldErrors,
  type FormDef,
  type FormValues,
  type CoreMessages,
} from '@loom-forms/core';
import { useCallback, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import type { ReactFieldRegistry } from './types';

interface State {
  values: FormValues;
  /** Fields the user has left at least once; their errors become visible. */
  touched: Readonly<Record<string, true>>;
  submitCount: number;
  isSubmitting: boolean;
}

type Action =
  | { type: 'setValues'; values: FormValues }
  | { type: 'blur'; id: string }
  | { type: 'submitAttempt' }
  | { type: 'submitting'; isSubmitting: boolean };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'setValues':
      return { ...state, values: action.values };
    case 'blur':
      return state.touched[action.id] ? state : { ...state, touched: { ...state.touched, [action.id]: true } };
    case 'submitAttempt':
      return { ...state, submitCount: state.submitCount + 1 };
    case 'submitting':
      return { ...state, isSubmitting: action.isSubmitting };
  }
}

export interface FormState {
  values: FormValues;
  /** Every current error, whether or not it is shown yet. */
  errors: FieldErrors;
  isSubmitting: boolean;
  /** The error to display: shown once the field is touched or a submit was attempted. */
  visibleError(id: string): string | undefined;
  setValue(id: string, value: unknown): void;
  blur(id: string): void;
  /** Marks a submit attempt and returns the latest values and errors. */
  attemptSubmit(): { values: FormValues; errors: FieldErrors };
  setSubmitting(isSubmitting: boolean): void;
}

/**
 * Form state with no dependencies. Errors are derived from values on every
 * render instead of stored, so they can never go stale.
 */
export function useFormState(
  definition: FormDef,
  registry: ReactFieldRegistry,
  initialValues: FormValues | undefined,
  onChange: ((values: FormValues) => void) | undefined,
  messages?: CoreMessages,
): FormState {
  const [state, dispatch] = useReducer(reducer, undefined, (): State => ({
    values: resolveInitialValues(definition, registry, initialValues),
    touched: {},
    submitCount: 0,
    isSubmitting: false,
  }));

  // Event handlers read and write this ref so several changes in one tick each
  // see the previous one, and so onChange runs in the handler (once, with the
  // new values) rather than in an effect.
  const valuesRef = useRef(state.values);
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  });

  const errors = useMemo(
    () => validateForm(definition, state.values, registry, messages),
    [definition, state.values, registry, messages],
  );

  const setValue = useCallback((id: string, value: unknown) => {
    const next = setPath(valuesRef.current, id, value);
    valuesRef.current = next;
    dispatch({ type: 'setValues', values: next });
    onChangeRef.current?.(next);
  }, []);

  const blur = useCallback((id: string) => dispatch({ type: 'blur', id }), []);

  const attemptSubmit = useCallback(() => {
    dispatch({ type: 'submitAttempt' });
    const values = valuesRef.current;
    return { values, errors: validateForm(definition, values, registry, messages) };
  }, [definition, registry, messages]);

  const setSubmitting = useCallback((isSubmitting: boolean) => dispatch({ type: 'submitting', isSubmitting }), []);

  const { touched, submitCount } = state;
  const visibleError = useCallback(
    (id: string) => (touched[id] || submitCount > 0 ? errors[id] : undefined),
    [touched, submitCount, errors],
  );

  return {
    values: state.values,
    errors,
    isSubmitting: state.isSubmitting,
    visibleError,
    setValue,
    blur,
    attemptSubmit,
    setSubmitting,
  };
}
