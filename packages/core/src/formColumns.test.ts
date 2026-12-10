import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { checkDefinition } from './registry';
import { formDefJsonSchema, parseFormDef, type FormDef } from './schema';

const base = (extra: Record<string, unknown> = {}) => ({
  id: 'f',
  version: 1,
  fields: [{ id: 'a', type: 'text', span: 3 }],
  ...extra,
});

describe('form-level columns', () => {
  it('accepts 1 to 4 and an omitted value', () => {
    for (const columns of [1, 2, 3, 4]) expect(parseFormDef(base({ columns })).success).toBe(true);
    expect(parseFormDef(base()).success).toBe(true);
  });

  it.each([5, 0, 1.5])('rejects columns %s with an issue at columns', (columns) => {
    const result = parseFormDef(base({ columns }));
    expect(result.success).toBe(false);
    expect(result.issues.map((issue) => issue.path)).toContain('columns');
  });

  it('is listed in the JSON Schema', () => {
    const properties = formDefJsonSchema().properties as Record<string, { type?: string; minimum?: number; maximum?: number }>;
    expect(properties.columns).toMatchObject({ type: 'integer', minimum: 1, maximum: 4 });
  });

  it('reports an error at columns for a wizard form', () => {
    const def = base({ layout: 'wizard', columns: 2, fields: [{ kind: 'step', id: 's', fields: [{ id: 'a', type: 'text' }] }] }) as unknown as FormDef;
    const found = checkDefinition(def, coreRegistry);
    expect(found.filter((issue) => issue.path === 'columns').map((issue) => issue.severity)).toEqual(['error']);
  });

  it('reports nothing for columns in a standard form', () => {
    expect(checkDefinition(base({ columns: 3 }) as unknown as FormDef, coreRegistry)).toEqual([]);
  });
});
