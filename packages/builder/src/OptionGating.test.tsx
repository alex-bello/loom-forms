import { checkDefinition, coreRegistry, parseFormDef, type FormDef } from '@loom-forms/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FormBuilder } from './FormBuilder';
import { findItem, renameItem } from './model';

const reason = 'Pass needs a score of at least 70';
const passOption = {
  value: 'pass',
  label: 'Pass',
  enabledIf: { field: 'score', gte: { setting: 'passThreshold' } },
  disabledMessage: reason,
};

const initial: FormDef = {
  id: 'review',
  version: 1,
  settings: { passThreshold: 70 },
  fields: [
    { id: 'score', type: 'number', label: 'Score' },
    { id: 'outcome', type: 'select', label: 'Outcome', props: { options: [passOption, { value: 'fail', label: 'Fail' }] } },
  ],
};

function setup(start: FormDef = initial) {
  let current = start;
  function Harness() {
    const [definition, setDefinition] = useState(start);
    current = definition;
    return <FormBuilder definition={definition} onChange={setDefinition} />;
  }
  const user = userEvent.setup();
  render(<Harness />);
  return { user, definition: () => current };
}

const preview = () => within(screen.getByRole('region', { name: 'Output' }));
const structure = () => within(screen.getByRole('region', { name: 'Structure' }));

afterEach(cleanup);

describe('gated select options in the builder', () => {
  it('is valid and checks clean', () => {
    expect(parseFormDef(initial).success).toBe(true);
    expect(checkDefinition(initial, coreRegistry)).toEqual([]);
  });

  it('disables the option in the preview with its reason, and enables it at the threshold', () => {
    setup();
    const option = () => preview().getByRole('option', { name: /^Pass/ }) as HTMLOptionElement;
    fireEvent.change(preview().getByLabelText('Score'), { target: { value: '69' } });
    expect(option().disabled).toBe(true);
    expect(option()).toHaveTextContent(`Pass (${reason})`);
    fireEvent.change(preview().getByLabelText('Score'), { target: { value: '70' } });
    expect(option().disabled).toBe(false);
    expect(option()).toHaveTextContent(/^Pass$/);
  });

  it('keeps enabledIf and disabledMessage when an option is edited in the options list', async () => {
    const { user, definition } = setup();
    await user.click(structure().getAllByRole('button').find((button) => button.dataset.selectId === 'outcome')!);
    fireEvent.change(within(screen.getByRole('group', { name: 'Options' })).getAllByLabelText('Label')[0]!, { target: { value: 'Passed' } });
    expect(findItem(definition(), 'outcome')?.item).toMatchObject({
      props: { options: [{ ...passOption, label: 'Passed' }, { value: 'fail', label: 'Fail' }] },
    });
  });

  it('follows a renamed field in an option’s enabledIf', () => {
    const renamed = renameItem(initial, 'score', 'points');
    expect(findItem(renamed, 'outcome')?.item).toMatchObject({
      props: { options: [{ enabledIf: { field: 'points', gte: { setting: 'passThreshold' } } }, { value: 'fail' }] },
    });
    expect(checkDefinition(renamed, coreRegistry)).toEqual([]);
  });
});
