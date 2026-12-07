import { validateForm, type FormDef } from '@loom-forms/core';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { defaultRegistry } from './fields/builtins';
import { Form } from './Form';

const message = 'The scan cannot end before it started';

const scan: FormDef = {
  id: 'scan',
  version: 1,
  fields: [
    { id: 'started', type: 'date', label: 'Started' },
    {
      id: 'ended',
      type: 'date',
      label: 'Ended',
      validation: {
        rules: [
          {
            if: { field: 'started', isNotEmpty: true },
            require: { field: 'ended', gte: { field: 'started' } },
            message,
          },
        ],
      },
    },
  ],
};

const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('cross-field rules in the form', () => {
  it('shows the rule message on the field and blocks submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={scan} onSubmit={onSubmit} />);
    change('Started', '2026-12-02');
    change('Ended', '2026-12-01');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(await screen.findAllByText(message)).not.toHaveLength(0);
    expect(screen.getByLabelText('Ended')).toBeInvalid();
  });

  it('submits once the rule holds, and the server-style check gives the same message', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={scan} onSubmit={onSubmit} />);
    change('Started', '2026-12-02');
    change('Ended', '2026-12-01');
    expect(validateForm(scan, { started: '2026-12-02', ended: '2026-12-01' }, defaultRegistry)).toEqual({ ended: message });
    change('Ended', '2026-12-05');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toEqual({ started: '2026-12-02', ended: '2026-12-05' });
  });

  it('compares with a form setting', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const def: FormDef = {
      id: 'review',
      version: 1,
      settings: { passThreshold: 70 },
      fields: [
        { id: 'score', type: 'number', label: 'Score' },
        {
          id: 'result',
          type: 'text',
          label: 'Result',
          validation: { rules: [{ if: { field: 'result', equals: 'pass' }, require: { field: 'score', gte: { setting: 'passThreshold' } }, message: 'Score too low to pass' }] },
        },
      ],
    };
    render(<Form definition={def} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText('Score'), '69');
    await user.type(screen.getByLabelText('Result'), 'pass');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect((await screen.findAllByText('Score too low to pass')).length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText('Score'), '{Backspace}{Backspace}70');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
