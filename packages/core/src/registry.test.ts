import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { coreRegistry, textFieldType } from './builtins';
import { checkDefinition, checkFieldType, createRegistry, FIELD_TYPE_PATTERN, FieldTypeError, MAX_FIELD_TYPE_LENGTH, type FieldTypeCore } from './registry';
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

  it('throws a FieldTypeError that lists every problem', () => {
    const broken = { type: 'address', label: '', toText: 'nope' } as unknown as FieldTypeCore;
    let error: unknown;
    try {
      createRegistry([broken]);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(FieldTypeError);
    expect(error).toMatchObject({
      name: 'FieldTypeError',
      type: 'address',
      message: 'Field type "address" is invalid: label must be a non-empty string; emptyValue is missing (use null for "no value"); toText must be a function',
    });
    expect((error as FieldTypeError).issues.map((issue) => issue.member)).toEqual(['label', 'emptyValue', 'toText']);
  });

  it('checks types added with with(), and refuses the same type twice in one call', () => {
    expect(() => coreRegistry.with({ ...rating, label: ' ' })).toThrow(FieldTypeError);
    expect(() => coreRegistry.with(rating, { ...rating, label: 'Stars' })).toThrow(/Duplicate field type "rating"; pass each type once/);
    // Replacing a type registered earlier is still the way to override one.
    expect(coreRegistry.with(rating).with({ ...rating, label: 'Stars' }).get('rating')?.label).toBe('Stars');
  });

  it('runs extra checks on every registry derived with with()', () => {
    const check = (fieldType: FieldTypeCore) => (fieldType.type.startsWith('x') ? [] : [{ member: 'type', message: 'must start with x' }]);
    const registry = createRegistry([{ ...rating, type: 'xrating' }], { check });
    expect(() => registry.with(rating)).toThrow('Field type "rating" is invalid: must start with x');
    expect(registry.with({ ...rating, type: 'xstars' }).has('xstars')).toBe(true);
    expect(() => createRegistry([rating], { check })).toThrow(FieldTypeError);
  });

  it('accepts every built-in type', () => {
    for (const fieldType of coreRegistry.list()) expect(checkFieldType(fieldType)).toEqual([]);
  });
});

describe('checkFieldType', () => {
  const valid = rating;
  const member = (patch: Record<string, unknown>) => checkFieldType({ ...valid, ...patch }).map((issue) => issue.member);

  it.each([
    ['rating'],
    ['star_rating'],
    ['star-rating'],
    ['acme:address'],
    ['geo.point'],
    ['acme:geo.point2'],
    ['a'.repeat(MAX_FIELD_TYPE_LENGTH)],
  ])('accepts the type name %j', (type) => {
    expect(checkFieldType({ ...valid, type })).toEqual([]);
  });

  it.each([
    [''],
    [42],
    [undefined],
    ['1star'],
    ['_rating'],
    ['star rating'],
    ['acme:'],
    ['acme::address'],
    ['acme:1'],
    ['rating!'],
    ['a'.repeat(MAX_FIELD_TYPE_LENGTH + 1)],
  ])('rejects the type name %j', (type) => {
    expect(member({ type })).toEqual(['type']);
    if (typeof type === 'string' && type.length <= MAX_FIELD_TYPE_LENGTH) expect(FIELD_TYPE_PATTERN.test(type)).toBe(false);
  });

  it.each<[string, Record<string, unknown>]>([
    ['an empty label', { label: '' }],
    ['a blank label', { label: '   ' }],
    ['a missing label', { label: undefined }],
    ['a non-string label', { label: 3 }],
  ])('rejects %s', (_name, patch) => {
    expect(member(patch)).toEqual(['label']);
  });

  it('requires emptyValue but allows null and falsy values', () => {
    expect(member({ emptyValue: undefined })).toEqual(['emptyValue']);
    const { emptyValue: _omitted, ...withoutEmpty } = valid;
    expect(checkFieldType(withoutEmpty).map((issue) => issue.member)).toEqual(['emptyValue']);
    for (const emptyValue of [null, '', 0, false, [], {}]) expect(member({ emptyValue })).toEqual([]);
  });

  it('requires toText, and functions for isEmpty and validate when present', () => {
    expect(member({ toText: undefined })).toEqual(['toText']);
    expect(member({ isEmpty: true, validate: 'required' })).toEqual(['isEmpty', 'validate']);
    expect(member({ isEmpty: () => false, validate: () => undefined })).toEqual([]);
  });

  it('requires defaultProps to be a plain object when present', () => {
    for (const defaultProps of [[], 'max', 5, null, new Date(), new Map()]) expect(member({ defaultProps })).toEqual(['defaultProps']);
    for (const defaultProps of [{}, { max: 5 }, Object.create(null)]) expect(member({ defaultProps })).toEqual([]);
  });

  it('requires propsSchema to have safeParse when present', () => {
    expect(member({ propsSchema: { max: 5 } })).toEqual(['propsSchema']);
    expect(member({ propsSchema: null })).toEqual(['propsSchema']);
    expect(member({ propsSchema: z.strictObject({ max: z.number() }) })).toEqual([]);
    expect(member({ propsSchema: { safeParse: () => ({ success: true }) } })).toEqual([]);
  });

  it('rejects things that are not objects', () => {
    for (const value of [null, undefined, 'rating', 3, () => rating]) {
      expect(checkFieldType(value)).toEqual([{ member: '', message: 'a field type must be an object' }]);
    }
    expect(() => createRegistry([null as unknown as FieldTypeCore])).toThrow('Field type is invalid: a field type must be an object');
  });

  it('never calls the type’s own functions', () => {
    const spy = () => {
      throw new Error('called');
    };
    expect(checkFieldType({ ...valid, toText: spy, isEmpty: spy, validate: spy })).toEqual([]);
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
