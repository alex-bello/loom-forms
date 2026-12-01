import { z } from 'zod';
import { defaultCoreMessages } from './messages';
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

/**
 * Converts any value to display text without throwing. Used by the built-ins
 * for values of an unexpected type (stored data is untrusted) and for fields
 * whose type is not registered, so no stored answer is silently dropped.
 *
 * - `null` / `undefined` and non-finite numbers → `''`
 * - strings as-is; other primitives through `String`
 * - objects and arrays as JSON
 */
export function valueToText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value) ?? '';
    } catch {
      return ''; // e.g. a circular structure; cannot come from parsed JSON
    }
  }
  return '';
}

export const textFieldType: FieldTypeCore<string> = {
  type: 'text',
  label: 'Text',
  emptyValue: '',
  defaultProps: { inputType: 'text' },
  propsSchema: z.strictObject({
    inputType: z.enum(['text', 'email', 'tel', 'url']),
  }),
  toText: valueToText,
};

export const textareaFieldType: FieldTypeCore<string> = {
  type: 'textarea',
  label: 'Paragraph',
  emptyValue: '',
  defaultProps: { rows: 4 },
  propsSchema: z.strictObject({ rows: z.number().int().positive() }),
  toText: valueToText,
};

export const numberFieldType: FieldTypeCore<number | null> = {
  type: 'number',
  label: 'Number',
  emptyValue: null,
  propsSchema: z.strictObject({ step: z.number().positive().optional() }),
  // Locale-neutral on purpose; replace `toText` for locale formatting.
  toText: valueToText,
  validate: (value, field, context) =>
    typeof value === 'number' && Number.isFinite(value) ? undefined : (context?.messages ?? defaultCoreMessages).notANumber(field),
};

export const checkboxFieldType: FieldTypeCore<boolean> = {
  type: 'checkbox',
  label: 'Checkbox',
  emptyValue: false,
  // A required checkbox (e.g. "I accept the terms") must be checked.
  isEmpty: (value) => value !== true,
  // `false` is an answer ("No"); a missing value is not, so it stays empty.
  toText: (value, _field, context) => {
    const messages = context?.messages ?? defaultCoreMessages;
    return value === true ? messages.yes : value === false ? messages.no : valueToText(value);
  },
};

export const selectFieldType: FieldTypeCore<string | null> = {
  type: 'select',
  label: 'Dropdown',
  emptyValue: null,
  defaultProps: { options: [] },
  propsSchema: z.strictObject({
    options: z.array(selectOptionSchema).min(1, 'A select needs at least one option'),
  }),
  // The option's label; a value no longer in the options shows as-is.
  toText: (value, field: FieldDef) =>
    getSelectOptions(field.props).find((option) => option.value === value)?.label ?? valueToText(value),
  validate: (value, field, context) =>
    getSelectOptions(field.props).some((option) => option.value === value)
      ? undefined
      : (context?.messages ?? defaultCoreMessages).invalidOption(field),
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
