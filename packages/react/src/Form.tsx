import {
  formFields,
  getPath,
  getSubmittedValues,
  getTextEntries,
  getVisibleFieldIds,
  getVisibleSectionIds,
  isSection,
  type FormItem,
  type TextEntry,
  resolveFieldProps,
  type FieldDef,
  type FormDef,
  type FormValues,
} from '@loom-forms/core';
import { useId, useMemo, type FormEvent, type ReactNode } from 'react';
import { defaultComponents } from './components';
import { useLoomFormsContext } from './context';
import { defaultRegistry } from './fields/builtins';
import type { MessageOverrides } from '@loom-forms/core';
import { FormMessagesProvider, useResolvedMessages, type FormMessages } from './messages';
import type { FormComponents, ReactFieldRegistry } from './types';
import { useFormState, type FormState } from './useFormState';

interface CommonFormProps {
  /** A validated definition (see `parseFormDef`). Change the `key` to reset the form for a new definition. */
  definition: FormDef;
  /** Overrides the provider's registry (or the built-ins). */
  registry?: ReactFieldRegistry;
  /** Layout overrides, merged over the provider's and the defaults. */
  components?: Partial<FormComponents>;
  /**
   * Message overrides for this form, merged over the provider's and the
   * English defaults (see `FormMessages`). Keep the object stable (a constant
   * or `useMemo`) so validation isn't recomputed on every render.
   */
  messages?: MessageOverrides<FormMessages>;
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
  /** The submit button's label; defaults to `messages.submit` ("Submit"). */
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
  /** Shown for unanswered fields. Defaults to `messages.emptyValue` ("—"). */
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

function DisplayForm({ definition, values, emptyText, registry: registryProp, components: componentsProp, messages: ownMessages }: DisplayFormProps) {
  const { registry, components } = useFormConfig(registryProp, componentsProp);
  const messages = useResolvedMessages(ownMessages);
  const { DisplayRoot, DisplayList, DisplayField, DisplaySection } = components;
  // Hidden fields have no entry, so they and sections without entries are skipped.
  const entries = new Map(getTextEntries(definition, values, registry, { messages }).map((entry) => [entry.field.id, entry]));

  const renderField = ({ field, label, text, empty }: TextEntry) => {
    const fieldType = registry.get(field.type);
    let content: ReactNode = text;
    if (empty) {
      content = emptyText ?? messages.emptyValue;
    } else if (fieldType?.Display) {
      content = <fieldType.Display field={field} props={resolveFieldProps(fieldType, field)} value={getPath(values, field.id)} />;
    }
    return (
      <DisplayField key={field.id} field={field} fieldType={fieldType} label={label} text={text} empty={empty}>
        {content}
      </DisplayField>
    );
  };

  /** Runs of consecutive fields go in one `DisplayList`, so `dt`/`dd` always sit inside a `dl`. */
  const renderItems = (items: readonly FormItem[], depth: number): ReactNode[] => {
    const out: ReactNode[] = [];
    let run: TextEntry[] = [];
    const flush = () => {
      if (run.length > 0) out.push(<DisplayList key={`list-${run[0]!.field.id}`}>{run.map(renderField)}</DisplayList>);
      run = [];
    };
    for (const item of items) {
      if (!isSection(item)) {
        const entry = entries.get(item.id);
        if (entry) run.push(entry);
        continue;
      }
      if (!formFields(item).some((field) => entries.has(field.id))) continue;
      flush();
      out.push(
        <DisplaySection key={`section-${item.id}`} section={item} title={item.title} description={item.description} depth={depth}>
          {renderItems(item.fields, depth + 1)}
        </DisplaySection>,
      );
    }
    flush();
    return out;
  };

  return (
    <FormMessagesProvider messages={messages}>
      <DisplayRoot definition={definition}>{renderItems(definition.fields, 1)}</DisplayRoot>
    </FormMessagesProvider>
  );
}

function EditForm({
  definition,
  initialValues,
  registry: registryProp,
  components: componentsProp,
  onChange,
  onSubmit,
  submitLabel,
  disabled = false,
  messages: ownMessages,
}: EditFormProps) {
  const { registry, components } = useFormConfig(registryProp, componentsProp);
  const messages = useResolvedMessages(ownMessages);
  const state = useFormState(definition, registry, initialValues, onChange, messages);
  // Hidden fields and sections are not rendered; field values stay in state (D15).
  const visible = useMemo(() => getVisibleFieldIds(definition, state.values, registry), [definition, state.values, registry]);
  const visibleSections = useMemo(
    () => getVisibleSectionIds(definition, state.values, registry),
    [definition, state.values, registry],
  );
  const idPrefix = useId();
  const controlId = (field: FieldDef) => `${idPrefix}-${field.id}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.isSubmitting) return;
    const { values, errors } = state.attemptSubmit();
    const firstInvalid = formFields(definition).find((field) => errors[field.id] !== undefined);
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

  /** Fields and sections at one level; `columns` is the enclosing section's (1 at the top). */
  const renderItems = (items: readonly FormItem[], columns: number, depth: number): ReactNode[] =>
    items.map((item) => {
      if (isSection(item)) {
        const hasContent = formFields(item).some((field) => visible.has(field.id));
        if (!visibleSections.has(item.id) || !hasContent) return null;
        const sectionColumns = item.columns ?? 1;
        return (
          <components.Section
            key={`section-${item.id}`}
            section={item}
            title={item.title}
            description={item.description}
            columns={sectionColumns}
            depth={depth}
          >
            {renderItems(item.fields, sectionColumns, depth + 1)}
          </components.Section>
        );
      }
      if (!visible.has(item.id)) return null;
      return (
        <FieldSlot
          key={item.id}
          field={item}
          registry={registry}
          components={components}
          state={state}
          controlId={controlId(item)}
          formDisabled={disabled}
          span={Math.min(Math.max(item.span ?? 1, 1), columns)}
        />
      );
    });

  const { Root, SubmitButton } = components;
  return (
    <FormMessagesProvider messages={messages}>
      <Root definition={definition} onSubmit={handleSubmit} isSubmitting={state.isSubmitting}>
        {renderItems(definition.fields, 1, 1)}
        <SubmitButton isSubmitting={state.isSubmitting} disabled={disabled}>
          {submitLabel ?? messages.submit}
        </SubmitButton>
      </Root>
    </FormMessagesProvider>
  );
}

interface FieldSlotProps {
  field: FieldDef;
  registry: ReactFieldRegistry;
  components: FormComponents;
  state: FormState;
  controlId: string;
  formDisabled: boolean;
  span: number;
}

/** Looks up the field's type and renders its `Edit` inside the wrapper. */
function FieldSlot({ field, registry, components, state, controlId, formDisabled, span }: FieldSlotProps) {
  const fieldType = registry.get(field.type);
  if (!fieldType) return <components.UnknownField field={field} span={span} />;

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
      span={span}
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
