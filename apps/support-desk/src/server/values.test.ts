// @vitest-environment node
import { coreRegistry, type FormDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import { serverRegistry } from './registry';
import { checkRepeatCounts, checkValueShapes, cleanAndValidate, pickFieldValues, VALUE_SHAPES } from './values';

const definition: FormDef = {
  id: 'example',
  version: 1,
  fields: [
    { id: 'contact.email', type: 'text', label: 'Email' },
    { id: 'count', type: 'number', label: 'Count' },
    { id: 'agree', type: 'checkbox', label: 'Agree' },
    { id: 'size', type: 'select', label: 'Size', props: { options: [{ value: 's', label: 'Small' }] } },
    { kind: 'repeat', id: 'items', itemLabel: 'Item', fields: [{ id: 'name', type: 'text', label: 'Name' }] },
  ],
};

describe('pickFieldValues', () => {
  it('keeps only the definition’s value paths, nested and inside items', () => {
    expect(
      pickFieldValues(definition, {
        contact: { email: 'a@example.com', phone: '123' },
        count: 2,
        extra: true,
        items: [{ name: 'One', secret: 'x' }, { name: 'Two' }],
      }),
    ).toEqual({ contact: { email: 'a@example.com' }, count: 2, items: [{ name: 'One' }, { name: 'Two' }] });
  });

  it('keeps empty items in place, and drops a group whose value is not a list', () => {
    expect(pickFieldValues(definition, { items: [{}, { name: 'Two' }] })).toEqual({ items: [{}, { name: 'Two' }] });
    expect(pickFieldValues(definition, { items: 'not a list' })).toEqual({});
  });
});

describe('checkValueShapes', () => {
  it('reports each value of the wrong JavaScript type by its path', () => {
    expect(
      checkValueShapes(definition, { contact: { email: 1 }, count: '2', agree: 'yes', size: 3, items: [{ name: null }] }),
    ).toEqual({
      'contact.email': expect.any(String),
      count: expect.any(String),
      agree: expect.any(String),
      size: expect.any(String),
      'items[0].name': expect.any(String),
    });
  });

  it('refuses a field type with no shape, with or without a value, instead of letting it through', () => {
    const odd: FormDef = { id: 'odd', version: 1, fields: [{ id: 'm', type: 'mystery', label: 'M', required: true }] };
    expect(checkValueShapes(odd, { m: { nested: [1] } })).toEqual({ m: expect.any(String) });
    expect(checkValueShapes(odd, {})).toEqual({ m: expect.any(String) });
  });

  it('knows a shape for every field type the server registry validates', () => {
    expect(serverRegistry.list().map((type) => type.type).filter((type) => !Object.hasOwn(VALUE_SHAPES, type))).toEqual([]);
  });

  it('accepts each type’s own empty value, and missing values', () => {
    expect(checkValueShapes(definition, { contact: { email: '' }, count: null, agree: false, size: null, items: [{}] })).toEqual({});
  });
});

describe('checkRepeatCounts', () => {
  it('refuses more items than the library reads, rather than dropping the rest', () => {
    expect(checkRepeatCounts(definition, { items: Array.from({ length: 101 }, () => ({})) })).toEqual({ items: expect.any(String) });
    expect(checkRepeatCounts(definition, { items: Array.from({ length: 100 }, () => ({})) })).toEqual({});
  });
});

describe('cleanAndValidate', () => {
  it('rejects anything but an object', () => {
    expect(cleanAndValidate(definition, ['x'], coreRegistry)).toMatchObject({ ok: false });
  });

  it('returns the cleaned values when they are valid', () => {
    expect(cleanAndValidate(definition, { size: 's', other: 1 }, coreRegistry)).toEqual({ ok: true, values: { size: 's' } });
  });
});
