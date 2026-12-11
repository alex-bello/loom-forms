import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { checkDefinition } from './registry';
import { formDefJsonSchema, parseFormDef, type FormDef } from './schema';

const wizard = (step: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id: 'w',
  version: 1,
  layout: 'wizard',
  fields: [{ kind: 'step', id: 's', title: 'S', fields: [{ id: 'a', type: 'text', span: 3 }], ...step }],
  ...extra,
});

describe('step columns', () => {
  it('accepts 1 to 4 and an omitted value, keeping the value', () => {
    for (const columns of [1, 2, 3, 4]) {
      const result = parseFormDef(wizard({ columns }));
      expect(result.success).toBe(true);
      expect(result.success && (result.data.fields[0] as { columns?: number }).columns).toBe(columns);
    }
    expect(parseFormDef(wizard()).success).toBe(true);
  });

  it.each([5, 0, -1, 1.5])('rejects step columns %s with an issue at the step columns', (columns) => {
    const result = parseFormDef(wizard({ columns }));
    expect(result.success).toBe(false);
    expect(result.issues.map((issue) => issue.path)).toContain('fields[0].columns');
  });

  it('rejects a non-number', () => {
    expect(parseFormDef(wizard({ columns: '2' })).success).toBe(false);
  });

  it('is listed in the JSON Schema for a step', () => {
    const json = JSON.stringify(formDefJsonSchema());
    const step = (JSON.parse(json) as { $defs?: Record<string, unknown> });
    const found = JSON.stringify(step).match(/"kind":\{"type":"string","const":"step"\}[^]*?"columns":\{[^}]*\}/);
    expect(found?.[0]).toMatch(/"columns":\{[^}]*"minimum":1[^}]*"maximum":4|"columns":\{[^}]*"maximum":4[^}]*"minimum":1/);
    expect(found?.[0]).toContain('"integer"');
  });

  it('reports nothing for a step with columns', () => {
    expect(checkDefinition(wizard({ columns: 2 }) as unknown as FormDef, coreRegistry)).toEqual([]);
  });

  it('still reports form-level columns on a wizard as an error pointing to step columns', () => {
    const found = checkDefinition(wizard({ columns: 2 }, { columns: 2 }) as unknown as FormDef, coreRegistry).filter((issue) => issue.path === 'columns');
    expect(found.map((issue) => issue.severity)).toEqual(['error']);
    expect(found[0]!.message).toContain('set `columns` on a step');
  });
});
