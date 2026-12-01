import type { FormDef, FormValues } from '@loom-forms/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Form } from './Form';

const definition: FormDef = {
  id: 'event',
  version: 1,
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true },
    { id: 'byPhone', type: 'checkbox', label: 'Call me' },
    {
      id: 'contact.phone',
      type: 'text',
      label: 'Phone',
      required: true,
      showIf: { field: 'byPhone', equals: true },
    },
    { id: 'guests', type: 'number', label: 'Guests', defaultValue: 0 },
    { id: 'guestNames', type: 'textarea', label: 'Guest names', required: true, showIf: { field: 'guests', gt: 0 } },
  ],
};

describe('showIf in edit mode', () => {
  it('shows and hides a dependent control as the controlling field changes', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} />);
    expect(screen.queryByLabelText(/Phone/)).toBeNull();
    await user.click(screen.getByLabelText('Call me'));
    expect(screen.getByLabelText(/Phone/)).toBeInTheDocument();
    await user.click(screen.getByLabelText('Call me'));
    expect(screen.queryByLabelText(/Phone/)).toBeNull();
  });

  it('does not block submit on a hidden required field, and leaves it out of onSubmit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={definition} initialValues={{ contact: { phone: '555' } }} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toEqual({ name: 'Ada', byPhone: false, contact: {}, guests: 0 });
  });

  it('reports hidden values through onChange, and restores them when shown again', async () => {
    const user = userEvent.setup();
    const changes: FormValues[] = [];
    render(<Form definition={definition} onChange={(values) => changes.push(values)} />);
    await user.click(screen.getByLabelText('Call me'));
    await user.type(screen.getByLabelText(/Phone/), '555');
    await user.click(screen.getByLabelText('Call me'));
    expect(changes.at(-1)).toMatchObject({ byPhone: false, contact: { phone: '555' } });
    await user.click(screen.getByLabelText('Call me'));
    expect(screen.getByLabelText(/Phone/)).toHaveValue('555');
  });

  it('validates a re-shown field again, and focuses it when it is the first invalid one', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={definition} initialValues={{ name: 'Ada' }} onSubmit={onSubmit} />);
    await user.clear(screen.getByLabelText('Guests'));
    await user.type(screen.getByLabelText('Guests'), '2');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Guest names/)).toHaveFocus();
    expect(screen.getByLabelText(/Guest names/)).toHaveAttribute('aria-invalid', 'true');

    // Hiding it lets the form submit; showing it again brings the error back.
    await user.clear(screen.getByLabelText('Guests'));
    await user.type(screen.getByLabelText('Guests'), '0');
    expect(screen.queryByLabelText(/Guest names/)).toBeNull();
    await user.clear(screen.getByLabelText('Guests'));
    await user.type(screen.getByLabelText('Guests'), '1');
    expect(screen.getByText('This field is required')).toBeInTheDocument();
  });
});

describe('showIf in display mode', () => {
  it('leaves hidden fields out instead of showing them as empty', () => {
    render(
      <Form
        mode="display"
        definition={definition}
        values={{ name: 'Ada', byPhone: false, contact: { phone: '555' }, guests: 2, guestNames: 'Grace' }}
      />,
    );
    const labels = screen.getAllByRole('term').map((term) => term.textContent);
    expect(labels).toEqual(['Name', 'Call me', 'Guests', 'Guest names']);
    expect(screen.queryByText('555')).toBeNull();
  });
});
