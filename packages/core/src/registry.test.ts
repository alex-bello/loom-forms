import { describe, expect, it } from 'vitest';
import { coreRegistry, textFieldType } from './builtins';
import { checkDefinition, createRegistry, type FieldTypeCore } from './registry';
import type { FormDef } from './schema';

const rating: FieldTypeCore<number | null> = {
  type: 'rating',
  label: 'Rating',
  emptyValue: null,
  toText: (value) => (value == null ? '' : `${value} stars`),
};

describe('createRegistry', () => {
  it('registers, looks up and lists field types', () => {
    const registry = createRegistry([textFieldType, rating]);
    expect(registry.get('rating')).toBe(rating);
    expect(registry.has('text')).toBe(true);
    expect(registry.list().map((t) => t.type)).toEqual(['text', 'rating']);
  });

  it('returns undefined for unknown types instead of throwing', () => {
    expect(coreRegistry.get('signature')).toBeUndefined();
    expect(coreRegistry.has('signature')).toBe(false);
  });

  it('throws on duplicate types in one call', () => {
    expect(() => createRegistry([rating, rating])).toThrow(/Duplicate field type "rating"/);
  });

  it('with() returns a new registry and replaces same-named types', () => {
    const custom = { ...textFieldType, label: 'Custom text' };
    const extended = coreRegistry.with(custom, rating);
    expect(extended.get('text')?.label).toBe('Custom text');
    expect(extended.has('rating')).toBe(true);
    expect(coreRegistry.get('text')?.label).toBe('Text');
    expect(coreRegistry.has('rating')).toBe(false);
  });

  it('rejects field types without toText', () => {
    const broken = { type: 'broken', label: 'Broken', emptyValue: null } as unknown as FieldTypeCore;
    expect(() => createRegistry([broken])).toThrow(/toText/);
  });
});

describe('checkDefinition', () => {
  it('warns about unknown types and errors on invalid props', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'sig', type: 'signature' },
        { id: 'plan', type: 'select', props: { options: [] } },
        { id: 'email', type: 'text', props: { inputType: 'email' } },
      ],
    };
    expect(checkDefinition(def, coreRegistry)).toEqual([
      { path: 'fields[0].type', message: 'Unknown field type "signature"', severity: 'warning' },
      { path: 'fields[1].props.options', message: 'A select needs at least one option', severity: 'error' },
    ]);
  });
});
