import type { FieldTypeCore } from '@loom-forms/core';
import { z } from 'zod';

/** The severities, in order, with the words people see. */
export const SEVERITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
] as const;

export type Severity = (typeof SEVERITIES)[number]['value'];

export const isSeverity = (value: unknown): value is Severity => SEVERITIES.some((option) => option.value === value);

/** "High" for `"high"`; `undefined` for anything that isn't a severity. */
export const severityLabel = (value: unknown): string | undefined =>
  SEVERITIES.find((option) => option.value === value)?.label;

/**
 * The severity field type's rules, with no React: what its value is, how it
 * reads as text, and which values are valid. The server registers exactly
 * this (server/registry.ts); the browser adds `Edit` and `Display` on top
 * (client/fields/severity.tsx). Both sides therefore accept and reject the
 * same values.
 */
export const severityCore: FieldTypeCore<string | null> = {
  type: 'severity',
  label: 'Severity',
  emptyValue: null,
  // No settings: an author can only add, label and require it.
  propsSchema: z.strictObject({}),
  // Text and markdown output use the label. A value that isn't a severity shows as-is.
  toText: (value) => severityLabel(value) ?? (typeof value === 'string' ? value : ''),
  // Runs only for non-empty values; `required` is the generic rule's job.
  validate: (value) => (isSeverity(value) ? undefined : 'Choose Low, Medium, High or Critical'),
};
