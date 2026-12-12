import type { Condition, FieldDef, FormValues, RepeatDef } from './schema';

/**
 * Error messages for the generic validation rules. Part of `CoreMessages`;
 * kept as its own type for code written before the catalogs.
 */
export interface ValidationMessages {
  required(field: FieldDef): string;
  min(min: number, field: FieldDef): string;
  max(max: number, field: FieldDef): string;
  minLength(minLength: number, field: FieldDef): string;
  maxLength(maxLength: number, field: FieldDef): string;
  pattern(field: FieldDef): string;
}

/**
 * Every user-facing string core produces: validation messages, and the words
 * the built-in types use in text output. Replace any of them for another
 * language; see `mergeMessages`.
 */
export interface CoreMessages extends ValidationMessages {
  /** A number field holding something that isn't a number. */
  notANumber(field: FieldDef): string;
  /** A number field with `props.integer` holding a number that has a fractional part. */
  notAnInteger(field: FieldDef): string;
  /** A select holding a value that isn't one of its options. */
  invalidOption(field: FieldDef): string;
  /** A date field holding something that isn't a valid `YYYY-MM-DD` date. */
  invalidDate(field: FieldDef): string;
  /** A datetime field holding something that isn't a valid `YYYY-MM-DDTHH:mm` value. */
  invalidDateTime(field: FieldDef): string;
  /** A date or datetime before its `props.min`; `min` is written in the stored format. */
  dateMin(min: string, field: FieldDef): string;
  /** A date or datetime after its `props.max`; `max` is written in the stored format. */
  dateMax(max: string, field: FieldDef): string;
  /** A date range that isn't an object with exactly a `start` and an `end`, each a string or `null`. */
  invalidRange(field: FieldDef): string;
  /** A date range with one end filled in and the other left empty. */
  incompleteRange(field: FieldDef): string;
  /** A date range whose end is before its start. */
  endBeforeStart(field: FieldDef): string;
  /** A file field holding something that isn't a file reference `{ id, name, size, type }`. */
  invalidFile(field: FieldDef): string;
  /** A file larger than `props.maxSizeBytes`; `maxSize` is written for people, such as `5 MB`. */
  fileTooLarge(maxSize: string, field: FieldDef): string;
  /** A file whose type or extension is not in `props.accept`; `accept` is that list. */
  fileTypeNotAccepted(accept: readonly string[], field: FieldDef): string;
  /** How a checked checkbox reads in text output. */
  yes: string;
  /** How an unchecked checkbox reads in text output. */
  no: string;
  /** A repeating group with fewer items than its `minItems`. */
  minItems(min: number, repeat: RepeatDef): string;
  /** A repeating group with more items than its `maxItems`. */
  maxItems(max: number, repeat: RepeatDef): string;
  /** The heading of one item of a repeating group; `position` counts from 1. */
  itemHeading(repeat: RepeatDef, position: number): string;
  /** After the items read-only outputs show, when a group holds more than `MAX_REPEAT_ITEMS`. */
  moreItems(count: number, repeat: RepeatDef): string;
}

export const defaultValidationMessages: ValidationMessages = {
  required: () => 'This field is required',
  min: (min) => `Must be at least ${min}`,
  max: (max) => `Must be at most ${max}`,
  minLength: (n) => `Must be at least ${n} character${n === 1 ? '' : 's'}`,
  maxLength: (n) => `Must be at most ${n} character${n === 1 ? '' : 's'}`,
  pattern: (field) => field.validation?.patternMessage ?? 'Invalid format',
};

/** The English catalog core uses when no messages are given. */
export const defaultCoreMessages: CoreMessages = {
  ...defaultValidationMessages,
  notANumber: () => 'Must be a number',
  notAnInteger: () => 'Must be a whole number',
  invalidOption: () => 'Choose one of the listed options',
  invalidDate: () => 'Enter a valid date',
  invalidDateTime: () => 'Enter a valid date and time',
  dateMin: (min) => `Must be on or after ${min}`,
  dateMax: (max) => `Must be on or before ${max}`,
  invalidRange: () => 'Enter a valid date range',
  incompleteRange: () => 'Enter both a start date and an end date',
  endBeforeStart: () => 'The end date must not be before the start date',
  invalidFile: () => 'Upload a valid file',
  fileTooLarge: (maxSize) => `The file must be ${maxSize} or smaller`,
  fileTypeNotAccepted: (accept) => `Upload a file of an accepted type: ${accept.join(', ')}`,
  yes: 'Yes',
  no: 'No',
  minItems: (n) => `Add at least ${n} item${n === 1 ? '' : 's'}`,
  maxItems: (n) => `Add at most ${n} item${n === 1 ? '' : 's'}`,
  itemHeading: (repeat, position) => `${repeat.itemLabel ?? 'Item'} ${position}`,
  moreItems: (n) => `…and ${n} more item${n === 1 ? '' : 's'}`,
};

/**
 * Overrides of a catalog: any of its entries, type-checked, plus keys of your
 * own for custom field types (read through `FieldTypeContext.messages`).
 */
export type MessageOverrides<T> = Partial<T> | (Partial<T> & { readonly [key: string]: unknown });

/**
 * What field types receive as the optional last argument of `toText` and
 * `validate`. `messages` is the full catalog in use: the defaults with the
 * caller's overrides, plus any keys the caller added for custom types.
 */
export interface FieldTypeContext {
  messages: CoreMessages;
  /**
   * The rest of the form, while a value is being validated by `validateField`
   * with one (`validateForm` always supplies it). Absent when a type is called
   * on its own, so a type that reads it must work without it.
   */
  form?: FieldFormContext;
}

/**
 * What a field's validation can read about the form around it, scoped to the
 * field: for a field in a repeating group, `evaluate` reads that item's values.
 */
export interface FieldFormContext {
  /** Every value in the form, as the user entered them (hidden fields included; use `evaluate` to read like a condition does). */
  values: FormValues;
  /** Whether a condition holds, evaluated exactly as `showIf` is: hidden or empty fields read as missing. */
  evaluate(condition: Condition): boolean;
  /**
   * The value of one field as a condition reads it, scoped like `evaluate`: a field of the same
   * repeating group reads the current item's value, and a hidden or unknown field (or one of
   * another group) reads `undefined`. The value is untrusted: check its type before using it.
   */
  read(id: string): unknown;
  /** The value of one of the form's `settings`, or `undefined` if there is none by that name. */
  setting(name: string): string | number | boolean | undefined;
}

/**
 * The defaults with `overrides` applied: entries left out (or `undefined`) keep
 * their default, and keys the defaults don't have are kept, so a catalog can
 * carry messages for custom field types too.
 */
export function mergeMessages<T extends object>(defaults: T, overrides?: Partial<T> | Record<string, unknown>): T {
  if (!overrides) return defaults;
  // `fromEntries` defines plain data properties, so a `__proto__` key (say, from a
  // catalog loaded as JSON) stays a key and never replaces the prototype.
  const given = Object.entries(overrides).filter(([, value]) => value !== undefined);
  return Object.fromEntries([...Object.entries(defaults), ...given]) as T;
}

/** The context for a catalog given as overrides of the core defaults. */
export function fieldTypeContext(messages?: MessageOverrides<CoreMessages>): FieldTypeContext {
  return { messages: mergeMessages(defaultCoreMessages, messages) };
}
