import { Form, LoomFormsProvider, type FormDef } from '@loom-forms/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { baseUiComponents } from './adapters/baseui';
import { registries } from './registries';

const definition: FormDef = {
  id: 'f',
  version: 1,
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true },
    { id: 'stay', type: 'date-range', label: 'Stay' },
  ],
};

const REQUIRED = 'This field is required';

describe('a pointer press on Submit with the Base UI adapter', () => {
  it('holds the blur error until the click, then shows it, and submits on one click', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <LoomFormsProvider components={baseUiComponents}>
        <Form definition={definition} registry={registries.baseui} onSubmit={onSubmit} />
      </LoomFormsProvider>,
    );
    const submit = screen.getByRole('button', { name: 'Submit' });
    await user.click(screen.getByLabelText(/Name/));

    await user.pointer({ keys: '[MouseLeft>]', target: submit });
    expect(screen.getByLabelText(/Name/)).not.toHaveFocus();
    expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();
    await user.pointer({ keys: '[/MouseLeft]' });
    expect(await screen.findByText(REQUIRED)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.pointer({ keys: '[MouseLeft>]', target: submit });
    await user.pointer({ keys: '[/MouseLeft]' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('still reports a date range only once focus has left the group', async () => {
    const user = userEvent.setup();
    render(
      <LoomFormsProvider components={baseUiComponents}>
        <Form definition={definition} registry={registries.baseui} />
      </LoomFormsProvider>,
    );
    await user.click(screen.getByLabelText('Start date'));
    await user.pointer({ keys: '[MouseLeft>]', target: screen.getByLabelText('End date') });
    await user.pointer({ keys: '[/MouseLeft]' });
    expect(screen.queryByText(/Enter both/)).not.toBeInTheDocument();
  });
});
