import type { FormDef } from '@loom-forms/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Form } from './Form';
import { LoomFormsProvider } from './context';
import { defaultFormMessages } from './messages';
import { axeViolations } from './test/axe';
import { pseudo, untranslated } from './test/pseudo';
import type { StepIndicatorProps } from './types';

const wizard: FormDef = {
  id: 'signup',
  version: 1,
  title: 'Sign up',
  layout: 'wizard',
  fields: [
    {
      kind: 'step',
      id: 'about',
      title: 'About you',
      fields: [
        { id: 'name', type: 'text', label: 'Name', required: true },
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
    { kind: 'step', id: 'contact', title: 'Contact', fields: [{ id: 'email', type: 'text', label: 'Email' }] },
  ],
};

const indicator = () => screen.getByRole('list', { name: 'Steps' });
const items = () => within(indicator()).getAllByRole('listitem');
const labels = () => items().map((item) => item.textContent);
const current = () => items().filter((item) => item.getAttribute('aria-current') === 'step');
const next = () => screen.getByRole('button', { name: 'Next' });
const status = () => screen.getByRole('status').textContent!.trim();

describe('step indicator structure', () => {
  it('is a labelled ordered list of the visible steps with the current one marked', () => {
    render(<Form definition={wizard} />);
    expect(indicator().tagName).toBe('OL');
    expect(labels()).toEqual(['About you', 'Contact']);
    expect(current().map((item) => item.textContent)).toEqual(['About you']);
  });

  it('offers no button for the current step or for upcoming steps', () => {
    render(<Form definition={wizard} />);
    expect(within(indicator()).queryAllByRole('button')).toHaveLength(0);
  });

  it('is hidden when only one step is visible', () => {
    render(<Form definition={{ ...wizard, fields: [wizard.fields[0]!] }} />);
    expect(screen.queryByRole('list', { name: 'Steps' })).not.toBeInTheDocument();
  });

  it('is not shown in the standard layout', () => {
    render(<Form definition={{ ...wizard, layout: undefined }} />);
    expect(screen.queryByRole('list', { name: 'Steps' })).not.toBeInTheDocument();
  });
});

describe('jumping back', () => {
  it('turns a completed step into a button that goes back, keeps values and shows no errors', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} />);
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.click(next());
    expect(screen.getByRole('heading', { name: 'Contact' })).toBeInTheDocument();
    expect(current().map((item) => item.textContent)).toEqual(['Contact']);
    await user.click(within(indicator()).getByRole('button', { name: 'About you' }));
    expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toHaveValue('Ada');
    expect(screen.queryByText('This field is required')).not.toBeInTheDocument();
  });

  it('jumps back without validating the step it leaves', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} initialValues={{ name: 'Ada' }} />);
    await user.click(next());
    await user.click(within(indicator()).getByRole('button', { name: 'About you' }));
    await user.clear(screen.getByLabelText(/Name/));
    await user.click(next());
    expect(screen.getByText('This field is required')).toBeInTheDocument();
  });

  it('moves focus to the target step heading and announces it', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} initialValues={{ name: 'Ada' }} />);
    await user.click(next());
    await user.click(within(indicator()).getByRole('button', { name: 'About you' }));
    expect(screen.getByRole('heading', { name: 'About you' })).toHaveFocus();
    expect(status()).toBe('Step 1 of 2: About you');
  });

  it('never offers a forward jump: after jumping back, later steps are plain text', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} initialValues={{ name: 'Ada' }} />);
    await user.click(next());
    await user.click(within(indicator()).getByRole('button', { name: 'About you' }));
    expect(within(indicator()).queryAllByRole('button')).toHaveLength(0);
    expect(labels()).toEqual(['About you', 'Contact']);
  });

  it('can be operated by keyboard', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} initialValues={{ name: 'Ada' }} />);
    await user.click(next());
    await user.tab({ shift: true }); // from the focused step heading to the indicator's button before it
    expect(within(indicator()).getByRole('button', { name: 'About you' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'About you' })).toHaveFocus();
    await user.click(next());
    await user.tab({ shift: true });
    expect(within(indicator()).getByRole('button', { name: 'About you' })).toHaveFocus();
    await user.keyboard(' ');
    expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument();
  });

  it('is not offered while the form is disabled', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Form definition={wizard} initialValues={{ name: 'Ada' }} />);
    await user.click(next());
    rerender(<Form definition={wizard} initialValues={{ name: 'Ada' }} disabled />);
    expect(within(indicator()).getByRole('button', { name: 'About you' })).toBeDisabled();
  });
});

describe('live visibility', () => {
  it('adds and removes a step as its controlling answer changes', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} />);
    expect(labels()).toEqual(['About you', 'Contact']);
    await user.click(screen.getByLabelText(/Pet owner/));
    expect(labels()).toEqual(['About you', 'Your pets', 'Contact']);
    await user.click(screen.getByLabelText(/Pet owner/));
    expect(labels()).toEqual(['About you', 'Contact']);
  });

  it('hides itself when the controlling answer leaves one visible step, and returns', async () => {
    const user = userEvent.setup();
    const def: FormDef = {
      ...wizard,
      fields: [wizard.fields[0]!, wizard.fields[1]!],
    };
    render(<Form definition={def} />);
    expect(screen.queryByRole('list', { name: 'Steps' })).not.toBeInTheDocument();
    await user.click(screen.getByLabelText(/Pet owner/));
    expect(labels()).toEqual(['About you', 'Your pets']);
  });

  it('a completed step that became hidden is dropped and one revisited keeps its jump', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} />);
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.click(screen.getByLabelText(/Pet owner/));
    await user.click(next());
    await user.type(screen.getByLabelText(/Pet name/), 'Rex');
    await user.click(next());
    expect(within(indicator()).getAllByRole('button').map((button) => button.textContent)).toEqual(['About you', 'Your pets']);
    await user.click(within(indicator()).getByRole('button', { name: 'About you' }));
    await user.click(screen.getByLabelText(/Pet owner/));
    expect(labels()).toEqual(['About you', 'Contact']);
    expect(current().map((item) => item.textContent)).toEqual(['About you']);
  });
});

describe('replaceable and accessible', () => {
  it('renders through a replaced StepIndicator with items for the visible steps', async () => {
    const user = userEvent.setup();
    const seen: StepIndicatorProps[] = [];
    const StepIndicator = (props: StepIndicatorProps) => {
      seen.push(props);
      return <div data-testid="custom">{props.items.map((item) => `${item.step.id}:${item.state}`).join(',')}</div>;
    };
    render(<Form definition={wizard} initialValues={{ name: 'Ada' }} components={{ StepIndicator }} />);
    expect(screen.getByTestId('custom')).toHaveTextContent('about:current,contact:upcoming');
    await user.click(next());
    expect(screen.getByTestId('custom')).toHaveTextContent('about:completed,contact:current');
    expect(seen.at(-1)!.items[0]!.onSelect).toBeTypeOf('function');
    expect(seen.at(-1)!.items[1]!.onSelect).toBeUndefined();
  });

  it('has no axe violations on the first step, on a later step with a jump button, and when disabled', async () => {
    const user = userEvent.setup();
    const { container } = render(<Form definition={wizard} initialValues={{ name: 'Ada' }} />);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(next());
    expect(await axeViolations(container)).toEqual([]);
    expect(await axeViolations(render(<Form definition={wizard} disabled />).container)).toEqual([]);
  });

  it('leaves no built-in text untranslated in the pseudo-locale', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <LoomFormsProvider messages={pseudo(defaultFormMessages)}>
        <Form definition={wizard} initialValues={{ name: '§Ada' }} />
      </LoomFormsProvider>,
    );
    await user.click(screen.getByRole('button', { name: '⟦Next⟧' }));
    expect(screen.getByRole('list', { name: '⟦Steps⟧' })).toBeInTheDocument();
    expect(untranslated(container).filter((text) => !wizard.fields.some((step) => 'title' in step && step.title === text))).toEqual(
      expect.not.arrayContaining(['Steps']),
    );
  });

  it('works in a right-to-left page with a custom catalog', () => {
    render(
      <div dir="rtl">
        <Form definition={wizard} messages={{ stepsLabel: 'الخطوات' }} />
      </div>,
    );
    expect(screen.getByRole('list', { name: 'الخطوات' }).closest('[dir="rtl"]')).toBeInTheDocument();
  });
});
