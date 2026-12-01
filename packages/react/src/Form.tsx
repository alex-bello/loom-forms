import {
  getPath,
  getSubmittedValues,
  getTextEntries,
  getVisibleFieldIds,
  resolveFieldProps,
  type FieldDef,
  type FormDef,
  type FormValues,
} from '@loom-forms/core';
import { useId, useMemo, type FormEvent, type ReactNode } from 'react';
import { defaultComponents } from './components';
import { useLoomFormsContext } from './context';
import { defaultRegistry } from './fields/builtins';
import type { FormComponents, ReactFieldRegistry } from './types';
import { useFormState, type FormState } from './useFormState';

interface CommonFormProps {
  /** A validated definition (see `parseFormDef`). Change the `key` to reset the form for a new definition. */
  definition: FormDef;
  /** Overrides the provider's registry (or the built-ins). */
  registry?: ReactFieldRegistry;
  /** Layout overrides, merged over the provider's and the defaults. */
  components?: Partial<FormComponents>;
}

/** An editable form. `mode` defaults to `"edit"`. */
export interface EditFormProps extends CommonFormProps {
  mode?: 'edit';
  /** Starting values; they take precedence over each field's `defaultValue`. Read once on mount. */
  initialValues?: FormValues;
  /**
   * Called with the full live values after every edit, including the values of
   * fields currently hidden by `showIf` (so they can be restored).
   */
  onChange?(values: FormValues): void;
  /**
   * Called when the form is submitted and valid, with the values of visible
   * fields only (see `getSubmittedValues`). May return a promise.
   */
  onSubmit?(values: FormValues): void | Promise<void>;
  submitLabel?: string;
  /** Disables every field and the submit button. */
  disabled?: boolean;
  values?: never;
  emptyText?: never;
}

/** A read-only view of stored values. */
export interface DisplayFormProps extends CommonFormProps {
  mode: 'display';
  /** The values to show, exactly as given: defaults are not filled in, and a missing value is empty. */
  values: FormValues;
  /** Shown for unanswered fields. Defaults to "—". */
  emptyText?: ReactNode;
  initialValues?: never;
  onChange?: never;
  onSubmit?: never;
  submitLabel?: never;
  disabled?: never;
}

/**
 * Props for `<Form>`, discriminated by `mode`: edit-only props are rejected
 * in display mode, and `values` is rejected in edit mode.
 */
export type FormProps = EditFormProps | DisplayFormProps;

/**
 * Renders a form definition as an editable form (`mode="edit"`, the default)
 * or as a read-only view of stored values (`mode="display"`).
 *
 * Changing `mode` on the same element swaps the component underneath, which
 * resets edit state; keep values in your own state to carry them across.
 */
export function Form(props: FormProps) {
  return props.mode === 'display' ? <DisplayForm {...props} /> : <EditForm {...props} />;
}

/** The registry and components in effect: props, then provider, then defaults. */
function useFormConfig(registryProp: ReactFieldRegistry | undefined, componentsProp: Partial<FormComponents> | undefined) {
  const context = useLoomFormsContext();
  const registry = registryProp ?? context.registry ?? defaultRegistry;
  const components: FormComponents = { ...defaultComponents, ...context.components, ...componentsProp };
  return { registry, components };
}

function DisplayForm({ definition, values, emptyText = '—', registry: registryProp, components: componentsProp }: DisplayFormProps) {
  const { registry, components } = useFormConfig(registryProp, componentsProp);
  const { DisplayRoot, DisplayField } = components;
  return (
    <DisplayRoot definition={definition}>
      {getTextEntries(definition, values, registry).map(({ field, label, text, empty }) => {
        const fieldType = registry.get(field.type);
        let content: ReactNode = text;
        if (empty) {
          content = emptyText;
        } else if (fieldType?.Display) {
          content = (
            <fieldType.Display field={field} props={resolveFieldProps(fieldType, field)} value={getPath(values, field.id)} />
          );
        }
        return (
          <DisplayField key={field.id} field={field} fieldType={fieldType} label={label} text={text} empty={empty}>
            {content}
          </DisplayField>
        );
      })}
    </DisplayRoot>
  );
}

function EditForm({
  definition,
  initialValues,
  registry: registryProp,
  components: componentsProp,
  onChange,
  onSubmit,
  submitLabel = 'Submit',
  disabled = false,
}: EditFormProps) {
  const { registry, components } = useFormConfig(registryProp, componentsProp);
  const state = useFormState(definition, registry, initialValues, onChange);
  // Hidden fields are not rendered; their values stay in state (D15).
  const visible = useMemo(() => getVisibleFieldIds(definition, state.values, registry), [definition, state.values, registry]);
  const idPrefix = useId();
  const controlId = (field: FieldDef) => `${idPrefix}-${field.id}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.isSubmitting) return;
    const { values, errors } = state.attemptSubmit();
    const firstInvalid = definition.fields.find((field) => errors[field.id] !== undefined);
    if (firstInvalid) {
      document.getElementById(controlId(firstInvalid))?.focus();
      return;
    }
    if (!onSubmit) return;
    state.setSubmitting(true);
    try {
      await onSubmit(getSubmittedValues(definition, values, registry));
    } finally {
      state.setSubmitting(false);
    }
  }

  const { Root, SubmitButton } = components;
  return (
    <Root definition={definition} onSubmit={handleSubmit} isSubmitting={state.isSubmitting}>
      {definition.fields
        .filter((field) => visible.has(field.id))
        .map((field) => (
          <FieldSlot
            key={field.id}
            field={field}
            registry={registry}
            components={components}
            state={state}
            controlId={controlId(field)}
            formDisabled={disabled}
          />
        ))}
      <SubmitButton isSubmitting={state.isSubmitting} disabled={disabled}>
        {submitLabel}
      </SubmitButton>
    </Root>
  );
}

interface FieldSlotProps {
  field: FieldDef;
  registry: ReactFieldRegistry;
  components: FormComponents;
  state: FormState;
  controlId: string;
  formDisabled: boolean;
}

/** Looks up the field's type and renders its `Edit` inside the wrapper. */
function FieldSlot({ field, registry, components, state, controlId, formDisabled }: FieldSlotProps) {
  const fieldType = registry.get(field.type);
  if (!fieldType) return <components.UnknownField field={field} />;

  const error = state.visibleError(field.id);
  const descriptionId = `${controlId}-description`;
  const errorId = `${controlId}-error`;
  const describedBy = [field.description ? descriptionId : undefined, error ? errorId : undefined]
    .filter(Boolean)
    .join(' ');
  const invalid = error !== undefined;
  const required = field.required === true;
  const disabled = formDisabled || field.disabled === true;
  const { Edit } = fieldType;

  return (
    <components.FieldWrapper
      field={field}
      fieldType={fieldType}
      label={field.label}
      description={field.description}
      error={error}
      controlId={controlId}
      descriptionId={descriptionId}
      errorId={errorId}
      labelPlacement={fieldType.labelPlacement ?? 'before'}
      invalid={invalid}
      required={required}
      disabled={disabled}
    >
      <Edit
        field={field}
        props={resolveFieldProps(fieldType, field)}
        value={getPath(state.values, field.id)}
        onChange={(value: unknown) => state.setValue(field.id, value)}
        onBlur={() => state.blur(field.id)}
        id={controlId}
        name={field.id}
        describedBy={describedBy || undefined}
        invalid={invalid}
        required={required}
        disabled={disabled}
        error={error}
      />
    </components.FieldWrapper>
  );
}
