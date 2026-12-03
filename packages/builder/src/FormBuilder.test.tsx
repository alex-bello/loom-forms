import { checkDefinition, parseFormDef, type FormDef, type RepeatDef } from '@loom-forms/core';
import { defaultRegistry, defineFieldType, Form, type ReactFieldRegistry } from '@loom-forms/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import sampleForm from '../../../apps/playground/src/sample-form.json';
import type { BuilderExtensions } from './extensions';
import { FormBuilder } from './FormBuilder';
import { createRepeat, findItem, insertItem } from './model';

const empty: FormDef = { id: 'event', version: 1, title: 'Event', fields: [] };

/** Renders a controlled builder and exposes every definition it emits. */
function setup(initial: FormDef = empty, options: { registry?: ReactFieldRegistry; extensions?: BuilderExtensions } = {}) {
  const emitted: FormDef[] = [];
  let current = initial;
  function Harness() {
    const [definition, setDefinition] = useState(initial);
    current = definition;
    return (
      <FormBuilder
        definition={definition}
        registry={options.registry}
        extensions={options.extensions}
        onChange={(next) => {
          emitted.push(next);
          setDefinition(next);
        }}
      />
    );
  }
  const user = userEvent.setup();
  const view = render(<Harness />);
  return { user, emitted, view, definition: () => current };
}

const palette = () => within(screen.getByRole('region', { name: 'Palette' }));
const structure = () => within(screen.getByRole('region', { name: 'Structure' }));
const fieldPanel = () => within(screen.getByRole('group', { name: 'Field properties' }));
const sectionPanel = () => within(screen.getByRole('group', { name: 'Section properties' }));
const selectItem = (user: ReturnType<typeof userEvent.setup>, id: string) =>
  user.click(structure().getAllByRole('button').find((button) => button.dataset.selectId === id)!);

async function replaceText(user: ReturnType<typeof userEvent.setup>, input: HTMLElement, text: string) {
  await user.clear(input);
  if (text) await user.type(input, text);
}

/** React's useId values differ between trees; everything else must match. */
const normalizeIds = (html: string) => html.replace(/(:r[0-9a-z]+:|«r[0-9a-z]+»|_r_[0-9a-z]+_)/g, 'ID');

describe('building a form visually', () => {
  it('produces JSON that parses cleanly and renders identically in a standalone <Form>', async () => {
    const { user, definition } = setup();

    // A two-column section with an email field and a dropdown inside.
    await user.click(palette().getByRole('button', { name: 'Section' }));
    await replaceText(user, sectionPanel().getByLabelText('Title'), 'Contact');
    await replaceText(user, sectionPanel().getByLabelText(/^Columns/), '2');

    await user.click(palette().getByRole('button', { name: 'Text' }));
    await replaceText(user, fieldPanel().getByLabelText(/^ID/), 'email');
    await replaceText(user, fieldPanel().getByLabelText('Label'), 'Email');
    await user.click(fieldPanel().getByLabelText('Required'));
    await user.selectOptions(screen.getByRole('group', { name: 'Text settings' }).querySelector('select')!, 'email');

    await user.click(palette().getByRole('button', { name: 'Dropdown' }));
    await replaceText(user, fieldPanel().getByLabelText(/^ID/), 'ticket');
    await replaceText(user, fieldPanel().getByLabelText('Label'), 'Ticket');
    const options = within(screen.getByRole('group', { name: 'Options' }));
    await replaceText(user, options.getAllByLabelText('Label')[0]!, 'Standard');
    await replaceText(user, options.getAllByLabelText('Value')[0]!, 'standard');
    await user.click(options.getByRole('button', { name: /Add option to/ }));
    await replaceText(user, options.getAllByLabelText('Label')[1]!, 'VIP');
    await replaceText(user, options.getAllByLabelText('Value')[1]!, 'vip');
    await replaceText(user, fieldPanel().getByLabelText(/^Column span/), '2');

    // A checkbox at the top level controls the section's email field.
    await selectItem(user, '');
    await user.click(palette().getByRole('button', { name: 'Checkbox' }));
    await replaceText(user, fieldPanel().getByLabelText(/^ID/), 'attending');
    await replaceText(user, fieldPanel().getByLabelText('Label'), 'Attending');
    await selectItem(user, 'email');
    fireEvent.change(screen.getByLabelText('Show only when (showIf)'), { target: { value: '{"field": "attending", "equals": true}' } });

    const built = definition();
    expect(built).toEqual({
      id: 'event',
      version: 1,
      title: 'Event',
      fields: [
        {
          kind: 'section',
          id: 'section1',
          title: 'Contact',
          columns: 2,
          fields: [
            {
              id: 'email',
              type: 'text',
              label: 'Email',
              required: true,
              props: { inputType: 'email' },
              showIf: { field: 'attending', equals: true },
            },
            {
              id: 'ticket',
              type: 'select',
              label: 'Ticket',
              span: 2,
              props: {
                options: [
                  { value: 'standard', label: 'Standard' },
                  { value: 'vip', label: 'VIP' },
                ],
              },
            },
          ],
        },
        { id: 'attending', type: 'checkbox', label: 'Attending' },
      ],
    });
    const parsed = parseFormDef(JSON.parse(JSON.stringify(built)));
    expect(parsed.success).toBe(true);
    expect(checkDefinition(built, defaultRegistry)).toEqual([]);

    const preview = screen.getByRole('region', { name: 'Output' }).querySelector('form')!;
    const standalone = render(<Form definition={parsed.success ? parsed.data : built} />).container.querySelector('form')!;
    expect(normalizeIds(preview.outerHTML)).toBe(normalizeIds(standalone.outerHTML));
  });

  it('adds after the selected field, into the selected section, or at the end of the form', async () => {
    const { user, definition } = setup({
      ...empty,
      fields: [{ id: 'a', type: 'text' }, { kind: 'section', id: 's', fields: [] }, { id: 'b', type: 'text' }],
    });
    await selectItem(user, 'a');
    await user.click(palette().getByRole('button', { name: 'Number' }));
    await selectItem(user, 's');
    await user.click(palette().getByRole('button', { name: 'Paragraph' }));
    await selectItem(user, '');
    await user.click(palette().getByRole('button', { name: 'Section' }));
    expect(definition().fields.map((item) => item.id)).toEqual(['a', 'number1', 's', 'b', 'section1']);
    expect(findItem(definition(), 'textarea1')).toMatchObject({ parent: 's', index: 0 });
  });
});

/** A repeating group with every option, a section inside it, a scoped condition and a `[]` migration. */
const family: FormDef = {
  id: 'family',
  version: 2,
  fields: [
    { id: 'name', type: 'text', label: 'Name' },
    {
      kind: 'repeat',
      id: 'children',
      title: 'Children',
      description: 'Under 12s',
      itemLabel: 'Child',
      minItems: 1,
      maxItems: 3,
      columns: 2,
      showIf: { field: 'name', isNotEmpty: true },
      defaultValue: [{ childName: 'Kim' }],
      fields: [
        { id: 'childName', type: 'text', label: 'Child’s name', required: true },
        { kind: 'section', id: 'childMore', title: 'More', fields: [{ id: 'childAge', type: 'number', showIf: { field: 'childName', isNotEmpty: true } }] },
      ],
    },
  ],
  migrations: [{ op: 'rename', from: 'children[].first', to: 'children[].childName' }],
};

/** `family` with a second, empty group "Pets" at the end. */
const insertPets = (def: FormDef): FormDef => insertItem(def, { ...createRepeat(def, 'Pets'), id: 'pets' }, null, def.fields.length);

describe('round trip', () => {
  const fixtures: Array<[string, FormDef]> = [
    ['the playground sample', sampleForm as FormDef],
    [
      'a definition with every kind of item',
      {
        $schema: './form.schema.json',
        id: 'all',
        version: 7,
        title: 'All',
        description: 'Everything',
        fields: [
          { id: 'name', type: 'text', required: false, validation: { pattern: '^a', patternMessage: 'Starts with a' }, defaultValue: 'a' },
          { kind: 'section', id: 's', columns: 3, showIf: { not: { field: 'name', isEmpty: true } }, fields: [{ kind: 'section', id: 'inner', fields: [] }] },
          { id: 'mystery', type: 'unknown-widget', props: { anything: [1, { two: 2 }] } },
        ],
        migrations: [{ op: 'rename', from: 'old', to: 'name' }],
      },
    ],
    ['a definition with a repeating group', family],
  ];

  it.each(fixtures)('selecting every item of %s changes nothing, and export equals the input', async (_name, fixture) => {
    const { user, emitted } = setup(fixture);
    for (const button of structure().getAllByRole('button').filter((b) => b.dataset.selectId !== undefined)) await user.click(button);
    expect(emitted).toEqual([]);
    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    expect(JSON.parse(screen.getByLabelText('Definition JSON').textContent!)).toEqual(fixture);
  });

  it('editing one property leaves every other key exactly as imported', async () => {
    const fixture = fixtures[1]![1];
    const { user, definition } = setup(fixture);
    await selectItem(user, 'name');
    await user.type(fieldPanel().getByLabelText('Label'), 'N');
    // `required: false` is "not set" to the panel, but it was not touched, so it stays.
    expect(definition()).toEqual({ ...fixture, fields: [{ ...fixture.fields[0], label: 'N' }, ...fixture.fields.slice(1)] });
  });

  it.each(fixtures)('importing %s as pasted JSON reproduces it exactly', async (_name, fixture) => {
    const { user, definition } = setup();
    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    fireEvent.change(screen.getByLabelText('Paste a definition'), { target: { value: JSON.stringify(fixture) } });
    await user.click(screen.getByRole('button', { name: 'Import pasted JSON' }));
    expect(definition()).toEqual(fixture);
    expect(screen.getByText(/^Imported "/)).toBeInTheDocument();
  });

  it('imports a file and refuses invalid or oversized input without changing anything', async () => {
    const { user, definition, emitted } = setup();
    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    fireEvent.change(screen.getByLabelText('Paste a definition'), { target: { value: '{"id": "x", "fields": [{"id": "bad id"}]}' } });
    await user.click(screen.getByRole('button', { name: 'Import pasted JSON' }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Not imported');
    expect(alert).toHaveTextContent('version');
    expect(emitted).toEqual([]);

    const big = new File(['x'.repeat(1024 * 1024 + 1)], 'big.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('Import a file'), big);
    expect(screen.getByRole('alert')).toHaveTextContent('larger than');

    const good = new File([JSON.stringify({ id: 'from-file', version: 2, fields: [{ id: 'q', type: 'text' }] })], 'form.json', {
      type: 'application/json',
    });
    await user.upload(screen.getByLabelText('Import a file'), good);
    await vi.waitFor(() => expect(definition().id).toBe('from-file'));
  });
});

describe('property panel', () => {
  const rating = defineFieldType<number | null>({
    type: 'rating',
    label: 'Rating',
    emptyValue: null,
    defaultProps: { max: 5 },
    propsSchema: z.strictObject({ max: z.number().int().min(2).max(10), icons: z.array(z.string()).optional() }),
    toText: (value) => (value === null ? '' : String(value)),
    Edit: ({ id, value, onChange }) => <input id={id} type="number" value={value ?? ''} onChange={(event) => onChange(Number(event.target.value))} />,
  });

  it('stores only props that differ from the defaults', async () => {
    const { user, definition } = setup({ ...empty, fields: [{ id: 'q', type: 'text' }] });
    await selectItem(user, 'q');
    const settings = () => screen.getByRole('group', { name: 'Text settings' }).querySelector('select')!;
    await user.selectOptions(settings(), 'email');
    expect(findItem(definition(), 'q')?.item).toEqual({ id: 'q', type: 'text', props: { inputType: 'email' } });
    await user.selectOptions(settings(), 'text');
    expect(findItem(definition(), 'q')?.item).toEqual({ id: 'q', type: 'text' });
  });

  it('generates settings for a custom type, editing unmappable props as JSON', async () => {
    const { user, definition } = setup({ ...empty, fields: [{ id: 'stars', type: 'rating' }] }, { registry: defaultRegistry.with(rating) });
    await selectItem(user, 'stars');
    const settings = within(screen.getByRole('group', { name: 'Rating settings' }));
    expect(settings.getByLabelText(/^Max/)).toHaveValue(5);
    await replaceText(user, settings.getByLabelText(/^Max/), '7');
    expect(findItem(definition(), 'stars')?.item).toEqual({ id: 'stars', type: 'rating', props: { max: 7 } });

    const icons = screen.getByLabelText('icons (JSON)');
    fireEvent.change(icons, { target: { value: '[1, 2]' } });
    expect(screen.getByRole('alert')).toHaveTextContent('icons');
    fireEvent.change(icons, { target: { value: '["★", "☆"]' } });
    expect(findItem(definition(), 'stars')?.item).toEqual({ id: 'stars', type: 'rating', props: { max: 7, icons: ['★', '☆'] } });
  });

  it('stores a boolean setting turned off when its default is on, and drops it when turned back on', async () => {
    const card = defineFieldType<string>({
      type: 'card',
      label: 'Card',
      emptyValue: '',
      defaultProps: { showIcon: true, compact: false },
      propsSchema: z.strictObject({ showIcon: z.boolean(), compact: z.boolean() }),
      toText: (value) => value,
      Edit: ({ id }) => <input id={id} />,
    });
    const { user, definition } = setup({ ...empty, fields: [{ id: 'c', type: 'card' }] }, { registry: defaultRegistry.with(card) });
    await selectItem(user, 'c');
    const settings = within(screen.getByRole('group', { name: 'Card settings' }));
    await user.click(settings.getByRole('checkbox', { name: 'Show icon' }));
    expect(findItem(definition(), 'c')?.item).toEqual({ id: 'c', type: 'card', props: { showIcon: false } });
    await user.click(settings.getByRole('checkbox', { name: 'Compact' }));
    expect(findItem(definition(), 'c')?.item).toEqual({ id: 'c', type: 'card', props: { showIcon: false, compact: true } });
    await user.click(settings.getByRole('checkbox', { name: 'Show icon' }));
    await user.click(settings.getByRole('checkbox', { name: 'Compact' }));
    expect(findItem(definition(), 'c')?.item).toEqual({ id: 'c', type: 'card' });
  });

  it('uses an extension PropsEditor instead of the generated form', async () => {
    const PropsEditor = vi.fn(({ onChange }: { onChange(props: Record<string, unknown>): void }) => (
      <button type="button" onClick={() => onChange({ max: 3 })}>
        Three stars
      </button>
    ));
    const { user, definition } = setup(
      { ...empty, fields: [{ id: 'stars', type: 'rating' }] },
      { registry: defaultRegistry.with(rating), extensions: { rating: { PropsEditor, initialProps: { max: 4 } } } },
    );
    await selectItem(user, 'stars');
    expect(screen.queryByRole('group', { name: 'Rating settings' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Three stars' }));
    expect(findItem(definition(), 'stars')?.item).toMatchObject({ props: { max: 3 } });
    await user.click(palette().getByRole('button', { name: 'Rating' }));
    expect(findItem(definition(), 'rating1')?.item).toMatchObject({ props: { max: 4 } });
  });

  it('edits the default value with the field’s own control', async () => {
    const { user, definition } = setup({ ...empty, fields: [{ id: 'q', type: 'number', label: 'Guests' }] });
    await selectItem(user, 'q');
    const defaults = within(screen.getByRole('heading', { name: 'Default value' }).parentElement!);
    await user.type(defaults.getByLabelText('Default value'), '2');
    expect(findItem(definition(), 'q')?.item).toMatchObject({ defaultValue: 2 });
    await user.clear(defaults.getByLabelText('Default value'));
    expect(findItem(definition(), 'q')?.item).not.toHaveProperty('defaultValue');
  });

  it('renames a field, updating conditions and pointing at a migration', async () => {
    const { user, definition } = setup({
      ...empty,
      fields: [
        { id: 'attending', type: 'checkbox' },
        { id: 'guests', type: 'number', showIf: { field: 'attending', equals: true } },
      ],
    });
    await selectItem(user, 'attending');
    await replaceText(user, fieldPanel().getByLabelText(/^ID/), 'coming');
    expect(findItem(definition(), 'guests')?.item.showIf).toEqual({ field: 'coming', equals: true });
    expect(screen.getByRole('note')).toHaveTextContent('"op": "rename", "from": "attending", "to": "coming"');

    // Typing renames on every keystroke, so a clash is pasted in one go.
    fireEvent.change(fieldPanel().getByLabelText(/^ID/), { target: { value: 'guests' } });
    expect(screen.getByRole('alert')).toHaveTextContent('ID not changed');
    expect(findItem(definition(), 'guests')?.item.showIf).toEqual({ field: 'coming', equals: true });
  });
});

describe('problems', () => {
  it('shows issues on the item and in the panel, and rejects invalid showIf JSON without applying it', async () => {
    const { user, definition, emitted } = setup({
      ...empty,
      fields: [{ id: 'ticket', type: 'select', props: { options: [] } }, { id: 'odd', type: 'unknown-widget' }],
    });
    const ticket = structure().getAllByRole('button').find((b) => b.dataset.selectId === 'ticket')!;
    expect(within(ticket).getByLabelText('1 problem')).toBeInTheDocument();
    expect(structure().getAllByRole('button').find((b) => b.dataset.selectId === 'odd')).toHaveTextContent('Unknown type "unknown-widget"');

    await selectItem(user, 'ticket');
    expect(within(screen.getByRole('list', { name: 'Problems' })).getByText(/at least one option/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Show only when (showIf)'), { target: { value: '{"field": "odd"' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Not valid JSON');
    fireEvent.change(screen.getByLabelText('Show only when (showIf)'), { target: { value: '{"field": "odd", "equals": 1, "gt": 2}' } });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(emitted).toEqual([]);
    expect(findItem(definition(), 'ticket')?.item).not.toHaveProperty('showIf');
  });

  it('keeps unknown types and edits their props as JSON', async () => {
    const { user, definition } = setup({ ...empty, fields: [{ id: 'odd', type: 'unknown-widget', props: { a: 1 } }] });
    await selectItem(user, 'odd');
    fireEvent.change(screen.getByLabelText('Props (JSON)'), { target: { value: '{"a": 2}' } });
    expect(findItem(definition(), 'odd')?.item).toEqual({ id: 'odd', type: 'unknown-widget', props: { a: 2 } });
  });

  it('refuses a move that would nest sections too deeply, and says why', async () => {
    const chain = (n: number): FormDef['fields'][number] =>
      n === 0 ? { id: 'leaf', type: 'text' } : { kind: 'section', id: `s${n}`, fields: [chain(n - 1)] };
    const { user, emitted } = setup({ ...empty, fields: [chain(4), { kind: 'section', id: 'other', fields: [] }] });
    await selectItem(user, 's4');
    const moveTo = screen.getByLabelText(/Move .* to/);
    // s4 holds four levels, so no section can take it: only the top level is offered (and it is already there).
    expect([...(moveTo as HTMLSelectElement).options].map((option) => option.textContent)).toEqual(['Move to…']);
    expect(emitted).toEqual([]);
  });
});

describe('history', () => {
  it('undoes and redoes exact definitions, and undoes typing in one property as one step', async () => {
    const start: FormDef = { ...empty, fields: [{ id: 'q', type: 'text', label: 'Question' }] };
    const { user, definition } = setup(start);
    await user.click(palette().getByRole('button', { name: 'Number' }));
    const added = definition();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(definition()).toEqual(start);
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(definition()).toEqual(added);

    await selectItem(user, 'q');
    await user.type(fieldPanel().getByLabelText('Label'), ' one');
    expect(findItem(definition(), 'q')?.item).toMatchObject({ label: 'Question one' });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(definition()).toEqual(added);
  });

  it('supports Ctrl+Z and Ctrl+Shift+Z outside text inputs', async () => {
    const { user, definition } = setup();
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.keyboard('{Control>}z{/Control}');
    expect(definition()).toEqual(empty);
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(definition().fields).toHaveLength(1);
  });
});

describe('keyboard and accessibility', () => {
  const start: FormDef = {
    ...empty,
    fields: [
      { id: 'a', type: 'text', label: 'Alpha' },
      { id: 'b', type: 'text', label: 'Beta' },
      { kind: 'section', id: 's', title: 'Group', fields: [] },
    ],
  };

  it('moves with Alt+arrows, announces it and keeps focus on the moved item', async () => {
    const { user, definition } = setup(start);
    await selectItem(user, 'a');
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(definition().fields.map((item) => item.id)).toEqual(['b', 'a', 's']);
    expect(screen.getByText('Moved Alpha to position 2 in the form.')).toBeInTheDocument();
    expect(document.activeElement).toHaveAttribute('data-select-id', 'a');
  });

  it('moves into a section and out again with the toolbar, duplicates and deletes', async () => {
    const { user, definition } = setup(start);
    await selectItem(user, 'b');
    // Choosing a destination alone changes nothing; Move applies it.
    await user.selectOptions(screen.getByLabelText('Move Beta to'), 'Group');
    expect(findItem(definition(), 'b')).toMatchObject({ parent: null, index: 1 });
    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(findItem(definition(), 'b')).toMatchObject({ parent: 's', index: 0 });
    expect(document.activeElement).toHaveAttribute('data-select-id', 'b');
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Move Beta to'), 'Form (top level)');
    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(findItem(definition(), 'b')).toMatchObject({ parent: null, index: 2 });

    await user.click(screen.getByRole('button', { name: 'Duplicate Beta' }));
    expect(definition().fields.map((item) => item.id)).toEqual(['a', 's', 'b', 'b1']);
    expect(document.activeElement).toHaveAttribute('data-select-id', 'b1');
    await user.click(screen.getByRole('button', { name: 'Delete Beta' }));
    expect(definition().fields.map((item) => item.id)).toEqual(['a', 's', 'b']);
    expect(screen.getByText('Deleted Beta.')).toBeInTheDocument();
  });

  it('labels every control', () => {
    setup(start);
    for (const control of screen.getAllByRole('textbox')) expect(control).toHaveAccessibleName();
    for (const control of screen.getAllByRole('button')) expect(control).toHaveAccessibleName();
  });
});

it('follows a definition replaced from outside, re-mounting the panel', async () => {
  const user = userEvent.setup();
  function Host() {
    const [definition, setDefinition] = useState<FormDef>({ ...empty, title: 'First' });
    return (
      <>
        <button type="button" onClick={() => setDefinition({ ...empty, title: 'Loaded' })}>
          Load
        </button>
        <FormBuilder definition={definition} onChange={setDefinition} />
      </>
    );
  }
  render(<Host />);
  expect(screen.getByRole('group', { name: 'Form properties' }).querySelector('input[value="First"]')).not.toBeNull();
  await act(() => user.click(screen.getByRole('button', { name: 'Load' })));
  expect(screen.getByRole('group', { name: 'Form properties' }).querySelector('input[value="Loaded"]')).not.toBeNull();
});

const repeatPanel = () => within(screen.getByRole('group', { name: 'Repeating group properties' }));
/** The builder's own live region (the preview's form has one too, for its repeating groups). */
const builderStatus = () => document.querySelector('.lf-builder-sr[role="status"]');
const note = () => screen.getAllByRole('note').map((element) => element.textContent).join(' ');

describe('repeating groups', () => {
  it('builds a group only through the builder: its JSON parses cleanly, renders identically and round-trips', async () => {
    const { user, definition } = setup();

    await user.click(palette().getByRole('button', { name: 'Text' }));
    await replaceText(user, fieldPanel().getByLabelText(/^ID/), 'name');
    await replaceText(user, fieldPanel().getByLabelText('Label'), 'Name');

    // The group, added at the end of the form, then filled in from the palette while it is selected.
    await selectItem(user, '');
    await user.click(palette().getByRole('button', { name: 'Repeating group' }));
    expect(builderStatus()).toHaveTextContent('Added Repeating group to the form.');
    expect(palette().getByText(/Adds to the end of the selected repeating group/)).toBeInTheDocument();
    await replaceText(user, repeatPanel().getByLabelText(/^ID/), 'children');
    await replaceText(user, repeatPanel().getByLabelText('Title'), 'Children');
    await replaceText(user, repeatPanel().getByLabelText(/^Item label/), 'Child');
    await replaceText(user, repeatPanel().getByLabelText(/^Minimum items/), '1');
    await replaceText(user, repeatPanel().getByLabelText(/^Maximum items/), '3');
    await replaceText(user, repeatPanel().getByLabelText(/^Columns/), '2');

    await user.click(palette().getByRole('button', { name: 'Text' }));
    expect(builderStatus()).toHaveTextContent('Added Text to repeating group Children.');
    await replaceText(user, fieldPanel().getByLabelText(/^ID/), 'childName');
    await replaceText(user, fieldPanel().getByLabelText('Label'), 'Child’s name');
    await user.click(fieldPanel().getByLabelText('Required'));

    // A section inside the group, holding a field shown by a condition on the same item.
    await selectItem(user, 'children');
    await user.click(palette().getByRole('button', { name: 'Section' }));
    await replaceText(user, sectionPanel().getByLabelText('Title'), 'More');
    await user.click(palette().getByRole('button', { name: 'Number' }));
    await replaceText(user, fieldPanel().getByLabelText(/^ID/), 'childAge');
    await replaceText(user, fieldPanel().getByLabelText('Label'), 'Age');
    fireEvent.change(screen.getByLabelText('Show only when (showIf)'), { target: { value: '{"field": "childName", "isNotEmpty": true}' } });

    const built = definition();
    expect(built).toEqual({
      id: 'event',
      version: 1,
      title: 'Event',
      fields: [
        { id: 'name', type: 'text', label: 'Name' },
        {
          kind: 'repeat',
          id: 'children',
          title: 'Children',
          itemLabel: 'Child',
          minItems: 1,
          maxItems: 3,
          columns: 2,
          fields: [
            { id: 'childName', type: 'text', label: 'Child’s name', required: true },
            {
              kind: 'section',
              id: 'section1',
              title: 'More',
              fields: [{ id: 'childAge', type: 'number', label: 'Age', showIf: { field: 'childName', isNotEmpty: true } }],
            },
          ],
        },
      ],
    });
    const parsed = parseFormDef(JSON.parse(JSON.stringify(built)));
    expect(parsed.success).toBe(true);
    expect(checkDefinition(built, defaultRegistry)).toEqual([]);

    // The preview starts with one item (minItems), like a standalone form.
    const preview = screen.getByRole('region', { name: 'Output' }).querySelector('form')!;
    expect(within(preview).getByRole('heading', { name: 'Child 1' })).toBeInTheDocument();
    const standalone = render(<Form definition={parsed.success ? parsed.data : built} />).container.querySelector('form')!;
    expect(normalizeIds(preview.outerHTML)).toBe(normalizeIds(standalone.outerHTML));

    // Export, then import into a fresh builder: the same definition.
    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    const exported = screen.getByLabelText('Definition JSON').textContent!;
    expect(JSON.parse(exported)).toEqual(built);
    cleanup();
    const fresh = setup();
    await fresh.user.click(screen.getByRole('tab', { name: 'JSON' }));
    fireEvent.change(screen.getByLabelText('Paste a definition'), { target: { value: exported } });
    await fresh.user.click(screen.getByRole('button', { name: 'Import pasted JSON' }));
    expect(fresh.definition()).toEqual(built);
  });

  it('lists a group’s items in the outline, marked as a repeating group, with the usual actions', async () => {
    const { user, definition } = setup(family);
    const row = structure().getAllByRole('button').find((button) => button.dataset.selectId === 'children')!;
    expect(row.closest('li')).toHaveAttribute('data-kind', 'repeat');
    expect(row).toHaveTextContent('Repeating group · children');
    const inside = within(row.closest('li')!);
    expect(inside.getAllByRole('button').filter((button) => button.dataset.selectId).map((button) => button.dataset.selectId)).toEqual([
      'children',
      'childName',
      'childMore',
      'childAge',
    ]);

    // Alt+↓ moves an item within the group, and the toolbar's buttons work as for a section.
    await selectItem(user, 'childName');
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect((findItem(definition(), 'children')!.item as RepeatDef).fields.map((item) => item.id)).toEqual(['childMore', 'childName']);
    expect(builderStatus()).toHaveTextContent('Moved Child’s name to position 2 in repeating group Children.');
    await user.click(screen.getByRole('button', { name: 'Move Child’s name up' }));
    await user.click(screen.getByRole('button', { name: 'Duplicate Child’s name' }));
    expect(findItem(definition(), 'childName1')).toMatchObject({ parent: 'children', index: 1 });
    await user.click(screen.getByRole('button', { name: /^Delete/ }));
    expect(findItem(definition(), 'childName1')).toBeUndefined();

    // An empty group says how to fill it.
    await selectItem(user, '');
    await user.click(palette().getByRole('button', { name: 'Repeating group' }));
    expect(structure().getByText(/Empty repeating group: drag fields here/)).toBeInTheDocument();
  });

  it('refuses a group inside a group, from the palette and from "Move to…"', async () => {
    const { user, definition, emitted } = setup(insertPets(family));
    await selectItem(user, 'childName');
    await user.click(palette().getByRole('button', { name: 'Repeating group' }));
    expect(screen.getByRole('alert')).toHaveTextContent('A repeating group cannot go inside another repeating group');
    expect(builderStatus()).toHaveTextContent('Not done: A repeating group cannot go inside another repeating group');
    expect(emitted).toEqual([]);

    // "Move to…" offers only the places a group can go: not the other group or the section inside it
    // (Pets is already at the top level, so nothing is left).
    await selectItem(user, 'pets');
    const destinations = within(screen.getByLabelText('Move Pets to')).getAllByRole('option').map((option) => option.textContent);
    expect(destinations).toEqual(['Move to…']);
    // A field can go into a group, or a section inside one.
    await selectItem(user, 'name');
    const fieldDestinations = within(screen.getByLabelText('Move Name to')).getAllByRole('option').map((option) => option.textContent);
    expect(fieldDestinations).toEqual(['Move to…', 'repeating group Children', '  More', 'repeating group Pets']);
    expect(definition()).toEqual(insertPets(family));
  });

  it('edits a group’s properties, starting items and condition, and lists problems by path', async () => {
    const { user, definition } = setup(family);
    await selectItem(user, 'children');
    expect(screen.getByRole('heading', { name: 'Repeating group: Children' })).toBeInTheDocument();
    await replaceText(user, repeatPanel().getByLabelText('Title'), 'Kids');
    await replaceText(user, repeatPanel().getByLabelText(/^Item label/), '');
    expect(findItem(definition(), 'children')!.item).toMatchObject({ title: 'Kids', minItems: 1, maxItems: 3 });
    expect(findItem(definition(), 'children')!.item).not.toHaveProperty('itemLabel');

    // minItems over maxItems: the schema's problem shows on the group.
    await replaceText(user, repeatPanel().getByLabelText(/^Minimum items/), '5');
    const problems = () => screen.getByRole('list', { name: 'Problems' });
    expect(problems()).toHaveTextContent('minItems (5) is more than maxItems (3)');
    expect(structure().getAllByRole('button').find((button) => button.dataset.selectId === 'children')).toHaveTextContent('1');
    await replaceText(user, repeatPanel().getByLabelText(/^Minimum items/), '2');
    expect(screen.queryByRole('list', { name: 'Problems' })).not.toBeInTheDocument();

    const items = screen.getByLabelText(/^Starting items/);
    fireEvent.change(items, { target: { value: '{"childName": "Bo"}' } });
    expect(screen.getByText('Starting items must be an array of objects')).toBeInTheDocument();
    expect(findItem(definition(), 'children')!.item).toMatchObject({ defaultValue: [{ childName: 'Kim' }] });
    fireEvent.change(items, { target: { value: '[{"childName": "Bo"}, {"childName": "Al"}]' } });
    expect(findItem(definition(), 'children')!.item).toMatchObject({ defaultValue: [{ childName: 'Bo' }, { childName: 'Al' }] });
    fireEvent.change(screen.getByLabelText('Show only when (showIf)'), { target: { value: '' } });
    expect(findItem(definition(), 'children')!.item).not.toHaveProperty('showIf');

    // A condition outside the group cannot read a field inside it: the problem shows on the field that has it.
    await selectItem(user, 'name');
    fireEvent.change(screen.getByLabelText('Show only when (showIf)'), { target: { value: '{"field": "childName", "isNotEmpty": true}' } });
    expect(problems()).toHaveTextContent('showIf.field');
    expect(problems()).toHaveTextContent(/childName/);
    // A problem inside the group goes to the item it concerns, not the group.
    await selectItem(user, 'childAge');
    expect(screen.queryByRole('list', { name: 'Problems' })).not.toBeInTheDocument();
  });

  it('notes the migration when a field moves into or out of a group, or is renamed inside one', async () => {
    const { user, definition } = setup(family);
    await selectItem(user, 'name');
    await user.selectOptions(screen.getByLabelText('Move Name to'), 'repeating group Children');
    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(findItem(definition(), 'name')).toMatchObject({ parent: 'children' });
    expect(note()).toContain('name → children[].name');
    expect(note()).toContain('{ "op": "drop", "field": "name" }');

    // Selecting another item clears the note.
    await selectItem(user, 'childAge');
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Move childAge to'), 'Form (top level)');
    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(note()).toContain('children[].childAge → childAge');
    expect(note()).toContain('{ "op": "drop", "field": "children[].childAge" }');
    // Undo moves it back, so the note no longer applies.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByRole('note')).not.toBeInTheDocument();

    // Moving within the group keeps every value path: no note.
    await selectItem(user, 'childAge');
    await user.selectOptions(screen.getByLabelText('Move childAge to'), 'repeating group Children');
    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(screen.queryByRole('note')).not.toBeInTheDocument();

    // A rename inside the group names the `[]` step.
    await selectItem(user, 'childName');
    await replaceText(user, fieldPanel().getByLabelText(/^ID/), 'fullName');
    expect(note()).toContain('{ "op": "rename", "from": "children[].childName", "to": "children[].fullName" }');
    expect(findItem(definition(), 'childAge')?.item.showIf).toEqual({ field: 'fullName', isNotEmpty: true });
    expect(findItem(definition(), 'children')?.item).toMatchObject({ defaultValue: [{ fullName: 'Kim' }] });
  });

  it('renders the group in the preview exactly as a standalone <Form> does', async () => {
    const { user } = setup(family);
    const output = within(screen.getByRole('region', { name: 'Output' }));
    await user.type(output.getByLabelText('Name'), 'Ada');
    expect(output.getByRole('group', { name: 'Children' })).toBeInTheDocument();
    expect(output.getByRole('heading', { name: 'Child 1' })).toBeInTheDocument();
    expect(output.getByLabelText(/Child’s name/)).toHaveValue('Kim');
    await user.click(output.getByRole('button', { name: 'Add Child' }));
    expect(output.getByRole('heading', { name: 'Child 2' })).toBeInTheDocument();

    const { container } = render(<Form definition={family} initialValues={{ name: 'Ada' }} />);
    const preview = screen.getByRole('region', { name: 'Output' }).querySelector('form')!;
    const standalone = container.querySelector('form')!;
    // Rendering the second form took focus out of the preview's new item, marking it touched; do the same here.
    const other = userEvent.setup();
    await other.click(within(standalone).getByRole('button', { name: 'Add Child' }));
    await other.tab();
    expect(normalizeIds(preview.outerHTML)).toBe(normalizeIds(standalone.outerHTML));
  });

  it('moves and duplicates a whole group from the outline, keeping the definition valid', async () => {
    const { user, definition } = setup(family);
    await selectItem(user, 'children');
    await user.click(screen.getByRole('button', { name: /^Duplicate/ }));
    expect(findItem(definition(), 'children1')?.item).toMatchObject({ kind: 'repeat', title: 'Children' });
    expect(findItem(definition(), 'childAge1')?.item.showIf).toEqual({ field: 'childName1', isNotEmpty: true });
    expect(parseFormDef(definition()).success).toBe(true);
    expect(checkDefinition(definition(), defaultRegistry).filter((issue) => issue.severity === 'error')).toEqual([]);
  });
});
