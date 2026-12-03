import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import {
  checkConditions,
  evaluateCondition,
  getFormVisibility,
  getSubmittedValues,
  getVisibleFieldIds,
  getVisiblePaths,
} from './conditions';
import { renderMarkdown } from './markdown';
import { applyMigrations, checkMigrations } from './migrations';
import { deletePath, getPath, setPath } from './paths';
import { checkDefinition } from './registry';
import { formDefJsonSchema, MAX_REPEAT_ITEMS, parseFormDef, type FormDef, type RepeatDef } from './schema';
import { getTextEntries, groupTextEntries, renderText } from './text';
import { formFields, formRepeats, isContainer, isRepeat, locateFields, locateValues } from './tree';
import { validateForm, validateRepeat } from './validation';
import { createRepeatItem, resolveInitialValues } from './values';

/** A children form: a repeating group of children, with a condition inside each item. */
const children: FormDef = {
  id: 'children',
  version: 1,
  fields: [
    { id: 'hasChildren', type: 'checkbox', label: 'Children?' },
    {
      kind: 'repeat',
      id: 'children',
      title: 'Children',
      itemLabel: 'Child',
      minItems: 1,
      maxItems: 3,
      showIf: { field: 'hasChildren', equals: true },
      fields: [
        { id: 'name', type: 'text', label: 'Name', required: true },
        { id: 'age', type: 'number', label: 'Age', validation: { min: 0 } },
        {
          kind: 'section',
          id: 'school',
          title: 'School',
          showIf: { field: 'age', gte: 5 },
          fields: [{ id: 'schoolName', type: 'text', label: 'School name' }],
        },
      ],
    },
  ],
};

function parsed(input: unknown) {
  return parseFormDef(input);
}

function issuesOf(input: unknown) {
  const result = parsed(input);
  return result.success ? [] : result.issues.map((issue) => `${issue.path}: ${issue.message}`);
}

describe('repeat schema', () => {
  it('accepts a repeat with sections and dotted IDs inside', () => {
    const result = parsed({
      id: 'f',
      version: 1,
      fields: [
        {
          kind: 'repeat',
          id: 'people',
          fields: [
            { id: 'address.city', type: 'text' },
            { kind: 'section', id: 'more', fields: [{ id: 'address.zip', type: 'text' }] },
          ],
        },
      ],
    });
    expect(result.success).toBe(true);
    expect(parsed(children).success).toBe(true);
  });

  it('reports every invalid case at its exact path', () => {
    const issues = issuesOf({
      id: 'f',
      version: 1,
      fields: [
        { id: 'name', type: 'text' },
        { kind: 'section', id: 'group', fields: [] },
        {
          kind: 'repeat',
          id: 'outer',
          minItems: 5,
          maxItems: 2,
          fields: [
            { id: 'name', type: 'text' },
            { kind: 'repeat', id: 'inner', fields: [] },
          ],
        },
        { kind: 'repeat', id: 'group', fields: [] },
        { kind: 'repeat', id: 'items', maxItems: MAX_REPEAT_ITEMS + 1, fields: [] },
        { id: 'items.x', type: 'text' },
      ],
    });
    expect(issues).toEqual(
      expect.arrayContaining([
        'fields[2].fields[0].id: Duplicate field id "name"',
        'fields[2].fields[1]: Repeating group "inner" is inside repeating group "outer"; repeating groups cannot be nested',
        'fields[2].minItems: minItems (5) is more than maxItems (2)',
        'fields[3].id: Repeating group id "group" is also a section id; section and field ids must differ',
        'fields[4].maxItems: Too big: expected number to be <=100',
        'fields[5].id: Field id "items.x" is nested under field "items", which already holds a value',
      ]),
    );
  });

  it('keeps the prefix rule inside each item scope only', () => {
    // `children` (top level) and `children.x`-like names inside the item live in different scopes.
    expect(
      parsed({
        id: 'f',
        version: 1,
        fields: [
          { id: 'address', type: 'text' },
          { kind: 'repeat', id: 'people', fields: [{ id: 'address.city', type: 'text' }] },
        ],
      }).success,
    ).toBe(true);
    expect(issuesOf({
      id: 'f',
      version: 1,
      fields: [{ kind: 'repeat', id: 'people', fields: [{ id: 'a', type: 'text' }, { id: 'a.b', type: 'text' }] }],
    })).toEqual(['fields[0].fields[1].id: Field id "a.b" is nested under field "a", which already holds a value']);
  });

  it('counts repeats toward the nesting depth', () => {
    const nest = (depth: number): unknown =>
      depth === 0 ? { id: 'leaf', type: 'text' } : { kind: 'section', id: `s${depth}`, fields: [nest(depth - 1)] };
    const tooDeep = { id: 'f', version: 1, fields: [{ kind: 'repeat', id: 'r', fields: [nest(4)] }] };
    expect(issuesOf(tooDeep).some((issue) => issue.includes('nest at most 4 levels'))).toBe(true);
  });

  it('points a typo inside a repeat at the exact entry', () => {
    expect(
      issuesOf({ id: 'f', version: 1, fields: [{ kind: 'repeat', id: 'r', fields: [{ id: 'a', type: 'text', lable: 'x' }] }] }),
    ).toEqual(['fields[0].fields[0]: Unrecognized key: "lable"']);
    expect(issuesOf({ id: 'f', version: 1, fields: [{ kind: 'repeat', id: 'r', itemLable: 'x', fields: [] }] })).toEqual([
      'fields[0]: Unrecognized key: "itemLable"',
    ]);
  });

  it('includes repeats in the JSON Schema export', () => {
    expect(JSON.stringify(formDefJsonSchema())).toContain('"repeat"');
  });

  it('walks into repeats', () => {
    expect(formFields(children).map((field) => field.id)).toEqual(['hasChildren', 'name', 'age', 'schoolName']);
    expect(formRepeats(children).map(({ repeat }) => repeat.id)).toEqual(['children']);
    const school = locateFields(children).find(({ field }) => field.id === 'schoolName')!;
    expect(school.repeat?.id).toBe('children');
    expect(school.containers.map((container) => container.id)).toEqual(['children', 'school']);
    expect(isRepeat(children.fields[1]!)).toBe(true);
    expect(isContainer(children.fields[1]!)).toBe(true);
    expect(isContainer(children.fields[0]!)).toBe(false);
  });
});

describe('indexed value paths', () => {
  const values = { children: [{ name: 'Ada' }, { name: 'Grace', address: { city: 'Arlington' } }] };

  it('reads items', () => {
    expect(getPath(values, 'children[0].name')).toBe('Ada');
    expect(getPath(values, 'children[1].address.city')).toBe('Arlington');
    expect(getPath(values, 'children[2].name')).toBeUndefined();
    expect(getPath(values, 'children.name')).toBeUndefined(); // an array has no keys
    expect(getPath({ children: 'x' }, 'children[0]')).toBeUndefined();
  });

  it('writes items, copying only what changes', () => {
    const next = setPath(values, 'children[1].name', 'Grace H.');
    expect(next.children[1]).toEqual({ name: 'Grace H.', address: { city: 'Arlington' } });
    expect(next.children[0]).toBe(values.children[0]);
    expect(values.children[1]!.name).toBe('Grace');
    expect(setPath(values, 'children[2].name', 'Alan').children).toHaveLength(3);
    expect(setPath({}, 'list[0].a', 1)).toEqual({ list: [{ a: 1 }] });
    expect(setPath({ list: 'x' }, 'list[0]', 1)).toEqual({ list: [1] });
  });

  it('refuses holes past the end', () => {
    expect(() => setPath(values, 'children[3].name', 'x')).toThrow(RangeError);
    expect(() => setPath({}, 'list[1]', 'x')).toThrow(RangeError);
  });

  it('deletes keys inside items and whole items', () => {
    expect(deletePath(values, 'children[0].name').children[0]).toEqual({});
    expect(deletePath(values, 'children[0]').children).toEqual([values.children[1]]);
    expect(deletePath(values, 'children[5].name')).toBe(values);
    expect(deletePath(values, 'children[5]')).toBe(values);
  });

  it.each(['children[-1].name', 'children[01].name', 'children[1.5].name', 'children[].name', 'children[a]', 'a..b', '[0]'])(
    'refuses the malformed path %s',
    (path) => {
      expect(() => getPath(values, path)).toThrow('Invalid path');
      expect(() => setPath(values, path, 1)).toThrow('Invalid path');
      expect(() => deletePath(values, path)).toThrow('Invalid path');
    },
  );

  it.each(['__proto__', 'children[0].__proto__', 'children[0].constructor.x', 'prototype[0]'])(
    'refuses the forbidden segment in %s',
    (path) => {
      expect(() => getPath(values, path)).toThrow('Refusing');
      expect(() => setPath(values, path, 1)).toThrow('Refusing');
      expect(() => deletePath(values, path)).toThrow('Refusing');
    },
  );
});

describe('initial values', () => {
  it('starts with minItems new items, each with its defaults', () => {
    expect(resolveInitialValues(children, coreRegistry)).toEqual({
      hasChildren: false,
      children: [{ name: '', age: null, schoolName: '' }],
    });
  });

  it('uses the given items, filling their missing fields and keeping unknown keys', () => {
    const values = resolveInitialValues(children, coreRegistry, { children: [{ name: 'Ada', extra: 1 }, 'junk'] });
    expect(values.children).toEqual([
      { name: 'Ada', extra: 1, age: null, schoolName: '' },
      { name: '', age: null, schoolName: '' },
    ]);
  });

  it('uses the group defaultValue when initialValues has none', () => {
    const repeat: RepeatDef = { kind: 'repeat', id: 'r', defaultValue: [{ a: 'x' }, {}], fields: [{ id: 'a', type: 'text', defaultValue: 'd' }] };
    const def: FormDef = { id: 'f', version: 1, fields: [repeat] };
    expect(resolveInitialValues(def, coreRegistry)).toEqual({ r: [{ a: 'x' }, { a: 'd' }] });
    expect(createRepeatItem(repeat, coreRegistry)).toEqual({ a: 'd' });
  });
});

describe('conditions inside items', () => {
  const def: FormDef = {
    id: 'f',
    version: 1,
    fields: [
      { id: 'country', type: 'text' },
      {
        kind: 'repeat',
        id: 'people',
        fields: [
          { id: 'age', type: 'number' },
          { id: 'guardian', type: 'text', showIf: { field: 'age', lt: 18 } },
          { id: 'passport', type: 'text', showIf: { field: 'country', notEquals: 'home' } },
        ],
      },
      { id: 'groupNote', type: 'text', showIf: { field: 'people', isNotEmpty: true } },
    ],
  };
  const values = { country: 'home', people: [{ age: 10 }, { age: 30 }] };

  it('reads the same item for fields of the same group', () => {
    const visibility = getFormVisibility(def, values, coreRegistry);
    expect([visibility.field('guardian', 0), visibility.field('guardian', 1)]).toEqual([true, false]);
    expect(visibility.field('guardian')).toBe(false); // a repeated field has no single answer
  });

  it('reads fields outside the group as before', () => {
    const visibility = getFormVisibility(def, values, coreRegistry);
    expect(visibility.field('passport', 0)).toBe(false);
    expect(getFormVisibility(def, { ...values, country: 'away' }, coreRegistry).field('passport', 1)).toBe(true);
  });

  it('reads the group itself as its items', () => {
    expect(getVisibleFieldIds(def, values, coreRegistry).has('groupNote')).toBe(true);
    expect(getVisibleFieldIds(def, { ...values, people: [] }, coreRegistry).has('groupNote')).toBe(false);
    expect(getVisibleFieldIds(def, { ...values, people: 'junk' }, coreRegistry).has('groupNote')).toBe(false);
    expect(evaluateCondition({ field: 'people', isEmpty: true }, { people: [] }, def, coreRegistry)).toBe(true);
  });

  it('reads fields inside a group as missing from outside it', () => {
    expect(evaluateCondition({ field: 'age', isEmpty: true }, values, def, coreRegistry)).toBe(true);
  });

  it('hides every item of a hidden group, and nests sections per item', () => {
    const hidden = { name: 'x', hasChildren: false, children: [{ name: 'Ada', age: 7, schoolName: 'Elm' }] };
    expect([...getVisiblePaths(children, hidden, coreRegistry)]).toEqual(['hasChildren']);
    const shown = { ...hidden, hasChildren: true, children: [{ name: 'Ada', age: 7 }, { name: 'Bo', age: 3 }] };
    expect([...getVisiblePaths(children, shown, coreRegistry)]).toEqual([
      'hasChildren',
      'children[0].name',
      'children[0].age',
      'children[0].schoolName',
      'children[1].name',
      'children[1].age',
    ]);
  });

  it('reports references into a group from outside it, and numeric operators on a group', () => {
    const bad: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'a', type: 'text', showIf: { field: 'age', gt: 1 } },
        { id: 'b', type: 'text', showIf: { field: 'people', gt: 1 } },
        { kind: 'repeat', id: 'people', showIf: { field: 'people', isEmpty: true }, fields: [{ id: 'age', type: 'number' }] },
      ],
    };
    expect(checkConditions(bad, coreRegistry).map((issue) => `${issue.severity} ${issue.path}: ${issue.message}`)).toEqual([
      'error fields[2].showIf.field: Field "people" cannot depend on itself',
      'error fields[0].showIf.field: Condition references "age" in repeating group "people"; only fields of the same group can refer to it',
      'warning fields[1].showIf.gt: "gt" compares numbers, but "people" is a repeating group',
    ]);
    expect(checkConditions(def, coreRegistry)).toEqual([]);
    expect(checkDefinition(def, coreRegistry)).toEqual([]);
  });
});

describe('validation', () => {
  it('validates each item at its value path, after the group count, in page order', () => {
    const values = { name: 'Me', hasChildren: true, children: [{ name: '', age: -1 }, { name: 'Bo', age: 3 }] };
    expect(validateForm(children, values, coreRegistry)).toEqual({
      'children[0].name': 'This field is required',
      'children[0].age': 'Must be at least 0',
    });
    const errors = validateForm(children, { ...values, children: [] }, coreRegistry);
    expect(errors).toEqual({ children: 'Add at least 1 item' });
  });

  it('checks maxItems and the cap, and skips a hidden group', () => {
    const four = { hasChildren: true, children: Array.from({ length: 4 }, () => ({ name: 'x' })) };
    expect(validateForm(children, four, coreRegistry)).toEqual({ children: 'Add at most 3 items' });
    expect(validateForm(children, { ...four, hasChildren: false }, coreRegistry)).toEqual({});
    const uncapped: RepeatDef = { kind: 'repeat', id: 'r', fields: [] };
    expect(validateRepeat(uncapped, { r: Array.from({ length: MAX_REPEAT_ITEMS + 1 }, () => ({})) })).toBe('Add at most 100 items');
    expect(validateRepeat(uncapped, { r: [] }, { maxItems: (n) => `max ${n}` })).toBeUndefined();
  });

  it('uses catalog overrides', () => {
    const errors = validateForm(children, { hasChildren: true, children: [] }, coreRegistry, { minItems: (n, repeat) => `${repeat.id} ≥ ${n}` });
    expect(errors).toEqual({ children: 'children ≥ 1' });
  });
});

describe('submit', () => {
  it('removes hidden children per item and hidden groups whole', () => {
    const values = { hasChildren: true, children: [{ name: 'Ada', age: 7, schoolName: 'Elm' }, { name: 'Bo', age: 3, schoolName: 'stale' }] };
    expect(getSubmittedValues(children, values, coreRegistry)).toEqual({
      hasChildren: true,
      children: [{ name: 'Ada', age: 7, schoolName: 'Elm' }, { name: 'Bo', age: 3 }],
    });
    expect(getSubmittedValues(children, { ...values, hasChildren: false }, coreRegistry)).toEqual({ hasChildren: false });
  });
});

describe('locateValues', () => {
  it('expands items in order and caps them', () => {
    expect(locateValues(children, { children: [{}, {}] }).map((location) => location.path)).toEqual([
      'hasChildren',
      'children[0].name',
      'children[0].age',
      'children[0].schoolName',
      'children[1].name',
      'children[1].age',
      'children[1].schoolName',
    ]);
    const many = { children: Array.from({ length: MAX_REPEAT_ITEMS + 5 }, () => ({})) };
    expect(locateValues(children, many).filter((location) => location.repeat)).toHaveLength(MAX_REPEAT_ITEMS * 3);
  });
});

describe('text outputs', () => {
  const values = {
    hasChildren: true,
    children: [{ name: 'Ada', age: 7, schoolName: 'Elm' }, { name: '', age: null }, { name: 'Bo', age: 3 }],
  };

  it('puts each item under a numbered heading, leaves out empty items and keeps numbers', () => {
    expect(renderText(children, values)).toBe(
      ['Children?: Yes', 'Children\nChild 1\nName: Ada\nAge: 7', 'School\nSchool name: Elm', 'Child 3\nName: Bo\nAge: 3'].join('\n\n'),
    );
    expect(renderMarkdown(children, values)).toBe(
      [
        '- **Children?:** Yes',
        '### Children',
        '#### Child 1',
        '- **Name:** Ada\n- **Age:** 7',
        '##### School',
        '- **School name:** Elm',
        '#### Child 3',
        '- **Name:** Bo\n- **Age:** 3',
      ].join('\n\n'),
    );
  });

  it('gives entries their value path and item, and headings their group and index', () => {
    const entries = getTextEntries(children, values).filter((entry) => !entry.empty);
    expect(entries.map((entry) => entry.path)).toContain('children[2].name');
    expect(entries.find((entry) => entry.path === 'children[2].name')!.repeat).toMatchObject({ index: 2, count: 3 });
    const headings = groupTextEntries(entries).flatMap((group) => group.headings);
    expect(headings.map(({ title, level, index }) => [title, level, index])).toEqual([
      ['Children', 1, undefined],
      ['Child 1', 2, 0],
      ['School', 3, undefined],
      ['Child 3', 2, 2],
    ]);
  });

  it('uses "Item" without an itemLabel, no group heading without a title, and catalog overrides', () => {
    const plain: FormDef = { id: 'f', version: 1, fields: [{ kind: 'repeat', id: 'r', fields: [{ id: 'a', type: 'text', label: 'A' }] }] };
    expect(renderText(plain, { r: [{ a: 'x' }] })).toBe('Item 1\nA: x');
    expect(renderText(plain, { r: [{ a: 'x' }] }, coreRegistry, { messages: { itemHeading: (_r, n) => `#${n}` } })).toBe('#1\nA: x');
  });

  it('says how many items past the cap are not shown', () => {
    const plain: FormDef = { id: 'f', version: 1, fields: [{ kind: 'repeat', id: 'r', fields: [{ id: 'a', type: 'text', label: 'A' }] }] };
    const many = { r: Array.from({ length: MAX_REPEAT_ITEMS + 2 }, (_item, index) => ({ a: `v${index}` })) };
    const text = renderText(plain, many);
    expect(text).toContain(`Item ${MAX_REPEAT_ITEMS}\nA: v${MAX_REPEAT_ITEMS - 1}\n…and 2 more items`);
    expect(text).not.toContain(`v${MAX_REPEAT_ITEMS}`);
    expect(renderMarkdown(plain, many).endsWith('- **A:** v99\n\n…and 2 more items')).toBe(true);
  });

  it('escapes hostile titles and item labels in markdown', () => {
    const hostile = '# *x* [a](http://e.com) <b>|</b>';
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [{ kind: 'repeat', id: 'r', title: hostile, itemLabel: hostile, fields: [{ id: 'a', type: 'text', label: 'A' }] }],
    };
    const html = micromark(renderMarkdown(def, { r: [{ a: 'v' }] }), { extensions: [gfm()], htmlExtensions: [gfmHtml()] });
    expect([...html.matchAll(/<\/?([a-z][a-z0-9]*)/gi)].map((match) => match[1]).filter((tag) => !['h3', 'h4', 'ul', 'li', 'strong'].includes(tag!))).toEqual([]);
    expect(html).toContain('<h3># *x* [a](http://e.com) &lt;b&gt;|&lt;/b&gt;</h3>');
    expect(html).toContain('<h4># *x* [a](http://e.com) &lt;b&gt;|&lt;/b&gt; 1</h4>');
  });
});

describe('migrations into items', () => {
  const values = { children: [{ name: 'Ada', size: 's' }, 'junk', { size: 'l' }], other: 1 };

  it('applies [] steps to every item that is an object', () => {
    expect(
      applyMigrations(values, [
        { op: 'rename', from: 'children[].name', to: 'children[].fullName' },
        { op: 'mapValues', field: 'children[].size', map: { s: 'small', l: 'large' } },
        { op: 'setDefault', field: 'children[].age', value: 0 },
      ]),
    ).toEqual({
      children: [{ fullName: 'Ada', size: 'small', age: 0 }, 'junk', { size: 'large', age: 0 }],
      other: 1,
    });
    expect(applyMigrations(values, [{ op: 'drop', field: 'children[].size' }]).children).toEqual([{ name: 'Ada' }, 'junk', {}]);
  });

  it('leaves missing or non-array groups alone', () => {
    const steps = [{ op: 'setDefault', field: 'children[].age', value: 0 }] as const;
    expect(applyMigrations({ other: 1 }, [...steps])).toEqual({ other: 1 });
    expect(applyMigrations({ children: 'x' }, [...steps])).toEqual({ children: 'x' });
  });

  it('rejects renames across groups and malformed paths', () => {
    const issues = issuesOf({
      id: 'f',
      version: 2,
      fields: [],
      migrations: [
        { op: 'rename', from: 'a[].x', to: 'b[].x' },
        { op: 'rename', from: 'a[].x', to: 'x' },
        { op: 'drop', field: 'a[].b[].c' },
        { op: 'drop', field: 'a[0].b' },
      ],
    });
    expect(issues).toEqual([
      'migrations[0].to: A rename with a "[]" path must stay inside the same repeating group (e.g. "children[].name" to "children[].fullName")',
      'migrations[1].to: A rename with a "[]" path must stay inside the same repeating group (e.g. "children[].name" to "children[].fullName")',
      'migrations[2].field: Must be a field id, or "group[].field" for a field in every item of a repeating group (e.g. "children[].name")',
      'migrations[3].field: Must be a field id, or "group[].field" for a field in every item of a repeating group (e.g. "children[].name")',
    ]);
  });

  it('checks [] paths against the fields of the version', () => {
    const def: FormDef = {
      ...children,
      version: 2,
      migrations: [
        { op: 'rename', from: 'children[].first', to: 'children[].name' },
        { op: 'setDefault', field: 'children[].nope', value: 1 },
        { op: 'rename', from: 'kids', to: 'children' },
      ],
    };
    expect(checkMigrations(def).map((issue) => `${issue.path}: ${issue.message}`)).toEqual([
      'migrations[1].field: "children[].nope" is not a field of this version',
    ]);
  });
});
