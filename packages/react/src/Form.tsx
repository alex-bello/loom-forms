import { getPath, resolveFieldProps, type FieldDef, type FormDef, type FormValues } from '@loom-forms/core';
import { useId, type FormEvent } from 'react';
import { defaultComponents } from './components';
import { useLoomFormsContext } from './context';
import { defaultRegistry } from './fields/builtins';
import type { FormComponents, ReactFieldRegistry } from './types';
import { useFormState, type FormState } from './useFormState';

export interface FormProps {
  /** A validated definition (see `parseFormDef`). Change the `key` to reset the form for a new definition. */
  definition: FormDef;
  /** Starting values; they take precedence over each field's `defaultValue`. Read once on mount. */
  initialValues?: FormValues;
  /** Overrides the provider's registry (or the built-ins). */
  registry?: ReactFieldRegistry;
  /** Layout overrides, merged over the provider's and the defaults. */
  components?: Partial<FormComponents>;
  /** Called with the full values object after every edit. */
  onChange?(values: FormValues): void;
  /** Called with the values when the form is submitted and valid. May return a promise. */
  onSubmit?(values: FormValues): void | Promise<void>;
  submitLabel?: string;
  /** Disables every field and the submit button. */
  disabled?: boolean;
}

/** Renders a form definition as an editable form. */
export function Form({
  definition,
  initialValues,
  registry: registryProp,
  components: componentsProp,
  onChange,
  onSubmit,
  submitLabel = 'Submit',
  disabled = false,
}: FormProps) {
  const context = useLoomFormsContext();
  const registry = registryProp ?? context.registry ?? defaultRegistry;
  const components: FormComponents = { ...defaultComponents, ...context.components, ...componentsProp };
  const state = useFormState(definition, registry, initialValues, onChange);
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
      await onSubmit(values);
    } finally {
      state.setSubmitting(false);
    }
  }

  const { Root, SubmitButton } = components;
  return (
    <Root definition={definition} onSubmit={handleSubmit} isSubmitting={state.isSubmitting}>
      {definition.fields.map((field) => (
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
