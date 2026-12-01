import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { getPath, setPath } from './paths';
import type { FormDef } from './schema';
import { validateField, validateForm } from './validation';
import { resolveInitialValues } from './values';

describe('paths', () => {
  it('reads and writes nested values immutably', () => {
    const original = { name: 'Ada', address: { city: 'London', zip: 'N1' } };
    const next = setPath(original, 'address.city', 'Paris');
    expect(next).toEqual({ name: 'Ada', address: { city: 'Paris', zip: 'N1' } });
    expect(original.address.city).toBe('London');
    expect(getPath(next, 'address.city')).toBe('Paris');
    expect(getPath(next, 'address.missing.deep')).toBeUndefined();
  });

  it('creates intermediate objects and replaces non-objects', () => {
    expect(setPath({ a: 'scalar' }, 'a.b.c', 1)).toEqual({ a: { b: { c: 1 } } });
  });

  it('does not read inherited properties', () => {
    expect(getPath({}, 'toString')).toBeUndefined();
  });

  it('refuses prototype-polluting segments', () => {
    expect(() => setPath({}, '__proto__.polluted', true)).toThrow();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('resolveInitialValues', () => {
  const def: FormDef = {
    id: 'f',
    version: 1,
    fields: [
      { id: 'name', type: 'text', defaultValue: 'From definition' },
      { id: 'contact.email', type: 'text', defaultValue: 'default@example.com' },
      { id: 'age', type: 'number' },
      { id: 'agree', type: 'checkbox' },
      { id: 'mystery', type: 'unknown-type' },
    ],
  };

  it('applies initialValues > defaultValue > emptyValue', () => {
    const values = resolveInitialValues(def, coreRegistry, { contact: { email: 'given@example.com' }, extra: 1 });
    expect(values).toEqual({
      name: 'From definition',
      contact: { email: 'given@example.com' },
      age: null,
      agree: false,
      extra: 1,
    });
  });
});

describe('validation', () => {
  const registry = coreRegistry;

  it('checks required using each type’s notion of empty', () => {
    expect(validateField({ id: 'a', type: 'text', required: true }, '', registry)).toBe('This field is required');
    expect(validateField({ id: 'a', type: 'checkbox', required: true }, false, registry)).toBe('This field is required');
    expect(validateField({ id: 'a', type: 'checkbox', required: true }, true, registry)).toBeUndefined();
    expect(validateField({ id: 'a', type: 'number', required: true }, 0, registry)).toBeUndefined();
  });

  it('skips rules for empty optional fields', () => {
    expect(validateField({ id: 'a', type: 'text', validation: { minLength: 5 } }, '', registry)).toBeUndefined();
  });

  it('applies min/max, length and pattern rules', () => {
    expect(validateField({ id: 'n', type: 'number', validation: { min: 1 } }, 0, registry)).toBe('Must be at least 1');
    expect(validateField({ id: 'n', type: 'number', validation: { max: 5 } }, 6, registry)).toBe('Must be at most 5');
    expect(validateField({ id: 't', type: 'text', validation: { minLength: 3 } }, 'ab', registry)).toBe(
      'Must be at least 3 characters',
    );
    expect(validateField({ id: 't', type: 'text', validation: { maxLength: 1 } }, 'ab', registry)).toBe(
      'Must be at most 1 character',
    );
    expect(
      validateField({ id: 't', type: 'text', validation: { pattern: '^\\d+$', patternMessage: 'Digits only' } }, '12a', registry),
    ).toBe('Digits only');
  });

  it('runs type-specific validation (select options)', () => {
    const field = { id: 's', type: 'select', props: { options: [{ value: 'a', label: 'A' }] } };
    expect(validateField(field, 'a', registry)).toBeUndefined();
    expect(validateField(field, 'zzz', registry)).toBe('Choose one of the listed options');
  });

  it('does not validate unknown types', () => {
    expect(validateField({ id: 'x', type: 'nope', required: true }, undefined, registry)).toBeUndefined();
  });

  it('validateForm returns errors keyed by field id', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'contact.email', type: 'text', required: true },
        { id: 'name', type: 'text' },
      ],
    };
    expect(validateForm(def, { contact: { email: '' }, name: '' }, registry)).toEqual({
      'contact.email': 'This field is required',
    });
  });

  it('toText renders built-ins as plain text', () => {
    const select = { id: 's', type: 'select', props: { options: [{ value: 'vip', label: 'VIP' }] } };
    expect(registry.get('select')?.toText('vip', select)).toBe('VIP');
    expect(registry.get('checkbox')?.toText(true, { id: 'c', type: 'checkbox' })).toBe('Yes');
    expect(registry.get('number')?.toText(null, { id: 'n', type: 'number' })).toBe('');
  });
});
