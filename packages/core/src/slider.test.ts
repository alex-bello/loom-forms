import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { coreRegistry } from './builtins';
import { checkDefinition, checkFieldType, createRegistry, type FieldTypeCore } from './registry';
import { parseFormDef, type FieldDef, type FormDef } from './schema';
import { renderText } from './text';
import { validateField } from './validation';

const score = (patch: Partial<FieldDef> = {}): FieldDef => ({
  id: 'score',
  type: 'number',
  label: 'Score',
  validation: { min: 1, max: 100 },
  props: { control: 'slider', integer: true },
  ...patch,
});
const form = (field: FieldDef): FormDef => ({ id: 'review', version: 1, fields: [field] });
const issuesFor = (field: FieldDef) => checkDefinition(form(field), coreRegistry);
const check = (field: FieldDef, value: unknown) => validateField(field, value, coreRegistry);

describe('the whole-number rule of a number field', () => {
  it('refuses a decimal when integer is on, with its own message', () => {
    expect(check(score(), 50.5)).toBe('Must be a whole number');
    expect(check(score(), 50)).toBeUndefined();
  });

  it('allows decimals without integer (and with integer: false)', () => {
    expect(check(score({ props: { control: 'slider' } }), 50.5)).toBeUndefined();
    expect(check(score({ props: { integer: false } }), 50.5)).toBeUndefined();
    expect(check({ id: 'n', type: 'number' }, 0.25)).toBeUndefined();
  });

  it('still refuses values outside the bounds, before the whole-number rule', () => {
    expect(check(score(), 0)).toBe('Must be at least 1');
    expect(check(score(), 101)).toBe('Must be at most 100');
    expect(check(score(), 100.5)).toBe('Must be at most 100');
  });

  it('keeps empty as null: not required passes, required fails', () => {
    expect(check(score(), null)).toBeUndefined();
    expect(check(score({ required: true }), null)).toBe('This field is required');
    expect(check(score({ required: true }), 1)).toBeUndefined();
  });

  it('uses the catalog in effect for the message', () => {
    expect(validateField(score(), 1.5, coreRegistry, { notAnInteger: () => 'Ganze Zahl' })).toBe('Ganze Zahl');
  });

  it('shows the value in text output', () => {
    expect(renderText(form(score()), { score: 42 }, coreRegistry)).toContain('42');
  });
});

describe('props of a number field', () => {
  const parse = (props: Record<string, unknown>) => issuesFor({ id: 'n', type: 'number', props }).filter((issue) => issue.severity === 'error');

  it('accepts the new properties', () => {
    expect(parse({ control: 'input', integer: false, unit: 'points', step: 5 })).toEqual([]);
  });

  it('refuses an unknown control and wrong types', () => {
    expect(parse({ control: 'dial' }).map((issue) => issue.path)).toEqual(['fields[0].props.control']);
    expect(parse({ integer: 'yes' }).map((issue) => issue.path)).toEqual(['fields[0].props.integer']);
    expect(parse({ unit: 3 }).map((issue) => issue.path)).toEqual(['fields[0].props.unit']);
  });

  it('is in the schema parse of a definition too', () => {
    expect(parseFormDef(form(score())).success).toBe(true);
  });
});

describe('checkDefinition for a slider', () => {
  it('has nothing to say about a complete slider', () => {
    expect(issuesFor(score())).toEqual([]);
  });

  it('reports a missing bound as an error at that bound', () => {
    expect(issuesFor(score({ validation: { max: 100 } }))).toEqual([
      { path: 'fields[0].validation.min', message: 'A slider needs validation.min', severity: 'error' },
    ]);
    expect(issuesFor(score({ validation: { min: 1 } }))).toEqual([
      { path: 'fields[0].validation.max', message: 'A slider needs validation.max', severity: 'error' },
    ]);
    expect(issuesFor(score({ validation: undefined })).map((issue) => issue.path)).toEqual([
      'fields[0].validation.min',
      'fields[0].validation.max',
    ]);
  });

  it('reports min above max as an error', () => {
    expect(issuesFor(score({ validation: { min: 10, max: 5 } }))).toEqual([
      { path: 'fields[0].validation.max', message: 'validation.min must not be greater than validation.max', severity: 'error' },
    ]);
    expect(issuesFor(score({ validation: { min: 5, max: 5 } }))).toEqual([]);
  });

  it('does not require bounds of a plain input', () => {
    expect(issuesFor({ id: 'n', type: 'number' })).toEqual([]);
    expect(issuesFor({ id: 'n', type: 'number', props: { control: 'input' } })).toEqual([]);
  });

  it('finds the field inside a section and a repeating group', () => {
    const nested: FormDef = {
      id: 'f',
      version: 1,
      fields: [{ kind: 'section', id: 's', fields: [{ id: 'a', type: 'number', props: { control: 'slider' } }] }],
    };
    expect(checkDefinition(nested, coreRegistry).map((issue) => issue.path)).toEqual([
      'fields[0].fields[0].validation.min',
      'fields[0].fields[0].validation.max',
    ]);
  });

  it('warns about integer with a fractional step', () => {
    const issues = issuesFor(score({ props: { control: 'slider', integer: true, step: 0.5 } }));
    expect(issues).toEqual([
      { path: 'fields[0].props.step', message: 'step is not a whole number, but integer only allows whole numbers', severity: 'warning' },
    ]);
    expect(issuesFor(score({ props: { integer: true, step: 5 } }))).toEqual([]);
    expect(issuesFor(score({ props: { control: 'slider', step: 0.5 } }))).toEqual([]);
  });

  it('reports a bad prop and still checks the rest, as if the bad prop were left out', () => {
    const issues = issuesFor(score({ props: { control: 'slider', step: -1 }, validation: undefined }));
    expect(issues.map((issue) => issue.path)).toEqual(['fields[0].props.step', 'fields[0].validation.min', 'fields[0].validation.max']);
  });

  it('falls back to the default of a bad control, so no slider rules apply', () => {
    const issues = issuesFor({ id: 'n', type: 'number', props: { control: 'dial' } });
    expect(issues.map((issue) => issue.path)).toEqual(['fields[0].props.control']);
  });

  it('leaves out an unknown prop too, and still checks the others', () => {
    const issues = issuesFor(score({ props: { control: 'slider', color: 'red' }, validation: undefined }));
    expect(issues.map((issue) => issue.path)).toEqual(['fields[0].props', 'fields[0].validation.min', 'fields[0].validation.max']);
  });
});

describe('the checkField hook of a field type', () => {
  const base: FieldTypeCore<string> = { type: 'custom', label: 'Custom', emptyValue: '', toText: String };

  it('is checked as a function by checkFieldType', () => {
    expect(checkFieldType({ ...base, checkField: () => [] })).toEqual([]);
    expect(checkFieldType({ ...base, checkField: 'nope' })).toEqual([{ member: 'checkField', message: 'checkField must be a function' }]);
  });

  it('is rejected by createRegistry when it is not a function', () => {
    expect(() => createRegistry([{ ...base, checkField: 3 } as unknown as FieldTypeCore])).toThrow(/checkField must be a function/);
  });

  it('adds the items to checkDefinition with the field’s path prefixed', () => {
    const registry = createRegistry([
      { ...base, checkField: (field) => [{ path: ['props', 'x'], message: `bad ${field.id}`, severity: 'warning' as const }] },
    ]);
    const def: FormDef = { id: 'f', version: 1, fields: [{ id: 'a', type: 'custom' }] };
    expect(checkDefinition(def, registry)).toEqual([{ path: 'fields[0].props.x', message: 'bad a', severity: 'warning' }]);
  });

  it('sees props without the keys that failed propsSchema', () => {
    const seen: unknown[] = [];
    const registry = createRegistry([
      {
        ...base,
        defaultProps: { size: 1 },
        propsSchema: z.strictObject({ size: z.number(), label: z.string().optional() }),
        checkField: (field) => (seen.push(field.props), []),
      },
    ]);
    const def: FormDef = { id: 'f', version: 1, fields: [{ id: 'a', type: 'custom', props: { size: 'big', label: 'x' } }] };
    expect(checkDefinition(def, registry).map((issue) => issue.path)).toEqual(['fields[0].props.size']);
    expect(seen).toEqual([{ label: 'x' }]);
  });

  it('is skipped when props are not an object at all', () => {
    let calls = 0;
    const registry = createRegistry([{ ...base, propsSchema: z.strictObject({}), checkField: () => (calls++, []) }]);
    const def = { id: 'f', version: 1, fields: [{ id: 'a', type: 'custom', props: 'nope' }] } as unknown as FormDef;
    expect(checkDefinition(def, registry)).toHaveLength(1);
    expect(calls).toBe(0);
  });

  it('turns a throwing hook into one error for the field and still checks the other fields', () => {
    const registry = createRegistry([
      {
        ...base,
        checkField: () => {
          throw new Error('boom');
        },
      },
    ]);
    const def: FormDef = { id: 'f', version: 1, fields: [{ id: 'a', type: 'custom' }, { id: 'b', type: 'custom' }] };
    expect(checkDefinition(def, registry)).toEqual([
      { path: 'fields[0]', message: 'The check for custom fields failed: boom', severity: 'error' },
      { path: 'fields[1]', message: 'The check for custom fields failed: boom', severity: 'error' },
    ]);
  });

  it('is not called for an unknown type or another type', () => {
    let calls = 0;
    const registry = createRegistry([{ ...base, checkField: () => (calls++, []) }]);
    checkDefinition({ id: 'f', version: 1, fields: [{ id: 'a', type: 'missing' }, { id: 'b', type: 'text' }] }, registry);
    expect(calls).toBe(0);
  });
});
