import { validateForm, type FormDef } from '@loom-forms/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { defaultRegistry } from './fields/builtins';
import { Form } from './Form';
import { axeViolations } from './test/axe';

const reason = 'Pass needs a score of at least 70';

const review: FormDef = {
  id: 'review',
  version: 1,
  settings: { passThreshold: 70 },
  fields: [
    { id: 'score', type: 'number', label: 'Score' },
    {
      id: 'outcome',
      type: 'select',
      label: 'Outcome',
      props: {
        options: [
          { value: 'pass', label: 'Pass', enabledIf: { field: 'score', gte: { setting: 'passThreshold' } }, disabledMessage: reason },
          { value: 'fail', label: 'Fail' },
        ],
      },
    },
  ],
};

const score = (value: string) => fireEvent.change(screen.getByLabelText('Score'), { target: { value } });
const pass = () => within(screen.getByLabelText('Outcome')).getByRole('option', { name: /^Pass/ }) as HTMLOptionElement;

describe('gated select options', () => {
  it('shows a disabled option with its reason in the text, and enables it at the threshold', () => {
    render(<Form definition={review} />);
    expect(pass().disabled).toBe(true); // no score yet: fails closed
    score('69');
    expect(pass().disabled).toBe(true);
    expect(pass()).toHaveTextContent(`Pass (${reason})`);
    expect(within(screen.getByLabelText('Outcome')).getByRole('option', { name: 'Fail' })).toBeEnabled();
    score('70');
    expect(pass().disabled).toBe(false);
    expect(pass()).toHaveTextContent(/^Pass$/);
  });

  it('keeps the chosen value selected after the score drops, and reports the reason on submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={review} onSubmit={onSubmit} />);
    score('80');
    await user.selectOptions(screen.getByLabelText('Outcome'), 'pass');
    score('69');
    expect(screen.getByLabelText('Outcome')).toHaveValue('pass');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(await screen.findAllByText(reason)).not.toHaveLength(0);
    expect(screen.getByLabelText('Outcome')).toBeInvalid();
    expect(validateForm(review, { score: 69, outcome: 'pass' }, defaultRegistry).outcome).toBe(reason);
  });

  it('submits once the score allows the option', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={review} onSubmit={onSubmit} />);
    score('70');
    await user.selectOptions(screen.getByLabelText('Outcome'), 'pass');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('reads the item’s own score inside a repeating group', () => {
    const grouped: FormDef = {
      id: 'g',
      version: 1,
      settings: { passThreshold: 70 },
      fields: [{ kind: 'repeat', id: 'scans', minItems: 2, fields: review.fields as never }],
    };
    render(<Form definition={grouped} initialValues={{ scans: [{ score: 90 }, { score: 10 }] }} />);
    const outcomes = screen.getAllByLabelText('Outcome');
    expect(within(outcomes[0]!).getByRole('option', { name: /^Pass/ })).toBeEnabled();
    expect(within(outcomes[1]!).getByRole('option', { name: /^Pass/ })).toBeDisabled();
  });

  it('leaves a select without enabledIf unchanged', () => {
    const plain: FormDef = {
      id: 'p',
      version: 1,
      fields: [{ id: 'c', type: 'select', label: 'Colour', props: { options: [{ value: 'r', label: 'Red' }] } }],
    };
    render(<Form definition={plain} />);
    expect(screen.getByRole('option', { name: 'Red' })).toBeEnabled();
    expect(screen.getByRole('option', { name: 'Red' }).textContent).toBe('Red');
  });
});

describe('accessibility of gated options (axe)', () => {
  it('has no violations with a disabled option, and with its error showing', async () => {
    const user = userEvent.setup();
    const { container } = render(<Form definition={review} initialValues={{ score: 69, outcome: 'pass' }} />);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect((await screen.findAllByText(reason)).length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);
  });
});
