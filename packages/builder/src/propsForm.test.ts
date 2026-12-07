import { coreRegistry, parseFormDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { applyPropChange, humanize, jsonEqual, propsFormFromSchema } from './propsForm';

describe('propsFormFromSchema', () => {
  // Pinned per built-in type: a change in z.toJSONSchema output shows up here first.
  it.each([
    ['text', [{ id: 'inputType', type: 'select', label: 'Input type', props: { options: ['text', 'email', 'tel', 'url'].map((value) => ({ value, label: value })) } }], []],
    ['textarea', [{ id: 'rows', type: 'number', label: 'Rows', validation: { min: 1 }, props: { step: 1 } }], []],
    [
      'number',
      [
        { id: 'step', type: 'number', label: 'Step' },
        { id: 'control', type: 'select', label: 'Control', props: { options: ['input', 'slider'].map((value) => ({ value, label: value })) } },
        { id: 'integer', type: 'checkbox', label: 'Integer only' },
        { id: 'unit', type: 'text', label: 'Unit' },
      ],
      [],
    ],
    ['select', [], ['options']],
    // The date types take optional bounds, which are typed as text in their stored format.
    ['date', [{ id: 'min', type: 'text', label: 'Min' }, { id: 'max', type: 'text', label: 'Max' }], []],
    ['datetime', [{ id: 'min', type: 'text', label: 'Min' }, { id: 'max', type: 'text', label: 'Max' }], []],
    ['date-range', [{ id: 'min', type: 'text', label: 'Min' }, { id: 'max', type: 'text', label: 'Max' }], []],
  ])('maps the built-in %s type', (type, fields, jsonKeys) => {
    const form = propsFormFromSchema(coreRegistry.get(type)!.propsSchema);
    expect(form.definition.fields).toEqual(fields);
    expect(form.jsonKeys).toEqual(jsonKeys);
    expect(form.wholeJson).toBe(false);
    expect(parseFormDef(form.definition).success).toBe(true);
  });

  it.each(['date', 'datetime', 'date-range'])('has no required setting for the %s type, only optional bounds', (type) => {
    expect(propsFormFromSchema(coreRegistry.get(type)!.propsSchema).required.size).toBe(0);
  });

  it('maps the playground rating schema, keeping bounds and requiredness', () => {
    const form = propsFormFromSchema(z.strictObject({ max: z.number().int().min(2).max(10) }));
    expect(form.definition.fields).toEqual([{ id: 'max', type: 'number', label: 'Max', validation: { min: 2, max: 10 }, props: { step: 1 } }]);
    expect([...form.required]).toEqual(['max']);
  });

  it('maps booleans and described strings, and sends everything else to JSON', () => {
    const form = propsFormFromSchema(
      z.object({
        compact: z.boolean().optional(),
        hint: z.string().describe('Shown under the control'),
        when: z.date().optional(),
        tags: z.array(z.string()),
        'odd-key': z.string(),
        mixed: z.enum(['a', 'b']).or(z.number()),
      }),
    );
    expect(form.definition.fields).toEqual([
      { id: 'compact', type: 'checkbox', label: 'Compact' },
      { id: 'hint', type: 'text', label: 'Hint', description: 'Shown under the control' },
    ]);
    expect(form.jsonKeys).toEqual(['when', 'tags', 'odd-key', 'mixed']);
  });

  it('falls back to editing the whole props object as JSON', () => {
    expect(propsFormFromSchema(undefined).wholeJson).toBe(true);
    expect(propsFormFromSchema(z.record(z.string(), z.number())).wholeJson).toBe(true);
    expect(propsFormFromSchema(z.custom<unknown>(() => true)).wholeJson).toBe(true);
  });
});

describe('applyPropChange', () => {
  const required = new Set(['rows']);

  it('stores changed values and removes values equal to the default', () => {
    expect(applyPropChange(undefined, 'inputType', 'email', { inputType: 'text' }, new Set())).toEqual({ inputType: 'email' });
    expect(applyPropChange({ inputType: 'email' }, 'inputType', 'text', { inputType: 'text' }, new Set())).toBeUndefined();
    expect(applyPropChange({ a: 1, inputType: 'email' }, 'inputType', 'text', { inputType: 'text' }, new Set())).toEqual({ a: 1 });
  });

  it('removes blank optional values but keeps required ones', () => {
    expect(applyPropChange({ step: 2 }, 'step', null, undefined, new Set())).toBeUndefined();
    expect(applyPropChange({ hint: 'x' }, 'hint', '', undefined, new Set())).toBeUndefined();
    expect(applyPropChange({ compact: true }, 'compact', false, undefined, new Set())).toBeUndefined();
    expect(applyPropChange({ compact: true }, 'compact', false, { compact: true }, new Set())).toEqual({ compact: false });
    expect(applyPropChange({ rows: 4 }, 'rows', null, undefined, required)).toEqual({ rows: null });
    expect(applyPropChange({ rows: 4 }, 'rows', undefined, undefined, required)).toBeUndefined();
  });

  it('compares structured defaults by value', () => {
    expect(applyPropChange({ options: [{ value: 'a' }] }, 'options', [], { options: [] }, new Set())).toBeUndefined();
    expect(jsonEqual({ a: [1, { b: null }] }, { a: [1, { b: null }] })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(jsonEqual([1], { 0: 1 })).toBe(false);
  });
});

it('humanizes property keys', () => {
  expect(['inputType', 'max', 'show_icon', 'maxURLLength'].map(humanize)).toEqual(['Input type', 'Max', 'Show icon', 'Max urllength']);
});
