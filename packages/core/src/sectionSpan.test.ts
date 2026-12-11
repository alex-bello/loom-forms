import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { checkDefinition } from './registry';
import { formDefJsonSchema, parseFormDef, type FormDef } from './schema';

const form = (section: Record<string, unknown> = {}) => ({
  id: 'f',
  version: 1,
  columns: 4,
  fields: [{ kind: 'section', id: 's', title: 'S', fields: [{ id: 'a', type: 'text' }], ...section }],
});

describe('section span', () => {
  it('accepts 1 to 4 and an omitted value, keeping the value', () => {
    for (const span of [1, 2, 3, 4]) {
      const result = parseFormDef(form({ span }));
      expect(result.success).toBe(true);
      expect(result.success && (result.data.fields[0] as { span?: number }).span).toBe(span);
    }
    expect(parseFormDef(form()).success).toBe(true);
  });

  it('accepts a span in a step, a section and a repeating group', () => {
    const inner = { kind: 'section', id: 'in', span: 2, fields: [{ id: 'b', type: 'text' }] };
    const defs = [
      { id: 'f', version: 1, layout: 'wizard', fields: [{ kind: 'step', id: 'st', title: 'T', columns: 3, fields: [inner] }] },
      form({ columns: 3, fields: [inner] }),
      { id: 'f', version: 1, fields: [{ kind: 'repeat', id: 'r', columns: 3, fields: [inner] }] },
    ];
    for (const def of defs) expect(parseFormDef(def).success).toBe(true);
  });

  it.each([5, 0, -1, 1.5])('rejects span %s with an issue at the section span', (span) => {
    const result = parseFormDef(form({ span }));
    expect(result.success).toBe(false);
    expect(result.issues.map((issue) => issue.path)).toContain('fields[0].span');
  });

  it('rejects a non-number', () => {
    expect(parseFormDef(form({ span: '2' })).success).toBe(false);
  });

  it('is listed in the JSON Schema for a section', () => {
    const json = JSON.stringify(formDefJsonSchema());
    const found = json.match(/"kind":\{"type":"string","const":"section"\}[^]*?"span":\{[^}]*\}/);
    expect(found?.[0]).toMatch(/"span":\{[^}]*"minimum":1[^}]*"maximum":4|"span":\{[^}]*"maximum":4[^}]*"minimum":1/);
    expect(found?.[0]).toContain('"integer"');
  });

  it('reports nothing for a section with a span, even above the parent columns', () => {
    expect(checkDefinition(form({ span: 4 }) as unknown as FormDef, coreRegistry)).toEqual([]);
    expect(checkDefinition({ ...form({ span: 3 }), columns: undefined } as unknown as FormDef, coreRegistry)).toEqual([]);
  });

  it('still rejects an unknown key on a section', () => {
    expect(parseFormDef(form({ newRow: true })).success).toBe(false);
  });
});
