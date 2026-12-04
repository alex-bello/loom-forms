import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { coreRegistry, dateFieldType, datetimeFieldType } from './builtins';
import * as core from './index';
import { isDateFieldType, isValidDate, isValidDateTime, readBounds } from './dates';
import { checkDefinition } from './registry';
import { parseFormDef, type FieldDef, type FormDef } from './schema';
import { renderMarkdown } from './markdown';
import { renderText } from './text';
import { validateField, validateForm } from './validation';

const date = (props?: Record<string, unknown>, extra: Partial<FieldDef> = {}): FieldDef => ({
  id: 'arrival',
  type: 'date',
  label: 'Arrival',
  ...(props ? { props } : {}),
  ...extra,
});
const datetime = (props?: Record<string, unknown>, extra: Partial<FieldDef> = {}): FieldDef => ({
  id: 'slot',
  type: 'datetime',
  label: 'Slot',
  ...(props ? { props } : {}),
  ...extra,
});

describe('isDateFieldType', () => {
  it.each(['date', 'datetime', 'date-range'])('is true for %s', (type) => {
    expect(isDateFieldType(type)).toBe(true);
  });

  it.each(['text', 'textarea', 'number', 'checkbox', 'select', 'Date', 'date-range ', 'time', '', 'constructor', 'toString'])('is false for %j', (type) => {
    expect(isDateFieldType(type)).toBe(false);
  });

  it('is exported from the package, and the list behind it is not', () => {
    expect(core.isDateFieldType).toBe(isDateFieldType);
    expect(core).not.toHaveProperty('DATE_FIELD_TYPES');
  });
});

describe('isValidDate', () => {
  it.each(['2026-12-03', '0001-01-01', '9999-12-31', '2024-02-29', '2000-02-29', '2026-01-31', '2026-04-30'])('accepts %s', (value) => {
    expect(isValidDate(value)).toBe(true);
  });

  it.each([
    '2023-02-29', // not a leap year
    '1900-02-29', // divisible by 100 but not 400
    '2026-02-30',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-12-00',
    '2026-12-32',
    '0000-01-01',
    '2026-1-3',
    '26-12-03',
    '2026/12/03',
    '2026-12-03 ',
    ' 2026-12-03',
    '2026-12-03\n', // `$` must not match before a trailing newline
    '2026-12-03T10:00',
    '٢٠٢٦-١٢-٠٣', // non-ASCII digits
    '',
    'banana',
  ])('rejects %j', (value) => {
    expect(isValidDate(value)).toBe(false);
  });

  it.each([42, null, undefined, true, {}, [], ['2026-12-03']])('rejects the non-string %j', (value) => {
    expect(isValidDate(value)).toBe(false);
  });
});

describe('isValidDateTime', () => {
  it.each(['2026-12-03T14:30', '2026-12-03T00:00', '2026-12-03T23:59', '2024-02-29T12:00'])('accepts %s', (value) => {
    expect(isValidDateTime(value)).toBe(true);
  });

  it.each([
    '2026-12-03T24:00',
    '2026-12-03T14:60',
    '2026-12-03T14:30:00', // no seconds
    '2026-12-03T14:30Z', // no zone
    '2026-12-03T14:30+01:00',
    '2026-12-03 14:30', // the separator is a T
    '2026-12-03t14:30',
    '2026-12-03T4:30',
    '2023-02-29T12:00',
    '2026-12-03',
    '2026-12-03T14:30\n',
    '',
  ])('rejects %j', (value) => {
    expect(isValidDateTime(value)).toBe(false);
  });

  it('rejects values that are not strings', () => {
    expect(isValidDateTime(42)).toBe(false);
    expect(isValidDateTime(null)).toBe(false);
  });
});

describe('readBounds', () => {
  it('reads valid bounds and leaves out anything else', () => {
    expect(readBounds({ min: '2026-01-01', max: '2026-12-31' }, isValidDate)).toEqual({ min: '2026-01-01', max: '2026-12-31' });
    expect(readBounds({ min: 'banana', max: 5 }, isValidDate)).toEqual({});
    expect(readBounds({ min: '2026-01-01T10:00' }, isValidDate)).toEqual({});
    expect(readBounds(undefined, isValidDate)).toEqual({});
  });
});

describe('the date type', () => {
  const run = (field: FieldDef, value: unknown) => validateField(field, value, coreRegistry);

  it('is a built-in with an empty value of null', () => {
    expect(coreRegistry.get('date')).toBe(dateFieldType);
    expect(dateFieldType.emptyValue).toBeNull();
    expect(dateFieldType.label).toBe('Date');
  });

  it('accepts valid dates and empty values', () => {
    expect(run(date(), '2024-02-29')).toBeUndefined();
    expect(run(date(), null)).toBeUndefined();
    expect(run(date(), '')).toBeUndefined();
  });

  it('reports a value that is not a valid date', () => {
    for (const value of ['2023-02-29', '2026-13-01', 'banana', '2026-12-03T10:00', 42, true, {}, ['2026-12-03']]) {
      expect(run(date(), value), JSON.stringify(value)).toBe('Enter a valid date');
    }
  });

  it('requires a value when required, before looking at its format', () => {
    expect(run(date(undefined, { required: true }), null)).toBe('This field is required');
    expect(run(date(undefined, { required: true }), '')).toBe('This field is required');
    expect(run(date(undefined, { required: true }), 'banana')).toBe('Enter a valid date');
  });

  it('counts only nothing and an empty string as not answered, so an array is reported rather than let through', () => {
    for (const field of [date(), datetime()]) {
      expect([null, undefined, ''].map((value) => dateFieldType.isEmpty!(value as never)), field.type).toEqual([true, true, true]);
      expect(run(field, [])).toBe(field.type === 'date' ? 'Enter a valid date' : 'Enter a valid date and time');
      expect(run({ ...field, required: true }, [])).toBe(field.type === 'date' ? 'Enter a valid date' : 'Enter a valid date and time');
    }
    expect(datetimeFieldType.isEmpty!(null)).toBe(true);
    expect(dateFieldType.isEmpty!([] as never)).toBe(false);
    expect(dateFieldType.isEmpty!('2026-12-03')).toBe(false);
  });

  it('keeps both bounds inclusive', () => {
    const field = date({ min: '2026-12-01', max: '2026-12-31' });
    expect(run(field, '2026-12-01')).toBeUndefined();
    expect(run(field, '2026-12-31')).toBeUndefined();
    expect(run(field, '2026-11-30')).toBe('Must be on or after 2026-12-01');
    expect(run(field, '2027-01-01')).toBe('Must be on or before 2026-12-31');
  });

  it('compares across month and year boundaries in time order', () => {
    const field = date({ min: '2026-09-09', max: '2026-10-01' });
    expect(run(field, '2026-09-10')).toBeUndefined(); // zero-padding keeps "09" and "10" in time order as text
    expect(run(field, '2025-12-31')).toBe('Must be on or after 2026-09-09');
  });

  it('works with a single bound', () => {
    expect(run(date({ min: '2026-12-01' }), '2099-01-01')).toBeUndefined();
    expect(run(date({ max: '2026-12-01' }), '1999-01-01')).toBeUndefined();
  });

  it('ignores a malformed bound instead of failing every answer', () => {
    expect(run(date({ min: 'banana', max: '2026-12-31T10:00' }), '2026-12-03')).toBeUndefined();
  });

  it('translates its messages', () => {
    const messages = { invalidDate: () => 'Ungültig', dateMin: (min: string) => `ab ${min}` };
    expect(validateField(date(), 'x', coreRegistry, messages)).toBe('Ungültig');
    expect(validateField(date({ min: '2026-12-01' }), '2026-11-01', coreRegistry, messages)).toBe('ab 2026-12-01');
  });

  it('prints the stored string as text and leaves empty answers out', () => {
    const def: FormDef = { id: 'f', version: 1, fields: [date(), { id: 'other', type: 'date', label: 'Other' }] };
    expect(renderText(def, { arrival: '2026-12-03', other: null }, coreRegistry)).toBe('Arrival: 2026-12-03');
    expect(renderMarkdown(def, { arrival: '2026-12-03' }, coreRegistry)).toContain('- **Arrival:** 2026-12-03');
  });

  it('prints a malformed stored value as it is, so no answer is dropped', () => {
    expect(dateFieldType.toText('banana', date())).toBe('banana');
    expect(dateFieldType.toText(42 as unknown as string, date())).toBe('42');
    expect(dateFieldType.toText(null, date())).toBe('');
  });
});

describe('the datetime type', () => {
  const run = (field: FieldDef, value: unknown) => validateField(field, value, coreRegistry);

  it('is a built-in with an empty value of null', () => {
    expect(coreRegistry.get('datetime')).toBe(datetimeFieldType);
    expect(datetimeFieldType.emptyValue).toBeNull();
    expect(datetimeFieldType.label).toBe('Date and time');
  });

  it('accepts valid values and empty values', () => {
    expect(run(datetime(), '2026-12-03T14:30')).toBeUndefined();
    expect(run(datetime(), null)).toBeUndefined();
  });

  it('reports a value that is not a valid date and time', () => {
    for (const value of ['2026-12-03', '2026-12-03T24:00', '2026-12-03T14:30:00', '2026-12-03T14:30Z', '2026-12-03 14:30', 42]) {
      expect(run(datetime(), value), JSON.stringify(value)).toBe('Enter a valid date and time');
    }
  });

  it('keeps both bounds inclusive, to the minute', () => {
    const field = datetime({ min: '2026-12-03T09:00', max: '2026-12-03T17:00' });
    expect(run(field, '2026-12-03T09:00')).toBeUndefined();
    expect(run(field, '2026-12-03T17:00')).toBeUndefined();
    expect(run(field, '2026-12-03T08:59')).toBe('Must be on or after 2026-12-03T09:00');
    expect(run(field, '2026-12-03T17:01')).toBe('Must be on or before 2026-12-03T17:00');
  });

  it('prints the stored string, with its T, as text', () => {
    const def: FormDef = { id: 'f', version: 1, fields: [datetime()] };
    expect(renderText(def, { slot: '2026-12-03T14:30' }, coreRegistry)).toBe('Slot: 2026-12-03T14:30');
  });
});

describe('props of the date types', () => {
  const props = (type: 'date' | 'datetime', value: unknown) => coreRegistry.get(type)!.propsSchema!.safeParse(value);

  it('accepts no props, one bound, or both', () => {
    expect(props('date', {}).success).toBe(true);
    expect(props('date', { min: '2026-01-01' }).success).toBe(true);
    expect(props('date', { min: '2026-01-01', max: '2026-01-01' }).success).toBe(true);
    expect(props('datetime', { max: '2026-12-03T17:00' }).success).toBe(true);
  });

  it('refuses a bound of the wrong format, unknown props, and min after max', () => {
    expect(props('date', { min: '2026-01-01T10:00' }).success).toBe(false);
    expect(props('datetime', { min: '2026-01-01' }).success).toBe(false);
    expect(props('date', { min: 'banana' }).success).toBe(false);
    expect(props('date', { step: 1 }).success).toBe(false);
    const reversed = props('date', { min: '2026-12-31', max: '2026-12-01' });
    expect(reversed.success).toBe(false);
    expect(!reversed.success && reversed.error.issues[0]).toMatchObject({ path: ['max'], message: 'min must not be after max' });
  });

  it('is reported by checkDefinition with the path of the offending prop', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [date({ min: 'banana' }), datetime({ min: '2026-12-03T17:00', max: '2026-12-03T09:00' })],
    };
    expect(checkDefinition(def, coreRegistry).map((issue) => `${issue.severity} ${issue.path}: ${issue.message}`)).toEqual([
      'error fields[0].props.min: Must be a valid date (YYYY-MM-DD)',
      'error fields[1].props.max: min must not be after max',
    ]);
  });

  it('is generated for the builder as two optional text settings', () => {
    const schema = coreRegistry.get('date')!.propsSchema!;
    expect(schema.safeParse({ min: '2026-01-01' }).success).toBe(true);
  });
});

describe('validation.min and validation.max on the date types', () => {
  it('warns, since they only compare numbers, and says where the bounds go', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [date(undefined, { validation: { min: 1, max: 2 } }), datetime(undefined, { validation: { min: 3 } }), { id: 'n', type: 'number', validation: { min: 1 } }],
    };
    expect(checkDefinition(def, coreRegistry).map((issue) => `${issue.severity} ${issue.path}: ${issue.message}`)).toEqual([
      'warning fields[0].validation.min: "min" does not apply to a date field; use props.min',
      'warning fields[0].validation.max: "max" does not apply to a date field; use props.max',
      'warning fields[1].validation.min: "min" does not apply to a datetime field; use props.min',
    ]);
  });

  it('does not change how a date is validated', () => {
    expect(validateField(date(undefined, { validation: { min: 100 } }), '2026-12-03', coreRegistry)).toBeUndefined();
  });
});

describe('a form with date fields', () => {
  it('parses, and validates every field in definition order', () => {
    const def: FormDef = {
      id: 'trip',
      version: 1,
      fields: [date({ min: '2026-12-01' }, { required: true }), datetime(), { id: 'note', type: 'text' }],
    };
    expect(parseFormDef(def).success).toBe(true);
    expect(validateForm(def, { arrival: '2026-11-30', slot: 'later', note: 'x' }, coreRegistry)).toEqual({
      arrival: 'Must be on or after 2026-12-01',
      slot: 'Enter a valid date and time',
    });
    expect(validateForm(def, { arrival: '2026-12-01', slot: null }, coreRegistry)).toEqual({});
  });
});

/** The values every check below runs, so the same answers come out whatever the timezone. */
function runChecks() {
  const field = date({ min: '2024-02-28', max: '2024-03-01' });
  const stamp = datetime({ min: '2026-03-29T01:30', max: '2026-10-25T01:30' }); // around the clock changes in Europe
  return [
    validateField(field, '2024-02-29', coreRegistry),
    validateField(field, '2024-02-27', coreRegistry),
    validateField(field, '2023-02-29', coreRegistry),
    validateField(stamp, '2026-03-29T02:30', coreRegistry), // a time that does not exist on that day in Europe
    validateField(stamp, '2026-10-25T01:30', coreRegistry),
    validateField(stamp, '2026-10-25T01:31', coreRegistry),
    isValidDate('2026-12-31'),
    isValidDateTime('2026-12-31T23:59'),
  ];
}

// Core has no Node types; these tests run in Node, where `process.env.TZ` sets the timezone.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

describe('timezones', () => {
  const expected = runChecks();
  const original = env.TZ;

  describe.each([
    ['UTC', 0],
    ['America/Los_Angeles', -480],
    ['Pacific/Kiritimati', 840],
  ])('in %s', (zone, winterOffsetMinutes) => {
    beforeAll(() => {
      env.TZ = zone;
    });
    afterAll(() => {
      if (original === undefined) delete env.TZ;
      else env.TZ = original;
    });

    it('is really running in that zone', () => {
      // `getTimezoneOffset` is the minutes to add to local time to reach UTC, so UTC+14 is -840.
      // (Compared with `===` because UTC gives -0, which `toBe` would tell apart from 0.)
      expect(new globalThis.Date(2026, 0, 15, 12).getTimezoneOffset() === -winterOffsetMinutes).toBe(true);
    });

    it('gives the same answers as everywhere else', () => {
      expect(runChecks()).toEqual(expected);
    });
  });
});

describe('the clock', () => {
  it('is never read: every check runs with Date replaced by something that throws', () => {
    const forbidden = () => {
      throw new Error('Date must not be used to check dates');
    };
    vi.stubGlobal('Date', Object.assign(forbidden, { now: forbidden, parse: forbidden, UTC: forbidden }));
    try {
      expect(() => runChecks()).not.toThrow();
      expect(() => dateFieldType.toText('2026-12-03', date())).not.toThrow();
      expect(() => checkDefinition({ id: 'f', version: 1, fields: [date({ min: '2026-01-01' })] }, coreRegistry)).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
