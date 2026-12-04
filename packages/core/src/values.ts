import { getPath, setPath } from './paths';
import type { FieldRegistry } from './registry';
import type { FieldDef, FormDef, FormValues, RepeatDef } from './schema';
import { formRepeats, locateFields } from './tree';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A plain object, as `JSON.parse` makes them; a `Date`, `Map` or class instance is not one. */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Nesting beyond this is not copied: such a value is used as it is, as it was before values were copied. */
const MAX_CLONE_DEPTH = 100;

/**
 * A copy of a plain object or array and everything plain inside it. Anything
 * else (strings, numbers, a `Date`, a `Map`, a class instance) is returned as
 * it is, so an `emptyValue` or `defaultValue` of that kind must not be mutated.
 * A plain object keeps a `null` prototype if it had one, and a key named
 * `__proto__` stays an ordinary key.
 *
 * An empty or default value that is an object would otherwise be one object
 * shared by every field, and every item of a repeating group, that starts from it.
 *
 * Stored and supplied values are untrusted, so this never throws and never
 * runs away: an object that contains itself (or is nested more than
 * `MAX_CLONE_DEPTH` deep) is left as it is at that point instead of being followed.
 * `path` holds the objects being copied, from the outermost in.
 */
function cloneValue<T>(value: T, path: Set<object> = new Set()): T {
  const isArray = Array.isArray(value);
  if (!isArray && !isPlainRecord(value)) return value;
  if (path.size >= MAX_CLONE_DEPTH || path.has(value as object)) return value;
  path.add(value as object);
  try {
    if (isArray) return value.map((item: unknown) => cloneValue(item, path)) as T;
    const copy = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, cloneValue(inner, path)]));
    // `Object.fromEntries` makes a normal object; give back the `null` prototype if there was one.
    return (Object.getPrototypeOf(value) === null ? Object.assign(Object.create(null), copy) : copy) as T;
  } finally {
    path.delete(value as object);
  }
}

/** Fills the fields of `values` that have no value: field `defaultValue`, else the type's `emptyValue`. */
function fillFields(values: FormValues, fields: readonly FieldDef[], registry: FieldRegistry, provided: FormValues): FormValues {
  let out = values;
  for (const field of fields) {
    if (getPath(provided, field.id) !== undefined) continue;
    if (field.defaultValue !== undefined) {
      out = setPath(out, field.id, cloneValue(field.defaultValue));
      continue;
    }
    const fieldType = registry.get(field.type);
    if (fieldType) out = setPath(out, field.id, cloneValue(fieldType.emptyValue));
  }
  return out;
}

/** The fields answered once per item of a repeating group. */
function itemFields(repeat: RepeatDef): FieldDef[] {
  return locateFields(repeat).map((location) => location.field);
}

/**
 * One item of a repeating group, ready for editing: `item`'s values (a new
 * item when it is missing or not an object), with every field it has no
 * value for set to the field's `defaultValue`, else its type's `emptyValue`.
 * Keys the group's fields don't mention are kept. Used for new items and for
 * items loaded from `initialValues`.
 */
export function createRepeatItem(repeat: RepeatDef, registry: FieldRegistry, item?: unknown): FormValues {
  const base = isPlainObject(item) ? item : {};
  return fillFields(base, itemFields(repeat), registry, base);
}

/**
 * Builds the starting values for a form. Precedence per field:
 * `initialValues` > field `defaultValue` > the field type's `emptyValue`.
 * A repeating group starts with the items in `initialValues`, else its
 * `defaultValue`, else `minItems` new items; each item's missing fields are
 * filled the same way (see `createRepeatItem`).
 *
 * Keys in `initialValues` that the definition does not mention are kept, so
 * loading and re-saving data never silently drops it.
 */
export function resolveInitialValues(def: FormDef, registry: FieldRegistry, initialValues: FormValues = {}): FormValues {
  const topLevel = locateFields(def)
    .filter((location) => location.repeat === undefined)
    .map((location) => location.field);
  let values = fillFields(initialValues, topLevel, registry, initialValues);
  for (const { repeat, within } of formRepeats(def)) {
    if (within) continue; // nested repeats are rejected by the schema
    const provided = getPath(initialValues, repeat.id);
    const items: readonly unknown[] = Array.isArray(provided)
      ? provided
      : (repeat.defaultValue ?? Array.from({ length: repeat.minItems ?? 0 }, () => ({})));
    values = setPath(
      values,
      repeat.id,
      items.map((item) => createRepeatItem(repeat, registry, item)),
    );
  }
  return values;
}
