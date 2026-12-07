import { z } from 'zod';
import { isValidDate, isValidDateTime, readBounds } from './dates';
import { defaultCoreMessages, type FieldFormContext } from './messages';
import { isPlainRecord } from './plainObjects';
import { createRegistry, resolveFieldProps, type FieldCheckIssue, type FieldTypeCore } from './registry';
import { conditionSchema, MAX_RULE_MESSAGE_LENGTH, type Condition, type FieldDef } from './schema';

export interface SelectOption {
  value: string;
  label: string;
  /**
   * The option can be chosen only while this condition holds, read like a
   * `showIf` against the rest of the form. A condition that cannot be resolved
   * (an unknown or empty field, no form to read) does not hold: the option is disabled.
   */
  enabledIf?: Condition;
  /** Why the option is disabled; shown with it and used as the error if it is chosen anyway. */
  disabledMessage?: string;
}

const selectOptionSchema = z.strictObject({
  value: z.string(),
  label: z.string(),
  enabledIf: conditionSchema.optional(),
  disabledMessage: z.string().min(1, 'A disabled message cannot be blank').max(MAX_RULE_MESSAGE_LENGTH).optional(),
});

/** Reads `props.options` from a select field, ignoring malformed entries. */
export function getSelectOptions(props: Record<string, unknown> | undefined): SelectOption[] {
  const options = props?.options;
  if (!Array.isArray(options)) return [];
  return options.filter((option): option is SelectOption => selectOptionSchema.safeParse(option).success);
}

/**
 * Whether a select option can be chosen: always, without an `enabledIf`;
 * otherwise only when the condition holds against `form`. With no form to read
 * (a type called on its own) a gated option is disabled, so a rule is never skipped.
 */
export function isSelectOptionEnabled(option: SelectOption, form: Pick<FieldFormContext, 'evaluate'> | undefined): boolean {
  return option.enabledIf === undefined || (form !== undefined && form.evaluate(option.enabledIf));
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

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * A number, or `null` when none was given. `props.control: 'slider'` asks for a
 * slider between `validation.min` and `max` (both required, see `checkField`);
 * `props.integer` accepts whole numbers only. `props.unit` is shown after the value.
 */
export const numberFieldType: FieldTypeCore<number | null> = {
  type: 'number',
  label: 'Number',
  emptyValue: null,
  defaultProps: { control: 'input', integer: false },
  propsSchema: z.strictObject({
    step: z.number().positive().optional(),
    control: z.enum(['input', 'slider']).optional(),
    integer: z.boolean().meta({ title: 'Integer only' }).optional(),
    unit: z.string().optional(),
  }),
  // Locale-neutral on purpose; replace `toText` for locale formatting.
  toText: valueToText,
  validate: (value, field, context) => {
    const messages = context?.messages ?? defaultCoreMessages;
    if (!isFiniteNumber(value)) return messages.notANumber(field);
    return resolveFieldProps(numberFieldType, field).integer === true && !Number.isInteger(value) ? messages.notAnInteger(field) : undefined;
  },
  checkField: (field) => {
    const props = resolveFieldProps(numberFieldType, field);
    const issues: FieldCheckIssue[] = [];
    if (props.control === 'slider') {
      const { min, max } = field.validation ?? {};
      for (const [name, bound] of [['min', min], ['max', max]] as const) {
        if (!isFiniteNumber(bound)) {
          issues.push({ path: ['validation', name], message: `A slider needs validation.${name}`, severity: 'error' });
        }
      }
      if (isFiniteNumber(min) && isFiniteNumber(max) && min > max) {
        issues.push({ path: ['validation', 'max'], message: 'validation.min must not be greater than validation.max', severity: 'error' });
      }
    }
    if (props.integer === true && typeof props.step === 'number' && !Number.isInteger(props.step)) {
      issues.push({ path: ['props', 'step'], message: 'step is not a whole number, but integer only allows whole numbers', severity: 'warning' });
    }
    return issues;
  },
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
  validate: (value, field, context) => {
    const invalid = () => (context?.messages ?? defaultCoreMessages).invalidOption(field);
    const option = getSelectOptions(field.props).find((candidate) => candidate.value === value);
    if (!option) return invalid();
    return isSelectOptionEnabled(option, context?.form) ? undefined : (option.disabledMessage ?? invalid());
  },
};

/**
 * `props` of the date types: optional inclusive bounds, each a valid value of the
 * type's own format, with `min` not after `max`.
 */
function boundsSchema(isValid: (value: unknown) => value is string, shape: string) {
  const bound = z.string().refine(isValid, `Must be a valid ${shape}`);
  return z
    .strictObject({ min: bound.optional(), max: bound.optional() })
    .refine((props) => !isValid(props.min) || !isValid(props.max) || props.min <= props.max, {
      message: 'min must not be after max',
      path: ['max'],
    });
}

interface DateTypeOptions {
  type: string;
  label: string;
  /** The stored format, for the `props` messages. */
  shape: string;
  isValid: (value: unknown) => value is string;
  /** The catalog entry for a value that isn't valid. */
  invalid: 'invalidDate' | 'invalidDateTime';
}

/**
 * A date type: a string in a fixed, zero-padded format (or `null`), checked
 * against `props.min` and `props.max` by comparing strings, which is time order
 * for values of the same format. Text output is the stored string.
 */
function createDateType({ type, label, shape, isValid, invalid }: DateTypeOptions): FieldTypeCore<string | null> {
  return {
    type,
    label,
    emptyValue: null,
    propsSchema: boundsSchema(isValid, shape),
    // Only nothing and `''` are empty. The default also counts `[]`, which would let an array through as "no date".
    isEmpty: (value) => value === null || value === undefined || value === '',
    toText: valueToText,
    validate: (value, field, context) => {
      const messages = context?.messages ?? defaultCoreMessages;
      if (!isValid(value)) return messages[invalid](field);
      const { min, max } = readBounds(field.props, isValid);
      if (min !== undefined && value < min) return messages.dateMin(min, field);
      if (max !== undefined && value > max) return messages.dateMax(max, field);
      return undefined;
    },
  };
}

/** A calendar date, `YYYY-MM-DD`. */
export const dateFieldType = createDateType({
  type: 'date',
  label: 'Date',
  shape: 'date (YYYY-MM-DD)',
  isValid: isValidDate,
  invalid: 'invalidDate',
});

/** A local date and time with no timezone, `YYYY-MM-DDTHH:mm`, as a `datetime-local` control produces it. */
export const datetimeFieldType = createDateType({
  type: 'datetime',
  label: 'Date and time',
  shape: 'date and time (YYYY-MM-DDTHH:mm)',
  isValid: isValidDateTime,
  invalid: 'invalidDateTime',
});

/**
 * The answer of a `date-range` field: both ends as `YYYY-MM-DD`, or both `null`.
 * Stored data is untrusted, so validation checks the shape rather than trusting this type.
 */
export interface DateRangeValue {
  start: string | null;
  end: string | null;
}

/** An object with exactly the own keys `start` and `end`; any other key makes it a different kind of answer. */
function isRangeShape(value: unknown): value is Record<'start' | 'end', unknown> {
  return isPlainRecord(value) && Object.keys(value).length === 2 && Object.hasOwn(value, 'start') && Object.hasOwn(value, 'end');
}

const isBlankEnd = (end: unknown) => end === null || end === undefined || end === '';

/** Not answered: nothing at all, or both ends left blank. A range with extra keys is never empty, so it is reported. */
function isRangeEmpty(value: unknown): boolean {
  return value === null || value === undefined || (isRangeShape(value) && isBlankEnd(value.start) && isBlankEnd(value.end));
}

/**
 * A span of calendar days: `{ start, end }`, both `YYYY-MM-DD`, or both `null`.
 * One end alone is an error whether or not the field is required, and the end
 * may be the start day but not before it. `props.min` bounds the start and
 * `props.max` the end (so both ends lie within them). Text output is the ISO
 * interval, `2026-12-03/2026-12-10`.
 */
export const dateRangeFieldType: FieldTypeCore<DateRangeValue> = {
  type: 'date-range',
  label: 'Date range',
  emptyValue: { start: null, end: null },
  propsSchema: boundsSchema(isValidDate, 'date (YYYY-MM-DD)'),
  isEmpty: isRangeEmpty,
  toText: (value) => {
    if (isRangeEmpty(value)) return '';
    if (isRangeShape(value) && typeof value.start === 'string' && typeof value.end === 'string' && !isBlankEnd(value.start) && !isBlankEnd(value.end)) {
      return `${value.start}/${value.end}`;
    }
    return valueToText(value);
  },
  validate: (value, field, context) => {
    const messages = context?.messages ?? defaultCoreMessages;
    const isEnd = (end: unknown) => end === null || typeof end === 'string';
    if (!isRangeShape(value) || !isEnd(value.start) || !isEnd(value.end)) return messages.invalidRange(field);
    const hasStart = !isBlankEnd(value.start);
    const hasEnd = !isBlankEnd(value.end);
    if (hasStart !== hasEnd) return messages.incompleteRange(field);
    if (!hasStart) return undefined; // both blank: empty, and `required` has already had its say
    const { start, end } = value;
    if (!isValidDate(start) || !isValidDate(end)) return messages.invalidDate(field);
    if (start > end) return messages.endBeforeStart(field);
    // `start <= end`, so a start inside `min` puts the end inside it too, and an end inside `max` the start.
    const { min, max } = readBounds(field.props, isValidDate);
    if (min !== undefined && start < min) return messages.dateMin(min, field);
    if (max !== undefined && end > max) return messages.dateMax(max, field);
    return undefined;
  },
};

/** The built-in field types, without any UI. */
export const coreFieldTypes = [
  textFieldType,
  textareaFieldType,
  numberFieldType,
  checkboxFieldType,
  selectFieldType,
  dateFieldType,
  datetimeFieldType,
  dateRangeFieldType,
] as const;

/** A UI-free registry of the built-ins; enough for validation and text output on a server. */
export const coreRegistry = createRegistry<FieldTypeCore<any>>(coreFieldTypes); // eslint-disable-line @typescript-eslint/no-explicit-any
