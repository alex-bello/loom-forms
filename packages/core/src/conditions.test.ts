import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { evaluateCondition, getSubmittedValues, getVisibleFieldIds } from './conditions';
import { renderMarkdown } from './markdown';
import { deletePath } from './paths';
import { checkDefinition, type FieldTypeCore } from './registry';
import { formDefJsonSchema, parseFormDef, type Condition, type FieldDef, type FormDef } from './schema';
import { getTextEntries, renderText } from './text';
import { validateForm } from './validation';

const base: FieldDef[] = [
  { id: 'name', type: 'text', label: 'Name' },
  { id: 'age', type: 'number', label: 'Age' },
  { id: 'subscribe', type: 'checkbox', label: 'Subscribe' },
  {
    id: 'plan',
    type: 'select',
    label: 'Plan',
    props: { options: ['free', 'pro', 'team'].map((value) => ({ value, label: value.toUpperCase() })) },
  },
  { id: 'meta', type: 'custom', label: 'Meta' },
];

const def = (...fields: FieldDef[]): FormDef => ({ id: 'f', version: 1, fields: [...base, ...fields] });

const evaluate = (condition: Condition, values: Record<string, unknown>) =>
  evaluateCondition(condition, values, def(), coreRegistry);

describe('condition schema', () => {
  const parseShowIf = (showIf: unknown) =>
    parseFormDef({ id: 'f', version: 1, fields: [{ id: 'a', type: 'text' }, { id: 'b', type: 'text', showIf }] });

  it('accepts every operator and combinator', () => {
    const showIf = {
      all: [
        { field: 'a', equals: 'x' },
        { field: 'a', notEquals: { nested: [1, null] } },
        { any: [{ field: 'a', in: ['x', 1, true] }, { field: 'a', notIn: [] }] },
        { not: { field: 'a', gt: 1 } },
        { field: 'a', gte: 1.5 },
        { field: 'a', lt: -1 },
        { field: 'a', lte: 0 },
        { field: 'a', gt: '2026-12-03' },
        { field: 'a', lte: '2026-12-03T14:30' },
        { field: 'a', isEmpty: true },
        { field: 'a', isNotEmpty: true },
      ],
    };
    expect(parseShowIf(showIf)).toMatchObject({ success: true });
  });

  it.each([
    [{ field: 'a' }, 'fields[1].showIf', 'exactly one operator'],
    [{ field: 'a', equals: 1, notEquals: 2 }, 'fields[1].showIf', 'found equals, notEquals'],
    [{ field: 'a', eqals: 1 }, 'fields[1].showIf', 'Unrecognized key'],
    [{ all: [] }, 'fields[1].showIf.all', 'at least one'],
    [{ all: [{ field: 'a', equals: 1 }], any: [{ field: 'a', equals: 1 }] }, 'fields[1].showIf', 'exactly one of'],
    [{ field: 'a', equals: 1, not: { field: 'a', equals: 1 } }, 'fields[1].showIf', 'exactly one of'],
    [{}, 'fields[1].showIf', 'needs "field"'],
    [{ all: [{ field: 'a', equals: 1 }, { field: 'bad id', equals: 1 }] }, 'fields[1].showIf.all[1].field', 'Field id'],
    [{ not: { field: '__proto__', equals: 1 } }, 'fields[1].showIf.not.field', '__proto__'],
    [{ field: 'a', gt: true }, 'fields[1].showIf.gt', ''],
    [{ field: 'a', lte: null }, 'fields[1].showIf.lte', ''],
    [{ field: 'a', gte: ['2026-12-03'] }, 'fields[1].showIf.gte', ''],
    [{ field: 'a', isEmpty: false }, 'fields[1].showIf.isEmpty', ''],
    [{ field: 'a', in: 'x' }, 'fields[1].showIf.in', ''],
  ])('rejects %o at %s', (showIf, path, message) => {
    const result = parseShowIf(showIf);
    expect(result.success).toBe(false);
    expect(result.issues).toContainEqual(expect.objectContaining({ path, message: expect.stringContaining(message) }));
  });

  it('caps nesting depth', () => {
    let deep: Condition = { field: 'a', equals: 1 };
    for (let i = 0; i < 8; i += 1) deep = { not: deep };
    const result = parseShowIf(deep);
    expect(result.success).toBe(false);
    expect(result.issues).toContainEqual(expect.objectContaining({ path: 'fields[1].showIf', message: expect.stringContaining('8 levels') }));
    let ok: Condition = { field: 'a', equals: 1 };
    for (let i = 0; i < 7; i += 1) ok = { not: ok };
    expect(parseShowIf(ok).success).toBe(true);
  });

  it('rejects hostile nesting without overflowing the stack', () => {
    let deep: Record<string, unknown> = { field: 'a', equals: 1 };
    for (let i = 0; i < 100_000; i += 1) deep = { not: deep };
    expect(parseShowIf(deep)).toMatchObject({ success: false, issues: [{ message: expect.stringContaining('nested more than') }] });
  });

  it('leaves definitions without showIf unchanged and exports the schema', () => {
    const plain = def();
    expect(parseFormDef(plain)).toEqual({ success: true, data: plain, issues: [] });
    expect(JSON.stringify(formDefJsonSchema())).toContain('"isNotEmpty"');
  });
});

describe('evaluateCondition', () => {
  it.each<[Condition, Record<string, unknown>, boolean]>([
    [{ field: 'name', equals: 'Ada' }, { name: 'Ada' }, true],
    [{ field: 'name', equals: 'Ada' }, { name: 'ada' }, false],
    [{ field: 'age', equals: 3 }, { age: '3' }, false],
    [{ field: 'meta', equals: { a: [1, { b: null }] } }, { meta: { a: [1, { b: null }] } }, true],
    [{ field: 'meta', equals: { a: 1 } }, { meta: { a: 1, b: 2 } }, false],
    [{ field: 'meta', equals: [1, 2] }, { meta: [2, 1] }, false],
    [{ field: 'name', notEquals: 'Ada' }, { name: 'Bob' }, true],
    [{ field: 'name', notEquals: 'Ada' }, {}, true],
    [{ field: 'plan', in: ['pro', 'team'] }, { plan: 'team' }, true],
    [{ field: 'plan', in: ['pro', 'team'] }, { plan: 'free' }, false],
    [{ field: 'plan', notIn: ['pro', 'team'] }, { plan: 'free' }, true],
    [{ field: 'plan', notIn: [] }, { plan: 'free' }, true],
    [{ field: 'age', gt: 17 }, { age: 18 }, true],
    [{ field: 'age', gt: 18 }, { age: 18 }, false],
    [{ field: 'age', gte: 18 }, { age: 18 }, true],
    [{ field: 'age', lt: 18 }, { age: 17.5 }, true],
    [{ field: 'age', lte: 18 }, { age: 19 }, false],
    [{ field: 'age', gt: 0 }, { age: '5' }, false],
    [{ field: 'age', gt: 0 }, { age: null }, false],
    [{ field: 'age', lt: 0 }, { age: Number.NaN }, false],
    [{ field: 'name', isEmpty: true }, { name: '' }, true],
    [{ field: 'name', isEmpty: true }, {}, true],
    [{ field: 'name', isNotEmpty: true }, { name: 'x' }, true],
    [{ field: 'subscribe', isEmpty: true }, { subscribe: false }, true],
    [{ field: 'subscribe', isNotEmpty: true }, { subscribe: true }, true],
    [{ field: 'meta', isEmpty: true }, { meta: [] }, true],
    [{ field: 'missing', equals: undefined as never }, {}, false],
    [{ field: 'missing', isEmpty: true }, {}, true],
    [{ all: [{ field: 'age', gte: 18 }, { field: 'subscribe', equals: true }] }, { age: 20, subscribe: true }, true],
    [{ all: [{ field: 'age', gte: 18 }, { field: 'subscribe', equals: true }] }, { age: 20, subscribe: false }, false],
    [{ any: [{ field: 'age', gte: 18 }, { field: 'subscribe', equals: true }] }, { age: 2, subscribe: true }, true],
    [{ any: [{ field: 'age', gte: 18 }, { field: 'subscribe', equals: true }] }, { age: 2 }, false],
    [{ not: { field: 'plan', equals: 'free' } }, { plan: 'pro' }, true],
  ])('%o with %o → %s', (condition, values, expected) => {
    expect(evaluate(condition, values)).toBe(expected);
  });

  it('uses the referenced type’s isEmpty for custom types', () => {
    const rating: FieldTypeCore<number | null> = {
      type: 'rating',
      label: 'Rating',
      emptyValue: null,
      isEmpty: (value) => value === null || value === 0,
      toText: String,
    };
    const form = def({ id: 'score', type: 'rating' });
    expect(evaluateCondition({ field: 'score', isEmpty: true }, { score: 0 }, form, coreRegistry.with(rating))).toBe(true);
    expect(evaluateCondition({ field: 'score', isEmpty: true }, { score: 0 }, form, coreRegistry)).toBe(false);
  });
});

describe('getVisibleFieldIds', () => {
  const chain = def(
    { id: 'a', type: 'checkbox' },
    { id: 'b', type: 'text', showIf: { field: 'a', equals: true } },
    { id: 'c', type: 'text', showIf: { field: 'b', isNotEmpty: true } },
  );

  it('shows fields without showIf and those whose condition holds', () => {
    const visible = getVisibleFieldIds(chain, { a: true, b: 'x' }, coreRegistry);
    expect([...visible]).toEqual(['name', 'age', 'subscribe', 'plan', 'meta', 'a', 'b', 'c']);
  });

  it('reads hidden fields as missing, so chains collapse', () => {
    // b still holds "x", but it is hidden, so c must be hidden too.
    const visible = getVisibleFieldIds(chain, { a: false, b: 'x' }, coreRegistry);
    expect(visible.has('b')).toBe(false);
    expect(visible.has('c')).toBe(false);
  });

  it('hides fields in a reference cycle (fail closed)', () => {
    const cyclic = def(
      { id: 'x', type: 'text', showIf: { field: 'y', isEmpty: true } },
      { id: 'y', type: 'text', showIf: { field: 'x', isEmpty: true } },
    );
    const visible = getVisibleFieldIds(cyclic, {}, coreRegistry);
    expect(visible.has('x') || visible.has('y')).toBe(false);
  });

  it('handles a long chain of 200 fields', () => {
    const fields: FieldDef[] = [{ id: 'f0', type: 'checkbox' }];
    for (let i = 1; i < 200; i += 1) fields.push({ id: `f${i}`, type: 'checkbox', showIf: { field: `f${i - 1}`, equals: true } });
    const long: FormDef = { id: 'long', version: 1, fields };
    const all = Object.fromEntries(fields.map((field) => [field.id, true]));
    expect(getVisibleFieldIds(long, all, coreRegistry).size).toBe(200);
    expect(getVisibleFieldIds(long, { ...all, f99: false }, coreRegistry).size).toBe(100);
  });
});

describe('hidden fields in validation, submit and text', () => {
  const form: FormDef = {
    id: 'event',
    version: 1,
    fields: [
      { id: 'guests', type: 'number', label: 'Guests' },
      { id: 'guest.names', type: 'textarea', label: 'Guest names', required: true, showIf: { field: 'guests', gt: 0 } },
      { id: 'byPhone', type: 'checkbox', label: 'Call me' },
      { id: 'contact.phone', type: 'text', label: 'Phone', required: true, showIf: { field: 'byPhone', equals: true } },
      { id: 'contact.email', type: 'text', label: 'Email' },
    ],
  };
  const values = {
    guests: 0,
    guest: { names: 'Grace' },
    byPhone: false,
    contact: { phone: '', email: 'ada@example.com' },
    extra: 'kept',
  };

  it('skips hidden required fields in validateForm', () => {
    expect(validateForm(form, values, coreRegistry)).toEqual({});
    expect(validateForm(form, { ...values, byPhone: true }, coreRegistry)).toEqual({ 'contact.phone': 'This field is required' });
  });

  it('removes hidden values from submitted values, keeping unrelated keys and parents', () => {
    expect(getSubmittedValues(form, values, coreRegistry)).toEqual({
      guests: 0,
      guest: {},
      byPhone: false,
      contact: { email: 'ada@example.com' },
      extra: 'kept',
    });
    expect(getSubmittedValues(form, { ...values, guests: 2 }, coreRegistry)).toMatchObject({ guest: { names: 'Grace' } });
  });

  it('leaves hidden fields out of text entries, renderText and renderMarkdown', () => {
    expect(getTextEntries(form, values, coreRegistry).map((entry) => entry.field.id)).toEqual([
      'guests',
      'byPhone',
      'contact.email',
    ]);
    expect(renderText(form, values)).not.toContain('Grace');
    expect(renderMarkdown(form, values)).not.toContain('Grace');
    expect(renderText(form, { ...values, guests: 1 })).toContain('Guest names: Grace');
  });
});

describe('deletePath', () => {
  it('removes nested keys immutably and returns the same object when nothing changes', () => {
    const source = { a: { b: 1, c: 2 }, d: 3 };
    const next = deletePath(source, 'a.b');
    expect(next).toEqual({ a: { c: 2 }, d: 3 });
    expect(source.a.b).toBe(1);
    expect(next.d).toBe(3);
    expect(deletePath(source, 'a.missing')).toBe(source);
    expect(deletePath(source, 'd.x')).toBe(source);
    expect(deletePath(source, 'zzz')).toBe(source);
  });

  it('refuses forbidden segments', () => {
    expect(() => deletePath({}, '__proto__')).toThrow();
  });
});

describe('checkDefinition for conditions', () => {
  const issuesFor = (...fields: FieldDef[]) =>
    checkDefinition({ id: 'f', version: 1, fields: [...base, ...fields] }, coreRegistry).filter((issue) => issue.path.includes('showIf'));

  it('reports unknown references and self-references as errors', () => {
    expect(issuesFor({ id: 'x', type: 'text', showIf: { any: [{ field: 'nope', equals: 1 }, { field: 'x', isEmpty: true }] } })).toEqual([
      { path: 'fields[5].showIf.any[0].field', message: 'Condition references unknown field "nope"', severity: 'error' },
      { path: 'fields[5].showIf.any[1].field', message: 'Field "x" cannot depend on itself', severity: 'error' },
    ]);
  });

  it('reports reference cycles once per field', () => {
    const issues = issuesFor(
      { id: 'x', type: 'text', showIf: { field: 'y', isEmpty: true } },
      { id: 'y', type: 'text', showIf: { field: 'z', isEmpty: true } },
      { id: 'z', type: 'text', showIf: { all: [{ field: 'x', isEmpty: true }, { field: 'name', isEmpty: true }] } },
    );
    expect(issues).toHaveLength(3);
    expect(issues.map((issue) => issue.path)).toEqual(['fields[5].showIf', 'fields[6].showIf', 'fields[7].showIf']);
    expect(issues[0]).toMatchObject({ severity: 'error', message: expect.stringContaining('x → y → z → x') });
  });

  it('warns about numeric comparisons on built-in non-number fields only', () => {
    expect(
      issuesFor(
        { id: 'x', type: 'text', showIf: { field: 'name', gt: 1 } },
        { id: 'y', type: 'text', showIf: { field: 'age', gt: 1 } },
        { id: 'z', type: 'text', showIf: { field: 'meta', lte: 1 } },
      ),
    ).toEqual([
      { path: 'fields[5].showIf.gt', message: '"gt" compares numbers, but "name" is a text field', severity: 'warning' },
    ]);
  });
});
