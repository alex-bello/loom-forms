import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { getSubmittedValues, getVisibleFieldIds, getVisibleSectionIds } from './conditions';
import { renderMarkdown } from './markdown';
import { checkDefinition } from './registry';
import { formDefJsonSchema, parseFormDef, parseFormDefJson, type FormDef, type FormItem } from './schema';
import { getTextEntries, groupTextEntries, renderText } from './text';
import { formFields, formSections, isSection } from './tree';
import { validateForm } from './validation';
import { resolveInitialValues } from './values';

const toHtml = (markdown: string) => micromark(markdown, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });

const definition: FormDef = {
  id: 'event',
  version: 2,
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true },
    {
      kind: 'section',
      id: 'contactSection',
      title: 'Contact',
      columns: 2,
      fields: [
        { id: 'contact.email', type: 'text', label: 'Email' },
        { id: 'contact.byPhone', type: 'checkbox', label: 'Call me', span: 2 },
        {
          kind: 'section',
          id: 'phoneSection',
          title: 'Phone details',
          showIf: { field: 'contact.byPhone', equals: true },
          fields: [{ id: 'contact.phone', type: 'text', label: 'Phone', required: true }],
        },
      ],
    },
    {
      kind: 'section',
      id: 'layoutOnly',
      columns: 2,
      fields: [
        { id: 'guests', type: 'number', label: 'Guests', defaultValue: 0 },
        { id: 'notes', type: 'textarea', label: 'Notes' },
      ],
    },
    { id: 'terms', type: 'checkbox', label: 'Terms' },
  ],
};

describe('section schema', () => {
  it('parses nested sections and round-trips through JSON', () => {
    expect(parseFormDef(definition)).toEqual({ success: true, data: definition, issues: [] });
    const result = parseFormDefJson(JSON.stringify(definition));
    expect(result.success && result.data).toEqual(definition);
    expect(JSON.stringify(formDefJsonSchema())).toContain('"section"');
  });

  const withItems = (...items: unknown[]) => parseFormDef({ id: 'f', version: 1, fields: [{ id: 'a', type: 'text' }, ...items] });
  const section = (extra: Record<string, unknown> = {}) => ({ kind: 'section', id: 's', fields: [], ...extra });

  it.each([
    ['a field typo deep in a section', [section({ fields: [{ id: 'b', typ: 'text' }] })], 'fields[1].fields[0].type'],
    ['an unknown section key', [section({ titel: 'X' })], 'fields[1]'],
    ['a misspelled kind', [section({ kind: 'sectoin' })], 'fields[1].kind'],
    ['columns out of range', [section({ columns: 5 })], 'fields[1].columns'],
    ['span out of range', [section({ fields: [{ id: 'b', type: 'text', span: 0 }] })], 'fields[1].fields[0].span'],
    ['a bad section id', [section({ id: 'bad id' })], 'fields[1].id'],
    ['a malformed condition inside a section', [section({ fields: [{ id: 'b', type: 'text', showIf: { field: 'a' } }] })], 'fields[1].fields[0].showIf'],
    ['a duplicate field id across sections', [section({ fields: [{ id: 'a', type: 'text' }] })], 'fields[1].fields[0].id'],
    ['a duplicate section id', [section(), section()], 'fields[2].id'],
    ['a section id equal to a field id', [section({ id: 'a' })], 'fields[1].id'],
    ['a nested id conflict across sections', [section({ fields: [{ id: 'a.b', type: 'text' }] })], 'fields[1].fields[0].id'],
  ])('reports %s at its path', (_name, items, path) => {
    const result = withItems(...items);
    expect(result.success).toBe(false);
    expect(result.issues.map((issue) => issue.path)).toContain(path);
    expect(result.issues.every((issue) => issue.message !== 'Invalid input')).toBe(true);
  });

  it('caps section nesting at 4 levels', () => {
    const nest = (depth: number): FormItem => ({
      kind: 'section',
      id: `s${depth}`,
      fields: depth === 1 ? [{ id: 'x', type: 'text' }] : [nest(depth - 1)],
    });
    expect(parseFormDef({ id: 'f', version: 1, fields: [nest(4)] }).success).toBe(true);
    const tooDeep = parseFormDef({ id: 'f', version: 1, fields: [nest(5)] });
    expect(tooDeep.success).toBe(false);
    expect(tooDeep.issues).toContainEqual(
      expect.objectContaining({ path: 'fields[0].fields[0].fields[0].fields[0].fields[0]', message: expect.stringContaining('4 levels') }),
    );
  });
});

describe('tree helpers', () => {
  it('formFields flattens depth-first in definition order', () => {
    expect(formFields(definition).map((field) => field.id)).toEqual([
      'name',
      'contact.email',
      'contact.byPhone',
      'contact.phone',
      'guests',
      'notes',
      'terms',
    ]);
  });

  it('formSections lists sections with their ancestry and paths', () => {
    expect(formSections(definition).map(({ section, sections, path }) => [section.id, sections.map((s) => s.id), path])).toEqual([
      ['contactSection', [], ['fields', 1]],
      ['phoneSection', ['contactSection'], ['fields', 1, 'fields', 2]],
      ['layoutOnly', [], ['fields', 2]],
    ]);
    expect(definition.fields.map(isSection)).toEqual([false, true, true, false]);
  });

  it('initial values and validation see fields inside sections', () => {
    expect(resolveInitialValues(definition, coreRegistry)).toEqual({
      name: '',
      contact: { email: '', byPhone: false, phone: '' },
      guests: 0,
      notes: '',
      terms: false,
    });
    expect(validateForm(definition, { contact: { byPhone: true } }, coreRegistry)).toEqual({
      name: 'This field is required',
      'contact.phone': 'This field is required',
    });
  });
});

describe('visibility through sections', () => {
  it('hides every descendant of a hidden section, and nothing else', () => {
    const values = { contact: { byPhone: false, phone: '555' } };
    expect(getVisibleSectionIds(definition, values, coreRegistry)).toEqual(new Set(['contactSection', 'layoutOnly']));
    expect(getVisibleFieldIds(definition, values, coreRegistry).has('contact.phone')).toBe(false);
    expect(validateForm(definition, { name: 'Ada', ...values }, coreRegistry)).toEqual({});
    expect(getSubmittedValues(definition, { name: 'Ada', ...values }, coreRegistry)).toEqual({
      name: 'Ada',
      contact: { byPhone: false },
    });
  });

  it('hides nested sections and their fields when an outer section is hidden', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'show', type: 'checkbox' },
        {
          kind: 'section',
          id: 'outer',
          showIf: { field: 'show', equals: true },
          fields: [{ kind: 'section', id: 'inner', fields: [{ id: 'deep', type: 'text' }] }],
        },
        { id: 'after', type: 'text', showIf: { field: 'deep', isNotEmpty: true } },
      ],
    };
    // `deep` keeps its value but is hidden with its sections, so `after` reads it as missing.
    expect([...getVisibleSectionIds(def, { show: false, deep: 'x' }, coreRegistry)]).toEqual([]);
    expect([...getVisibleFieldIds(def, { show: false, deep: 'x' }, coreRegistry)]).toEqual(['show']);
    expect([...getVisibleFieldIds(def, { show: true, deep: 'x' }, coreRegistry)]).toEqual(['show', 'deep', 'after']);
  });

  it('lets conditions inside a section reference fields outside it, and the reverse', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'a', type: 'checkbox' },
        { kind: 'section', id: 's', fields: [{ id: 'b', type: 'text', showIf: { field: 'a', equals: true } }] },
        { id: 'c', type: 'text', showIf: { field: 'b', equals: 'go' } },
      ],
    };
    expect([...getVisibleFieldIds(def, { a: true, b: 'go' }, coreRegistry)]).toEqual(['a', 'b', 'c']);
    expect([...getVisibleFieldIds(def, { a: false, b: 'go' }, coreRegistry)]).toEqual(['a']);
  });
});

describe('checkDefinition with sections', () => {
  it('reports field problems inside sections at their nested paths', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        {
          kind: 'section',
          id: 's',
          showIf: { field: 'nope', equals: 1 },
          fields: [
            { id: 'a', type: 'mystery' },
            { id: 'b', type: 'select', props: { options: [] } },
          ],
        },
      ],
    };
    expect(checkDefinition(def, coreRegistry).map(({ path, severity }) => `${severity} ${path}`)).toEqual([
      'warning fields[0].fields[0].type',
      'error fields[0].fields[1].props.options',
      'error fields[0].showIf.field',
    ]);
  });

  it('reports a section whose condition depends on its own field as a cycle, and hides both', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [{ kind: 'section', id: 's', showIf: { field: 'a', isEmpty: true }, fields: [{ id: 'a', type: 'text' }] }],
    };
    const issues = checkDefinition(def, coreRegistry);
    expect(issues).toHaveLength(2);
    expect(issues.map((issue) => issue.path).sort()).toEqual(['fields[0].fields[0]', 'fields[0].showIf']);
    expect(issues[0]!.message).toMatch(/cycle: (section "s" → a → section "s"|a → section "s" → a)/);
    expect(getVisibleSectionIds(def, {}, coreRegistry).size).toBe(0);
    expect(getVisibleFieldIds(def, {}, coreRegistry).size).toBe(0);
  });
});

describe('text output with sections', () => {
  const values = {
    name: 'Ada',
    contact: { email: 'ada@example.com', byPhone: true, phone: '555' },
    guests: 2,
    notes: '',
    terms: true,
  };

  it('records each entry’s sections and groups entries by titled section', () => {
    const entries = getTextEntries(definition, values, coreRegistry);
    expect(entries.map((entry) => [entry.field.id, entry.sections.map((section) => section.id)])).toEqual([
      ['name', []],
      ['contact.email', ['contactSection']],
      ['contact.byPhone', ['contactSection']],
      ['contact.phone', ['contactSection', 'phoneSection']],
      ['guests', ['layoutOnly']],
      ['notes', ['layoutOnly']],
      ['terms', []],
    ]);
    const groups = groupTextEntries(entries.filter((entry) => !entry.empty));
    expect(groups.map((group) => [group.headings.map((h) => `${h.level}:${h.section?.id}`), group.entries.map((e) => e.field.id)])).toEqual([
      [[], ['name']],
      [['1:contactSection'], ['contact.email', 'contact.byPhone']],
      [['2:phoneSection'], ['contact.phone']],
      [[], ['guests', 'terms']],
    ]);
  });

  it('prints section titles in text output', () => {
    expect(renderText(definition, values)).toBe(
      [
        'Name: Ada',
        '',
        'Contact',
        'Email: ada@example.com',
        'Call me: Yes',
        '',
        'Phone details',
        'Phone: 555',
        '',
        'Guests: 2',
        'Terms: Yes',
      ].join('\n'),
    );
  });

  it('prints section headings in markdown, one list per group', () => {
    const markdown = renderMarkdown(definition, values, undefined, { title: true });
    expect(markdown).toMatchSnapshot();
    const html = toHtml(markdown);
    expect(html.match(/<ul>/g)).toHaveLength(4);
    expect(html).toContain('<h3>Contact</h3>');
    expect(html).toContain('<h4>Phone details</h4>');
  });

  it('leaves out sections without answered fields, including hidden ones', () => {
    const text = renderText(definition, { name: 'Ada', contact: { byPhone: false, phone: '555' } });
    expect(text).toBe(['Name: Ada', '', 'Contact', 'Call me: No'].join('\n'));
    expect(renderMarkdown(definition, { name: 'Ada' })).toBe('- **Name:** Ada');
  });

  it('caps heading depth at ######', () => {
    const nest = (depth: number): FormItem => ({
      kind: 'section',
      id: `s${depth}`,
      title: `Level ${5 - depth}`,
      fields: depth === 1 ? [{ id: 'x', type: 'text', label: 'X' }] : [nest(depth - 1)],
    });
    const markdown = renderMarkdown({ id: 'f', version: 1, fields: [nest(4)] }, { x: 'y' });
    expect(markdown.split('\n').filter((line) => line.startsWith('#'))).toEqual([
      '### Level 1',
      '#### Level 2',
      '##### Level 3',
      '###### Level 4',
    ]);
  });

  it.each([
    '# <script>alert(1)</script>',
    '*bold* _it_ `code`',
    '[x](javascript:alert(1))',
    'Title #',
    '| a | b |',
    'https://example.com',
    'Line one\nLine two',
  ])('renders the hostile section title %o literally', (title) => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [{ kind: 'section', id: 's', title, fields: [{ id: 'x', type: 'text', label: 'X' }] }],
    };
    const html = toHtml(renderMarkdown(def, { x: 'y' }));
    const tags = new Set([...html.matchAll(/<\/?([a-z][a-z0-9]*)/gi)].map((match) => match[1]!.toLowerCase()));
    expect([...tags].sort()).toEqual(['h3', 'li', 'strong', 'ul']);
    const heading = html.match(/<h3>(.*)<\/h3>/)![1]!.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
    expect(heading).toBe(title.replace(/\s*\n\s*/g, ' '));
  });
});
