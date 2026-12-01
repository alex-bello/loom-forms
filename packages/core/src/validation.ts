import { getVisibleFieldIds, isFieldEmpty } from './conditions';
import { getPath } from './paths';
import type { FieldRegistry } from './registry';
import type { FieldDef, FormDef, FormValues } from './schema';
import { formFields } from './tree';

/** Error messages for the generic rules; override for i18n. */
export interface ValidationMessages {
  required(field: FieldDef): string;
  min(min: number, field: FieldDef): string;
  max(max: number, field: FieldDef): string;
  minLength(minLength: number, field: FieldDef): string;
  maxLength(maxLength: number, field: FieldDef): string;
  pattern(field: FieldDef): string;
}

export const defaultValidationMessages: ValidationMessages = {
  required: () => 'This field is required',
  min: (min) => `Must be at least ${min}`,
  max: (max) => `Must be at most ${max}`,
  minLength: (n) => `Must be at least ${n} character${n === 1 ? '' : 's'}`,
  maxLength: (n) => `Must be at most ${n} character${n === 1 ? '' : 's'}`,
  pattern: (field) => field.validation?.patternMessage ?? 'Invalid format',
};

/** Field ID → error message, for fields that currently fail validation. */
export type FieldErrors = Record<string, string>;

/**
 * Validates one value. Order: required, then generic rules (min/max for
 * numbers; length and pattern for strings), then the type's own `validate`.
 * Empty, non-required values skip the rules. Unknown types are not validated.
 */
export function validateField(
  field: FieldDef,
  value: unknown,
  registry: FieldRegistry,
  messages: ValidationMessages = defaultValidationMessages,
): string | undefined {
  const fieldType = registry.get(field.type);
  if (!fieldType) return undefined;

  const empty = isFieldEmpty(fieldType, value);
  if (empty) return field.required ? messages.required(field) : undefined;

  const rules = field.validation ?? {};
  if (typeof value === 'number') {
    if (rules.min !== undefined && value < rules.min) return messages.min(rules.min, field);
    if (rules.max !== undefined && value > rules.max) return messages.max(rules.max, field);
  }
  if (typeof value === 'string') {
    if (rules.minLength !== undefined && value.length < rules.minLength) return messages.minLength(rules.minLength, field);
    if (rules.maxLength !== undefined && value.length > rules.maxLength) return messages.maxLength(rules.maxLength, field);
    if (rules.pattern !== undefined && !new RegExp(rules.pattern).test(value)) return messages.pattern(field);
  }
  return fieldType.validate?.(value, field);
}

/** Validates every field; returns only the failing ones. */
export function validateForm(
  def: FormDef,
  values: FormValues,
  registry: FieldRegistry,
  messages?: ValidationMessages,
): FieldErrors {
  const errors: FieldErrors = {};
  const visible = getVisibleFieldIds(def, values, registry);
  for (const field of formFields(def)) {
    // Hidden fields are never validated, so a hidden `required` field cannot block submit.
    if (!visible.has(field.id)) continue;
    const error = validateField(field, getPath(values, field.id), registry, messages);
    if (error !== undefined) errors[field.id] = error;
  }
  return errors;
}
