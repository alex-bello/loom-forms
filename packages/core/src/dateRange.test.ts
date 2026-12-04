import { describe, expect, it, vi } from 'vitest';
import { coreRegistry, dateRangeFieldType, type DateRangeValue } from './builtins';
import { getSubmittedValues } from './conditions';
import { createRegistry, checkDefinition } from './registry';
import { renderMarkdown } from './markdown';
import { parseFormDef, type FieldDef, type FormDef } from './schema';
import { getTextEntries, renderText } from './text';
import { validateField, validateForm } from './validation';
import { createRepeatItem, resolveInitialValues } from './values';

const range = (props?: Record<string, unknown>, extra: Partial<FieldDef> = {}): FieldDef => ({
  id: 'stay',
  type: 'date-range',
  label: 'Stay',
  ...(props ? { props } : {}),
  ...extra,
});
const run = (field: FieldDef, value: unknown) => validateField(field, value, coreRegistry);
const span = (start: string | null, end: string | null): DateRangeValue => ({ start, end });

describe('the date-range type', () => {
  it('is a built-in whose empty value has both ends null', () => {
    expect(coreRegistry.get('date-range')).toBe(dateRangeFieldType);
    expect(dateRangeFieldType.label).toBe('Date range');
    expect(dateRangeFieldType.emptyValue).toEqual({ start: null, end: null });
  });

  describe('isEmpty', () => {
    it.each([
      ['nothing at all', null],
      ['undefined', undefined],
      ['both ends null', span(null, null)],
      ['both ends empty strings', span('', '')],
      ['one null and one empty string', span(null, '')],
    ])('counts %s as empty', (_name, value) => {
      expect(dateRangeFieldType.isEmpty!(value as DateRangeValue)).toBe(true);
    });

    it.each([
      ['a start only', span('2026-12-03', null)],
      ['an end only', span(null, '2026-12-03')],
      ['a full range', span('2026-12-03', '2026-12-04')],
      ['an empty object, which is missing both keys', {}],
      ['blank ends plus another key', { start: null, end: null, extra: 1 }],
      ['a string', 'banana'],
      ['a number', 0],
      ['an array', []],
    ])('does not count %s as empty, so it is looked at', (_name, value) => {
      expect(dateRangeFieldType.isEmpty!(value as DateRangeValue)).toBe(false);
    });
  });

  describe('validation', () => {
    it('accepts a complete range, including a single day', () => {
      expect(run(range(), span('2026-12-03', '2026-12-10'))).toBeUndefined();
      expect(run(range(), span('2026-12-03', '2026-12-03'))).toBeUndefined();
      expect(run(range(), span('2024-02-28', '2024-02-29'))).toBeUndefined();
    });

    it('accepts an empty range unless required', () => {
      expect(run(range(), span(null, null))).toBeUndefined();
      expect(run(range(), span('', ''))).toBeUndefined();
      expect(run(range(), null)).toBeUndefined();
      expect(run(range(undefined, { required: true }), span(null, null))).toBe('This field is required');
      expect(run(range(undefined, { required: true }), span('', ''))).toBe('This field is required');
      expect(run(range(undefined, { required: true }), null)).toBe('This field is required');
    });

    it('reports one end alone, required or not, and says so rather than "required"', () => {
      for (const required of [false, true]) {
        const field = range(undefined, { required });
        expect(run(field, span('2026-12-03', null))).toBe('Enter both a start date and an end date');
        expect(run(field, span(null, '2026-12-03'))).toBe('Enter both a start date and an end date');
        expect(run(field, span('2026-12-03', ''))).toBe('Enter both a start date and an end date');
      }
    });

    it('reports an end before the start, and not the same day', () => {
      expect(run(range(), span('2026-12-10', '2026-12-03'))).toBe('The end date must not be before the start date');
      expect(run(range(), span('2026-12-03', '2026-12-02'))).toBe('The end date must not be before the start date');
    });

    it('reports an end that is not a valid date', () => {
      expect(run(range(), span('2026-02-30', '2026-03-01'))).toBe('Enter a valid date');
      expect(run(range(), span('2026-03-01', 'banana'))).toBe('Enter a valid date');
      expect(run(range(), span('2026-03-01', '2026-03-02T10:00'))).toBe('Enter a valid date');
    });

    it.each([
      ['a string', '2026-12-03/2026-12-10'],
      ['a number', 42],
      ['an array', ['2026-12-03', '2026-12-10']],
      ['an empty object', {}],
      ['only a start', { start: '2026-12-03' }],
      ['an extra key', { start: '2026-12-03', end: '2026-12-04', extra: true }],
      ['an extra key with blank ends', { start: null, end: null, extra: true }],
      ['a numeric end', { start: '2026-12-03', end: 4 }],
      ['an object end', { start: '2026-12-03', end: { day: 4 } }],
      ['a boolean', true],
    ])('reports %s as not a range', (_name, value) => {
      expect(run(range(), value)).toBe('Enter a valid date range');
    });

    it('does not accept an object with another prototype', () => {
      class Span {
        start = '2026-12-03';
        end = '2026-12-04';
      }
      expect(run(range(), new Span())).toBe('Enter a valid date range');
      expect(run(range(), new Map([['start', '2026-12-03']]))).toBe('Enter a valid date range');
    });

    it('keeps both bounds inclusive: min bounds the start and max the end', () => {
      const field = range({ min: '2026-12-01', max: '2026-12-31' });
      expect(run(field, span('2026-12-01', '2026-12-31'))).toBeUndefined();
      expect(run(field, span('2026-11-30', '2026-12-05'))).toBe('Must be on or after 2026-12-01');
      expect(run(field, span('2026-12-05', '2027-01-01'))).toBe('Must be on or before 2026-12-31');
      expect(run(field, span('2026-11-30', '2027-01-01'))).toBe('Must be on or after 2026-12-01');
    });

    it('fails a range wholly outside the bounds from either side', () => {
      const field = range({ min: '2026-12-01', max: '2026-12-31' });
      expect(run(field, span('2026-10-01', '2026-10-05'))).toBe('Must be on or after 2026-12-01');
      expect(run(field, span('2027-02-01', '2027-02-05'))).toBe('Must be on or before 2026-12-31');
    });

    it('works with one bound, and ignores a malformed one', () => {
      expect(run(range({ min: '2026-12-01' }), span('2026-12-02', '2099-01-01'))).toBeUndefined();
      expect(run(range({ max: '2026-12-01' }), span('1999-01-01', '2026-12-01'))).toBeUndefined();
      expect(run(range({ min: 'banana', max: 5 }), span('2026-12-02', '2026-12-03'))).toBeUndefined();
    });

    it('checks the shape before the dates, and the order before the bounds', () => {
      const field = range({ min: '2026-12-01' });
      expect(run(field, span('2026-11-30', '2026-11-01'))).toBe('The end date must not be before the start date');
    });

    it('translates its messages', () => {
      const messages = {
        invalidRange: () => 'a',
        incompleteRange: () => 'b',
        endBeforeStart: () => 'c',
        dateMin: (min: string) => `d ${min}`,
        dateMax: (max: string) => `e ${max}`,
      };
      const check = (field: FieldDef, value: unknown) => validateField(field, value, coreRegistry, messages);
      expect(check(range(), 'x')).toBe('a');
      expect(check(range(), span('2026-12-03', null))).toBe('b');
      expect(check(range(), span('2026-12-05', '2026-12-03'))).toBe('c');
      expect(check(range({ min: '2026-12-10' }), span('2026-12-05', '2026-12-06'))).toBe('d 2026-12-10');
      expect(check(range({ max: '2026-12-01' }), span('2026-12-05', '2026-12-06'))).toBe('e 2026-12-01');
    });
  });

  describe('text', () => {
    const def: FormDef = { id: 'f', version: 1, fields: [range(), { id: 'other', type: 'date-range', label: 'Other' }] };

    it('prints a complete range as an ISO interval and leaves empty answers out', () => {
      expect(renderText(def, { stay: span('2026-12-03', '2026-12-10'), other: span(null, null) }, coreRegistry)).toBe('Stay: 2026-12-03/2026-12-10');
      expect(renderMarkdown(def, { stay: span('2026-12-03', '2026-12-10') }, coreRegistry)).toContain('- **Stay:** 2026-12-03/2026-12-10');
    });

    it('is empty for an empty range, so the read-only views leave it out', () => {
      const [stay] = getTextEntries(def, { stay: span('', null) }, coreRegistry);
      expect(stay).toMatchObject({ text: '', empty: true });
      expect(getTextEntries(def, {}, coreRegistry)[0]).toMatchObject({ text: '', empty: true });
    });

    it('prints anything else as it is stored, so no answer is dropped', () => {
      expect(dateRangeFieldType.toText(span('2026-12-03', null), range())).toBe('{"start":"2026-12-03","end":null}');
      expect(dateRangeFieldType.toText('banana' as unknown as DateRangeValue, range())).toBe('banana');
      expect(dateRangeFieldType.toText({ start: 'x', end: 'y' }, range())).toBe('x/y');
      expect(dateRangeFieldType.toText({ start: '2026-12-03', end: '2026-12-04', extra: 1 } as DateRangeValue, range())).toBe(
        '{"start":"2026-12-03","end":"2026-12-04","extra":1}',
      );
    });
  });

  describe('props', () => {
    const props = (value: unknown) => dateRangeFieldType.propsSchema!.safeParse(value);

    it('takes the bounds of a date, and refuses anything else', () => {
      expect(props({}).success).toBe(true);
      expect(props({ min: '2026-01-01', max: '2026-12-31' }).success).toBe(true);
      expect(props({ min: '2026-12-31', max: '2026-01-01' }).success).toBe(false);
      expect(props({ min: '2026-01-01T10:00' }).success).toBe(false);
      expect(props({ step: 1 }).success).toBe(false);
    });

    it('warns that validation.min and max do not apply, and reports bad props', () => {
      const def: FormDef = {
        id: 'f',
        version: 1,
        fields: [range({ min: 'banana' }), range({}, { id: 'second', validation: { min: 1 } })],
      };
      expect(checkDefinition(def, coreRegistry).map((issue) => `${issue.severity} ${issue.path}: ${issue.message}`)).toEqual([
        'error fields[0].props.min: Must be a valid date (YYYY-MM-DD)',
        'warning fields[1].validation.min: "min" does not apply to a date-range field; use props.min',
      ]);
    });
  });
});

describe('a form with date ranges', () => {
  const def: FormDef = {
    id: 'trips',
    version: 1,
    fields: [
      { id: 'away', type: 'checkbox', label: 'Away?' },
      { id: 'stay', type: 'date-range', label: 'Stay', required: true, showIf: { field: 'away', equals: true } },
      { id: 'other', type: 'date-range', label: 'Other' },
      {
        kind: 'repeat',
        id: 'trips',
        itemLabel: 'Trip',
        fields: [
          { id: 'name', type: 'text', label: 'Name' },
          { id: 'dates', type: 'date-range', label: 'Dates', required: true, props: { min: '2026-01-01' } },
        ],
      },
    ],
  };

  it('parses', () => {
    expect(parseFormDef(def).success).toBe(true);
  });

  it('validates a range at the field’s own path, and inside the items of a repeating group', () => {
    expect(
      validateForm(
        def,
        {
          away: true,
          stay: span('2026-12-05', '2026-12-01'),
          trips: [{ name: 'a', dates: span('2026-02-01', '2026-02-03') }, { name: 'b', dates: span('2025-01-01', '2025-01-02') }, { name: 'c', dates: span(null, null) }],
        },
        coreRegistry,
      ),
    ).toEqual({
      stay: 'The end date must not be before the start date',
      'trips[1].dates': 'Must be on or after 2026-01-01',
      'trips[2].dates': 'This field is required',
    });
  });

  it('does not validate a hidden range, and leaves it out of what is submitted', () => {
    const values = { away: false, stay: span('2026-12-05', '2026-12-01'), other: span('2026-01-01', '2026-01-02'), trips: [] };
    expect(validateForm(def, values, coreRegistry)).toEqual({});
    expect(getSubmittedValues(def, values, coreRegistry)).toEqual({ away: false, other: span('2026-01-01', '2026-01-02'), trips: [] });
  });

  it('starts every range empty, with its own object', () => {
    const values = resolveInitialValues(def, coreRegistry);
    expect(values.stay).toEqual({ start: null, end: null });
    expect(values.other).toEqual({ start: null, end: null });
    expect(values.stay).not.toBe(values.other);
    expect(values.stay).not.toBe(dateRangeFieldType.emptyValue);
  });

  it('gives every item of a repeating group its own range', () => {
    const first = createRepeatItem(def.fields[3] as never, coreRegistry);
    const second = createRepeatItem(def.fields[3] as never, coreRegistry);
    expect(first.dates).toEqual({ start: null, end: null });
    expect(first.dates).not.toBe(second.dates);
    expect(first.dates).not.toBe(dateRangeFieldType.emptyValue);
    // Writing into one never shows up in another, or in the type itself.
    (first.dates as DateRangeValue).start = '2026-12-03';
    expect(second.dates).toEqual({ start: null, end: null });
    expect(dateRangeFieldType.emptyValue).toEqual({ start: null, end: null });
  });

  it('copies a field’s default range rather than sharing it with the definition', () => {
    const withDefault: FormDef = {
      id: 'd',
      version: 1,
      fields: [
        { id: 'one', type: 'date-range', defaultValue: span('2026-12-03', '2026-12-04') },
        { id: 'two', type: 'date-range', defaultValue: span('2026-12-03', '2026-12-04') },
      ],
    };
    const values = resolveInitialValues(withDefault, coreRegistry);
    expect(values.one).toEqual(span('2026-12-03', '2026-12-04'));
    expect(values.one).not.toBe((withDefault.fields[0] as FieldDef).defaultValue);
    const shared: FormDef = {
      id: 'd',
      version: 1,
      fields: [{ kind: 'repeat', id: 'r', fields: [{ id: 'when', type: 'date-range', defaultValue: span('2026-12-03', '2026-12-04') }] }],
    };
    const [a, b] = [createRepeatItem(shared.fields[0] as never, coreRegistry), createRepeatItem(shared.fields[0] as never, coreRegistry)];
    expect(a.when).toEqual(b.when);
    expect(a.when).not.toBe(b.when);
  });

  it('keeps values it is given, and fills only what is missing', () => {
    const given = span('2026-12-03', '2026-12-04');
    const values = resolveInitialValues(def, coreRegistry, { stay: given });
    expect(values.stay).toBe(given);
    expect(values.other).toEqual({ start: null, end: null });
  });
});

describe('copying defaults', () => {
  it('copies arrays and nested objects, and leaves other values (a Date, a Map, a class instance) as they are', () => {
    const stamp = new Date(0);
    const map = new Map([['a', 1]]);
    const emptyValue = { list: [{ n: 1 }], stamp, map };
    const custom = createRegistry([
      { type: 'odd', label: 'Odd', emptyValue, toText: () => '' },
    ]);
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'a', type: 'odd' },
        { id: 'b', type: 'odd' },
      ],
    };
    const values = resolveInitialValues(def, custom) as Record<string, typeof emptyValue>;
    expect(values.a).toEqual(emptyValue);
    expect(values.a).not.toBe(emptyValue);
    expect(values.a!.list).not.toBe(emptyValue.list);
    expect(values.a!.list[0]).not.toBe(emptyValue.list[0]);
    expect(values.a).not.toBe(values.b);
    expect(values.a!.stamp).toBe(stamp);
    expect(values.a!.map).toBe(map);
  });

  const withEmpty = (emptyValue: unknown) => {
    const registry = createRegistry([{ type: 'odd', label: 'Odd', emptyValue, toText: () => '' }]);
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'a', type: 'odd' },
        { id: 'b', type: 'odd' },
      ],
    };
    return resolveInitialValues(def, registry) as { a: any; b: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  it('does not throw on a value nested far deeper than anyone writes, and uses its depths past the limit as they are', () => {
    let deep: unknown = 'leaf';
    for (let level = 0; level < 200_000; level += 1) deep = [deep];
    let values: { a: unknown; b: unknown } | undefined;
    expect(() => {
      values = withEmpty(deep);
    }).not.toThrow();
    const down = (node: unknown, levels: number) => {
      let current = node;
      for (let level = 0; level < levels; level += 1) current = (current as unknown[])[0];
      return current;
    };
    expect(values!.a).not.toBe(deep); // the top is copied
    expect(values!.a).not.toBe(values!.b);
    expect(down(values!.a, 100)).toBe(down(deep, 100)); // past the limit it is the original
  });

  it('does not follow an object that contains itself, however it branches', () => {
    const loop: Record<string, unknown> = { name: 'loop' };
    loop.self = loop;
    loop.again = loop;
    loop.list = [loop, loop, loop];
    const values = withEmpty(loop);
    expect(values.a).not.toBe(loop);
    expect(values.a.name).toBe('loop');
    expect(values.a.self).toBe(loop);
    expect(values.a.list[2]).toBe(loop);
    const grid: Record<string, unknown> = {};
    for (let n = 0; n < 40; n += 1) grid[`k${n}`] = loop; // a wide fan of loops must stay fast
    expect(() => withEmpty(grid)).not.toThrow();
  });

  it('keeps a null prototype, and shares nothing, but still shares a Date or a Map', () => {
    const bare = Object.assign(Object.create(null), { n: 1, inner: Object.assign(Object.create(null), { m: 2 }) });
    const values = withEmpty(bare);
    expect(Object.getPrototypeOf(values.a)).toBeNull();
    expect(Object.getPrototypeOf(values.a.inner)).toBeNull();
    expect(values.a).not.toBe(bare);
    expect(values.a.inner).not.toBe(bare.inner);
    expect({ ...values.a }).toEqual({ n: 1, inner: { m: 2 } });
    const stamp = new Date(0);
    expect(withEmpty({ stamp }).a.stamp).toBe(stamp);
  });

  it('keeps a key named __proto__ as a key', () => {
    const emptyValue = JSON.parse('{"__proto__": {"polluted": true}, "n": 1}');
    const custom = createRegistry([{ type: 'odd', label: 'Odd', emptyValue, toText: () => '' }]);
    const values = resolveInitialValues({ id: 'f', version: 1, fields: [{ id: 'a', type: 'odd' }] }, custom) as { a: Record<string, unknown> };
    expect(Object.keys(values.a)).toEqual(['__proto__', 'n']);
    expect(Object.getPrototypeOf(values.a)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('hostile answers', () => {
  it('rejects a __proto__ key in a range without touching any prototype', () => {
    const hostile = JSON.parse('{"start":"2026-12-03","end":"2026-12-04","__proto__":{"polluted":true}}');
    expect(run(range(), hostile)).toBe('Enter a valid date range');
    const swapped = JSON.parse('{"__proto__":{"polluted":true},"start":"2026-12-03"}');
    expect(run(range(), swapped)).toBe('Enter a valid date range');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(dateRangeFieldType.toText(hostile, range())).toContain('2026-12-03');
  });

  it('never throws, whatever it is given', () => {
    const odd = [undefined, null, NaN, Infinity, Symbol.iterator, () => 1, 10n, new Date(0), Object.create(null), { start: Symbol('s'), end: null }];
    for (const value of odd) {
      expect(() => run(range(), value), String(typeof value)).not.toThrow();
      expect(() => dateRangeFieldType.toText(value as DateRangeValue, range()), String(typeof value)).not.toThrow();
    }
  });
});

describe('the clock', () => {
  it('is never read to check a range', () => {
    const forbidden = () => {
      throw new Error('Date must not be used to check dates');
    };
    vi.stubGlobal('Date', Object.assign(forbidden, { now: forbidden, parse: forbidden, UTC: forbidden }));
    try {
      expect(() => run(range({ min: '2026-01-01', max: '2026-12-31' }), span('2026-03-29', '2026-10-25'))).not.toThrow();
      expect(() => run(range(), span('2026-10-25', '2026-03-29'))).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
