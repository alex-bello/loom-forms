import {
  formRepeats,
  getPath,
  getSubmittedValues,
  isFileRef,
  locateValues,
  MAX_REPEAT_ITEMS,
  repeatItems,
  setPath,
  validateForm,
  type FieldErrors,
  type FieldRegistry,
  type FormDef,
  type FormValues,
} from '@loom-forms/core';
import { isUserId } from '../shared/userPicker';

/** What the server checks answers against besides the definition: the rows other tables hold. */
export interface References {
  /** Whether a user with this id exists. */
  userExists(id: number): boolean;
}

/** Fails closed: with no directory to ask, no user exists. */
const NO_REFERENCES: References = { userExists: () => false };

export type CleanResult = { ok: true; values: FormValues } | { ok: false; fieldErrors: FieldErrors };

const isString = (value: unknown) => typeof value === 'string';
const isNumberOrNull = (value: unknown) => value === null || (typeof value === 'number' && Number.isFinite(value));
/**
 * A chosen value, or null when nothing is chosen. Never "": the library counts "" as empty and skips the
 * type's own `validate`, so "" would be stored as is instead of `null`. The browser's controls report
 * `null` when cleared, so only a hand-built request sends it.
 */
const isNonEmptyStringOrNull = (value: unknown) => value === null || (typeof value === 'string' && value !== '');
/** A date range: exactly the keys `start` and `end`, each a non-empty string or null. */
const isDateRange = (value: unknown) =>
  isPlainObject(value) &&
  Object.keys(value).length === 2 &&
  Object.hasOwn(value, 'start') &&
  Object.hasOwn(value, 'end') &&
  isNonEmptyStringOrNull(value.start) &&
  isNonEmptyStringOrNull(value.end);

/**
 * The JavaScript type each field type's value must have. The built-in text,
 * paragraph and checkbox types have no `validate`, so without this check
 * `validateForm` would accept `{ "summary": 42 }`. A custom type adds its
 * entry here next to registering it with the server registry; a type with no
 * entry is refused, so forgetting one can't let any JSON through.
 */
export const VALUE_SHAPES: Readonly<Record<string, (value: unknown) => boolean>> = {
  text: isString,
  textarea: isString,
  checkbox: (value) => typeof value === 'boolean',
  number: isNumberOrNull,
  select: isNonEmptyStringOrNull,
  // Dates are non-empty strings (or null when not set). The library's own `validate` then checks the format and the range.
  date: isNonEmptyStringOrNull,
  datetime: isNonEmptyStringOrNull,
  'date-range': isDateRange,
  // A reference to a stored file, or null. Only the shape: the endpoint that checks the file really exists is a later work item.
  file: (value) => value === null || isFileRef(value),
  // The app's own type (shared/severity.ts): a level, or null when not set. Its `validate` then checks
  // the level is one of the four, but never sees "" (the library counts it as empty), so "" is refused here.
  severity: (value) => value === null || (typeof value === 'string' && value !== ''),
  // The app's searchable select: one of the option values, or null. Never "", for the same reason as severity.
  'searchable-select': isNonEmptyStringOrNull,
  // The app's user picker: a user's id (a positive integer), or null. Whether that user exists is checked by `checkReferences`.
  'user-picker': (value) => value === null || isUserId(value),
};

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A copy of `values` with only the definition's own value paths. Clients can
 * send anything; `getSubmittedValues` keeps keys that belong to no field, so
 * the server rebuilds the values from the paths it knows, including each item
 * of a repeating group.
 */
export function pickFieldValues(definition: FormDef, values: FormValues): FormValues {
  let picked: FormValues = {};
  // Start every group with one empty object per item, so items stay in place
  // (and keep counting toward minItems) even when all their fields are empty.
  for (const { repeat, within } of formRepeats(definition)) {
    if (within || !Array.isArray(getPath(values, repeat.id))) continue;
    const count = Math.min(repeatItems(values, repeat).length, MAX_REPEAT_ITEMS);
    picked = setPath(picked, repeat.id, Array.from({ length: count }, () => ({})));
  }
  for (const { path } of locateValues(definition, values)) {
    const value = getPath(values, path);
    if (value !== undefined) picked = setPath(picked, path, value);
  }
  return picked;
}

/**
 * Values whose JavaScript type is wrong for their field, keyed by value path.
 * A missing value is fine. A field type with no known shape fails whether or
 * not it has a value: the server can't check its answers, or apply `required`.
 */
export function checkValueShapes(definition: FormDef, values: FormValues): FieldErrors {
  const errors: FieldErrors = {};
  for (const { field, path } of locateValues(definition, values)) {
    const value = getPath(values, path);
    const hasShape = Object.hasOwn(VALUE_SHAPES, field.type) ? VALUE_SHAPES[field.type] : undefined;
    if (!hasShape) errors[path] = 'The server does not accept answers for this type of field';
    else if (value !== undefined && !hasShape(value)) errors[path] = 'This answer has the wrong type of value';
  }
  return errors;
}

/**
 * Repeating groups with more items than the library will ever read
 * (`MAX_REPEAT_ITEMS`). Refused rather than cut short, so no answers are
 * dropped without the requester being told. Smaller `maxItems` limits are
 * `validateForm`'s job.
 */
export function checkRepeatCounts(definition: FormDef, values: FormValues): FieldErrors {
  const errors: FieldErrors = {};
  for (const { repeat, within } of formRepeats(definition)) {
    if (!within && repeatItems(values, repeat).length > MAX_REPEAT_ITEMS) {
      errors[repeat.id] = `No more than ${MAX_REPEAT_ITEMS} items are accepted`;
    }
  }
  return errors;
}

/**
 * Ids that point at rows that don't exist, keyed by value path. A shape and a
 * `validate` can only say an id is well formed; whether the user is still
 * there is for the database to say, so it runs after `validateForm`, on the
 * values that will be stored (hidden fields are already gone).
 */
export function checkReferences(definition: FormDef, values: FormValues, references: References): FieldErrors {
  const errors: FieldErrors = {};
  for (const { field, path } of locateValues(definition, values)) {
    if (field.type !== 'user-picker') continue;
    const value = getPath(values, path);
    if (isUserId(value) && !references.userExists(value)) errors[path] = 'This user no longer exists. Choose another';
  }
  return errors;
}

/**
 * What the server does with every submission before storing it:
 * 1. drop hidden fields and groups (`getSubmittedValues`), as the browser does;
 * 2. reject repeating groups with more items than the library reads;
 * 3. drop keys that are not fields of this definition;
 * 4. reject values of the wrong JavaScript type, or of a field type it doesn't know;
 * 5. apply the definition's own rules (`validateForm`), exactly as the browser did;
 * 6. check that every id a value points at still exists (`checkReferences`).
 */
export function cleanAndValidate(definition: FormDef, input: unknown, registry: FieldRegistry, references: References = NO_REFERENCES): CleanResult {
  if (!isPlainObject(input)) return { ok: false, fieldErrors: { '': 'Values must be an object' } };
  const submitted = getSubmittedValues(definition, input, registry);
  const countErrors = checkRepeatCounts(definition, submitted);
  if (Object.keys(countErrors).length > 0) return { ok: false, fieldErrors: countErrors };
  const values = pickFieldValues(definition, submitted);
  const shapeErrors = checkValueShapes(definition, values);
  if (Object.keys(shapeErrors).length > 0) return { ok: false, fieldErrors: shapeErrors };
  const fieldErrors = validateForm(definition, values, registry);
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  const referenceErrors = checkReferences(definition, values, references);
  return Object.keys(referenceErrors).length > 0 ? { ok: false, fieldErrors: referenceErrors } : { ok: true, values };
}
