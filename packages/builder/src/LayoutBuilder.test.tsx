import { parseFormDef, type FormDef } from '@loom-forms/core';
import { defaultFormMessages, LoomFormsProvider } from '@loom-forms/react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { FormBuilder } from './FormBuilder';
import { defaultBuilderMessages } from './messages';
import { axeViolations } from './test/axe';
import { pseudo, untranslated } from './test/pseudo';

const start: FormDef = {
  id: 'trip',
  version: 1,
  title: 'Trip',
  fields: [
    { id: 'name', type: 'text', label: 'Name' },
    { kind: 'section', id: 'extras', title: 'Extras', fields: [{ id: 'note', type: 'text', label: 'Note' }] },
  ],
};

/** Author content starts with §, so the pseudo-locale check can tell it from built-in text. */
const authored: FormDef = {
  id: 'trip',
  version: 1,
  title: '§Trip',
  fields: [
    { id: 'name', type: 'text', label: '§Name' },
    { kind: 'section', id: 'extras', title: '§Extras', fields: [{ id: 'note', type: 'text', label: '§Note' }] },
  ],
};

function setup(initial: FormDef = start, messages = undefined as Parameters<typeof FormBuilder>[0]['messages'], localized = false) {
  let current = initial;
  function Harness() {
    const [definition, setDefinition] = useState(initial);
    current = definition;
    const builder = <FormBuilder definition={definition} messages={messages} onChange={setDefinition} />;
    return localized ? <LoomFormsProvider messages={pseudo(defaultFormMessages)}>{builder}</LoomFormsProvider> : builder;
  }
  const user = userEvent.setup();
  const view = render(<Harness />);
  const palette = () => within(screen.getByRole('region', { name: 'Palette' }));
  const layout = () => screen.getByRole('combobox', { name: localized ? '⟦Layout⟧' : 'Layout' }) as HTMLSelectElement;
  const status = () => document.querySelector('.lf-builder-sr[role="status"]')!.textContent;
  return { user, view, palette, layout, status, definition: () => current };
}

describe('the layout selector', () => {
  it('shows the layout and switches to a wizard, wrapping loose items in one step, as one undo step', async () => {
    const { user, layout, definition, status } = setup();
    expect(layout().value).toBe('standard');
    await user.selectOptions(layout(), 'wizard');
    await waitFor(() => expect(definition().layout).toBe('wizard'));
    expect(definition().fields).toEqual([{ kind: 'step', id: 'step1', title: 'Step', fields: start.fields }]);
    expect(status()).toBe('Layout is now Wizard. Loose items moved into a new first step.');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(definition()).toEqual(start);
    expect(layout().value).toBe('standard');
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(definition().layout).toBe('wizard');
    expect(layout().value).toBe('wizard');
  });

  it('switches back to standard keeping the step as a section, and undoes that too', async () => {
    const { user, layout, definition } = setup();
    await user.selectOptions(layout(), 'wizard');
    const wrapped = definition();
    await user.selectOptions(layout(), 'standard');
    await waitFor(() => expect(definition().layout).toBeUndefined());
    expect(definition().fields).toEqual(wrapped.fields);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(definition()).toEqual(wrapped);
  });

  it('previews the wizard one step at a time and exports JSON that round-trips', async () => {
    const { user, layout, definition } = setup({ ...start, fields: [...start.fields, { kind: 'step', id: 'two', title: 'Second', fields: [{ id: 'later', type: 'text', label: 'Later' }] }] });
    const preview = within(document.querySelector('.lf-builder-preview') as HTMLElement);
    expect(preview.getByText('Later')).toBeInTheDocument();
    await user.selectOptions(layout(), 'wizard');
    expect(preview.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(preview.queryByText('Later')).not.toBeInTheDocument();
    expect(parseFormDef(JSON.parse(JSON.stringify(definition()))).success).toBe(true);
    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    expect(document.querySelector('.lf-builder-json-output')!.textContent).toContain('"layout": "wizard"');
  });

  it('refuses a palette field with no step to receive it, saying why', async () => {
    const empty: FormDef = { id: 'w', version: 1, layout: 'wizard', fields: [] };
    const { user, palette, definition, status } = setup(empty);
    await user.click(palette().getByRole('button', { name: 'Text' }));
    expect(screen.getByRole('alert')).toHaveTextContent('A wizard form holds only steps at the top level');
    expect(status()).toMatch(/^Not done: A wizard form holds only steps/);
    expect(definition()).toEqual(empty);
    // A step can be added, and then a field goes into it.
    await user.click(palette().getByRole('button', { name: 'Step' }));
    await user.click(palette().getByRole('button', { name: 'Text' }));
    expect((definition().fields[0] as { fields: unknown[] }).fields).toHaveLength(1);
    expect(definition().fields).toHaveLength(1);
  });

  it('keeps standard forms as they were: palette fields still go to the root', async () => {
    const { user, palette, definition } = setup();
    await user.click(palette().getByRole('button', { name: 'Text' }));
    expect(definition().fields.map((item) => item.id)).toEqual(['name', 'extras', 'text1']);
  });

  it('shows the pseudo-locale for every new string', async () => {
    const { user, view, layout } = setup(authored, pseudo(defaultBuilderMessages), true);
    expect(untranslated(view.container)).toEqual([]);
    await user.selectOptions(layout(), '⟦Wizard⟧');
    expect(untranslated(view.container)).toEqual([]);
    expect(document.querySelector('.lf-builder-sr[role="status"]')!.textContent).toBe('⟦Layout is now ⟦Wizard⟧. Loose items moved into a new first step.⟧');
  });

  it('has no axe violations in either layout', async () => {
    const { user, view, layout } = setup();
    expect(await axeViolations(view.container)).toEqual([]);
    await user.selectOptions(layout(), 'wizard');
    expect(await axeViolations(view.container)).toEqual([]);
  });
});
