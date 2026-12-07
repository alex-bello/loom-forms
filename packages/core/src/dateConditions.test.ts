import { describe, expect, it } from 'vitest';
import { coreFieldTypes, coreRegistry } from './builtins';
import { evaluateCondition, getFormVisibility, getVisibleFieldIds } from './conditions';
import { checkDefinition, createRegistry } from './registry';
import { formDefJsonSchema, parseFormDef, type Condition, type FieldDef, type FormDef } from './schema';

const fields: FieldDef[] = [
  { id: 'day', type: 'date', label: 'Day' },
  { id: 'slot', type: 'datetime', label: 'Slot' },
  { id: 'stay', type: 'date-range', label: 'Stay' },
  { id: 'note', type: 'text', label: 'Note' },
  { id: 'count', type: 'number', label: 'Count' },
];
const form = (...extra: FieldDef[]): FormDef => ({ id: 'f', version: 1, fields: [...fields, ...extra] });
const evaluate = (condition: Condition, values: Record<string, unknown>) => evaluateCondition(condition, values, form(), coreRegistry);

describe('gt, gte, lt and lte with a string operand', () => {
  it('parses a string next to a number, and refuses anything else', () => {
    const parse = (showIf: unknown) => parseFormDef(form({ id: 'x', type: 'text', showIf: showIf as Condition }));
    expect(parse({ field: 'day', gt: '2026-12-03' }).success).toBe(true);
    expect(parse({ field: 'count', gt: 3 }).success).toBe(true);
    expect(parse({ field: 'day', gt: true }).success).toBe(false);
    expect(parse({ field: 'day', gt: null }).success).toBe(false);
    expect(parse({ field: 'day', lt: { on: '2026-12-03' } }).success).toBe(false);
  });

  it('is in the JSON Schema export as a number, a string or a reference', () => {
    const json = JSON.stringify(formDefJsonSchema());
    for (const operator of ['gt', 'gte', 'lt', 'lte']) expect(json).toContain(`"${operator}":{"anyOf":[{"type":"number"},{"type":"string"},{"type":"object"`);
  });

  it.each([
    // date, at and either side of the operand
    ['gt', '2026-12-04', '2026-12-03', true],
    ['gt', '2026-12-03', '2026-12-03', false],
    ['gt', '2026-12-02', '2026-12-03', false],
    ['gte', '2026-12-03', '2026-12-03', true],
    ['gte', '2026-12-02', '2026-12-03', false],
    ['lt', '2026-12-02', '2026-12-03', true],
    ['lt', '2026-12-03', '2026-12-03', false],
    ['lte', '2026-12-03', '2026-12-03', true],
    ['lte', '2026-12-04', '2026-12-03', false],
    // across month and year ends, where zero-padding keeps strings in time order
    ['lt', '2026-09-09', '2026-10-01', true],
    ['gt', '2027-01-01', '2026-12-31', true],
    ['lt', '0999-12-31', '1000-01-01', true],
  ])('%s: "%s" against "%s" is %s for a date', (operator, value, operand, expected) => {
    expect(evaluate({ field: 'day', [operator]: operand } as Condition, { day: value })).toBe(expected);
  });

  it.each([
    ['gt', '2026-12-03T14:31', '2026-12-03T14:30', true],
    ['gt', '2026-12-03T14:30', '2026-12-03T14:30', false],
    ['gte', '2026-12-03T14:30', '2026-12-03T14:30', true],
    ['lt', '2026-12-03T14:29', '2026-12-03T14:30', true],
    ['lte', '2026-12-03T14:30', '2026-12-03T14:30', true],
    ['lt', '2026-12-03T09:59', '2026-12-03T10:00', true],
    ['lte', '2026-12-04T00:00', '2026-12-03T23:59', false],
  ])('%s: "%s" against "%s" is %s for a datetime', (operator, value, operand, expected) => {
    expect(evaluate({ field: 'slot', [operator]: operand } as Condition, { slot: value })).toBe(expected);
  });

  it.each([null, undefined, 5, true, {}, [], ['2026-12-03']])('is never satisfied by %j, whichever operator', (value) => {
    for (const operator of ['gt', 'gte', 'lt', 'lte']) {
      expect(evaluate({ field: 'day', [operator]: '2026-12-03' } as Condition, { day: value }), operator).toBe(false);
    }
  });

  it('keeps comparing numbers with numbers only', () => {
    expect(evaluate({ field: 'count', gt: 3 }, { count: 4 })).toBe(true);
    expect(evaluate({ field: 'count', gt: 3 }, { count: '4' })).toBe(false);
    expect(evaluate({ field: 'count', gt: '3' }, { count: 4 })).toBe(false);
    expect(evaluate({ field: 'day', gt: 3 }, { day: '2026-12-03' })).toBe(false);
  });

  it('is the same rule for any string value, since runtime does not look at the field type', () => {
    expect(evaluate({ field: 'note', gt: 'a' }, { note: 'b' })).toBe(true);
    expect(evaluate({ field: 'note', lt: 'a' }, { note: 'B' })).toBe(true); // code-unit order: capitals first
  });

  it('reads a hidden field as missing', () => {
    const hidden = form({ id: 'x', type: 'date', showIf: { field: 'note', equals: 'show' } });
    expect(evaluateCondition({ field: 'x', gt: '2000-01-01' }, { note: 'no', x: '2026-12-03' }, hidden, coreRegistry)).toBe(false);
    expect(evaluateCondition({ field: 'x', gt: '2000-01-01' }, { note: 'show', x: '2026-12-03' }, hidden, coreRegistry)).toBe(true);
  });

  it('shows and hides a field at the boundary', () => {
    const def = form({ id: 'late', type: 'text', showIf: { field: 'day', gt: '2026-12-14' } });
    const visible = (day: string | null) => getVisibleFieldIds(def, { day }, coreRegistry).has('late');
    expect(visible('2026-12-14')).toBe(false);
    expect(visible('2026-12-15')).toBe(true);
    expect(visible(null)).toBe(false);
  });

  it('compares each item of a repeating group with its own date', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        {
          kind: 'repeat',
          id: 'trips',
          fields: [
            { id: 'day', type: 'date' },
            { id: 'late', type: 'text', showIf: { field: 'day', gte: '2026-12-15' } },
          ],
        },
      ],
    };
    const visibility = getFormVisibility(def, { trips: [{ day: '2026-12-14' }, { day: '2026-12-15' }, { day: null }] }, coreRegistry);
    expect([0, 1, 2].map((index) => visibility.field('late', index))).toEqual([false, true, false]);
  });
});

describe('equals, in and isEmpty on a date range', () => {
  it('compare the whole object', () => {
    const stay = { start: '2026-12-03', end: '2026-12-10' };
    expect(evaluate({ field: 'stay', equals: stay }, { stay: { ...stay } })).toBe(true);
    expect(evaluate({ field: 'stay', equals: stay }, { stay: { start: '2026-12-03', end: '2026-12-11' } })).toBe(false);
    expect(evaluate({ field: 'stay', in: [stay, { start: null, end: null }] }, { stay: { start: null, end: null } })).toBe(true);
    expect(evaluate({ field: 'stay', notEquals: stay }, { stay: { ...stay } })).toBe(false);
  });

  it('use the type’s own emptiness', () => {
    expect(evaluate({ field: 'stay', isEmpty: true }, { stay: { start: null, end: null } })).toBe(true);
    expect(evaluate({ field: 'stay', isEmpty: true }, { stay: { start: '', end: '' } })).toBe(true);
    expect(evaluate({ field: 'stay', isEmpty: true }, {})).toBe(true);
    expect(evaluate({ field: 'stay', isNotEmpty: true }, { stay: { start: '2026-12-03', end: '2026-12-10' } })).toBe(true);
    expect(evaluate({ field: 'stay', isNotEmpty: true }, { stay: { start: '2026-12-03', end: null } })).toBe(true);
  });
});

describe('checkDefinition for date comparisons', () => {
  const issuesFor = (condition: Condition, registry = coreRegistry, ...extra: FieldDef[]) =>
    checkDefinition(form({ id: 'x', type: 'text', showIf: condition }, ...extra), registry)
      .filter((issue) => issue.path.includes('showIf'))
      .map((issue) => `${issue.severity} ${issue.path}: ${issue.message}`);

  it('accepts a canonical date or datetime for the matching field', () => {
    expect(issuesFor({ field: 'day', gt: '2026-12-03' })).toEqual([]);
    expect(issuesFor({ field: 'day', lte: '2024-02-29' })).toEqual([]);
    expect(issuesFor({ field: 'slot', gte: '2026-12-03T14:30' })).toEqual([]);
  });

  it('reports an operand that is not a valid value of the field’s own format as an error', () => {
    expect(issuesFor({ field: 'day', gt: 'banana' })).toEqual(['error fields[5].showIf.gt: "gt" needs a date as YYYY-MM-DD for "day", not "banana"']);
    expect(issuesFor({ field: 'day', gt: '2023-02-29' })).toEqual(['error fields[5].showIf.gt: "gt" needs a date as YYYY-MM-DD for "day", not "2023-02-29"']);
    expect(issuesFor({ field: 'day', gt: '2026-12-03T10:00' })).toEqual([
      'error fields[5].showIf.gt: "gt" needs a date as YYYY-MM-DD for "day", not "2026-12-03T10:00"',
    ]);
    expect(issuesFor({ field: 'slot', lt: '2026-12-03' })).toEqual([
      'error fields[5].showIf.lt: "lt" needs a date and time as YYYY-MM-DDTHH:mm for "slot", not "2026-12-03"',
    ]);
    expect(issuesFor({ field: 'day', gte: '' })).toEqual(['error fields[5].showIf.gte: "gte" needs a date as YYYY-MM-DD for "day", not ""']);
  });

  it('warns about a number compared with a date or datetime', () => {
    expect(issuesFor({ field: 'day', gt: 5 })).toEqual(['warning fields[5].showIf.gt: "gt" compares numbers, but "day" is a date field']);
    expect(issuesFor({ field: 'slot', lte: 0 })).toEqual(['warning fields[5].showIf.lte: "lte" compares numbers, but "slot" is a datetime field']);
  });

  it('warns about a date compared with a field that is not a date', () => {
    const date = '2026-12-03';
    expect(issuesFor({ field: 'note', gt: date })).toEqual(['warning fields[5].showIf.gt: "gt" compares dates, but "note" is a text field']);
    expect(issuesFor({ field: 'count', lt: date })).toEqual(['warning fields[5].showIf.lt: "lt" compares dates, but "count" is a number field']);
    expect(issuesFor({ field: 'stay', gte: date })).toEqual(['warning fields[5].showIf.gte: "gte" compares dates, but "stay" is a date-range field']);
    expect(
      issuesFor({ field: 'agree', gt: date }, coreRegistry, { id: 'agree', type: 'checkbox' }, { id: 'size', type: 'textarea' }),
    ).toEqual(['warning fields[5].showIf.gt: "gt" compares dates, but "agree" is a checkbox field']);
    expect(issuesFor({ field: 'size', gt: date }, coreRegistry, { id: 'size', type: 'textarea' })).toEqual([
      'warning fields[5].showIf.gt: "gt" compares dates, but "size" is a textarea field',
    ]);
  });

  it('warns about a number compared with a date range, as with any built-in whose value is not a number', () => {
    expect(issuesFor({ field: 'stay', gt: 1 })).toEqual(['warning fields[5].showIf.gt: "gt" compares numbers, but "stay" is a date-range field']);
  });

  it('keeps the numeric rule for numbers: a number with a number field is fine', () => {
    expect(issuesFor({ field: 'count', gt: 1 })).toEqual([]);
    expect(issuesFor({ field: 'note', gt: 1 })).toEqual(['warning fields[5].showIf.gt: "gt" compares numbers, but "note" is a text field']);
  });

  it('reports the operator’s own path inside all, any and not', () => {
    expect(issuesFor({ all: [{ field: 'day', gt: '2026-12-03' }, { not: { field: 'day', lt: 'soon' } }] })).toEqual([
      'error fields[5].showIf.all[1].not.lt: "lt" needs a date as YYYY-MM-DD for "day", not "soon"',
    ]);
  });

  it('warns about a date compared with a repeating group', () => {
    const group: FieldDef = { kind: 'repeat', id: 'people', fields: [{ id: 'n', type: 'text' }] } as never;
    expect(issuesFor({ field: 'people', gt: '2026-12-03' }, coreRegistry, group)).toEqual([
      'warning fields[5].showIf.gt: "gt" compares dates, but "people" is a repeating group',
    ]);
    expect(issuesFor({ field: 'people', gt: 2 }, coreRegistry, group)).toEqual([
      'warning fields[5].showIf.gt: "gt" compares numbers, but "people" is a repeating group',
    ]);
  });

  it('says nothing about a custom or unregistered type, or when the registry lacks the built-in', () => {
    const custom: FieldDef = { id: 'meta', type: 'custom' };
    expect(issuesFor({ field: 'meta', gt: '2026-12-03' }, coreRegistry, custom)).toEqual([]);
    expect(issuesFor({ field: 'meta', lt: 3 }, coreRegistry, custom)).toEqual([]);
    const withoutDate = createRegistry(coreFieldTypes.filter((type) => type.type !== 'date'));
    expect(issuesFor({ field: 'day', gt: 'banana' }, withoutDate)).toEqual([]);
  });
});
