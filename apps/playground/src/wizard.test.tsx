import { Form, LoomFormsProvider, parseFormDef, type FormDef } from '@loom-forms/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { baseUiComponents } from './adapters/baseui';
import { registries } from './registries';
import { axeViolations } from './test/axe';
import wizard from './wizard-form.json';

const parsed = parseFormDef(wizard);
if (!parsed.success) throw new Error('The wizard sample is invalid');
const definition: FormDef = parsed.data;

const renderers: Array<[string, keyof typeof registries, (children: ReactNode) => ReactNode]> = [
  ['the unstyled defaults', 'default', (children) => children],
  ['the Base UI adapter', 'baseui', (children) => <LoomFormsProvider components={baseUiComponents}>{children}</LoomFormsProvider>],
];

const next = () => screen.getByRole('button', { name: 'Next' });

describe.each(renderers)('the conditional wizard sample with %s', (_name, renderer, wrap) => {
  const registry = registries[renderer];
  const show = (props: Partial<Parameters<typeof Form>[0]> = {}) =>
    render(wrap(<Form definition={definition} registry={registry} {...(props as object)} />));

  it('skips the guest step when no guest is coming, and submits one result', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onStepComplete = vi.fn();
    show({ onSubmit, onStepComplete });
    expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Full name/), 'Ada');
    await user.click(next());
    expect(await screen.findByRole('heading', { name: 'Contact' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your guest' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Email/), 'ada@example.com');
    // The sample has `review: true`: the last step shows Next, then the built-in review.
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument();
    await user.click(next());
    expect(await screen.findByRole('heading', { name: 'Review your answers' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toEqual({ name: 'Ada', bringingGuest: false, email: 'ada@example.com' });
    expect(onStepComplete.mock.calls.map((call) => call[0])).toEqual(['about', 'contact']);
  });

  it('visits the guest step when a guest is coming, and reports every step it completes', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onStepComplete = vi.fn();
    show({ onSubmit, onStepComplete });
    await user.type(screen.getByLabelText(/Full name/), 'Ada');
    await user.click(screen.getByRole('checkbox', { name: 'I am bringing a guest' }));
    await user.click(next());
    expect(await screen.findByRole('heading', { name: 'Your guest' })).toBeInTheDocument();
    await user.click(next());
    expect(screen.getByRole('heading', { name: 'Your guest' })).toBeInTheDocument(); // Guest name is required.
    await user.type(screen.getByLabelText(/Guest name/), 'Grace');
    await user.click(next());
    await user.type(await screen.findByLabelText(/Email/), 'ada@example.com');
    await user.click(next());
    await screen.findByRole('heading', { name: 'Review your answers' });
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ guestName: 'Grace' });
    expect(onStepComplete.mock.calls.map((call) => call[0])).toEqual(['about', 'guest', 'contact']);
  });

  it('shows the built-in review of every visible step, and Edit returns to its button', async () => {
    const user = userEvent.setup();
    show();
    await user.type(screen.getByLabelText(/Full name/), 'Ada');
    await user.click(screen.getByRole('checkbox', { name: 'I am bringing a guest' }));
    await user.click(next());
    await user.type(await screen.findByLabelText(/Guest name/), 'Grace');
    await user.click(next());
    await user.type(await screen.findByLabelText(/Email/), 'ada@example.com');
    await user.click(next());
    expect(await screen.findByRole('heading', { name: 'Review your answers' })).toHaveFocus();
    const groups = ['About you', 'Your guest', 'Contact'].map((name) => screen.getByRole('group', { name }));
    for (const group of groups) expect(within(group).getByRole('heading', { level: 4 })).toBeInTheDocument();
    expect(within(groups[1]!).getByText('Grace')).toBeInTheDocument();
    expect(within(groups[2]!).getByText('ada@example.com')).toBeInTheDocument();
    // The form's title is not repeated in the review.
    expect(screen.getAllByRole('heading', { name: 'Workshop sign-up' })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Edit Contact' }));
    expect(await screen.findByRole('heading', { name: 'Contact' })).toHaveFocus();
    await user.click(next());
    expect(await screen.findByRole('button', { name: 'Edit Contact' })).toHaveFocus();
  });

  it('has no axe violations on the first step or after moving on', async () => {
    const user = userEvent.setup();
    const { container } = show();
    expect(await axeViolations(container)).toEqual([]);
    await user.type(screen.getByLabelText(/Full name/), 'Ada');
    await user.click(next());
    await screen.findByRole('heading', { name: 'Contact' });
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has no axe violations on the built-in review', async () => {
    const user = userEvent.setup();
    const { container } = show();
    await user.type(screen.getByLabelText(/Full name/), 'Ada');
    await user.click(screen.getByRole('checkbox', { name: 'I am bringing a guest' }));
    await user.click(next());
    await user.type(await screen.findByLabelText(/Guest name/), 'Grace');
    await user.click(next());
    await user.type(await screen.findByLabelText(/Email/), 'ada@example.com');
    await user.click(next());
    await screen.findByRole('heading', { name: 'Review your answers' });
    expect(screen.getAllByRole('status')).toHaveLength(1);
    const ids = [...container.querySelectorAll('[id]')].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(await axeViolations(container)).toEqual([]);
  });
});
