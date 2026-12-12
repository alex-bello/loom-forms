import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { getFormVisibility } from './conditions';
import type { FieldFormContext } from './messages';
import type { FieldTypeCore } from './registry';
import type { FormDef } from './schema';
import { validateForm } from './validation';

/** A type whose `validate` records what `context.form.read` gives it, per field and call. */
const reads: Array<{ field: string; seen: Record<string, unknown> }> = [];
const probe: FieldTypeCore<null> = {
  type: 'probe',
  label: 'Probe',
  emptyValue: null,
  isEmpty: () => false,
  toText: () => '',
  validate: (_value, field, context) => {
    const form: FieldFormContext | undefined = context?.form;
    const ids = ['a', 'b', 'hidden', 'nope', 'rows', 'other'];
    reads.push({ field: field.id, seen: Object.fromEntries(ids.map((id) => [id, form?.read(id)])) });
    return undefined;
  },
};
const registry = coreRegistry.with(probe);

const form: FormDef = {
  id: 'f',
  version: 1,
  fields: [
    { id: 'a', type: 'number', label: 'A' },
    { id: 'toggle', type: 'checkbox', label: 'Toggle' },
    { id: 'hidden', type: 'number', label: 'Hidden', showIf: { field: 'toggle', equals: true } },
    { id: 'p', type: 'probe', label: 'P' },
    {
      kind: 'repeat',
      id: 'rows',
      title: 'Rows',
      itemLabel: 'Row',
      fields: [
        { id: 'b', type: 'number', label: 'B' },
        { id: 'q', type: 'probe', label: 'Q' },
      ],
    },
  ],
};

describe('FieldFormContext.read', () => {
  it('reads like a condition does, in validateForm', () => {
    reads.length = 0;
    validateForm(form, { a: 3, toggle: false, hidden: 9, p: null, rows: [{ b: 1, q: null }, { b: 2, q: null }] }, registry);
    const outside = reads.find((entry) => entry.field === 'p')!.seen;
    expect(outside.a).toBe(3);
    expect(outside.hidden).toBeUndefined(); // hidden reads as missing
    expect(outside.nope).toBeUndefined(); // unknown
    expect(outside.b).toBeUndefined(); // a repeated field cannot be read from outside its group
  });

  it('reads the current item for a field in the same repeating group', () => {
    reads.length = 0;
    validateForm(form, { a: 3, toggle: true, hidden: 9, p: null, rows: [{ b: 1, q: null }, { b: 2, q: null }] }, registry);
    expect(reads.find((entry) => entry.field === 'p')!.seen.hidden).toBe(9);
    const items = reads.filter((entry) => entry.field === 'q').map((entry) => entry.seen);
    expect(items.map((seen) => seen.b)).toEqual([1, 2]);
    expect(items.every((seen) => seen.a === 3)).toBe(true);
  });

  it('is on getFormVisibility, scoped by item', () => {
    const repeat = form.fields[4] as Extract<(typeof form.fields)[number], { kind: 'repeat' }>;
    const visibility = getFormVisibility(form, { a: 1, toggle: false, rows: [{ b: 5 }, { b: 6 }] }, registry);
    expect(visibility.read('a')).toBe(1);
    expect(visibility.read('b')).toBeUndefined();
    expect(visibility.read('b', { repeat, index: 1 })).toBe(6);
    expect(visibility.read('hidden')).toBeUndefined();
  });
});
