import type { FieldTypeCore } from '@loom-forms/core';
import { defaultCoreMessages } from '@loom-forms/core';
import { z } from 'zod';

/** One choice: the value that is stored, and the words people see and type to find it. */
export interface SearchableOption {
  value: string;
  label: string;
}

const optionSchema = z.strictObject({ value: z.string().min(1, 'A value cannot be blank'), label: z.string().min(1, 'A label cannot be blank') });

/** Reads `props.options`, ignoring malformed entries (stored definitions are untrusted data). */
export function getSearchableOptions(props: Record<string, unknown> | undefined): SearchableOption[] {
  const options = props?.options;
  if (!Array.isArray(options)) return [];
  return options.filter((option): option is SearchableOption => optionSchema.safeParse(option).success);
}

/**
 * The searchable-select field type's rules, with no React: a chosen value from
 * a fixed list in the definition, or null when nothing is chosen. The server
 * registers exactly this (server/registry.ts); the browser adds `Edit` on top
 * (client/fields/searchableSelect.tsx), so both accept the same values.
 *
 * Typing only filters the list. What is stored is always one of the options'
 * `value`s, never the text that was typed.
 */
export const searchableSelectCore: FieldTypeCore<string | null> = {
  type: 'searchable-select',
  label: 'Searchable dropdown',
  emptyValue: null,
  defaultProps: { options: [] },
  propsSchema: z.strictObject({ options: z.array(optionSchema).min(1, 'A searchable select needs at least one option') }),
  // The option's label; a value no longer in the options shows as-is.
  toText: (value, field) => getSearchableOptions(field.props).find((option) => option.value === value)?.label ?? (typeof value === 'string' ? value : ''),
  // Runs only for non-empty values; `required` is the generic rule's job.
  validate: (value, field, context) =>
    getSearchableOptions(field.props).some((option) => option.value === value)
      ? undefined
      : (context?.messages ?? defaultCoreMessages).invalidOption(field),
};
