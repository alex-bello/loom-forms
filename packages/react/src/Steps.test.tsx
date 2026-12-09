import type { FormDef } from '@loom-forms/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Form } from './Form';
import { LoomFormsProvider } from './context';
import type { DisplaySectionProps, SectionProps } from './types';

const definition: FormDef = {
  id: 'signup',
  version: 1,
  title: 'Sign up',
  fields: [
    {
      kind: 'step',
      id: 'about',
      title: 'About you',
      description: 'Who you are',
      fields: [
        { id: 'name', type: 'text', label: 'Name' },
        { id: 'hasPet', type: 'checkbox', label: 'Pet owner' },
      ],
    },
    {
      kind: 'step',
      id: 'pets',
      title: 'Your pets',
      showIf: { field: 'hasPet', equals: true },
      fields: [{ id: 'petName', type: 'text', label: 'Pet name', required: true }],
    },
  ],
};

describe('steps in edit mode', () => {
  it('renders each visible step as a titled fieldset', () => {
    render(<Form definition={definition} initialValues={{ hasPet: true }} />);
    const about = screen.getByRole('group', { name: 'About you' });
    expect(about.tagName).toBe('FIELDSET');
    expect(within(about).getByText('Who you are')).toBeInTheDocument();
    expect(within(about).getByLabelText('Name')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Your pets' })).getByLabelText(/Pet name/)).toBeInTheDocument();
  });

  it('does not render a step whose showIf is false', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} />);
    expect(screen.queryByRole('group', { name: 'Your pets' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Pet name/)).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Pet owner'));
    expect(screen.getByRole('group', { name: 'Your pets' })).toBeInTheDocument();
    await user.click(screen.getByLabelText('Pet owner'));
    expect(screen.queryByRole('group', { name: 'Your pets' })).not.toBeInTheDocument();
  });

  it('leaves a hidden step out of validation and the submitted values', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={definition} initialValues={{ petName: 'Rex' }} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toEqual({ name: 'Ada', hasPet: false });
  });

  it('submits a visible step\'s values and blocks on its required field', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={definition} initialValues={{ hasPet: true }} onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/Pet name/), 'Rex');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit.mock.calls[0]![0]).toEqual({ name: '', hasPet: true, petName: 'Rex' });
  });

  it('renders a step through the replaceable Section component', () => {
    const seen: Array<[string, string, string | undefined]> = [];
    const Section = ({ section, title, children }: SectionProps) => {
      seen.push([section.kind, section.id, title]);
      return <div data-testid={`custom-${section.id}`}>{children}</div>;
    };
    render(
      <LoomFormsProvider components={{ Section }}>
        <Form definition={definition} />
      </LoomFormsProvider>,
    );
    expect(seen).toEqual([['step', 'about', 'About you']]);
    expect(within(screen.getByTestId('custom-about')).getByLabelText('Name')).toBeInTheDocument();
  });
});

describe('steps in display mode', () => {
  it('renders each visible step as a titled group with a heading', () => {
    render(<Form mode="display" definition={definition} values={{ name: 'Ada', hasPet: true, petName: 'Rex' }} />);
    const about = screen.getByRole('group', { name: 'About you' });
    expect(within(about).getByRole('heading', { name: 'About you', level: 3 })).toBeInTheDocument();
    expect(within(about).getByText('Ada')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Your pets' })).getByText('Rex')).toBeInTheDocument();
  });

  it('omits a hidden step and its values', () => {
    render(<Form mode="display" definition={definition} values={{ name: 'Ada', hasPet: false, petName: 'Rex' }} />);
    expect(screen.queryByRole('group', { name: 'Your pets' })).not.toBeInTheDocument();
    expect(screen.queryByText('Rex')).not.toBeInTheDocument();
  });

  it('renders a step through the replaceable DisplaySection component', () => {
    const seen: string[] = [];
    const DisplaySection = ({ section, children }: DisplaySectionProps) => {
      seen.push(`${section.kind}:${section.id}`);
      return <div>{children}</div>;
    };
    render(
      <LoomFormsProvider components={{ DisplaySection }}>
        <Form mode="display" definition={definition} values={{ name: 'Ada' }} />
      </LoomFormsProvider>,
    );
    expect(seen).toEqual(['step:about']);
  });
});
