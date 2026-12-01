import { getVisibleFieldIds, isFieldEmpty } from './conditions';
import { getPath } from './paths';
import { fieldTypeContext, type CoreMessages, type MessageOverrides } from './messages';
import type { FieldRegistry } from './registry';
import type { FieldDef, FormDef, FormValues } from './schema';
import { formFields } from './tree';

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
  messages?: MessageOverrides<CoreMessages>,
): string | undefined {
  const fieldType = registry.get(field.type);
  if (!fieldType) return undefined;
  const context = fieldTypeContext(messages);

  const empty = isFieldEmpty(fieldType, value);
  if (empty) return field.required ? context.messages.required(field) : undefined;

  const rules = field.validation ?? {};
  if (typeof value === 'number') {
    if (rules.min !== undefined && value < rules.min) return context.messages.min(rules.min, field);
    if (rules.max !== undefined && value > rules.max) return context.messages.max(rules.max, field);
  }
  if (typeof value === 'string') {
    if (rules.minLength !== undefined && value.length < rules.minLength) return context.messages.minLength(rules.minLength, field);
    if (rules.maxLength !== undefined && value.length > rules.maxLength) return context.messages.maxLength(rules.maxLength, field);
    if (rules.pattern !== undefined && !new RegExp(rules.pattern).test(value)) return context.messages.pattern(field);
  }
  return fieldType.validate?.(value, field, context);
}

/** Validates every field; returns only the failing ones. */
export function validateForm(
  def: FormDef,
  values: FormValues,
  registry: FieldRegistry,
  messages?: MessageOverrides<CoreMessages>,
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
