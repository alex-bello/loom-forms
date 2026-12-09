import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { checkDefinition } from './registry';
import { getFormVisibility, getSubmittedValues, getVisibleFieldIds, getVisibleStepIds } from './conditions';
import { renderMarkdown } from './markdown';
import { formDefJsonSchema, MAX_SECTION_DEPTH, parseFormDef, type FormDef, type FormItem } from './schema';
import { groupTextEntries, getTextEntries, renderText } from './text';
import { formFields, formRepeats, formSections, formSteps, isContainer, isSection, isStep, locateFields, locateValues } from './tree';
import { validateForm } from './validation';

const definition: FormDef = {
  id: 'signup',
  version: 1,
  fields: [
    {
      kind: 'step',
      id: 'about',
      title: 'About you',
      description: 'Who you are',
      fields: [
        { id: 'name', type: 'text', label: 'Name', required: true },
        { id: 'hasPet', type: 'checkbox', label: 'Pet owner' },
      ],
    },
    {
      kind: 'step',
      id: 'pets',
      title: 'Your pets',
      showIf: { field: 'hasPet', equals: true },
      fields: [
        { id: 'petName', type: 'text', label: 'Pet name', required: true },
        {
          kind: 'section',
          id: 'petExtras',
          title: 'Extras',
          fields: [{ id: 'petToy', type: 'text', label: 'Favourite toy' }],
        },
        {
          kind: 'repeat',
          id: 'vaccines',
          title: 'Vaccines',
          fields: [{ id: 'vaccine', type: 'text', label: 'Vaccine' }],
        },
      ],
    },
  ],
};

const parsed = (input: unknown) => parseFormDef(input);
const messages = (input: unknown) => {
  const result = parsed(input);
  return result.success ? [] : result.issues.map((issue) => issue.message);
};
const withFields = (fields: FormItem[]): FormDef => ({ id: 'f', version: 1, fields });
const field = (id: string): FormItem => ({ id, type: 'text' });

describe('step schema', () => {
  it('parses a step and keeps its properties', () => {
    const result = parsed(definition);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.fields[0]).toMatchObject({ kind: 'step', id: 'about', title: 'About you', description: 'Who you are' });
  });

  it('requires a title and rejects unknown properties', () => {
    expect(parsed(withFields([{ kind: 'step', id: 's', fields: [] } as unknown as FormItem])).success).toBe(false);
    expect(parsed(withFields([{ kind: 'step', id: 's', title: 'S', columns: 2, fields: [] } as unknown as FormItem])).success).toBe(false);
  });

  it('points an error inside a step at its full path', () => {
    const result = parsed({ id: 'f', version: 1, fields: [{ kind: 'step', id: 's', title: 'S', fields: [{ id: 'a', type: '' }] }] });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.issues[0]!.path).toBe('fields[0].fields[0].type');
  });

  it('rejects a duplicate step id', () => {
    const def = withFields([
      { kind: 'step', id: 's', title: 'A', fields: [field('a')] },
      { kind: 'step', id: 's', title: 'B', fields: [field('b')] },
    ]);
    expect(messages(def)).toEqual(['Duplicate step id "s"']);
  });

  it('rejects a step id equal to a field, section or repeating group id', () => {
    for (const other of [field('s'), { kind: 'section', id: 's', fields: [field('x')] }, { kind: 'repeat', id: 's', fields: [field('y')] }] as FormItem[]) {
      const found = messages(withFields([{ kind: 'step', id: 's', title: 'S', fields: [field('a')] }, other]));
      expect(found.some((message) => message.includes('Step id "s"'))).toBe(true);
    }
  });

  it('counts a step as one level of nesting', () => {
    const nest = (depth: number): FormItem => {
      let item: FormItem = field('leaf');
      for (let level = depth; level >= 1; level -= 1) {
        item = level === 1 ? { kind: 'step', id: `n${level}`, title: 'N', fields: [item] } : { kind: 'section', id: `n${level}`, fields: [item] };
      }
      return item;
    };
    expect(parsed(withFields([nest(MAX_SECTION_DEPTH)])).success).toBe(true);
    expect(messages(withFields([nest(MAX_SECTION_DEPTH + 1)]))).toEqual([`Sections may nest at most ${MAX_SECTION_DEPTH} levels deep`]);
    const deepStep: FormItem = {
      kind: 'section',
      id: 'a',
      fields: [{ kind: 'section', id: 'b', fields: [{ kind: 'section', id: 'c', fields: [{ kind: 'section', id: 'd', fields: [{ kind: 'step', id: 'e', title: 'E', fields: [field('x')] }] }] }] }],
    };
    expect(messages(withFields([deepStep]))).toEqual([`Steps may nest at most ${MAX_SECTION_DEPTH} levels deep`]);
  });

  it('describes steps in the JSON Schema', () => {
    const json = JSON.stringify(formDefJsonSchema());
    expect(json).toContain('"step"');
  });
});

describe('step tree helpers', () => {
  const def = definition;

  it('identifies steps and counts them as containers', () => {
    expect(isStep(def.fields[0]!)).toBe(true);
    expect(isSection(def.fields[0]!)).toBe(false);
    expect(isContainer(def.fields[0]!)).toBe(true);
  });

  it('lists steps with their location, leaving sections to formSections', () => {
    expect(formSteps(def).map(({ step, path }) => [step.id, path])).toEqual([
      ['about', ['fields', 0]],
      ['pets', ['fields', 1]],
    ]);
    expect(formSections(def).map(({ section, steps }) => [section.id, steps.map((step) => step.id)])).toEqual([['petExtras', ['pets']]]);
  });

  it('descends into steps for fields, repeats and values', () => {
    expect(formFields(def).map((f) => f.id)).toEqual(['name', 'hasPet', 'petName', 'petToy', 'vaccine']);
    expect(formRepeats(def).map(({ repeat, steps }) => [repeat.id, steps.map((step) => step.id)])).toEqual([['vaccines', ['pets']]]);
    const [petToy] = locateFields(def).filter(({ field: f }) => f.id === 'petToy');
    expect(petToy!.sections.map((s) => s.id)).toEqual(['petExtras']);
    expect(petToy!.steps.map((s) => s.id)).toEqual(['pets']);
    expect(petToy!.containers.map((c) => c.id)).toEqual(['pets', 'petExtras']);
    const values = locateValues(def, { vaccines: [{ vaccine: 'a' }, { vaccine: 'b' }] });
    expect(values.map(({ path }) => path)).toEqual(['name', 'hasPet', 'petName', 'petToy', 'vaccines[0].vaccine', 'vaccines[1].vaccine']);
    expect(values.at(-1)!.steps.map((s) => s.id)).toEqual(['pets']);
  });
});

describe('step visibility and submitted values', () => {
  const registry = coreRegistry;
  const shown = { name: 'Ada', hasPet: true, petName: 'Rex', petToy: 'Ball', vaccines: [{ vaccine: 'Rabies' }] };
  const hidden = { ...shown, hasPet: false };

  it('shows a step by default and by its showIf', () => {
    expect([...getVisibleStepIds(definition, shown, registry)]).toEqual(['about', 'pets']);
    expect([...getVisibleStepIds(definition, hidden, registry)]).toEqual(['about']);
    expect(getFormVisibility(definition, hidden, registry).step('pets')).toBe(false);
    expect(getFormVisibility(definition, hidden, registry).step('about')).toBe(true);
    expect(getFormVisibility(definition, hidden, registry).step('missing')).toBe(false);
  });

  it('hides everything inside a hidden step', () => {
    const visibility = getFormVisibility(definition, hidden, registry);
    expect(visibility.field('petName')).toBe(false);
    expect(visibility.section('petExtras')).toBe(false);
    expect(visibility.repeat('vaccines')).toBe(false);
    expect([...getVisibleFieldIds(definition, hidden, registry)]).toEqual(['name', 'hasPet']);
  });

  it('omits the fields of a hidden step from the submitted values', () => {
    expect(getSubmittedValues(definition, hidden, registry)).toEqual({ name: 'Ada', hasPet: false });
    expect(getSubmittedValues(definition, shown, registry)).toEqual(shown);
  });

  it('does not validate fields of a hidden step', () => {
    expect(validateForm(definition, { name: 'Ada', hasPet: false }, registry)).toEqual({});
    expect(Object.keys(validateForm(definition, { name: 'Ada', hasPet: true }, registry))).toEqual(['petName']);
  });

  it('lets a step depend on a step', () => {
    const def = withFields([
      { id: 'go', type: 'checkbox' },
      { kind: 'step', id: 'one', title: 'One', showIf: { field: 'go', equals: true }, fields: [field('a')] },
      { kind: 'step', id: 'two', title: 'Two', fields: [{ kind: 'step', id: 'inner', title: 'Inner', fields: [field('b')] }] },
    ]);
    const ids = (values: Record<string, unknown>) => [...getVisibleStepIds(def, values, registry)];
    expect(ids({ go: false })).toEqual(['two', 'inner']);
    expect(ids({ go: true })).toEqual(['one', 'two', 'inner']);
  });
});

describe('steps in text and markdown', () => {
  const shown = { name: 'Ada', hasPet: true, petName: 'Rex', petToy: 'Ball', vaccines: [{ vaccine: 'Rabies' }] };

  it('renders a visible step as a titled heading', () => {
    const text = renderText(definition, shown);
    expect(text.split('\n\n')[0]).toBe('About you\nName: Ada\nPet owner: Yes');
    expect(text).toContain('Your pets\nPet name: Rex');
    expect(text).toContain('Extras\nFavourite toy: Ball');
    expect(text).toContain('Vaccines');
  });

  it('uses the same heading depths as sections in markdown', () => {
    const markdown = renderMarkdown(definition, shown);
    expect(markdown).toContain('### About you\n\n- **Name:** Ada');
    expect(markdown).toContain('### Your pets\n\n- **Pet name:** Rex');
    expect(markdown).toContain('#### Extras\n\n- **Favourite toy:** Ball');
    expect(markdown).toContain('#### Vaccines');
  });

  it('omits a hidden step', () => {
    const values = { ...shown, hasPet: false };
    expect(renderText(definition, values)).toBe('About you\nName: Ada\nPet owner: No');
    expect(renderMarkdown(definition, values)).not.toContain('Your pets');
    expect(renderMarkdown(definition, values)).not.toContain('Rex');
  });

  it('omits a step with nothing answered', () => {
    expect(renderText(definition, { hasPet: true })).toBe('About you\nPet owner: Yes');
  });

  it('reports the step on entries and headings', () => {
    const entries = getTextEntries(definition, shown);
    expect(entries.find((entry) => entry.field.id === 'petToy')!.steps.map((step) => step.id)).toEqual(['pets']);
    const groups = groupTextEntries(entries);
    expect(groups[0]!.headings.map(({ title, level, step }) => [title, level, step?.id])).toEqual([['About you', 1, 'about']]);
    expect(groups[2]!.headings.map(({ title, level }) => [title, level])).toEqual([['Extras', 2]]);
  });
});

describe('wizard layout', () => {
  const wizard = (fields: FormItem[]): FormDef => ({ id: 'w', version: 1, layout: 'wizard', fields });
  const step = (id: string, fields: FormItem[], showIf?: Record<string, unknown>): FormItem =>
    ({ kind: 'step', id, title: id, ...(showIf ? { showIf } : {}), fields }) as FormItem;
  const issuesOf = (def: FormDef) => {
    const result = parseFormDef(def);
    if (!result.success) throw new Error(JSON.stringify(result.issues));
    return checkDefinition(result.data, coreRegistry).map(({ path, message, severity }) => ({ path, message, severity }));
  };

  it('parses layout wizard and standard, and rejects other values', () => {
    expect(parseFormDef(wizard([step('a', [field('x')])])).success).toBe(true);
    expect(parseFormDef({ ...wizard([]), layout: 'standard' }).success).toBe(true);
    expect(parseFormDef({ ...wizard([]), layout: 'tabs' }).success).toBe(false);
  });

  it('lists layout in the JSON Schema', () => {
    const properties = formDefJsonSchema().properties as Record<string, { enum?: string[] }>;
    expect(properties.layout?.enum).toEqual(['standard', 'wizard']);
  });

  it('reports nothing for a valid wizard', () => {
    const def = wizard([
      step('one', [{ id: 'go', type: 'checkbox' }]),
      step('two', [field('b'), { kind: 'section', id: 'sec', fields: [field('c')] }, { kind: 'repeat', id: 'rep', fields: [field('d')] }], { field: 'go', equals: true }),
    ]);
    expect(issuesOf(def)).toEqual([]);
  });

  it('reports a non-step at the top level of a wizard', () => {
    const found = issuesOf(wizard([step('a', [field('x')]), field('loose'), { kind: 'section', id: 's', fields: [field('y')] }]));
    expect(found.map(({ path, severity }) => [path, severity])).toEqual([
      ['fields[1]', 'error'],
      ['fields[2]', 'error'],
    ]);
  });

  it('allows loose items at the top level of a standard form', () => {
    expect(issuesOf({ id: 's', version: 1, fields: [field('loose'), step('a', [field('x')])] })).toEqual([]);
  });

  it('reports a step inside a step, section or repeating group', () => {
    const inner = (id: string) => step(id, [field(`${id}f`)]);
    const def: FormDef = {
      id: 's',
      version: 1,
      fields: [
        step('outer', [inner('inStep')]),
        { kind: 'section', id: 'sec', fields: [inner('inSection')] },
        { kind: 'repeat', id: 'rep', fields: [inner('inRepeat')] },
      ],
    };
    expect(issuesOf(def).map(({ path, severity }) => [path, severity])).toEqual([
      ['fields[0].fields[0]', 'error'],
      ['fields[1].fields[0]', 'error'],
      ['fields[2].fields[0]', 'error'],
    ]);
  });

  it('names the step in the parse error for a duplicate step id', () => {
    const result = parseFormDef(wizard([step('same', [field('a')]), step('same', [field('b')])]));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.issues).toEqual([{ path: 'fields[1].id', message: 'Duplicate step id "same"', severity: 'error' }]);
  });

  it('reports a step showIf that reads a field in the same step', () => {
    const found = issuesOf(wizard([step('a', [{ id: 'x', type: 'checkbox' }], { field: 'x', equals: true })]));
    // The field also sits under the step it would decide, so a cycle is reported as well.
    expect(found.filter((issue) => issue.message.includes('later'))).toEqual([]);
    expect(found.filter((issue) => issue.message.includes('inside this step'))).toMatchObject([{ path: 'fields[0].showIf.field', severity: 'error' }]);
  });

  it('reports a step showIf that reads a field in a later step', () => {
    const found = issuesOf(
      wizard([
        step('a', [field('x')], { all: [{ field: 'x2', equals: true }] }),
        step('b', [{ id: 'x2', type: 'checkbox' }]),
      ]),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ path: 'fields[0].showIf.all[0].field', severity: 'error' });
  });

  it('lets a step showIf read an earlier step, and still reports cycles through steps', () => {
    const earlier = issuesOf(wizard([step('a', [{ id: 'x', type: 'checkbox' }]), step('b', [field('y')], { field: 'x', equals: true })]));
    expect(earlier).toEqual([]);
    const cyclic = issuesOf(
      wizard([step('a', [{ id: 'x', type: 'checkbox' }], { field: 'y', equals: true }), step('b', [{ id: 'y', type: 'checkbox' }], { field: 'x', equals: true })]),
    );
    expect(cyclic.some((issue) => issue.message.toLowerCase().includes('cycle'))).toBe(true);
  });
});
