// @vitest-environment node
import { coreRegistry, type FormDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import { serverRegistry } from './registry';
import { checkRepeatCounts, checkValueShapes, cleanAndValidate, pickFieldValues, VALUE_SHAPES } from './values';

const definition: FormDef = {
  id: 'example',
  version: 1,
  fields: [
    { id: 'contact.email', type: 'text', label: 'Email' },
    { id: 'count', type: 'number', label: 'Count' },
    { id: 'agree', type: 'checkbox', label: 'Agree' },
    { id: 'size', type: 'select', label: 'Size', props: { options: [{ value: 's', label: 'Small' }] } },
    { kind: 'repeat', id: 'items', itemLabel: 'Item', fields: [{ id: 'name', type: 'text', label: 'Name' }] },
  ],
};

describe('pickFieldValues', () => {
  it('keeps only the definition’s value paths, nested and inside items', () => {
    expect(
      pickFieldValues(definition, {
        contact: { email: 'a@example.com', phone: '123' },
        count: 2,
        extra: true,
        items: [{ name: 'One', secret: 'x' }, { name: 'Two' }],
      }),
    ).toEqual({ contact: { email: 'a@example.com' }, count: 2, items: [{ name: 'One' }, { name: 'Two' }] });
  });

  it('keeps empty items in place, and drops a group whose value is not a list', () => {
    expect(pickFieldValues(definition, { items: [{}, { name: 'Two' }] })).toEqual({ items: [{}, { name: 'Two' }] });
    expect(pickFieldValues(definition, { items: 'not a list' })).toEqual({});
  });
});

describe('checkValueShapes', () => {
  it('reports each value of the wrong JavaScript type by its path', () => {
    expect(
      checkValueShapes(definition, { contact: { email: 1 }, count: '2', agree: 'yes', size: 3, items: [{ name: null }] }),
    ).toEqual({
      'contact.email': expect.any(String),
      count: expect.any(String),
      agree: expect.any(String),
      size: expect.any(String),
      'items[0].name': expect.any(String),
    });
  });

  it('accepts a file as a reference or null, and refuses a malformed or oversized one', () => {
    const files: FormDef = { id: 'files', version: 1, fields: [{ id: 'scan', type: 'file', label: 'Scan' }] };
    const ref = { id: 'f_1', name: 'report.pdf', size: 10, type: 'application/pdf' };
    expect(checkValueShapes(files, { scan: ref })).toEqual({});
    expect(checkValueShapes(files, { scan: null })).toEqual({});
    for (const bad of ['report.pdf', { ...ref, extra: 1 }, { ...ref, name: 'x'.repeat(5_000_000) }, { ...ref, id: 'x'.repeat(5_000_000) }, { ...ref, type: 'x'.repeat(300) }]) {
      expect(checkValueShapes(files, { scan: bad })).toEqual({ scan: expect.any(String) });
    }
  });

  it('accepts a searchable select’s value or null, and refuses "" and non-strings', () => {
    const model: FormDef = { id: 'm', version: 1, fields: [{ id: 'model', type: 'searchable-select', label: 'Model', props: { options: [{ value: 'a', label: 'A' }] } }] };
    expect(checkValueShapes(model, { model: 'a' })).toEqual({});
    expect(checkValueShapes(model, { model: null })).toEqual({});
    for (const bad of ['', 1, true, ['a'], { value: 'a' }]) expect(checkValueShapes(model, { model: bad })).toEqual({ model: expect.any(String) });
  });

  it('checks a searchable select’s value against its options, with the library’s message', () => {
    const model: FormDef = { id: 'm', version: 1, fields: [{ id: 'model', type: 'searchable-select', label: 'Model', required: true, props: { options: [{ value: 'a', label: 'A' }] } }] };
    expect(cleanAndValidate(model, { model: 'a' }, serverRegistry)).toEqual({ ok: true, values: { model: 'a' } });
    expect(cleanAndValidate(model, { model: 'A' }, serverRegistry)).toEqual({ ok: false, fieldErrors: { model: 'Choose one of the listed options' } });
    expect(cleanAndValidate(model, { model: null }, serverRegistry)).toMatchObject({ ok: false, fieldErrors: { model: expect.any(String) } });
  });

  it('accepts a user picker’s id or null, and refuses anything else', () => {
    const picker: FormDef = { id: 'p', version: 1, fields: [{ id: 'who', type: 'user-picker', label: 'Who' }] };
    expect(checkValueShapes(picker, { who: 3 })).toEqual({});
    expect(checkValueShapes(picker, { who: null })).toEqual({});
    for (const bad of ['3', '', 0, -1, 1.5, true, [3], { id: 3 }, Number.NaN]) expect(checkValueShapes(picker, { who: bad })).toEqual({ who: expect.any(String) });
  });

  it('checks a user picker’s id exists, after the form’s own rules, and fails closed with no directory', () => {
    const picker: FormDef = { id: 'p', version: 1, fields: [{ id: 'who', type: 'user-picker', label: 'Who', required: true }] };
    const known = { userExists: (id: number) => id === 3, file: () => undefined };
    expect(cleanAndValidate(picker, { who: 3 }, serverRegistry, known)).toEqual({ ok: true, values: { who: 3 } });
    expect(cleanAndValidate(picker, { who: 4 }, serverRegistry, known)).toEqual({ ok: false, fieldErrors: { who: 'This user no longer exists. Choose another' } });
    // `required` is reported first; the reference check never runs on a form that already fails.
    expect(cleanAndValidate(picker, { who: null }, serverRegistry, known)).toEqual({ ok: false, fieldErrors: { who: 'This field is required' } });
    expect(cleanAndValidate(picker, { who: 3 }, serverRegistry)).toMatchObject({ ok: false, fieldErrors: { who: expect.any(String) } });
  });

  it('refuses a field type with no shape, with or without a value, instead of letting it through', () => {
    const odd: FormDef = { id: 'odd', version: 1, fields: [{ id: 'm', type: 'mystery', label: 'M', required: true }] };
    expect(checkValueShapes(odd, { m: { nested: [1] } })).toEqual({ m: expect.any(String) });
    expect(checkValueShapes(odd, {})).toEqual({ m: expect.any(String) });
  });

  it('knows a shape for every field type the server registry validates', () => {
    expect(serverRegistry.list().map((type) => type.type).filter((type) => !Object.hasOwn(VALUE_SHAPES, type))).toEqual([]);
  });

  it('refuses "" for a select, which is not its empty value (null is)', () => {
    expect(checkValueShapes(definition, { size: '' })).toEqual({ size: 'This answer has the wrong type of value' });
  });

  it('accepts each type’s own empty value, and missing values', () => {
    expect(checkValueShapes(definition, { contact: { email: '' }, count: null, agree: false, size: null, items: [{}] })).toEqual({});
  });
});

describe('checkRepeatCounts', () => {
  it('refuses more items than the library reads, rather than dropping the rest', () => {
    expect(checkRepeatCounts(definition, { items: Array.from({ length: 101 }, () => ({})) })).toEqual({ items: expect.any(String) });
    expect(checkRepeatCounts(definition, { items: Array.from({ length: 100 }, () => ({})) })).toEqual({});
  });
});

/** A form with the three date types: a bounded date, a datetime, and a required range, plus a range inside a repeating group. */
const dateForm: FormDef = {
  id: 'trip',
  version: 1,
  fields: [
    { id: 'arrival', type: 'date', label: 'Arrival', props: { min: '2026-12-01', max: '2026-12-31' } },
    { id: 'slot', type: 'datetime', label: 'Slot' },
    { id: 'stay', type: 'date-range', label: 'Stay', required: true, props: { min: '2026-12-01', max: '2026-12-31' } },
    { id: 'awayFlag', type: 'checkbox', label: 'Away' },
    { id: 'awayDates', type: 'date-range', label: 'Away dates', required: true, showIf: { field: 'awayFlag', equals: true } },
    { kind: 'repeat', id: 'trips', itemLabel: 'Trip', fields: [{ id: 'dates', type: 'date-range', label: 'Dates' }] },
  ],
};

describe('the value shapes of the date types', () => {
  it('accept a non-empty string or null for a date and a datetime, and nothing else', () => {
    for (const type of ['date', 'datetime']) {
      const shape = VALUE_SHAPES[type]!;
      expect([shape('2026-12-03'), shape(null)], type).toEqual([true, true]);
      expect([shape(''), shape(42), shape(true), shape({}), shape(['2026-12-03']), shape(undefined)], type).toEqual([false, false, false, false, false, false]);
    }
  });

  it('accept a select answer that is a non-empty string or null, never ""', () => {
    const shape = VALUE_SHAPES['select']!;
    expect([shape('s'), shape(null)]).toEqual([true, true]);
    expect([shape(''), shape(3), shape(false), shape(undefined)]).toEqual([false, false, false, false]);
  });

  it('accept a range of exactly start and end, each a non-empty string or null', () => {
    const shape = VALUE_SHAPES['date-range']!;
    expect(shape({ start: '2026-12-03', end: '2026-12-10' })).toBe(true);
    expect(shape({ start: null, end: null })).toBe(true);
    expect(shape({ start: '2026-12-03', end: null })).toBe(true);
  });

  it.each([
    ['an empty start', { start: '', end: null }],
    ['an empty end', { start: null, end: '' }],
    ['an empty start and end', { start: '', end: '' }],
    ['an empty end next to a real start', { start: '2026-12-03', end: '' }],
  ])('refuse a range with %s', (_name, value) => {
    expect(VALUE_SHAPES['date-range']!(value)).toBe(false);
  });

  it.each([
    ['null', null],
    ['a string', '2026-12-03/2026-12-10'],
    ['an array', ['2026-12-03', '2026-12-10']],
    ['an empty object', {}],
    ['only a start', { start: '2026-12-03' }],
    ['only an end', { end: '2026-12-03' }],
    ['an extra key', { start: '2026-12-03', end: '2026-12-10', extra: 1 }],
    ['other keys instead', { from: '2026-12-03', to: '2026-12-10' }],
    ['a numeric end', { start: '2026-12-03', end: 10 }],
    ['an object end', { start: '2026-12-03', end: { day: 10 } }],
    ['a __proto__ key', JSON.parse('{"start":"2026-12-03","end":"2026-12-10","__proto__":{"polluted":true}}')],
    ['a __proto__ key in place of end', JSON.parse('{"start":"2026-12-03","__proto__":{"polluted":true}}')],
  ])('refuse a range that is %s', (_name, value) => {
    expect(VALUE_SHAPES['date-range']!(value)).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('report each wrong shape by its path, including inside the items of a repeating group', () => {
    expect(
      checkValueShapes(dateForm, { arrival: 5, slot: {}, stay: 'x', awayDates: [1], trips: [{ dates: { start: 1, end: null } }] }),
    ).toEqual({
      arrival: expect.any(String),
      slot: expect.any(String),
      stay: expect.any(String),
      awayDates: expect.any(String),
      'trips[0].dates': expect.any(String),
    });
  });

  it('refuse "" for a date, a datetime and either end of a range, by path, as the wrong type of value', () => {
    expect(
      checkValueShapes(dateForm, {
        arrival: '',
        slot: '',
        stay: { start: '', end: '' },
        trips: [{ dates: { start: null, end: null } }, { dates: { start: '2026-01-01', end: '' } }],
      }),
    ).toEqual({
      arrival: 'This answer has the wrong type of value',
      slot: 'This answer has the wrong type of value',
      stay: 'This answer has the wrong type of value',
      'trips[1].dates': 'This answer has the wrong type of value',
    });
  });
});

describe('cleanAndValidate with the date types', () => {
  const answers = { arrival: '2026-12-03', slot: '2026-12-03T14:30', stay: { start: '2026-12-03', end: '2026-12-10' } };
  const check = (values: unknown) => cleanAndValidate(dateForm, values, serverRegistry);

  it('keeps valid answers whole, a range included, with a range inside an item', () => {
    const trips = [{ dates: { start: '2026-01-01', end: '2026-01-05' } }, { dates: { start: null, end: null } }];
    expect(check({ ...answers, trips })).toEqual({ ok: true, values: { ...answers, trips } });
  });

  it('drops keys that are not fields, and the hidden range with its answer', () => {
    expect(check({ ...answers, extra: 1, awayFlag: false, awayDates: { start: '2026-12-03', end: '2026-12-04' } })).toEqual({
      ok: true,
      values: { ...answers, awayFlag: false },
    });
  });

  it('checks the format, the order, the bounds and completeness with the library’s own messages', () => {
    const errors = (patch: Record<string, unknown>) => {
      const result = check({ ...answers, ...patch });
      return result.ok ? {} : result.fieldErrors;
    };
    expect(errors({ arrival: '2023-02-29' })).toEqual({ arrival: 'Enter a valid date' });
    expect(errors({ arrival: '2026-11-30' })).toEqual({ arrival: 'Must be on or after 2026-12-01' });
    expect(errors({ slot: '2026-12-03T14:30:00' })).toEqual({ slot: 'Enter a valid date and time' });
    expect(errors({ stay: { start: '2026-12-10', end: '2026-12-03' } })).toEqual({ stay: 'The end date must not be before the start date' });
    expect(errors({ stay: { start: '2026-12-03', end: null } })).toEqual({ stay: 'Enter both a start date and an end date' });
    expect(errors({ stay: { start: '2026-12-03', end: '2027-01-02' } })).toEqual({ stay: 'Must be on or before 2026-12-31' });
    expect(errors({ stay: { start: null, end: null } })).toEqual({ stay: 'This field is required' });
    expect(errors({ trips: [{ dates: { start: '2026-01-05', end: '2026-01-01' } }] })).toEqual({
      'trips[0].dates': 'The end date must not be before the start date',
    });
  });

  it('requires a shown range and ignores a hidden one', () => {
    expect(check({ ...answers, awayFlag: true })).toEqual({ ok: false, fieldErrors: { awayDates: 'This field is required' } });
    // Hidden, a wrong range is not even looked at; shown, it is.
    expect(check({ ...answers, awayFlag: false, awayDates: { start: '2026-12-10', end: '2026-12-03' } })).toMatchObject({ ok: true });
    expect(check({ ...answers, awayFlag: true, awayDates: { start: '2026-12-10', end: '2026-12-03' } })).toEqual({
      ok: false,
      fieldErrors: { awayDates: 'The end date must not be before the start date' },
    });
  });

  it('refuses a wrong shape before the library’s rules, so a hostile range is never validated', () => {
    const hostile = JSON.parse('{"start":"2026-12-03","end":"2026-12-10","__proto__":{"polluted":true}}');
    expect(check({ ...answers, stay: hostile })).toEqual({ ok: false, fieldErrors: { stay: 'This answer has the wrong type of value' } });
    expect(check({ ...answers, stay: { start: '2026-12-03', end: '2026-12-10', extra: 1 } })).toEqual({
      ok: false,
      fieldErrors: { stay: 'This answer has the wrong type of value' },
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('cleanAndValidate', () => {
  it('rejects anything but an object', () => {
    expect(cleanAndValidate(definition, ['x'], coreRegistry)).toMatchObject({ ok: false });
  });

  it('returns the cleaned values when they are valid', () => {
    expect(cleanAndValidate(definition, { size: 's', other: 1 }, coreRegistry)).toEqual({ ok: true, values: { size: 's' } });
  });
});
