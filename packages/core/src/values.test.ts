import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { getPath, setPath } from './paths';
import type { FieldTypeCore } from './registry';
import type { FieldDef, FormDef, RepeatDef } from './schema';
import { validateField, validateForm } from './validation';
import { createRepeatItem, resolveInitialValues } from './values';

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

describe('a "" starting value', () => {
  const options = { options: [{ value: 'a', label: 'A' }] };
  const cases: Array<[string, FieldDef, unknown]> = [
    ['select', { id: 'x', type: 'select', props: options }, null],
    ['date', { id: 'x', type: 'date' }, null],
    ['datetime', { id: 'x', type: 'datetime' }, null],
    ['number', { id: 'x', type: 'number' }, null],
    ['checkbox', { id: 'x', type: 'checkbox' }, false],
  ];
  const form = (...fields: FieldDef[]): FormDef => ({ id: 'f', version: 1, fields });

  it.each(cases)('starts a %s default of "" as its empty value', (_type, field, empty) => {
    expect(resolveInitialValues(form({ ...field, defaultValue: '' }), coreRegistry)).toEqual({ x: empty });
  });

  it.each(cases)('starts a %s initial value of "" as its empty value', (_type, field, empty) => {
    expect(resolveInitialValues(form(field), coreRegistry, { x: '' })).toEqual({ x: empty });
  });

  it('does not let an initial "" fall through to the default', () => {
    const def = form({ id: 'x', type: 'select', props: options, defaultValue: 'a' });
    expect(resolveInitialValues(def, coreRegistry, { x: '' })).toEqual({ x: null });
  });

  it('leaves a bare "" on a date-range as it is: its own check does not count it as empty', () => {
    expect(resolveInitialValues(form({ id: 'x', type: 'date-range', defaultValue: '' }), coreRegistry)).toEqual({ x: '' });
    expect(resolveInitialValues(form({ id: 'x', type: 'date-range' }), coreRegistry, { x: '' })).toEqual({ x: '' });
  });

  it('handles nested field IDs and keeps keys the definition does not mention', () => {
    const def = form({ id: 'when.day', type: 'date' });
    expect(resolveInitialValues(def, coreRegistry, { when: { day: '', note: 1 }, other: 2 })).toEqual({
      when: { day: null, note: 1 },
      other: 2,
    });
  });

  it('keeps "" for types whose empty value is "" and for unknown types', () => {
    const def = form({ id: 'a', type: 'text', defaultValue: '' }, { id: 'b', type: 'textarea' }, { id: 'c', type: 'nope', defaultValue: '' });
    expect(resolveInitialValues(def, coreRegistry, { b: '' })).toEqual({ a: '', b: '', c: '' });
  });

  it('leaves other values alone, even invalid ones', () => {
    const def = form({ id: 'a', type: 'date', defaultValue: 'banana' }, { id: 'b', type: 'date' }, { id: 'c', type: 'select', props: options });
    expect(resolveInitialValues(def, coreRegistry, { b: '2026-12-04', c: ' ' })).toEqual({ a: 'banana', b: '2026-12-04', c: ' ' });
  });

  it('keeps a provided object as it is (the same reference), not a copy', () => {
    const range = { start: '2026-12-04', end: '2026-12-05' };
    const def = form({ id: 'x', type: 'date-range' });
    expect(resolveInitialValues(def, coreRegistry, { x: range }).x).toBe(range);
  });

  describe('for a custom type', () => {
    const custom = (extra: Partial<FieldTypeCore<string | null>>): FieldTypeCore<string | null> => ({
      type: 'custom',
      label: 'Custom',
      emptyValue: null,
      toText: (value) => String(value ?? ''),
      ...extra,
    });

    it('starts "" as the empty value when the type counts "" as empty (the default)', () => {
      const registry = coreRegistry.with(custom({}));
      expect(resolveInitialValues(form({ id: 'x', type: 'custom', defaultValue: '' }), registry)).toEqual({ x: null });
    });

    it('gives each field its own copy of an object empty value', () => {
      const registry = coreRegistry.with({ type: 'pair', label: 'Pair', emptyValue: { a: null }, toText: () => '' } as FieldTypeCore<{ a: null }>);
      const values = resolveInitialValues(form({ id: 'p', type: 'pair', defaultValue: '' }, { id: 'q', type: 'pair', defaultValue: '' }), registry);
      expect(values).toEqual({ p: { a: null }, q: { a: null } });
      expect(values.p).not.toBe(values.q);
    });

    it('keeps "" when the type does not count it as empty', () => {
      const registry = coreRegistry.with(custom({ isEmpty: (value) => value === null }));
      expect(resolveInitialValues(form({ id: 'x', type: 'custom', defaultValue: '' }), registry)).toEqual({ x: '' });
    });
  });

  describe('in a repeating group', () => {
    const repeat: RepeatDef = {
      kind: 'repeat',
      id: 'legs',
      fields: [
        { id: 'day', type: 'date' },
        { id: 'note', type: 'text' },
      ],
    };
    const def: FormDef = { id: 'f', version: 1, fields: [repeat] };

    it('replaces a "" in the group default items', () => {
      const withDefault: FormDef = {
        ...def,
        fields: [{ ...repeat, defaultValue: [{ day: '', note: '' }, { day: '2026-12-04' }] }],
      };
      expect(resolveInitialValues(withDefault, coreRegistry)).toEqual({
        legs: [
          { day: null, note: '' },
          { day: '2026-12-04', note: '' },
        ],
      });
    });

    it('replaces a "" in items loaded from initialValues', () => {
      expect(resolveInitialValues(def, coreRegistry, { legs: [{ day: '', note: 'x' }] })).toEqual({
        legs: [{ day: null, note: 'x' }],
      });
    });

    it('replaces a "" in a new item through createRepeatItem', () => {
      const withDefaults: RepeatDef = { ...repeat, fields: [{ id: 'day', type: 'date', defaultValue: '' }] };
      expect(createRepeatItem(withDefaults, coreRegistry)).toEqual({ day: null });
      expect(createRepeatItem(repeat, coreRegistry, { day: '' })).toEqual({ day: null, note: '' });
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
