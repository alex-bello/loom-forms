/**
 * Date and time strings for the built-in `date`, `datetime` and `date-range`
 * types. Everything here is plain string and number logic: `Date` is never
 * used, so the results cannot depend on the runtime's timezone or locale.
 *
 * The formats are fixed-width and zero-padded, so two valid values of the same
 * format compare in time order when compared as strings (code-unit order).
 */

/** The built-in field types whose values are dates; `validation.min` / `max` never apply to them. */
export const DATE_FIELD_TYPES: readonly string[] = ['date', 'datetime', 'date-range'];

/**
 * Whether a field type name is one of the built-in date types. It goes by name,
 * so a type that replaces `date`, `datetime` or `date-range` counts too.
 */
export function isDateFieldType(type: string): boolean {
  return DATE_FIELD_TYPES.includes(type);
}

// `$` without the `m` flag only matches at the very end, so "2026-12-03\n" is refused.
const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const DATE_TIME = /^([0-9]{4}-[0-9]{2}-[0-9]{2})T([0-9]{2}):([0-9]{2})$/;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** A `YYYY-MM-DD` date that exists in the calendar: years 0001–9999, leap years included. */
export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  return day <= (month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1]!);
}

/** A `YYYY-MM-DDTHH:mm` local date and time: a valid date, hours 00–23, minutes 00–59, no seconds or zone. */
export function isValidDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_TIME.exec(value);
  if (!match) return false;
  return isValidDate(match[1]) && Number(match[2]) <= 23 && Number(match[3]) <= 59;
}

/**
 * `props.min` and `props.max` as far as they are valid values of the type's own
 * format. Anything else is left out: `checkDefinition` reports it, and
 * validation does not trip over a bound the author got wrong.
 */
export function readBounds(
  props: Record<string, unknown> | undefined,
  isValid: (value: unknown) => value is string,
): { min?: string; max?: string } {
  const min = props?.min;
  const max = props?.max;
  return { ...(isValid(min) ? { min } : {}), ...(isValid(max) ? { max } : {}) };
}
