import type { FormDef } from '@loom-forms/core';
import { defaultRegistry, defineFieldType } from '@loom-forms/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FormBuilder } from './FormBuilder';
import { axeViolations } from './test/axe';

const card = defineFieldType<string>({
  type: 'card',
  label: 'Card',
  emptyValue: '',
  defaultProps: { size: 'small', compact: false },
  propsSchema: z.strictObject({ size: z.enum(['small', 'large']), compact: z.boolean(), tags: z.array(z.string()).optional() }),
  toText: (value) => value,
  Edit: ({ id }) => <input id={id} />,
});

const definition: FormDef = {
  id: 'event',
  version: 2,
  title: 'Event',
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true },
    { kind: 'section', id: 'contact', title: 'Contact', columns: 2, fields: [{ id: 'email', type: 'text', label: 'Email' }] },
    { kind: 'section', id: 'extra', title: 'Extra', fields: [] },
    { kind: 'repeat', id: 'kids', title: 'Children', itemLabel: 'Child', minItems: 1, fields: [{ id: 'kidName', type: 'text', label: 'Name of child' }] },
    { kind: 'repeat', id: 'pets', title: 'Pets', fields: [] },
    { kind: 'step', id: 'stepOne', title: 'Step one', showIf: { field: 'name', isNotEmpty: true }, fields: [{ id: 'stepField', type: 'text', label: 'Step field' }] },
    { kind: 'step', id: 'stepEmpty', title: 'Empty step', fields: [] },
    { id: 'plan', type: 'select', label: 'Plan', props: { options: [{ value: 'a', label: 'A' }] } },
    { id: 'look', type: 'card', label: 'Look' },
    { id: 'sig', type: 'signature', label: 'Signature' },
    // A problem the builder reports: a select with no options.
    { id: 'broken', type: 'select', label: 'Broken', props: { options: [] } },
  ],
};

/**
 * WCAG 2.5.3 (Label in Name): a control with visible text and an aria-label
 * must have the visible text in its label, so voice users can name it. axe
 * checks this in browsers; jsdom needs it spelled out.
 */
function labelNotInName(root: Element): string[] {
  return [...root.querySelectorAll('button[aria-label], [role="tab"][aria-label]')].flatMap((element) => {
    const visible = (element.textContent ?? '').trim();
    if (!/\p{L}/u.test(visible)) return []; // icons such as ↑ and ✕
    const label = element.getAttribute('aria-label')!;
    return label.toLowerCase().includes(visible.toLowerCase()) ? [] : [`"${label}" does not contain "${visible}"`];
  });
}

function setup(initial: FormDef = definition) {
  function Harness() {
    const [current, setCurrent] = useState(initial);
    return <FormBuilder definition={current} onChange={setCurrent} registry={defaultRegistry.with(card)} />;
  }
  const user = userEvent.setup();
  const view = render(<Harness />);
  const select = (id: string) => user.click(document.querySelector(`[data-select-id="${id}"]`)!);
  return { user, view, select };
}

describe('accessibility of the builder (axe)', () => {
  it('has no violations with the form selected, including reported problems', async () => {
    const { view } = setup();
    expect(view.container.querySelector('.lf-builder-badge')).not.toBeNull();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it('has no violations for an empty form', async () => {
    const { view } = setup({ id: 'empty', version: 1, fields: [] });
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it.each([
    ['a field', 'name'],
    ['a section', 'contact'],
    ['an empty section', 'extra'],
    ['a dropdown with its options editor', 'plan'],
    ['a custom type with generated settings', 'look'],
    ['a field of an unknown type', 'sig'],
    ['a field with problems', 'broken'],
    ['a repeating group', 'kids'],
    ['a field inside a repeating group', 'kidName'],
    ['an empty repeating group', 'pets'],
    ['a step', 'stepOne'],
    ['an empty step', 'stepEmpty'],
    ['a field inside a step', 'stepField'],
  ])('has no violations with %s selected', async (_name, id) => {
    const { view, select } = setup();
    await select(id);
    expect(await axeViolations(view.container)).toEqual([]);
    expect(labelNotInName(view.container)).toEqual([]);
  });

  it('names every labelled button with its visible text (Label in Name)', () => {
    const { view } = setup();
    expect(labelNotInName(view.container)).toEqual([]);
    const probe = document.createElement('div');
    probe.innerHTML = '<button aria-label="Add an option to Plan">Add option</button>';
    expect(labelNotInName(probe)).toEqual(['"Add an option to Plan" does not contain "Add option"']);
  });

  it('has no violations with the note after moving a field into a repeating group, or after a refused group', async () => {
    const { view, user, select } = setup();
    await select('name');
    await user.selectOptions(screen.getByLabelText('Move Name to'), 'repeating group Children');
    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(screen.getByRole('note')).toHaveTextContent('kids[].name');
    expect(await axeViolations(view.container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Repeating group' }));
    expect(screen.getByRole('alert')).toHaveTextContent('A repeating group cannot go inside another repeating group');
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it('has no violations after a refused rename, with the error showing', async () => {
    const { view, user, select } = setup();
    await select('name');
    const idBox = screen.getByRole('textbox', { name: /^ID/ });
    await user.clear(idBox);
    await user.type(idBox, '1bad');
    expect(screen.getByRole('alert')).toHaveTextContent('ID not changed');
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it('marks a badly formed ID on the ID box itself, not only in the alert', async () => {
    const { user, select } = setup();
    await select('contact');
    const idBox = screen.getByRole('textbox', { name: /^ID/ });
    await user.clear(idBox);
    await user.type(idBox, '1bad');
    await user.tab();
    expect(idBox).toHaveAttribute('aria-invalid', 'true');
    expect(idBox).toHaveAccessibleDescription(/Use letters, digits and underscores/);
    // The definition kept the old ID.
    expect(document.querySelector('[data-select-id="contact"]')).not.toBeNull();
    expect(document.querySelector('[data-select-id="1bad"]')).toBeNull();
  });

  it('has no violations in the JSON tab, and with an import error', async () => {
    const { view, user } = setup();
    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    expect(await axeViolations(view.container)).toEqual([]);
    await user.type(screen.getByRole('textbox', { name: 'Paste a definition' }), '{{"id": 3}');
    await user.click(screen.getByRole('button', { name: 'Import pasted JSON' }));
    expect(within(screen.getByRole('alert')).getByRole('list')).toBeInTheDocument();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it('has no violations with invalid JSON in a JSON box', async () => {
    const { view, user, select } = setup();
    await select('look');
    const tags = screen.getByLabelText('tags (JSON)');
    await user.type(tags, '[[');
    expect(screen.getByRole('alert')).toHaveTextContent('Not valid JSON');
    expect(await axeViolations(view.container)).toEqual([]);
  });
});

describe('keyboard patterns in the builder', () => {
  it('moves between the Preview and JSON tabs with the arrow keys, one tab stop for the list', async () => {
    const { user } = setup();
    const preview = screen.getByRole('tab', { name: 'Preview' });
    const json = screen.getByRole('tab', { name: 'JSON' });
    expect(preview).toHaveAttribute('tabindex', '0');
    expect(json).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Preview');

    preview.focus();
    await user.keyboard('{ArrowRight}');
    expect(json).toHaveFocus();
    expect(json).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('JSON');
    expect(json).toHaveAttribute('aria-controls', screen.getByRole('tabpanel').id);
    await user.keyboard('{ArrowRight}');
    expect(preview).toHaveFocus();
    await user.keyboard('{End}');
    expect(json).toHaveFocus();
    await user.keyboard('{Home}');
    expect(preview).toHaveFocus();
  });

  it('only moves an item to another section when Move is pressed, not while choosing', async () => {
    const { user, select } = setup();
    await select('name');
    const moveTo = screen.getByRole('combobox', { name: 'Move Name to' });
    moveTo.focus();
    // Keyboard browsing through the choices (as arrow keys do on a closed select on Windows).
    await user.selectOptions(moveTo, 'Contact');
    await user.selectOptions(moveTo, 'Extra');
    expect(document.querySelector('[data-select-id="name"]')!.closest('.lf-builder-outline .lf-builder-outline')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(document.querySelector('[data-select-id="name"]')!.closest('[data-kind="section"]')).toHaveTextContent('Extra');
    expect(document.activeElement).toHaveAttribute('data-select-id', 'name');
  });
});
