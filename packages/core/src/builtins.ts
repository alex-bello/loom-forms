import { z } from 'zod';
import { createRegistry, type FieldTypeCore } from './registry';
import type { FieldDef } from './schema';

export interface SelectOption {
  value: string;
  label: string;
}

const selectOptionSchema = z.strictObject({ value: z.string(), label: z.string() });

/** Reads `props.options` from a select field, ignoring malformed entries. */
export function getSelectOptions(props: Record<string, unknown> | undefined): SelectOption[] {
  const options = props?.options;
  if (!Array.isArray(options)) return [];
  return options.filter((option): option is SelectOption => selectOptionSchema.safeParse(option).success);
}

const asText = (value: unknown): string => (value === undefined || value === null ? '' : String(value));

export const textFieldType: FieldTypeCore<string> = {
  type: 'text',
  label: 'Text',
  emptyValue: '',
  defaultProps: { inputType: 'text' },
  propsSchema: z.strictObject({
    inputType: z.enum(['text', 'email', 'tel', 'url']),
  }),
  toText: asText,
};

export const textareaFieldType: FieldTypeCore<string> = {
  type: 'textarea',
  label: 'Paragraph',
  emptyValue: '',
  defaultProps: { rows: 4 },
  propsSchema: z.strictObject({ rows: z.number().int().positive() }),
  toText: asText,
};

export const numberFieldType: FieldTypeCore<number | null> = {
  type: 'number',
  label: 'Number',
  emptyValue: null,
  propsSchema: z.strictObject({ step: z.number().positive().optional() }),
  toText: asText,
  validate: (value) => (typeof value === 'number' && Number.isFinite(value) ? undefined : 'Must be a number'),
};

export const checkboxFieldType: FieldTypeCore<boolean> = {
  type: 'checkbox',
  label: 'Checkbox',
  emptyValue: false,
  // A required checkbox (e.g. "I accept the terms") must be checked.
  isEmpty: (value) => value !== true,
  toText: (value) => (value ? 'Yes' : 'No'),
};

export const selectFieldType: FieldTypeCore<string | null> = {
  type: 'select',
  label: 'Dropdown',
  emptyValue: null,
  defaultProps: { options: [] },
  propsSchema: z.strictObject({
    options: z.array(selectOptionSchema).min(1, 'A select needs at least one option'),
  }),
  toText: (value, field: FieldDef) => {
    if (value === null || value === undefined) return '';
    return getSelectOptions(field.props).find((option) => option.value === value)?.label ?? String(value);
  },
  validate: (value, field) =>
    getSelectOptions(field.props).some((option) => option.value === value) ? undefined : 'Choose one of the listed options',
};

/** The built-in field types, without any UI. */
export const coreFieldTypes = [
  textFieldType,
  textareaFieldType,
  numberFieldType,
  checkboxFieldType,
  selectFieldType,
] as const;

/** A UI-free registry of the built-ins; enough for validation and text output on a server. */
export const coreRegistry = createRegistry<FieldTypeCore<any>>(coreFieldTypes); // eslint-disable-line @typescript-eslint/no-explicit-any
