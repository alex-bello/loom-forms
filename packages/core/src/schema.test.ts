import { describe, expect, it } from 'vitest';
import { formDefJsonSchema, parseFormDef, parseFormDefJson, type FormDef } from './schema';

const definition: FormDef = {
  id: 'contact',
  version: 1,
  title: 'Contact us',
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true, validation: { minLength: 2 } },
    { id: 'address.city', type: 'text', label: 'City' },
    { id: 'age', type: 'number', defaultValue: 30, validation: { min: 0, max: 150 } },
    { id: 'plan', type: 'select', props: { options: [{ value: 'free', label: 'Free' }] } },
  ],
};

describe('parseFormDef', () => {
  it('accepts a hand-written definition', () => {
    const result = parseFormDef(definition);
    expect(result.success).toBe(true);
  });

  it('round-trips through JSON unchanged', () => {
    const result = parseFormDefJson(JSON.stringify(definition));
    expect(result.success && result.data).toEqual(definition);
  });

  it('rejects unknown keys instead of silently dropping them', () => {
    const result = parseFormDef({ ...definition, fields: [{ id: 'name', type: 'text', requried: true }] });
    expect(result.success).toBe(false);
    expect(result.issues[0]).toMatchObject({ path: 'fields[0]', severity: 'error' });
    expect(result.issues[0]?.message).toContain('requried');
  });

  it('reports duplicate field ids with their location', () => {
    const result = parseFormDef({
      ...definition,
      fields: [
        { id: 'email', type: 'text' },
        { id: 'email', type: 'text' },
      ],
    });
    expect(result.issues).toContainEqual({ path: 'fields[1].id', message: 'Duplicate field id "email"', severity: 'error' });
  });

  it('rejects an id nested under another field', () => {
    const result = parseFormDef({
      ...definition,
      fields: [
        { id: 'address', type: 'text' },
        { id: 'address.city', type: 'text' },
      ],
    });
    expect(result.success).toBe(false);
    expect(result.issues[0]?.path).toBe('fields[1].id');
  });

  it.each(['1name', 'first name', 'a..b', 'a.', '__proto__.polluted', 'x.constructor'])('rejects invalid id %j', (id) => {
    expect(parseFormDef({ ...definition, fields: [{ id, type: 'text' }] }).success).toBe(false);
  });

  it('rejects an invalid regular expression', () => {
    const result = parseFormDef({ ...definition, fields: [{ id: 'x', type: 'text', validation: { pattern: '(' } }] });
    expect(result.issues[0]).toMatchObject({ path: 'fields[0].validation.pattern', message: 'Invalid regular expression' });
  });

  it('reports malformed JSON as a root issue', () => {
    const result = parseFormDefJson('{ "id": ');
    expect(result.success).toBe(false);
    expect(result.issues[0]?.path).toBe('');
    expect(result.issues[0]?.message).toMatch(/^Invalid JSON/);
  });
});

describe('formDefJsonSchema', () => {
  it('produces a JSON Schema describing the definition shape', () => {
    const schema = formDefJsonSchema();
    expect(schema).toMatchObject({ type: 'object', required: expect.arrayContaining(['id', 'version', 'fields']) });
  });
});
