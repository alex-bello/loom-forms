import { checkDefinition, coreRegistry, parseFormDef, type FormDef } from '@loom-forms/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FormBuilder } from './FormBuilder';
import { findItem } from './model';

const empty: FormDef = { id: 'claim', version: 1, title: 'Claim', fields: [] };

function setup(initial: FormDef = empty) {
  let current = initial;
  function Harness() {
    const [definition, setDefinition] = useState(initial);
    current = definition;
    return <FormBuilder definition={definition} onChange={setDefinition} />;
  }
  const user = userEvent.setup();
  render(<Harness />);
  return { user, definition: () => current };
}

const palette = () => within(screen.getByRole('region', { name: 'Palette' }));
const structure = () => within(screen.getByRole('region', { name: 'Structure' }));
const problems = () => screen.queryByRole('list', { name: 'Problems' });
const settings = () => within(screen.getByRole('group', { name: 'File upload settings' }));
const selectItem = (user: ReturnType<typeof userEvent.setup>, id: string) =>
  user.click(structure().getAllByRole('button').find((button) => button.dataset.selectId === id)!);

afterEach(cleanup);

describe('the file type in the builder', () => {
  it('is in the palette and adds a valid field', async () => {
    const { user, definition } = setup();
    await user.click(palette().getByRole('button', { name: 'File upload' }));
    expect(definition().fields).toEqual([{ id: 'file1', type: 'file', label: 'File upload' }]);
    expect(parseFormDef(definition()).success).toBe(true);
    expect(checkDefinition(definition(), coreRegistry)).toEqual([]);
    expect(problems()).toBeNull();
  });

  it('generates settings: accept as JSON and maxSizeBytes as a number', async () => {
    const { user, definition } = setup({ ...empty, fields: [{ id: 'scan', type: 'file', label: 'Scan' }] });
    await selectItem(user, 'scan');
    const size = settings().getByLabelText('Largest size (bytes)');
    expect(size).toHaveAttribute('type', 'number');
    fireEvent.change(size, { target: { value: '5242880' } });
    expect(findItem(definition(), 'scan')?.item).toMatchObject({ props: { maxSizeBytes: 5242880 } });

    const box = screen.getByLabelText(/accept/i, { selector: 'textarea' });
    fireEvent.change(box, { target: { value: '["image/*", ".pdf"]' } });
    expect(findItem(definition(), 'scan')?.item).toMatchObject({ props: { accept: ['image/*', '.pdf'], maxSizeBytes: 5242880 } });
    expect(problems()).toBeNull();

    fireEvent.change(size, { target: { value: '' } });
    expect(findItem(definition(), 'scan')?.item).toMatchObject({ props: { accept: ['image/*', '.pdf'] } });
    expect(findItem(definition(), 'scan')?.item).not.toHaveProperty('props.maxSizeBytes');
  });

  it('lists a bad accept entry as a problem', async () => {
    const { user } = setup({ ...empty, fields: [{ id: 'scan', type: 'file', label: 'Scan', props: { accept: ['pdf'] } }] });
    await selectItem(user, 'scan');
    expect(problems()).toHaveTextContent(/MIME type/);
  });
});
