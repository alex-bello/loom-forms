import { checkDefinition, coreRegistry, parseFormDef, type FormDef } from '@loom-forms/core';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { FormBuilder } from './FormBuilder';
import { setLayout, updateForm } from './model';

const start: FormDef = { id: 'trip', version: 1, title: 'Trip', fields: [{ id: 'name', type: 'text', label: 'Name', span: 2 }] };

function setup(initial: FormDef = start) {
  let current = initial;
  function Harness() {
    const [definition, setDefinition] = useState(initial);
    current = definition;
    return <FormBuilder definition={definition} onChange={setDefinition} />;
  }
  const user = userEvent.setup();
  render(<Harness />);
  const columns = () => screen.queryByRole('spinbutton', { name: 'Columns' }) as HTMLInputElement | null;
  return { user, columns, definition: () => current };
}

describe('the form Columns control', () => {
  it('sets columns on the definition, in the JSON view and in the undo history', async () => {
    const { user, columns, definition } = setup();
    expect(columns()).not.toBeNull();
    await user.type(columns()!, '3');
    await waitFor(() => expect(definition().columns).toBe(3));
    expect(parseFormDef(definition()).success).toBe(true);

    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    expect(JSON.parse(screen.getByLabelText('Definition JSON').textContent!).columns).toBe(3);

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(definition().columns).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(definition().columns).toBe(3);
  });

  it('removes columns when the field is cleared', async () => {
    const { user, columns, definition } = setup({ ...start, columns: 2 });
    expect(columns()!.value).toBe('2');
    await user.clear(columns()!);
    await waitFor(() => expect(definition()).not.toHaveProperty('columns'));
  });

  it('is hidden for a wizard, which lists the issue', async () => {
    const wizard: FormDef = {
      id: 'w',
      version: 1,
      layout: 'wizard',
      columns: 2,
      fields: [{ kind: 'step', id: 's', title: 'S', fields: [{ id: 'a', type: 'text', label: 'A' }] }],
    };
    const { columns, definition } = setup(wizard);
    expect(columns()).toBeNull();
    expect(screen.getAllByText(/no form-level columns/).length).toBeGreaterThan(0);
    // Hiding the control leaves the definition as it was.
    expect(definition().columns).toBe(2);
  });

  it('shows the control again when switching back to standard', async () => {
    const { user, columns } = setup({ ...start, layout: 'wizard', fields: [{ kind: 'step', id: 's', title: 'S', fields: [{ id: 'a', type: 'text', label: 'A' }] }] });
    expect(columns()).toBeNull();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Layout' }), 'standard');
    await waitFor(() => expect(columns()).not.toBeNull());
  });

  it('switching to a wizard removes columns, and undo restores it', async () => {
    const { user, definition } = setup({ ...start, columns: 3 });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Layout' }), 'wizard');
    await waitFor(() => expect(definition().layout).toBe('wizard'));
    expect(definition()).not.toHaveProperty('columns');
    expect(checkDefinition(definition(), coreRegistry).filter((issue) => issue.severity === 'error')).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(definition().columns).toBe(3);
    expect(definition().layout).toBeUndefined();
  });

  it('setLayout drops columns for a wizard only', () => {
    expect(setLayout({ ...start, columns: 2 }, 'wizard')).not.toHaveProperty('columns');
    expect(setLayout({ ...start, columns: 2 }, 'standard').columns).toBe(2);
  });

  it('updateForm accepts and clears columns', () => {
    expect(updateForm(start, { columns: 4 }).columns).toBe(4);
    expect(updateForm({ ...start, columns: 4 }, { columns: undefined })).not.toHaveProperty('columns');
  });
});
