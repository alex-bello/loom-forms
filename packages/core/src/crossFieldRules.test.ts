import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { evaluateCondition } from './conditions';
import type { FieldTypeContext } from './messages';
import { checkDefinition, createRegistry } from './registry';
import {
  MAX_FIELD_RULES,
  MAX_FORM_SETTINGS,
  formDefJsonSchema,
  parseFormDef,
  type Condition,
  type FieldDef,
  type FormDef,
  type ValidationRule,
} from './schema';
import { validateField, validateForm } from './validation';

const endAfterStart: ValidationRule = {
  if: { field: 'started', isNotEmpty: true },
  require: { field: 'ended', gte: { field: 'started' } },
  message: 'The scan cannot end before it started',
};

const scanForm = (rules: ValidationRule[] = [endAfterStart], extra: Partial<FormDef> = {}): FormDef => ({
  id: 'scan',
  version: 1,
  fields: [
    { id: 'started', type: 'date', label: 'Started' },
    { id: 'ended', type: 'date', label: 'Ended', validation: { rules } },
  ],
  ...extra,
});

const parsed = (input: unknown): FormDef => {
  const result = parseFormDef(input);
  if (!result.success) throw new Error(JSON.stringify(result.issues));
  return result.data;
};

describe('operand references', () => {
  const def: FormDef = {
    id: 'f',
    version: 1,
    settings: { passThreshold: 70, label: 'x', strict: true },
    fields: [
      { id: 'score', type: 'number' },
      { id: 'limit', type: 'number' },
      { id: 'hidden', type: 'number', showIf: { field: 'score', equals: -1 } },
    ],
  };
  const holds = (condition: Condition, values: Record<string, unknown>) => evaluateCondition(condition, values, def, coreRegistry);

  it('compares with another field', () => {
    expect(holds({ field: 'score', gte: { field: 'limit' } }, { score: 5, limit: 5 })).toBe(true);
    expect(holds({ field: 'score', gt: { field: 'limit' } }, { score: 5, limit: 5 })).toBe(false);
    expect(holds({ field: 'score', lt: { field: 'limit' } }, { score: 4, limit: 5 })).toBe(true);
  });

  it('compares with a setting', () => {
    expect(holds({ field: 'score', gte: { setting: 'passThreshold' } }, { score: 70 })).toBe(true);
    expect(holds({ field: 'score', gte: { setting: 'passThreshold' } }, { score: 69 })).toBe(false);
    expect(holds({ field: 'score', lte: { setting: 'passThreshold' } }, { score: 70 })).toBe(true);
  });

  it('is false when an operand cannot be resolved', () => {
    expect(holds({ field: 'score', gte: { field: 'limit' } }, { score: 5 })).toBe(false); // empty
    expect(holds({ field: 'score', gte: { field: 'limit' } }, { score: 5, limit: '' })).toBe(false);
    expect(holds({ field: 'score', gte: { field: 'nope' } }, { score: 5 })).toBe(false); // unknown field
    expect(holds({ field: 'score', gte: { setting: 'nope' } }, { score: 5 })).toBe(false); // unknown setting
    expect(holds({ field: 'score', gte: { setting: 'strict' } }, { score: 5 })).toBe(false); // boolean
    expect(holds({ field: 'score', gte: { setting: 'label' } }, { score: 5 })).toBe(false); // type mismatch
    expect(holds({ field: 'score', gte: { setting: 'toString' } }, { score: 5 })).toBe(false); // no prototype reads
  });

  it('reads a hidden operand as missing', () => {
    expect(holds({ field: 'score', gte: { field: 'hidden' } }, { score: 5, hidden: 1 })).toBe(false);
    expect(holds({ field: 'score', gte: { field: 'hidden' } }, { score: -1, hidden: -2 })).toBe(true);
  });

  it('compares strings with strings only', () => {
    const dates: FormDef = { id: 'f', version: 1, fields: [{ id: 'a', type: 'date' }, { id: 'b', type: 'date' }, { id: 'n', type: 'number' }] };
    const run = (condition: Condition, values: Record<string, unknown>) => evaluateCondition(condition, values, dates, coreRegistry);
    expect(run({ field: 'b', gte: { field: 'a' } }, { a: '2026-12-01', b: '2026-12-02' })).toBe(true);
    expect(run({ field: 'b', gte: { field: 'a' } }, { a: '2026-12-03', b: '2026-12-02' })).toBe(false);
    expect(run({ field: 'b', gte: { field: 'n' } }, { n: 3, b: '2026-12-02' })).toBe(false);
  });
});

describe('schema', () => {
  it('accepts settings, operands and rules, and a definition without them is unchanged', () => {
    const def = parsed({ ...scanForm(), settings: { passThreshold: 70 } });
    expect(def.settings).toEqual({ passThreshold: 70 });
    expect(def.fields[1]).toMatchObject({ validation: { rules: [endAfterStart] } });
    const plain = { id: 'f', version: 1, fields: [{ id: 'a', type: 'text', showIf: { field: 'a', gt: 1 } }] };
    expect(parseFormDef(plain)).toMatchObject({ success: true, data: plain });
  });

  it.each([
    [{ settings: { 'a.b': 1 } }, 'settings'],
    [{ settings: { '1a': 1 } }, 'settings'],
    [{ settings: { a: null } }, 'settings.a'],
    [{ settings: { a: [1] } }, 'settings.a'],
    [{ settings: { __proto__x: 1, constructor: 1 } }, 'settings'],
    [{ settings: Object.fromEntries(Array.from({ length: MAX_FORM_SETTINGS + 1 }, (_, i) => [`s${i}`, i])) }, 'settings'],
  ])('rejects settings %#', (extra, path) => {
    const result = parseFormDef({ ...scanForm(), ...extra });
    expect(result.success).toBe(false);
    expect(result.issues.some((issue) => issue.path.startsWith(path))).toBe(true);
  });

  it.each([
    ['both reference kinds', { field: 'a', gt: { field: 'b', setting: 'c' } }],
    ['an unknown key', { field: 'a', gt: { fields: 'b' } }],
    ['a bad field id', { field: 'a', gt: { field: 'bad id' } }],
    ['a dotted setting name', { field: 'a', gt: { setting: 'a.b' } }],
    ['a boolean operand', { field: 'a', gt: true }],
  ])('rejects %s as an operand', (_name, require) => {
    const def = scanForm([{ require: require as Condition, message: 'm' }]);
    expect(parseFormDef(def).success).toBe(false);
  });

  it('limits rules to ten, a message to 1-200 characters and conditions to the depth limit', () => {
    const rule = (message: string): ValidationRule => ({ require: { field: 'started', isNotEmpty: true }, message });
    expect(parseFormDef(scanForm(Array.from({ length: MAX_FIELD_RULES }, () => rule('m')))).success).toBe(true);
    expect(parseFormDef(scanForm(Array.from({ length: MAX_FIELD_RULES + 1 }, () => rule('m')))).success).toBe(false);
    expect(parseFormDef(scanForm([rule('x'.repeat(200))])).success).toBe(true);
    expect(parseFormDef(scanForm([rule('x'.repeat(201))])).success).toBe(false);
    expect(parseFormDef(scanForm([rule('')])).success).toBe(false);

    let deep: Condition = { field: 'started', isNotEmpty: true };
    for (let i = 0; i < 8; i += 1) deep = { not: deep };
    expect(parseFormDef(scanForm([{ require: deep, message: 'm' }])).success).toBe(false);
    expect(parseFormDef(scanForm([{ if: deep, require: { field: 'started', isEmpty: true }, message: 'm' }])).success).toBe(false);
    expect(parseFormDef(scanForm([{ require: { not: { field: 'started', isEmpty: true } }, message: 'm' }])).success).toBe(true);
  });

  it('describes settings, operands and rules in the JSON Schema output', () => {
    const text = JSON.stringify(formDefJsonSchema());
    expect(text).toContain('"settings"');
    expect(text).toContain('"rules"');
    expect(text).toContain('"setting"');
  });
});

describe('validation.rules', () => {
  const errorsFor = (def: FormDef, values: Record<string, unknown>) => validateForm(def, values, coreRegistry);

  it('fails a rule that does not hold and accepts one that does', () => {
    expect(errorsFor(scanForm(), { started: '2026-12-02', ended: '2026-12-01' })).toEqual({ ended: 'The scan cannot end before it started' });
    expect(errorsFor(scanForm(), { started: '2026-12-02', ended: '2026-12-02' })).toEqual({});
    expect(errorsFor(scanForm(), { started: '2026-12-02', ended: '2026-12-09' })).toEqual({});
  });

  it('applies only while `if` holds, and always without one', () => {
    expect(errorsFor(scanForm(), { ended: '2026-12-01' })).toEqual({});
    const always = scanForm([{ require: { field: 'started', isNotEmpty: true }, message: 'Fill in the start first' }]);
    expect(errorsFor(always, { ended: '2026-12-01' })).toEqual({ ended: 'Fill in the start first' });
  });

  it('skips an empty value, so only `required` complains about it', () => {
    const def = scanForm();
    expect(errorsFor(def, { started: '2026-12-02' })).toEqual({});
    const required = parsed({ ...def, fields: [def.fields[0], { ...def.fields[1], required: true }] });
    expect(errorsFor(required, { started: '2026-12-02' })).toEqual({ ended: 'This field is required' });
  });

  it("runs after the type's own checks and reports the first failing rule", () => {
    const def = scanForm([
      { require: { field: 'ended', lt: '2030-01-01' }, message: 'First' },
      { require: { field: 'ended', lt: '2029-01-01' }, message: 'Second' },
    ]);
    expect(errorsFor(def, { ended: '2031-01-01' })).toEqual({ ended: 'First' });
    const typed = parsed({ ...def, fields: [def.fields[0], { ...def.fields[1], props: { min: '2026-12-31' } }] });
    expect(errorsFor(typed, { ended: '2026-01-01' })).toEqual({ ended: 'Must be on or after 2026-12-31' });
  });

  it('reads a hidden operand as missing', () => {
    const def = parsed({
      ...scanForm(),
      fields: [
        { id: 'toggle', type: 'checkbox' },
        { id: 'started', type: 'date', showIf: { field: 'toggle', equals: true } },
        { id: 'ended', type: 'date', validation: { rules: [{ require: { field: 'ended', gte: { field: 'started' } }, message: 'After start' }] } },
      ],
    });
    expect(errorsFor(def, { toggle: true, started: '2026-12-02', ended: '2026-12-01' })).toEqual({ ended: 'After start' });
    // Hidden, the start reads as missing, so the comparison is false.
    expect(errorsFor(def, { toggle: false, started: '2026-12-02', ended: '2026-12-09' })).toEqual({ ended: 'After start' });
  });

  it('does not validate a hidden field, so its rules cannot block submit', () => {
    const def = parsed({
      ...scanForm(),
      fields: [
        { id: 'toggle', type: 'checkbox' },
        { id: 'ended', type: 'date', showIf: { field: 'toggle', equals: true }, validation: { rules: [{ require: { field: 'toggle', equals: false }, message: 'no' }] } },
      ],
    });
    expect(errorsFor(def, { toggle: false, ended: '2026-12-09' })).toEqual({});
  });

  it('scopes the fields of a repeating group to the item', () => {
    const def = parsed({
      id: 'f',
      version: 1,
      fields: [
        {
          kind: 'repeat',
          id: 'runs',
          fields: [
            { id: 'started', type: 'date' },
            { id: 'ended', type: 'date', validation: { rules: [{ require: { field: 'ended', gte: { field: 'started' } }, message: 'After start' }] } },
          ],
        },
      ],
    });
    const errors = errorsFor(def, {
      runs: [
        { started: '2026-12-01', ended: '2026-12-02' },
        { started: '2026-12-05', ended: '2026-12-04' },
        { started: '2026-12-01', ended: '2026-12-01' },
      ],
    });
    expect(errors).toEqual({ 'runs[1].ended': 'After start' });
  });

  it('compares a score with a setting, and the outcome comes from one rule at 69 and 70', () => {
    const def = parsed({
      id: 'review',
      version: 1,
      settings: { passThreshold: 70 },
      fields: [
        { id: 'score', type: 'number' },
        {
          id: 'outcome',
          type: 'select',
          props: { options: [{ value: 'pass', label: 'Pass' }, { value: 'fail', label: 'Fail' }] },
          validation: {
            rules: [
              {
                if: { field: 'outcome', equals: 'pass' },
                require: { field: 'score', gte: { setting: 'passThreshold' } },
                message: 'A pass needs a score of at least the threshold',
              },
            ],
          },
        },
      ],
    });
    const message = 'A pass needs a score of at least the threshold';
    expect(errorsFor(def, { score: 69, outcome: 'pass' })).toEqual({ outcome: message });
    expect(errorsFor(def, { score: 70, outcome: 'pass' })).toEqual({});
    expect(errorsFor(def, { outcome: 'pass' })).toEqual({ outcome: message });
    expect(errorsFor(def, { score: 10, outcome: 'fail' })).toEqual({});
  });

  it('gives the same message from validateField with a form context, and skips rules without one', () => {
    const def = scanForm();
    const values = { started: '2026-12-02', ended: '2026-12-01' };
    const field = def.fields[1] as FieldDef;
    const form = {
      values,
      evaluate: (condition: Condition) => evaluateCondition(condition, values, def, coreRegistry),
      read: () => undefined,
      setting: () => undefined,
    };
    expect(validateField(field, values.ended, coreRegistry, undefined, form)).toBe('The scan cannot end before it started');
    expect(validateField(field, values.ended, coreRegistry)).toBeUndefined();
  });

  it("hands a type's validate the form context", () => {
    let seen: FieldTypeContext['form'];
    const registry = createRegistry([
      {
        type: 'probe',
        label: 'Probe',
        emptyValue: null,
        toText: (value) => String(value),
        validate: (_value, _field, context) => {
          seen = context?.form;
          return context?.form?.setting('limit') === 1 ? 'limit is one' : undefined;
        },
      },
    ]);
    const def: FormDef = { id: 'f', version: 1, settings: { limit: 1 }, fields: [{ id: 'p', type: 'probe' }] };
    expect(validateForm(def, { p: 'x' }, registry)).toEqual({ p: 'limit is one' });
    expect(seen?.values).toEqual({ p: 'x' });
    expect(validateField(def.fields[0] as FieldDef, 'x', registry)).toBeUndefined();
  });
});

describe('checkDefinition for rules, operands and settings', () => {
  const check = (def: FormDef) => checkDefinition(parsed(def), coreRegistry);
  const find = (def: FormDef, text: string) => check(def).filter((issue) => issue.message.includes(text));

  it('reports no issue for a sound rule', () => {
    expect(check(scanForm())).toEqual([]);
    expect(check({ ...scanForm([{ require: { field: 'ended', gte: { setting: 'floor' } }, message: 'm' }]), settings: { floor: '2026-01-01' } })).toEqual([]);
  });

  it('reports an unknown field or setting as an error, at the path of the reference', () => {
    const def = scanForm([
      { if: { field: 'ghost', isEmpty: true }, require: { field: 'ended', gte: { field: 'nope' } }, message: 'm' },
      { require: { field: 'ended', gte: { setting: 'missing' } }, message: 'm' },
    ]);
    expect(check(def)).toEqual([
      { path: 'fields[1].validation.rules[0].if.field', message: 'Condition references unknown field "ghost"', severity: 'error' },
      { path: 'fields[1].validation.rules[0].require.gte.field', message: 'Condition references unknown field "nope"', severity: 'error' },
      { path: 'fields[1].validation.rules[1].require.gte.setting', message: 'Condition references unknown setting "missing"', severity: 'error' },
    ]);
  });

  it('reports an unknown setting in showIf, and a field outside the repeating group', () => {
    const showIf = parsed({
      id: 'f',
      version: 1,
      fields: [{ id: 'a', type: 'number' }, { id: 'b', type: 'number', showIf: { field: 'a', gt: { setting: 'x' } } }],
    });
    expect(find(showIf, 'unknown setting')).toHaveLength(1);
    const grouped = parsed({
      id: 'f',
      version: 1,
      fields: [
        { id: 'outer', type: 'date' },
        { kind: 'repeat', id: 'g', fields: [{ id: 'inner', type: 'date', validation: { rules: [{ require: { field: 'inner', gte: { field: 'outer' } }, message: 'm' }] } }] },
      ],
    });
    expect(checkDefinition(grouped, coreRegistry)).toEqual([]);
    const reverse = parsed({
      id: 'f',
      version: 1,
      fields: [
        { id: 'outer', type: 'date', validation: { rules: [{ require: { field: 'outer', gte: { field: 'inner' } }, message: 'm' }] } },
        { kind: 'repeat', id: 'g', fields: [{ id: 'inner', type: 'date' }] },
      ],
    });
    expect(find(reverse, 'only fields of the same group')).toHaveLength(1);
  });

  it('warns about operands that hold different kinds of value', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      settings: { flag: true, text: 'abc', date: '2026-01-01' },
      fields: [
        { id: 'n', type: 'number' },
        { id: 'd', type: 'date' },
        { id: 'dt', type: 'datetime' },
        {
          id: 'x',
          type: 'number',
          validation: {
            rules: [
              { require: { field: 'n', gte: { field: 'd' } }, message: 'a' },
              { require: { field: 'd', gte: { field: 'dt' } }, message: 'b' },
              { require: { field: 'n', gte: { setting: 'flag' } }, message: 'c' },
              { require: { field: 'n', gte: { setting: 'date' } }, message: 'd' },
              { require: { field: 'd', gte: { setting: 'text' } }, message: 'e' },
              { require: { field: 'd', gte: { setting: 'date' } }, message: 'f' },
              { require: { field: 'n', gte: { field: 'n' } }, message: 'g' },
            ],
          },
        },
      ],
    };
    const issues = check(def);
    expect(issues.map((issue) => [issue.path, issue.severity])).toEqual([
      ['fields[3].validation.rules[0].require.gte', 'warning'],
      ['fields[3].validation.rules[1].require.gte', 'warning'],
      ['fields[3].validation.rules[2].require.gte', 'warning'],
      ['fields[3].validation.rules[3].require.gte', 'warning'],
      ['fields[3].validation.rules[4].require.gte', 'error'],
    ]);
  });

  it('reports a blank rule message', () => {
    const issues = check(scanForm([{ require: { field: 'started', isNotEmpty: true }, message: '   ' }]));
    expect(issues).toEqual([
      { path: 'fields[1].validation.rules[0].message', message: 'Rule message is empty; say what the user should change', severity: 'error' },
    ]);
  });

  it('finds a showIf cycle through an operand, and ignores references made by rules', () => {
    const cycle = parsed({
      id: 'f',
      version: 1,
      fields: [
        { id: 'a', type: 'number', showIf: { field: 'b', isNotEmpty: true } },
        { id: 'b', type: 'number', showIf: { field: 'c', gt: { field: 'a' } } },
        { id: 'c', type: 'number' },
      ],
    });
    const cycles = checkDefinition(cycle, coreRegistry).filter((issue) => issue.message.includes('reference cycle'));
    expect(cycles.map((issue) => issue.path).sort()).toEqual(['fields[0].showIf', 'fields[1].showIf']);
    expect(cycles[0]!.message).toContain('a → b → a');

    // The same loop through rules is fine: a rule decides no visibility.
    const rules = parsed({
      id: 'f',
      version: 1,
      fields: [
        { id: 'a', type: 'number', validation: { rules: [{ require: { field: 'a', gt: { field: 'b' } }, message: 'm' }] } },
        { id: 'b', type: 'number', validation: { rules: [{ require: { field: 'b', gt: { field: 'a' } }, message: 'm' }] } },
      ],
    });
    expect(checkDefinition(rules, coreRegistry)).toEqual([]);
  });

  it('reports a showIf that reads its own field, as the tested field and as an operand', () => {
    const own = parsed({ id: 'f', version: 1, fields: [{ id: 'a', type: 'number', showIf: { field: 'a', gt: { field: 'a' } } }] });
    expect(checkDefinition(own, coreRegistry).filter((issue) => issue.message.includes('itself'))).toHaveLength(2);
  });
});
