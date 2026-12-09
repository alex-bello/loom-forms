import { Form, LoomFormsProvider, parseFormDef, type FormDef } from '@loom-forms/react';
import { render, screen } from '@testing-library/react';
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
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toEqual({ name: 'Ada', bringingGuest: false, email: 'ada@example.com' });
    expect(onStepComplete.mock.calls.map((call) => call[0])).toEqual(['about']);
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
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ guestName: 'Grace' });
    expect(onStepComplete.mock.calls.map((call) => call[0])).toEqual(['about', 'guest']);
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
});
