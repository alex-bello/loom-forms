import type { FieldDef, FieldRegistry, FieldTypeCore, FormDef } from '@loom-forms/core';
import type { ComponentType, FormEvent, ReactNode } from 'react';

/**
 * Props every field `Edit` component receives.
 *
 * Accessibility wiring is passed in rather than rendered for you, so design
 * system components can apply it their own way: put `id` on the focusable
 * element (the form focuses it when submit fails), and use `describedBy`,
 * `invalid` and `required` for the matching aria attributes.
 */
export interface FieldEditProps<V = unknown> {
  field: FieldDef;
  /** The type's `defaultProps` overlaid with the field's `props`. */
  props: Record<string, unknown>;
  value: V;
  onChange(value: V): void;
  onBlur(): void;
  /** DOM id for the focusable control; the label's `htmlFor` points here. */
  id: string;
  /** The field ID, suitable for the `name` attribute. */
  name: string;
  /** Space-separated ids of the description and error elements, if shown. */
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
  disabled: boolean;
  /** The visible error message, if any. */
  error: string | undefined;
}

export interface FieldDisplayProps<V = unknown> {
  field: FieldDef;
  props: Record<string, unknown>;
  value: V;
}

/** A field type with React components. Extends the UI-free core contract. */
export interface FieldType<V = unknown> extends FieldTypeCore<V> {
  Edit: ComponentType<FieldEditProps<V>>;
  /** Rich read-only rendering; `toText` is used when absent. */
  Display?: ComponentType<FieldDisplayProps<V>>;
  /**
   * Where the label goes relative to the control. Checkboxes and switches put
   * it after. Defaults to "before".
   */
  labelPlacement?: 'before' | 'after';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyFieldType = FieldType<any>;

export type ReactFieldRegistry = FieldRegistry<AnyFieldType>;

/** Identity helper that infers `V` once for `emptyValue`, `toText` and `Edit`. */
export function defineFieldType<V>(fieldType: FieldType<V>): FieldType<V> {
  return fieldType;
}

export interface FormRootProps {
  definition: FormDef;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  isSubmitting: boolean;
  children: ReactNode;
}

/** Renders the label, description and error around one field's control. */
export interface FieldWrapperProps {
  field: FieldDef;
  fieldType: AnyFieldType;
  label: string | undefined;
  description: string | undefined;
  error: string | undefined;
  /** The control's DOM id (for `<label htmlFor>`). */
  controlId: string;
  /** Put this id on the description element, if one is rendered. */
  descriptionId: string;
  /** Put this id on the error element, if one is rendered. */
  errorId: string;
  labelPlacement: 'before' | 'after';
  invalid: boolean;
  required: boolean;
  disabled: boolean;
  /** The field's `Edit` component. */
  children: ReactNode;
}

export interface SubmitButtonProps {
  isSubmitting: boolean;
  disabled: boolean;
  children: ReactNode;
}

export interface UnknownFieldProps {
  field: FieldDef;
}

/** Wraps the read-only view (`<Form mode="display">`). */
export interface DisplayRootProps {
  definition: FormDef;
  /** One `DisplayField` per field. */
  children: ReactNode;
}

/** One field in the read-only view: its label and rendered value. */
export interface DisplayFieldProps {
  field: FieldDef;
  /** `undefined` when the field's type is not registered. */
  fieldType: AnyFieldType | undefined;
  /** The field's label, or its ID when it has none. */
  label: string;
  /** The value as text (`toText`), as `renderText` would write it. */
  text: string;
  /** True when the field is unanswered; `children` is then the `emptyText`. */
  empty: boolean;
  /** The rendered value: the type's `Display`, else `text`, else `emptyText`. */
  children: ReactNode;
}

/**
 * The layout pieces around fields. Override any subset through
 * `<LoomFormsProvider components>` or `<Form components>` to render forms with
 * your design system.
 */
export interface FormComponents {
  /** Edit mode: the `<form>` element. */
  Root: ComponentType<FormRootProps>;
  /** Edit mode: label, description and error around a control. */
  FieldWrapper: ComponentType<FieldWrapperProps>;
  SubmitButton: ComponentType<SubmitButtonProps>;
  /** Edit mode: placeholder for a field whose type is not registered. */
  UnknownField: ComponentType<UnknownFieldProps>;
  /** Display mode: the container of the read-only view. */
  DisplayRoot: ComponentType<DisplayRootProps>;
  /** Display mode: one label and value pair. */
  DisplayField: ComponentType<DisplayFieldProps>;
}
