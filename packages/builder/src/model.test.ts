import { coreRegistry, MAX_SECTION_DEPTH, parseFormDef, type FormDef, type FormItem, type RepeatDef, type SectionDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import {
  BuilderError,
  createField,
  createRepeat,
  createSection,
  duplicateItem,
  findItem,
  insertItem,
  itemIds,
  listItems,
  moveItem,
  removeItem,
  renameItem,
  uniqueId,
  updateForm,
  updateItem,
  valuePath,
  valuePathChanges,
} from './model';

const def: FormDef = {
  id: 'event',
  version: 3,
  title: 'Event',
  fields: [
    { id: 'name', type: 'text', label: 'Name' },
    {
      kind: 'section',
      id: 'contact',
      title: 'Contact',
      columns: 2,
      fields: [
        { id: 'email', type: 'text', label: 'Email', props: { inputType: 'email' } },
        { id: 'phone', type: 'text', label: 'Phone', showIf: { field: 'email', isEmpty: true } },
      ],
    },
    { id: 'notes', type: 'textarea', showIf: { all: [{ field: 'email', isNotEmpty: true }, { not: { field: 'name', equals: 'x' } }] } },
  ],
};

const ids = (items: readonly FormItem[]): unknown[] =>
  items.map((item) => ('kind' in item && item.kind === 'section' ? { [item.id]: ids(item.fields) } : item.id));

function refusal(run: () => unknown): BuilderError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(BuilderError);
    return error as BuilderError;
  }
  throw new Error('Expected the edit to be refused');
}

/** A chain of `levels` nested sections, innermost holding one field. */
function nested(levels: number, prefix = 's'): SectionDef {
  let inner: FormItem = { id: `${prefix}_field`, type: 'text' };
  for (let level = levels; level >= 1; level -= 1) inner = { kind: 'section', id: `${prefix}${level}`, fields: [inner] };
  return inner as SectionDef;
}

describe('locating items', () => {
  it('lists every item with its parent, index and depth', () => {
    expect(listItems(def).map(({ item, parent, index, depth }) => [item.id, parent, index, depth])).toEqual([
      ['name', null, 0, 0],
      ['contact', null, 1, 0],
      ['email', 'contact', 0, 1],
      ['phone', 'contact', 1, 1],
      ['notes', null, 2, 0],
    ]);
    expect(findItem(def, 'phone')).toMatchObject({ parent: 'contact', index: 1 });
    expect(findItem(def, 'nope')).toBeUndefined();
  });

  it('makes unused ids, avoiding nesting clashes and odd type names', () => {
    expect(uniqueId(def, 'text')).toBe('text1');
    expect(uniqueId({ fields: [{ id: 'text1', type: 'text' }] }, 'text')).toBe('text2');
    expect(uniqueId({ fields: [{ id: 'text1.city', type: 'text' }] }, 'text')).toBe('text2');
    expect(uniqueId(def, 'my-type')).toBe('my_type1');
    expect(uniqueId(def, '3d')).toBe('field_3d1');
    expect(uniqueId(def, '')).toBe('field1');
  });
});

describe('insertItem', () => {
  it('inserts at the root and inside nested sections, clamping the index', () => {
    let next = insertItem(def, { id: 'a', type: 'text' }, null, 0);
    next = insertItem(next, { id: 'b', type: 'text' }, 'contact', 1);
    next = insertItem(next, { id: 'c', type: 'text' }, 'contact', 99);
    next = insertItem(next, { kind: 'section', id: 'inner', fields: [{ id: 'd', type: 'text' }] }, 'contact', 0);
    expect(ids(next.fields)).toEqual(['a', 'name', { contact: [{ inner: ['d'] }, 'email', 'b', 'phone', 'c'] }, 'notes']);
  });

  it('never changes its input', () => {
    const input = structuredClone(def);
    insertItem(input, { id: 'a', type: 'text' }, 'contact', 0);
    expect(input).toEqual(def);
  });

  it('refuses unknown parents, fields as parents, duplicate ids and too much nesting', () => {
    expect(refusal(() => insertItem(def, { id: 'a', type: 'text' }, 'nope', 0)).code).toBe('unknown-item');
    expect(refusal(() => insertItem(def, { id: 'a', type: 'text' }, 'email', 0)).code).toBe('not-a-section');
    expect(refusal(() => insertItem(def, { id: 'email', type: 'text' }, null, 0)).code).toBe('duplicate-id');
    expect(refusal(() => insertItem(def, { id: 'name.first', type: 'text' }, null, 0)).code).toBe('duplicate-id');
    expect(refusal(() => insertItem(def, { kind: 'section', id: 's', fields: [{ id: 'email', type: 'text' }] }, null, 0)).code).toBe(
      'duplicate-id',
    );
    expect(insertItem(def, nested(MAX_SECTION_DEPTH), null, 0).fields).toHaveLength(4);
    expect(refusal(() => insertItem(def, nested(MAX_SECTION_DEPTH), 'contact', 0)).code).toBe('too-deep');
  });
});

describe('moveItem', () => {
  it.each<[string, string, string | null, number, unknown[]]>([
    ['down within the root', 'name', null, 1, [{ contact: ['email', 'phone'] }, 'name', 'notes']],
    ['to the end of the root', 'name', null, 99, [{ contact: ['email', 'phone'] }, 'notes', 'name']],
    ['up within a section', 'phone', 'contact', 0, ['name', { contact: ['phone', 'email'] }, 'notes']],
    ['into a section', 'notes', 'contact', 1, ['name', { contact: ['email', 'notes', 'phone'] }]],
    ['out of a section', 'email', null, 0, ['email', 'name', { contact: ['phone'] }, 'notes']],
    ['a whole section', 'contact', null, 2, ['name', 'notes', { contact: ['email', 'phone'] }]],
  ])('moves %s', (_name, id, parent, index, expected) => {
    expect(ids(moveItem(def, id, parent, index).fields)).toEqual(expected);
  });

  it('refuses moving a section into itself or a section inside it, and exceeding the depth limit', () => {
    const withInner = insertItem(def, { kind: 'section', id: 'inner', fields: [] }, 'contact', 0);
    expect(refusal(() => moveItem(withInner, 'contact', 'contact', 0)).code).toBe('into-itself');
    expect(refusal(() => moveItem(withInner, 'contact', 'inner', 0)).code).toBe('into-itself');
    const fits = insertItem(def, nested(MAX_SECTION_DEPTH - 1), null, 0);
    expect(findItem(moveItem(fits, 's1', 'contact', 0), 's3')?.depth).toBe(MAX_SECTION_DEPTH - 1);
    const deep = insertItem(def, nested(MAX_SECTION_DEPTH), null, 0);
    expect(refusal(() => moveItem(deep, 's1', 'contact', 0)).code).toBe('too-deep');
    expect(refusal(() => moveItem(def, 'nope', null, 0)).code).toBe('unknown-item');
  });
});

describe('removeItem, duplicateItem and updates', () => {
  it('removes a field or a whole section', () => {
    expect(ids(removeItem(def, 'phone').fields)).toEqual(['name', { contact: ['email'] }, 'notes']);
    expect(ids(removeItem(def, 'contact').fields)).toEqual(['name', 'notes']);
  });

  it('duplicates right after the original with fresh ids, remapping conditions inside a copied section', () => {
    const field = duplicateItem(def, 'email');
    expect(field.id).toBe('email1');
    expect(ids(field.definition.fields)).toEqual(['name', { contact: ['email', 'email1', 'phone'] }, 'notes']);
    expect(findItem(field.definition, 'email1')?.item).toMatchObject({ label: 'Email', props: { inputType: 'email' } });

    const section = duplicateItem(def, 'contact');
    expect(section.id).toBe('contact1');
    expect(ids(section.definition.fields)).toEqual([
      'name',
      { contact: ['email', 'phone'] },
      { contact1: ['email1', 'phone1'] },
      'notes',
    ]);
    expect(findItem(section.definition, 'phone1')?.item.showIf).toEqual({ field: 'email1', isEmpty: true });
    expect(findItem(section.definition, 'phone')?.item.showIf).toEqual({ field: 'email', isEmpty: true });
    expect(parseFormDef(section.definition).success).toBe(true);
  });

  it('patches items and the form, removing keys set to undefined and ignoring structural keys', () => {
    const next = updateItem(def, 'email', { label: 'E-mail', props: undefined, required: true, id: 'x', fields: [] } as never);
    expect(findItem(next, 'email')?.item).toEqual({ id: 'email', type: 'text', label: 'E-mail', required: true });
    expect(findItem(updateItem(def, 'contact', { columns: undefined, title: 'Reach us' }), 'contact')?.item).toMatchObject({
      title: 'Reach us',
      fields: expect.any(Array),
    });
    expect(updateForm(def, { title: undefined, description: 'Hi' })).toMatchObject({ description: 'Hi' });
    expect(updateForm(def, { title: undefined })).not.toHaveProperty('title');
    expect(refusal(() => updateForm(def, { id: '' })).code).toBe('invalid-id');
  });
});

describe('renameItem', () => {
  it('renames a field and every condition that refers to it', () => {
    const next = renameItem(def, 'email', 'contact_email');
    expect(findItem(next, 'contact_email')).toBeDefined();
    expect(findItem(next, 'phone')?.item.showIf).toEqual({ field: 'contact_email', isEmpty: true });
    expect(findItem(next, 'notes')?.item.showIf).toEqual({
      all: [{ field: 'contact_email', isNotEmpty: true }, { not: { field: 'name', equals: 'x' } }],
    });
    expect(parseFormDef(next).success).toBe(true);
  });

  it('renames a section without touching conditions', () => {
    const next = renameItem(def, 'contact', 'reach');
    expect(ids(next.fields)).toEqual(['name', { reach: ['email', 'phone'] }, 'notes']);
    expect(findItem(next, 'phone')?.item.showIf).toEqual(def.fields[1] && (def.fields[1] as SectionDef).fields[1]!.showIf);
  });

  it.each([
    ['', 'invalid-id'],
    ['bad id', 'invalid-id'],
    ['a.__proto__', 'invalid-id'],
    ['name', 'duplicate-id'],
    ['contact', 'duplicate-id'],
    ['name.first', 'duplicate-id'],
  ])('refuses %j (%s)', (newId, code) => {
    expect(refusal(() => renameItem(def, 'email', newId)).code).toBe(code);
  });
});

describe('creating items', () => {
  it('creates fields with unused ids, the type label and initial props', () => {
    expect(createField(def, 'text', coreRegistry)).toEqual({ id: 'text1', type: 'text', label: 'Text' });
    const select = createField(def, 'select', coreRegistry, { initialProps: { options: [{ value: 'a', label: 'A' }] } });
    expect(select).toEqual({ id: 'select1', type: 'select', label: 'Dropdown', props: { options: [{ value: 'a', label: 'A' }] } });
    expect(createField(def, 'mystery', coreRegistry)).toEqual({ id: 'mystery1', type: 'mystery', label: 'mystery' });
  });

  it('creates sections that can be inserted straight away', () => {
    const section = createSection(def);
    expect(section).toEqual({ kind: 'section', id: 'section1', title: 'Section', fields: [] });
    expect(itemIds(insertItem(def, section, null, 0)).has('section1')).toBe(true);
  });
});

describe('repeating groups', () => {
  const family: FormDef = {
    id: 'family',
    version: 1,
    fields: [
      { id: 'name', type: 'text' },
      {
        kind: 'repeat',
        id: 'children',
        title: 'Children',
        itemLabel: 'Child',
        defaultValue: [{ childName: 'Ada', address: { city: 'London' } }, { childAge: 3 }],
        fields: [
          { id: 'childName', type: 'text' },
          { id: 'childAge', type: 'number', showIf: { field: 'childName', isNotEmpty: true } },
          { kind: 'section', id: 'where', fields: [{ id: 'address.city', type: 'text' }] },
        ],
      },
      { kind: 'section', id: 'more', fields: [{ id: 'notes', type: 'textarea', showIf: { field: 'children', isNotEmpty: true } }] },
    ],
  };
  const valid = (definition: FormDef) => expect(parseFormDef(definition).issues).toEqual([]);
  const group = (definition: FormDef, id: string) => findItem(definition, id)!.item as RepeatDef;

  it('lists the group’s items as inside it, so new ids never reuse theirs', () => {
    const inside = listItems(family).filter(({ repeat }) => repeat === 'children').map(({ item }) => item.id);
    expect(inside).toEqual(['childName', 'childAge', 'where', 'address.city']);
    expect(findItem(family, 'childAge')).toMatchObject({ parent: 'children', depth: 1, repeat: 'children' });
    expect(findItem(family, 'address.city')).toMatchObject({ parent: 'where', depth: 2, repeat: 'children' });
    expect(uniqueId(family, 'childName')).toBe('childName1');
  });

  it('creates groups that can be inserted straight away', () => {
    const repeat = createRepeat(family);
    expect(repeat).toEqual({ kind: 'repeat', id: 'repeat1', title: 'Repeating group', fields: [] });
    expect(createRepeat(family, 'Pets').title).toBe('Pets');
    const next = insertItem(family, repeat, 'more', 0);
    expect(findItem(next, 'repeat1')).toMatchObject({ parent: 'more', depth: 1 });
    valid(next);
  });

  it('inserts and moves fields and sections into, within and out of a group', () => {
    const inserted = insertItem(family, { id: 'childNote', type: 'text' }, 'children', 1);
    expect(listItems(inserted).filter(({ parent }) => parent === 'children').map(({ item }) => item.id)).toEqual(['childName', 'childNote', 'childAge', 'where']);
    const section = insertItem(family, createSection(family), 'children', 3);
    expect(findItem(section, 'section1')).toMatchObject({ parent: 'children', repeat: 'children' });

    const into = moveItem(family, 'notes', 'where', 0);
    expect(findItem(into, 'notes')).toMatchObject({ parent: 'where', repeat: 'children' });
    const within = moveItem(family, 'childName', 'children', 1);
    expect(group(within, 'children').fields.map((item) => item.id)).toEqual(['childAge', 'childName', 'where']);
    const out = moveItem(family, 'where', null, 0);
    expect(findItem(out, 'address.city')).toMatchObject({ parent: 'where', repeat: undefined, depth: 1 });
    for (const next of [inserted, section, into, within, out]) valid(next);
  });

  it('refuses a group inside a group, at any depth, and anything holding one', () => {
    const other = createRepeat(family, 'Pets');
    const withPets = insertItem(family, other, null, 0);
    expect(refusal(() => insertItem(family, other, 'children', 0)).code).toBe('repeat-in-repeat');
    expect(refusal(() => insertItem(family, other, 'where', 0)).problem).toEqual({ kind: 'repeat-in-repeat' });
    expect(refusal(() => moveItem(withPets, 'repeat1', 'where', 0)).code).toBe('repeat-in-repeat');
    // A section holding a group can go anywhere outside groups, but not into one.
    const holder = insertItem(withPets, { kind: 'section', id: 'holder', fields: [] }, null, 0);
    const held = moveItem(holder, 'repeat1', 'holder', 0);
    expect(refusal(() => moveItem(held, 'holder', 'children', 0)).code).toBe('repeat-in-repeat');
    expect(refusal(() => insertItem(family, { kind: 'section', id: 'deep', fields: [nested(1, 'n'), { ...other, id: 'pets' }] }, 'where', 0)).code).toBe(
      'repeat-in-repeat',
    );
    expect(refusal(() => moveItem(family, 'children', 'where', 0)).problem).toEqual({ kind: 'into-descendant' });
  });

  it('counts a group toward the nesting limit', () => {
    const deep = insertItem(family, nested(MAX_SECTION_DEPTH), null, 0);
    expect(refusal(() => moveItem(deep, 'children', `s${MAX_SECTION_DEPTH}`, 0)).code).toBe('too-deep');
    expect(refusal(() => insertItem(deep, createRepeat(deep), `s${MAX_SECTION_DEPTH}`, 0)).code).toBe('too-deep');
    // Three sections inside a group reach the limit of four levels; a fourth is too deep.
    const three = insertItem(family, nested(MAX_SECTION_DEPTH - 2, 't'), 'where', 0);
    valid(three);
    expect(refusal(() => insertItem(three, createSection(three), `t${MAX_SECTION_DEPTH - 2}`, 0)).code).toBe('too-deep');
  });

  it('duplicates a whole group with fresh child ids and remapped conditions, and duplicates inside it', () => {
    const copy = duplicateItem(family, 'children');
    expect(copy.id).toBe('children1');
    expect(group(copy.definition, 'children1')).toMatchObject({ kind: 'repeat', title: 'Children', itemLabel: 'Child' });
    expect(findItem(copy.definition, 'childAge1')).toMatchObject({ parent: 'children1', repeat: 'children1' });
    expect(findItem(copy.definition, 'childAge1')?.item.showIf).toEqual({ field: 'childName1', isNotEmpty: true });
    expect(findItem(copy.definition, 'address_city1')).toMatchObject({ repeat: 'children1' });
    valid(copy.definition);

    const inner = duplicateItem(family, 'childAge');
    expect(findItem(inner.definition, inner.id)).toMatchObject({ parent: 'children', index: 2 });
    valid(inner.definition);
  });

  it('removes a group or an item inside it', () => {
    expect(ids(removeItem(family, 'children').fields)).toEqual(['name', { more: ['notes'] }]);
    expect(group(removeItem(family, 'where'), 'children').fields.map((item) => item.id)).toEqual(['childName', 'childAge']);
  });

  it('updates a group’s properties, removing cleared ones', () => {
    const next = updateItem(family, 'children', { minItems: 1, maxItems: 4, columns: 2, itemLabel: undefined, defaultValue: [{ childName: 'Bo' }] });
    expect(group(next, 'children')).toMatchObject({ minItems: 1, maxItems: 4, columns: 2, defaultValue: [{ childName: 'Bo' }] });
    expect(group(next, 'children')).not.toHaveProperty('itemLabel');
    expect(group(next, 'children').fields).toHaveLength(3);
    valid(next);
  });

  it('renames a group and its fields, updating conditions and the group’s starting items', () => {
    const group1 = renameItem(family, 'children', 'kids');
    expect(findItem(group1, 'notes')?.item.showIf).toEqual({ field: 'kids', isNotEmpty: true });
    expect(findItem(group1, 'childAge')).toMatchObject({ repeat: 'kids' });

    const field = renameItem(family, 'childName', 'fullName');
    expect(findItem(field, 'childAge')?.item.showIf).toEqual({ field: 'fullName', isNotEmpty: true });
    expect(group(field, 'children').defaultValue).toEqual([{ fullName: 'Ada', address: { city: 'London' } }, { childAge: 3 }]);
    const dotted = renameItem(family, 'address.city', 'town');
    expect(group(dotted, 'children').defaultValue).toEqual([{ childName: 'Ada', address: {}, town: 'London' }, { childAge: 3 }]);
    expect(group(renameItem(family, 'address.city', 'home.town'), 'children').defaultValue?.[0]).toMatchObject({ home: { town: 'London' } });
    for (const next of [group1, field, dotted]) valid(next);
    expect(refusal(() => renameItem(family, 'childName', 'children.x')).code).toBe('duplicate-id');
  });

  it('gives each field’s value path, and the paths a move changes', () => {
    expect(valuePath(family, 'name')).toBe('name');
    expect(valuePath(family, 'children')).toBe('children');
    expect(valuePath(family, 'childName')).toBe('children[].childName');
    expect(valuePath(family, 'address.city')).toBe('children[].address.city');
    expect(valuePath(family, 'where')).toBeUndefined();
    expect(valuePath(family, 'nothing')).toBeUndefined();

    expect(valuePathChanges(family, moveItem(family, 'name', 'children', 0))).toEqual([{ id: 'name', from: 'name', to: 'children[].name' }]);
    expect(valuePathChanges(family, moveItem(family, 'where', 'more', 0))).toEqual([
      { id: 'address.city', from: 'children[].address.city', to: 'address.city' },
    ]);
    // Within a group, between its sections, and moving the group itself keep every path.
    expect(valuePathChanges(family, moveItem(family, 'childName', 'where', 0))).toEqual([]);
    expect(valuePathChanges(family, moveItem(family, 'children', 'more', 0))).toEqual([]);
  });
});
