import type { FormDef } from '@loom-forms/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LoomFormsProvider } from './context';
import { defaultRegistry, textField } from './fields/builtins';
import { Form } from './Form';
import { defineFieldType, type FieldWrapperProps } from './types';

const definition: FormDef = {
  id: 'signup',
  version: 1,
  title: 'Sign up',
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true, description: 'Your full name' },
    { id: 'contact.email', type: 'text', label: 'Email', props: { inputType: 'email' } },
    { id: 'age', type: 'number', label: 'Age', validation: { min: 18 } },
    {
      id: 'plan',
      type: 'select',
      label: 'Plan',
      defaultValue: 'free',
      props: {
        options: [
          { value: 'free', label: 'Free' },
          { value: 'pro', label: 'Pro' },
        ],
      },
    },
    { id: 'bio', type: 'textarea', label: 'Bio' },
    { id: 'terms', type: 'checkbox', label: 'Accept terms', required: true },
  ],
};

describe('<Form>', () => {
  it('renders a labelled control for each field', () => {
    render(<Form definition={definition} />);
    expect(screen.getByRole('heading', { name: 'Sign up' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
    expect(screen.getByLabelText('Age')).toHaveAttribute('type', 'number');
    expect(screen.getByLabelText('Plan')).toHaveValue('free');
    expect(screen.getByLabelText('Bio').tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText(/Accept terms/)).not.toBeChecked();
    expect(screen.getByLabelText(/Name/)).toHaveAccessibleDescription('Your full name');
  });

  it('applies initialValues over defaultValue', () => {
    render(<Form definition={definition} initialValues={{ plan: 'pro', contact: { email: 'a@b.co' } }} />);
    expect(screen.getByLabelText('Plan')).toHaveValue('pro');
    expect(screen.getByLabelText('Email')).toHaveValue('a@b.co');
  });

  it('reports nested values through onChange and submits them', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    render(<Form definition={definition} onChange={onChange} onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Age'), '36.5');
    await user.selectOptions(screen.getByLabelText('Plan'), 'pro');
    await user.click(screen.getByLabelText(/Accept terms/));

    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ contact: { email: 'ada@example.com' } }));

    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Ada',
      contact: { email: 'ada@example.com' },
      age: 36.5,
      plan: 'pro',
      bio: '',
      terms: true,
    });
  });

  it('blocks submit, shows errors and focuses the first invalid field', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={definition} onSubmit={onSubmit} />);

    // Errors stay hidden until a field is touched or submit is attempted.
    expect(screen.queryByText('This field is required')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    const name = screen.getByLabelText(/Name/);
    expect(name).toHaveFocus();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription('Your full name This field is required');
    expect(screen.getAllByText('This field is required')).toHaveLength(2);
  });

  it('shows a field’s error after it is blurred', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} />);
    await user.type(screen.getByLabelText('Age'), '12');
    await user.tab();
    expect(screen.getByText('Must be at least 18')).toBeInTheDocument();
  });

  it('keeps partial number input and reports null when cleared', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Form definition={definition} onChange={onChange} />);
    const age = screen.getByLabelText('Age');
    await user.type(age, '4');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ age: 4 }));
    await user.clear(age);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ age: null }));
  });

  it('renders a placeholder for unknown field types without blocking submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const def: FormDef = { id: 'f', version: 1, fields: [{ id: 'sig', type: 'signature', required: true }] };
    render(<Form definition={def} onSubmit={onSubmit} />);
    expect(screen.getByText(/Unknown field type “signature”/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({});
  });

  it('disables the submit button while an async onSubmit runs', async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    const onSubmit = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const def: FormDef = { id: 'f', version: 1, fields: [{ id: 'a', type: 'text', label: 'A' }] };
    render(<Form definition={def} onSubmit={onSubmit} />);
    const button = screen.getByRole('button', { name: 'Submit' });
    await user.click(button);
    expect(button).toBeDisabled();
    finish();
    await vi.waitFor(() => expect(button).toBeEnabled());
  });
});

describe('customisation', () => {
  it('uses custom field types and layout components from a provider', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const stars = defineFieldType<number | null>({
      type: 'stars',
      label: 'Stars',
      emptyValue: null,
      toText: (value) => String(value ?? ''),
      Edit: ({ id, value, onChange }) => (
        <button id={id} type="button" onClick={() => onChange((value ?? 0) + 1)}>
          {value ?? 0} stars
        </button>
      ),
    });
    const shoutingText = defineFieldType({
      ...textField,
      Edit: ({ id, value, onChange }) => (
        <input id={id} data-testid="custom-text" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      ),
    });
    function Wrapper({ label, children, error }: FieldWrapperProps) {
      return (
        <div data-testid="custom-wrapper">
          <span>{label}</span>
          {children}
          {error && <em>{error}</em>}
        </div>
      );
    }
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'rating', type: 'stars', label: 'Rating' },
        { id: 'name', type: 'text', label: 'Name' },
      ],
    };

    render(
      <LoomFormsProvider registry={defaultRegistry.with(stars, shoutingText)} components={{ FieldWrapper: Wrapper }}>
        <Form definition={def} onSubmit={onSubmit} />
      </LoomFormsProvider>,
    );

    expect(screen.getAllByTestId('custom-wrapper')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: '0 stars' }));
    await user.click(screen.getByRole('button', { name: '1 stars' }));
    await user.type(screen.getByTestId('custom-text'), 'ada');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({ rating: 2, name: 'ADA' });
  });

  it('lets <Form components> override the provider', () => {
    const def: FormDef = { id: 'f', version: 1, fields: [] };
    render(
      <LoomFormsProvider components={{ SubmitButton: () => <button type="submit">From provider</button> }}>
        <Form definition={def} components={{ SubmitButton: () => <button type="submit">From prop</button> }} />
      </LoomFormsProvider>,
    );
    expect(screen.getByRole('button', { name: 'From prop' })).toBeInTheDocument();
  });
});

describe('a "" default on a field whose empty value is not ""', () => {
  const options = [{ value: 'a', label: 'A' }];
  const withDefaults = (required: boolean): FormDef => ({
    id: 'empty-defaults',
    version: 1,
    fields: [
      { id: 'pick', type: 'select', label: 'Pick', required, defaultValue: '', props: { options } },
      { id: 'day', type: 'date', label: 'Day', required, defaultValue: '' },
      { id: 'note', type: 'text', label: 'Note', defaultValue: '' },
    ],
  });

  it('submits null for an optional select and date left alone, and keeps "" for text', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={withDefaults(false)} onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({ pick: null, day: null, note: '' });
  });

  it('reports a required one as required and submits nothing', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={withDefaults(true)} onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getAllByText('This field is required')).toHaveLength(2);
  });
});
