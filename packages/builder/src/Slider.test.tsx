import { checkDefinition, coreRegistry, type FormDef } from '@loom-forms/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FormBuilder } from './FormBuilder';

const start: FormDef = {
  id: 'review',
  version: 1,
  fields: [{ id: 'score', type: 'number', label: 'Score', validation: { min: 1, max: 100 } }],
};

function setup(initial: FormDef = start) {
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

const structure = () => within(screen.getByRole('region', { name: 'Structure' }));
const settings = () => within(screen.getByRole('group', { name: 'Number settings' }));
const select = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(structure().getAllByRole('button').find((button) => button.dataset.selectId === 'score')!);

afterEach(cleanup);

describe('the number settings in the builder', () => {
  it('shows Control, Integer only and Unit, generated from the type’s props schema', async () => {
    const { user } = setup();
    await select(user);
    expect(settings().getByLabelText('Step')).toBeInTheDocument();
    expect(settings().getByLabelText('Control')).toBeInTheDocument();
    expect(settings().getByLabelText('Integer only')).toBeInTheDocument();
    expect(settings().getByLabelText('Unit')).toBeInTheDocument();
  });

  it('writes the chosen control, integer and unit into props', async () => {
    const { user, definition } = setup();
    await select(user);
    await user.selectOptions(settings().getByLabelText('Control'), 'slider');
    await user.click(settings().getByLabelText('Integer only'));
    fireEvent.change(settings().getByLabelText('Unit'), { target: { value: 'points' } });
    expect(definition().fields[0]).toMatchObject({ props: { control: 'slider', integer: true, unit: 'points' } });
    expect(checkDefinition(definition(), coreRegistry).filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  it('lists a slider without bounds in the problems', async () => {
    const noBounds: FormDef = { ...start, fields: [{ id: 'score', type: 'number', label: 'Score', props: { control: 'slider' } }] };
    const { user } = setup(noBounds);
    await select(user);
    const list = screen.getByRole('list', { name: 'Problems' });
    expect(list).toHaveTextContent('A slider needs validation.min');
    expect(list).toHaveTextContent('A slider needs validation.max');
  });
});
