import { type FormDef } from '@loom-forms/core';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FormBuilder } from './FormBuilder';
import { defaultBuilderMessages } from './messages';

const usual = defaultBuilderMessages.spanDescription;
const hint = defaultBuilderMessages.spanNoEffect;

const text = (id: string, extra: object = {}) => ({ id, type: 'text', label: id.toUpperCase(), ...extra }) as const;

function setup(start: FormDef) {
  let current = start;
  function Harness() {
    const [definition, setDefinition] = useState(start);
    current = definition;
    return <FormBuilder definition={definition} onChange={setDefinition} />;
  }
  const user = userEvent.setup();
  render(<Harness />);
  const select = async (id: string) => {
    const structure = within(screen.getByRole('region', { name: 'Structure' }));
    await user.click(structure.getAllByRole('button').find((button) => button.dataset.selectId === id)!);
  };
  return { user, select, definition: () => current };
}

const panel = () => within(screen.getByRole('group', { name: 'Field properties' }));
const spanControl = () => panel().getByLabelText(/^Column span/);
/** The text that `aria-describedby` points the span control at. */
const spanText = () => {
  const ids = spanControl().getAttribute('aria-describedby')?.split(/\s+/) ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
};

afterEach(cleanup);

describe('the Column span hint', () => {
  it('top-level field: hint at 1 column or unset, usual description at 2 or more', async () => {
    const unset = setup({ id: 'f', version: 1, fields: [text('a')] });
    await unset.select('a');
    expect(spanText()).toContain(hint);
    expect(spanText()).not.toContain(usual);
    cleanup();

    const one = setup({ id: 'f', version: 1, columns: 1, fields: [text('a')] });
    await one.select('a');
    expect(spanText()).toContain(hint);
    cleanup();

    const two = setup({ id: 'f', version: 1, columns: 2, fields: [text('a')] });
    await two.select('a');
    expect(spanText()).toContain(usual);
    expect(spanText()).not.toContain(hint);
  });

  it.each([
    ['section', 1, true],
    ['section', 2, false],
    ['repeat', 1, true],
    ['repeat', 3, false],
  ] as const)('field in a %s with columns %i shows the hint: %s', async (kind, columns, hinted) => {
    const container =
      kind === 'section'
        ? { kind: 'section', id: 'box', columns, fields: [text('a')] }
        : { kind: 'repeat', id: 'box', columns, fields: [text('a')] };
    // The form's own columns must not matter: the container decides.
    const { select } = setup({ id: 'f', version: 1, columns: hinted ? 3 : 1, fields: [container] } as FormDef);
    await select('a');
    expect(spanText()).toContain(hinted ? hint : usual);
    expect(spanText()).not.toContain(hinted ? usual : hint);
  });

  it('a section without columns is one column', async () => {
    const { select } = setup({ id: 'f', version: 1, columns: 3, fields: [{ kind: 'section', id: 'box', fields: [text('a')] }] } as FormDef);
    await select('a');
    expect(spanText()).toContain(hint);
  });

  it('a field in a step without columns shows the hint', async () => {
    const { select } = setup({
      id: 'f',
      version: 1,
      layout: 'wizard',
      fields: [{ kind: 'step', id: 's', title: 'S', fields: [text('a')] }],
    } as FormDef);
    await select('a');
    expect(spanText()).toContain(hint);
  });

  it.each([
    [1, true],
    [2, false],
    [4, false],
  ] as const)('field in a step with columns %i shows the hint: %s', async (columns, hinted) => {
    const { select } = setup({
      id: 'f',
      version: 1,
      layout: 'wizard',
      fields: [{ kind: 'step', id: 's', title: 'S', columns, fields: [text('a')] }],
    } as FormDef);
    await select('a');
    expect(spanText()).toContain(hinted ? hint : usual);
    expect(spanText()).not.toContain(hinted ? usual : hint);
  });

  it('a field in a section inside a step follows the section, not the step', async () => {
    const { select } = setup({
      id: 'f',
      version: 1,
      layout: 'wizard',
      fields: [{ kind: 'step', id: 's', title: 'S', columns: 3, fields: [{ kind: 'section', id: 'box', fields: [text('a')] }] }],
    } as FormDef);
    await select('a');
    expect(spanText()).toContain(hint);
  });

  it('updates the hint when the step Columns change', async () => {
    const { user, select, definition } = setup({
      id: 'f',
      version: 1,
      layout: 'wizard',
      fields: [{ kind: 'step', id: 's', title: 'S', fields: [text('a')] }],
    } as FormDef);
    await select('s');
    await user.type(within(screen.getByRole('group', { name: 'Step properties' })).getByRole('spinbutton', { name: 'Columns' }), '2');
    await waitFor(() => expect(definition().fields[0]).toMatchObject({ columns: 2 }));
    await select('a');
    expect(spanText()).toContain(usual);
  });

  it('updates without reselecting when the container columns change', async () => {
    const { user, select, definition } = setup({ id: 'f', version: 1, fields: [text('a')] });
    // With nothing selected the panel is the form's: set its Columns, then select the field.
    await user.type(screen.getByRole('spinbutton', { name: 'Columns' }), '2');
    await waitFor(() => expect(definition().columns).toBe(2));
    await select('a');
    expect(spanText()).toContain(usual);

    // Undo and redo change the form's columns while the field stays selected.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(definition().columns).toBeUndefined());
    await waitFor(() => expect(spanText()).toContain(hint));
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    await waitFor(() => expect(spanText()).toContain(usual));
  });

  it('keeps what the author typed in the span control when the hint changes', async () => {
    const { user, select, definition } = setup({ id: 'f', version: 1, columns: 2, fields: [text('a')] });
    await select('a');
    await user.type(spanControl(), '2');
    await waitFor(() => expect(definition().fields[0]).toMatchObject({ span: 2 }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect((spanControl() as HTMLInputElement).value).toBe('2');
  });
});

describe('the section Column span field', () => {
  const sectionPanel = () => within(screen.getByRole('group', { name: 'Section properties' }));
  const sectionSpan = () => sectionPanel().getByRole('spinbutton', { name: /^Column span/ });
  const sectionSpanText = () => {
    const ids = sectionSpan().getAttribute('aria-describedby')?.split(/\s+/) ?? [];
    return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
  };
  const sectionDescription = defaultBuilderMessages.sectionSpanDescription;
  const inside = (parent: object | null): FormDef =>
    ({
      id: 'f',
      version: 1,
      ...(parent && 'columns' in parent && parent.columns !== undefined && !('kind' in parent) ? { columns: parent.columns } : {}),
      fields: [{ kind: 'section', id: 'box', fields: [text('a')] }],
    }) as FormDef;

  it.each([
    [undefined, true],
    [1, true],
    [2, false],
    [4, false],
  ] as const)('top-level section, form columns %s: hint shown: %s', async (columns, hinted) => {
    const { select } = setup(inside(columns === undefined ? {} : { columns }));
    await select('box');
    expect(sectionSpanText()).toContain(hinted ? hint : sectionDescription);
    expect(sectionSpanText()).not.toContain(hinted ? sectionDescription : hint);
  });

  it.each([
    ['section', 1, true],
    ['section', 3, false],
    ['repeat', 1, true],
    ['repeat', 2, false],
    ['step', 1, true],
    ['step', 2, false],
  ] as const)('section in a %s with columns %i: hint shown: %s', async (kind, columns, hinted) => {
    const nested = { kind: 'section', id: 'box', fields: [text('a')] };
    const parent =
      kind === 'step'
        ? { kind, id: 'p', title: 'P', columns, fields: [nested] }
        : { kind, id: 'p', columns, fields: [nested] };
    // The form's own columns must not matter: the immediate parent decides.
    const { select } = setup({ id: 'f', version: 1, columns: hinted ? 3 : 1, fields: [parent] } as FormDef);
    await select('box');
    expect(sectionSpanText()).toContain(hinted ? hint : sectionDescription);
  });

  it('sets, persists and clears the span', async () => {
    const { user, select, definition } = setup({
      id: 'f',
      version: 1,
      columns: 3,
      fields: [{ kind: 'section', id: 'box', fields: [text('a')] }],
    } as FormDef);
    await select('box');
    await user.type(sectionSpan(), '2');
    await waitFor(() => expect(definition().fields[0]).toMatchObject({ kind: 'section', span: 2 }));
    // Reselect: the panel shows the stored value.
    await select('a');
    await select('box');
    expect(sectionSpan()).toHaveValue(2);
    await user.clear(sectionSpan());
    await waitFor(() => expect(definition().fields[0]).not.toHaveProperty('span', 2));
  });

  it('flags a span above 4 on the field', async () => {
    const { user, select } = setup({ id: 'f', version: 1, columns: 3, fields: [{ kind: 'section', id: 'box', fields: [text('a')] }] } as FormDef);
    await select('box');
    await user.type(sectionSpan(), '7');
    await user.tab();
    expect(sectionSpan()).toBeInvalid();
  });
});
