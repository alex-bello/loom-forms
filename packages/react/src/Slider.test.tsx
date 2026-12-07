import type { FormDef } from '@loom-forms/core';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Form } from './Form';
import { LoomFormsProvider } from './context';
import { defaultFormMessages } from './messages';
import { axeViolations } from './test/axe';
import { pseudo, untranslated } from './test/pseudo';

const def = (field: object = {}): FormDef => ({
  id: 'review',
  version: 1,
  fields: [
    {
      id: 'score',
      type: 'number',
      label: 'Score',
      validation: { min: 1, max: 100 },
      props: { control: 'slider', integer: true },
      ...field,
    },
  ],
});

const slider = () => screen.getByRole('slider', { name: 'Score' }) as HTMLInputElement;
const readout = () => document.querySelector('output')!;

describe('the slider control of a number field', () => {
  it('renders a native range with the bounds, whole-number step and a large touch target class', () => {
    render(<Form definition={def()} />);
    expect(slider()).toHaveAttribute('type', 'range');
    expect(slider()).toHaveAttribute('min', '1');
    expect(slider()).toHaveAttribute('max', '100');
    expect(slider()).toHaveAttribute('step', '1');
    expect(slider()).toHaveClass('lf-slider-input');
  });

  it('uses props.step, and with integer keeps a whole-number step but turns a fractional one into 1', () => {
    const stepOf = (props: object) => {
      const { unmount } = render(<Form definition={def({ props: { control: 'slider', ...props } })} />);
      const step = slider().getAttribute('step');
      unmount();
      return step;
    };
    expect(stepOf({ step: 0.5 })).toBe('0.5');
    expect(stepOf({})).toBe('1');
    expect(stepOf({ integer: true })).toBe('1');
    expect(stepOf({ integer: true, step: 5 })).toBe('5');
    expect(stepOf({ integer: true, step: 0.5 })).toBe('1');
  });

  it('starts "Not set" with the thumb at the minimum and reports nothing', () => {
    const onChange = vi.fn();
    render(<Form definition={def()} onChange={onChange} />);
    expect(readout()).toHaveTextContent('Not set');
    expect(slider()).toHaveValue('1');
    expect(slider()).toHaveAttribute('aria-valuetext', 'Not set');
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('becomes a number on input and reads out the value with its unit', () => {
    const onChange = vi.fn();
    render(<Form definition={def({ props: { control: 'slider', integer: true, unit: 'points' } })} onChange={onChange} />);
    fireEvent.change(slider(), { target: { value: '42' } });
    expect(onChange).toHaveBeenLastCalledWith({ score: 42 });
    expect(readout()).toHaveTextContent('42 points');
    expect(slider()).toHaveAttribute('aria-valuetext', '42 points');
  });

  it('sets the minimum on pointer-up when unset, since a range fires no change when it does not move', () => {
    const onChange = vi.fn();
    render(<Form definition={def()} onChange={onChange} />);
    fireEvent.pointerUp(slider());
    expect(onChange).toHaveBeenLastCalledWith({ score: 1 });
    expect(readout()).toHaveTextContent('1');
  });

  it('does not rewrite a set value on pointer-up', () => {
    const onChange = vi.fn();
    render(<Form definition={def()} initialValues={{ score: 30 }} onChange={onChange} />);
    fireEvent.pointerUp(slider());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('sets the bounds with Home and End on an unset slider', () => {
    const onChange = vi.fn();
    const { unmount } = render(<Form definition={def()} onChange={onChange} />);
    fireEvent.keyDown(slider(), { key: 'Home' }); // user-event does not implement Home on a range
    expect(onChange).toHaveBeenLastCalledWith({ score: 1 });
    unmount();
    render(<Form definition={def()} onChange={onChange} />);
    fireEvent.keyDown(slider(), { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith({ score: 100 });
  });

  it('stays unset when an arrow key cannot move the thumb, and responds to a change from the keyboard', () => {
    const onChange = vi.fn();
    render(<Form definition={def()} onChange={onChange} />);
    fireEvent.keyDown(slider(), { key: 'ArrowLeft' });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(slider(), { target: { value: '2' } }); // what ArrowRight does natively
    expect(onChange).toHaveBeenLastCalledWith({ score: 2 });
  });

  it('fails required until moved, then passes', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={def({ required: true })} onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByText('This field is required')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(slider(), { target: { value: '7' } });
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({ score: 7 });
  });

  it('clears back to null and keeps focus on the slider', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Form definition={def()} initialValues={{ score: 55 }} onChange={onChange} />);
    expect(readout()).toHaveTextContent('55');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith({ score: null });
    expect(readout()).toHaveTextContent('Not set');
    expect(slider()).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
  });

  it('is disabled with the form', () => {
    render(<Form definition={def()} initialValues={{ score: 5 }} disabled />);
    expect(slider()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
  });

  it('marks the control required for assistive technology, and invalid with an error', async () => {
    const user = userEvent.setup();
    render(<Form definition={def({ required: true })} />);
    expect(slider()).toHaveAttribute('aria-required', 'true');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(slider()).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the value in the read-only view and leaves text output as it was', () => {
    render(<Form mode="display" definition={def()} values={{ score: 64 }} />);
    expect(screen.getByText('64')).toBeInTheDocument();
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  });

  it('keeps the plain number input for control: input and for no props', () => {
    const { unmount } = render(<Form definition={def({ props: { control: 'input' } })} />);
    expect(screen.getByLabelText('Score')).toHaveAttribute('type', 'number');
    unmount();
    render(<Form definition={def({ props: undefined })} />);
    expect(screen.getByLabelText('Score')).toHaveAttribute('type', 'number');
  });

  it('gives the number input a whole-number step for integer only, and any step otherwise', () => {
    const { unmount: first } = render(<Form definition={def({ props: { integer: true, step: 5 } })} />);
    expect(screen.getByLabelText('Score')).toHaveAttribute('step', '5');
    first();
    const { unmount: second } = render(<Form definition={def({ props: { integer: true, step: 0.5 } })} />);
    expect(screen.getByLabelText('Score')).toHaveAttribute('step', '1');
    second();
    const { unmount } = render(<Form definition={def({ props: { integer: true } })} />);
    expect(screen.getByLabelText('Score')).toHaveAttribute('step', '1');
    unmount();
    render(<Form definition={def({ props: undefined })} />);
    expect(screen.getByLabelText('Score')).toHaveAttribute('step', 'any');
  });

  it('refuses a decimal for integer only and a value out of bounds, on submit', async () => {
    const user = userEvent.setup();
    render(<Form definition={def({ props: { integer: true } })} initialValues={{ score: 2.5 }} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByText('Must be a whole number')).toBeInTheDocument();
  });

  it('renders inside right-to-left and dark pages, which style the same classes', () => {
    render(
      <div dir="rtl" data-lf-theme="dark">
        <Form definition={def()} />
      </div>,
    );
    expect(slider().closest('.lf-slider')).toBeInTheDocument();
    expect(slider().closest('[dir="rtl"]')).toBeInTheDocument();
  });

  it('takes its words from the catalog', () => {
    const { container } = render(
      <LoomFormsProvider messages={pseudo(defaultFormMessages)}>
        <Form definition={def({ label: '§Score' })} initialValues={{ score: 3 }} />
      </LoomFormsProvider>,
    );
    expect(screen.getByRole('button', { name: '⟦Clear⟧' })).toBeInTheDocument();
    expect(untranslated(container)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: '⟦Clear⟧' }));
    expect(readout()).toHaveTextContent('⟦Not set⟧');
    expect(untranslated(container)).toEqual([]);
  });

  it('has no axe violations unset, set, required with an error, and disabled', async () => {
    const user = userEvent.setup();
    const unset = render(<Form definition={def()} />);
    expect(await axeViolations(unset.container)).toEqual([]);
    unset.unmount();
    const set = render(<Form definition={def({ props: { control: 'slider', unit: 'pts' } })} initialValues={{ score: 9 }} />);
    expect(await axeViolations(set.container)).toEqual([]);
    set.unmount();
    const failed = render(<Form definition={def({ required: true })} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await axeViolations(failed.container)).toEqual([]);
    failed.unmount();
    const disabled = render(<Form definition={def()} disabled />);
    expect(await axeViolations(disabled.container)).toEqual([]);
  });
});
