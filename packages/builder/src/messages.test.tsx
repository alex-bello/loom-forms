import type { FormDef } from '@loom-forms/core';
import { defaultFormMessages, defaultRegistry, defineFieldType, LoomFormsProvider, type ReactFieldRegistry } from '@loom-forms/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FormBuilder } from './FormBuilder';
import { defaultBuilderMessages, type BuilderMessages } from './messages';
import { pseudo, untranslated } from './test/pseudo';

const card = defineFieldType<string>({
  type: 'card',
  label: 'Card',
  emptyValue: '',
  defaultProps: { size: 'small', count: 1, compact: false },
  propsSchema: z.strictObject({ size: z.enum(['small', 'large']), count: z.number().int().min(1), compact: z.boolean(), tags: z.array(z.string()).optional() }),
  toText: (value) => value,
  Edit: ({ id }) => <input id={id} />,
});
const registry = defaultRegistry.with(card);

/** Author content starts with §, so the check can tell it from built-in text. */
const definition: FormDef = {
  id: 'event',
  version: 3,
  title: '§Event',
  migrations: [],
  fields: [
    { id: 'name', type: 'text', label: '§Name', required: true },
    { kind: 'section', id: 'contact', title: '§Contact', columns: 2, fields: [{ id: 'email', type: 'text', label: '§Email' }] },
    { kind: 'section', id: 'extra', title: '§Extra', fields: [] },
    { kind: 'repeat', id: 'kids', title: '§Kids', itemLabel: '§Kid', minItems: 1, fields: [{ id: 'kidName', type: 'text', label: '§Kid name' }] },
    { kind: 'repeat', id: 'pets', title: '§Pets', fields: [] },
    { kind: 'step', id: 'stepOne', title: '§Step one', fields: [{ id: 'stepField', type: 'text', label: '§Step field' }] },
    { kind: 'step', id: 'stepEmpty', title: '§Empty step', fields: [] },
    { id: 'plan', type: 'select', label: '§Plan', props: { options: [{ value: 'a', label: '§A' }] } },
    { id: 'look', type: 'card', label: '§Look' },
    { id: 'sig', type: 'signature', label: '§Signature' },
  ],
};

function setup(messages: Partial<BuilderMessages> = pseudo(defaultBuilderMessages), types: ReactFieldRegistry = registry) {
  function Harness() {
    const [current, setCurrent] = useState(definition);
    return (
      <LoomFormsProvider messages={pseudo(defaultFormMessages)}>
        <FormBuilder definition={current} onChange={setCurrent} registry={types} messages={messages} />
      </LoomFormsProvider>
    );
  }
  const user = userEvent.setup();
  render(<Harness />);
  const select = (id: string) => user.click(document.querySelector(`[data-select-id="${id}"]`)!);
  const status = () => document.querySelector('.lf-builder-sr[role="status"]')!.textContent;
  return { user, select, status };
}

describe('the builder in the pseudo-locale', () => {
  it('leaves no built-in text untranslated with the form selected', () => {
    setup();
    expect(screen.getByRole('button', { name: '⟦Undo⟧' })).toBeInTheDocument();
    expect(untranslated(document.body)).toEqual([]);
  });

  it.each([
    ['a text field', 'name'],
    ['a section', 'contact'],
    ['an empty section', 'extra'],
    ['a dropdown, with its options editor', 'plan'],
    ['a custom type, with generated settings', 'look'],
    ['a field of an unknown type', 'sig'],
    ['a repeating group', 'kids'],
    ['a field inside a repeating group', 'kidName'],
    ['an empty repeating group', 'pets'],
    ['a step', 'stepOne'],
    ['an empty step', 'stepEmpty'],
  ])('leaves no built-in text untranslated with %s selected', async (_name, id) => {
    const { select } = setup();
    await select(id);
    expect(untranslated(document.body)).toEqual([]);
  });

  it('translates generated settings through settingLabel and settingOption', async () => {
    const { select } = setup();
    await select('look');
    const settings = within(screen.getByRole('group', { name: '⟦⟦Card⟧ settings⟧' }));
    expect(settings.getByLabelText('⟦Size⟧')).toBeInTheDocument();
    expect(settings.getByRole('option', { name: '⟦large⟧' })).toBeInTheDocument();
    expect(screen.getByLabelText('⟦tags (JSON)⟧')).toBeInTheDocument();
  });

  it('announces edits from the catalog, and translates refusals', async () => {
    const { user, select, status } = setup();
    await user.click(within(screen.getByRole('region', { name: '⟦Palette⟧' })).getByRole('button', { name: '⟦Text⟧' }));
    expect(status()).toBe('⟦Added ⟦Text⟧ to ⟦the form⟧.⟧');
    await select('name');
    await user.click(screen.getByRole('button', { name: '⟦Move §Name down⟧' }));
    expect(status()).toBe('⟦Moved §Name to position 2 in ⟦the form⟧.⟧');
    await user.click(screen.getByRole('button', { name: '⟦Duplicate §Name⟧' }));
    expect(status()).toBe('⟦Duplicated §Name.⟧');

    const id = screen.getByRole('textbox', { name: '⟦ID⟧' });
    await user.clear(id);
    await user.type(id, '1bad');
    expect(screen.getByRole('alert')).toHaveTextContent(/^⟦ID not changed: ⟦Use letters/);
    expect(untranslated(document.body)).toEqual([]);
  });

  it('translates repeating groups: new ones, moves into them, value-path notes and refusals', async () => {
    const { user, select, status } = setup();
    const palette = within(screen.getByRole('region', { name: '⟦Palette⟧' }));
    await select('');
    await user.click(palette.getByRole('button', { name: '⟦Repeating group⟧' }));
    expect(status()).toBe('⟦Added ⟦Repeating group⟧ to ⟦the form⟧.⟧');
    expect(screen.getByRole('heading', { name: '⟦Repeating group: ⟦Repeating group⟧⟧' })).toBeInTheDocument();
    expect(untranslated(document.body)).toEqual([]);

    await select('name');
    await user.selectOptions(screen.getByLabelText('⟦Move §Name to⟧'), '⟦repeating group §Kids⟧');
    await user.click(screen.getByRole('button', { name: '⟦Move⟧' }));
    expect(status()).toBe('⟦Moved §Name to position 2 in ⟦repeating group §Kids⟧.⟧');
    expect(screen.getByRole('note')).toHaveTextContent(/^⟦Moving this changes where values are stored/);
    expect(untranslated(document.body)).toEqual([]);

    await select('kidName');
    const id = screen.getByRole('textbox', { name: /^⟦ID⟧/ });
    await user.clear(id);
    await user.type(id, 'kidFullName');
    expect(screen.getByRole('note')).toHaveTextContent(/^⟦Renamed from/);
    expect(untranslated(document.body)).toEqual([]);

    await user.click(palette.getByRole('button', { name: '⟦Repeating group⟧' }));
    expect(screen.getByRole('alert')).toHaveTextContent('⟦A repeating group cannot go inside another repeating group⟧');
    expect(untranslated(document.body)).toEqual([]);
  });

  it('translates steps: new ones, moves into them and refusals', async () => {
    const { user, select, status } = setup();
    const palette = within(screen.getByRole('region', { name: '⟦Palette⟧' }));
    await select('');
    await user.click(palette.getByRole('button', { name: '⟦Step⟧' }));
    expect(status()).toBe('⟦Added ⟦Step⟧ to ⟦the form⟧.⟧');
    expect(screen.getByRole('heading', { name: '⟦Step: ⟦Step⟧⟧' })).toBeInTheDocument();
    expect(untranslated(document.body)).toEqual([]);

    await select('name');
    await user.selectOptions(screen.getByLabelText('⟦Move §Name to⟧'), '⟦step §Step one⟧');
    await user.click(screen.getByRole('button', { name: '⟦Move⟧' }));
    expect(status()).toBe('⟦Moved §Name to position 2 in ⟦step §Step one⟧.⟧');

    // A step cannot go inside a step: the palette's Step entry adds at the top level, so move one by hand.
    await select('stepEmpty');
    expect(screen.queryByRole('option', { name: '⟦step §Step one⟧' })).not.toBeInTheDocument();
    expect(untranslated(document.body)).toEqual([]);
  });

  it('leaves no built-in text untranslated in the JSON tab, and in its messages', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('tab', { name: '⟦JSON⟧' }));
    expect(untranslated(document.body)).toEqual([]);
    await user.type(screen.getByRole('textbox', { name: '⟦Paste a definition⟧' }), '{{"id": 3}');
    await user.click(screen.getByRole('button', { name: '⟦Import pasted JSON⟧' }));
    expect(screen.getByRole('alert').querySelector('p')).toHaveTextContent('⟦Not imported: ⟦the pasted text⟧ is not a valid form definition.⟧');
    expect(untranslated(document.body)).toEqual([]);
  });

  it('starts new items with translated text', async () => {
    const { user, select } = setup();
    const palette = within(screen.getByRole('region', { name: '⟦Palette⟧' }));
    await user.click(palette.getByRole('button', { name: '⟦Section⟧' }));
    expect(screen.getByRole('heading', { name: '⟦Section: ⟦Section⟧⟧' })).toBeInTheDocument();
    await select('plan');
    await user.click(palette.getByRole('button', { name: '⟦Dropdown⟧' }));
    expect(screen.getByDisplayValue('⟦Option 1⟧')).toBeInTheDocument();
  });

  it('catches text that bypasses the catalog', () => {
    // One entry left unwrapped stands for a hard-coded string.
    setup({ ...pseudo(defaultBuilderMessages), undo: 'Undo' });
    expect(untranslated(document.body)).toEqual(['Undo']);
  });
});
