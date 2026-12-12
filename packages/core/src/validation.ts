import { getFormVisibility, isFieldEmpty } from './conditions';
import { getPath } from './paths';
import { fieldTypeContext, type CoreMessages, type FieldFormContext, type MessageOverrides } from './messages';
import type { FieldRegistry } from './registry';
import { MAX_REPEAT_ITEMS, type FieldDef, type FormDef, type FormItem, type FormValues, type RepeatDef } from './schema';
import { isRepeat, isSection, isStep, itemFieldPath, repeatItems } from './tree';

/**
 * Value path → error message, for values that currently fail validation:
 * a field ID, a field in an item of a repeating group (`children[1].name`),
 * or a repeating group's own ID for its item count.
 */
export type FieldErrors = Record<string, string>;

/**
 * The error for a repeating group's item count: fewer than `minItems`, or
 * more than `maxItems` (which is at most `MAX_REPEAT_ITEMS`).
 */
export function validateRepeat(
  repeat: RepeatDef,
  values: FormValues,
  messages?: MessageOverrides<CoreMessages>,
): string | undefined {
  const count = repeatItems(values, repeat).length;
  const { messages: catalog } = fieldTypeContext(messages);
  const max = Math.min(repeat.maxItems ?? MAX_REPEAT_ITEMS, MAX_REPEAT_ITEMS);
  if (count < (repeat.minItems ?? 0)) return catalog.minItems(repeat.minItems!, repeat);
  if (count > max) return catalog.maxItems(max, repeat);
  return undefined;
}

/**
 * Validates one value. Order: required, then generic rules (min/max for
 * numbers; length and pattern for strings), then the type's own `validate`,
 * then the field's cross-field `validation.rules`. Empty, non-required values
 * skip the rules. Unknown types are not validated.
 *
 * `form` is what the field can read of the rest of the form; `validateForm`
 * supplies it. Without it, cross-field rules cannot be evaluated and are
 * skipped, and the type's `validate` sees no `context.form`.
 */
export function validateField(
  field: FieldDef,
  value: unknown,
  registry: FieldRegistry,
  messages?: MessageOverrides<CoreMessages>,
  form?: FieldFormContext,
): string | undefined {
  const fieldType = registry.get(field.type);
  if (!fieldType) return undefined;
  const context = form ? { ...fieldTypeContext(messages), form } : fieldTypeContext(messages);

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
  const typeError = fieldType.validate?.(value, field, context);
  if (typeError !== undefined || !form) return typeError;
  for (const rule of rules.rules ?? []) {
    if ((rule.if === undefined || form.evaluate(rule.if)) && !form.evaluate(rule.require)) return rule.message;
  }
  return undefined;
}

/**
 * Validates every visible value, including each item of a repeating group,
 * and each visible group's item count. Returns only the failing ones, keyed
 * by value path (see `FieldErrors`), in definition order.
 */
export function validateForm(
  def: FormDef,
  values: FormValues,
  registry: FieldRegistry,
  messages?: MessageOverrides<CoreMessages>,
): FieldErrors {
  const errors: FieldErrors = {};
  const visibility = getFormVisibility(def, values, registry);
  // Walk the tree so errors come out in the order they appear on the page:
  // a group's own error before its items', items one after another.
  const visit = (items: readonly FormItem[], item: { repeat: RepeatDef; index: number } | undefined) => {
    for (const entry of items) {
      if (isSection(entry) || isStep(entry)) {
        visit(entry.fields, item);
      } else if (isRepeat(entry)) {
        // Nested repeats are rejected by the schema; a hidden group hides its items.
        if (item || !visibility.repeat(entry.id)) continue;
        const error = validateRepeat(entry, values, messages);
        if (error !== undefined) errors[entry.id] = error;
        const count = Math.min(repeatItems(values, entry).length, MAX_REPEAT_ITEMS);
        for (let index = 0; index < count; index += 1) visit(entry.fields, { repeat: entry, index });
      } else {
        // Hidden fields are never validated, so a hidden `required` field cannot block submit.
        if (!visibility.field(entry.id, item?.index)) continue;
        const path = item ? itemFieldPath(item.repeat, item.index, entry.id) : entry.id;
        const scope = item;
        const form: FieldFormContext = {
          values,
          evaluate: (condition) => visibility.evaluate(condition, scope),
          read: (id) => visibility.read(id, scope),
          setting: (name) => visibility.setting(name),
        };
        const error = validateField(entry, getPath(values, path), registry, messages, form);
        if (error !== undefined) errors[path] = error;
      }
    }
  };
  visit(def.fields, undefined);
  return errors;
}
