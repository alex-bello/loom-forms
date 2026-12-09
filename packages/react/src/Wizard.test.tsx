import type { FormDef, StepDef } from '@loom-forms/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Form } from './Form';
import { LoomFormsProvider } from './context';
import { defaultFormMessages } from './messages';
import { axeViolations } from './test/axe';
import { pseudo, untranslated } from './test/pseudo';
import type { StepNavProps, StepsProps } from './types';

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
      description: 'Who you are',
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
    {
      kind: 'step',
      id: 'contact',
      title: 'Contact',
      fields: [{ id: 'email', type: 'text', label: 'Email', required: true }],
    },
  ],
};

const status = () => screen.getByRole('status').textContent!.trim();
const heading = (name: string) => screen.getByRole('heading', { name });
const next = () => screen.getByRole('button', { name: 'Next' });
const back = () => screen.getByRole('button', { name: 'Back' });
const submit = () => screen.getByRole('button', { name: 'Submit' });

describe('wizard navigation', () => {
  it('shows only the first step, with title, description and a Next button but no Back or Submit', () => {
    render(<Form definition={wizard} />);
    expect(heading('About you')).toBeInTheDocument();
    expect(screen.getByText('Who you are')).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Email/)).not.toBeInTheDocument();
    expect(next()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument();
  });

  it('blocks Next on an error, stays and focuses the first error, then advances once valid', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} />);
    await user.click(next());
    expect(screen.getByText('This field is required')).toBeInTheDocument();
    expect(heading('About you')).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toHaveFocus();
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.click(next());
    expect(heading('Contact')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Name/)).not.toBeInTheDocument();
  });

  it('Back keeps values, runs no validation and shows no errors', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} />);
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.click(next());
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    await user.click(back());
    expect(screen.getByLabelText(/Name/)).toHaveValue('Ada');
    // Going back from a step with an empty required field does not validate it.
    await user.click(next());
    await user.click(back());
    expect(screen.queryByText('This field is required')).not.toBeInTheDocument();
  });

  it('shows Submit only on the last visible step, and submits the values', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={wizard} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.click(next());
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Email/), 'ada@example.com');
    await user.click(submit());
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toEqual({ name: 'Ada', hasPet: false, email: 'ada@example.com' });
  });

  it('acts as Next when Enter is pressed in a field on a non-last step, and does not submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={wizard} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText(/Name/), 'Ada{Enter}');
    expect(heading('Contact')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps Enter on a non-last step validating like Next', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} />);
    await user.type(screen.getByLabelText(/Name/), '{Enter}');
    expect(screen.getByText('This field is required')).toBeInTheDocument();
    expect(heading('About you')).toBeInTheDocument();
  });
});

describe('hidden steps in a wizard', () => {
  it('skips a step whose showIf is false', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} />);
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.click(next());
    expect(heading('Contact')).toBeInTheDocument();
    await user.click(back());
    expect(heading('About you')).toBeInTheDocument();
  });

  it('visits a step once its showIf turns true, and announces N of M with the new count', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} />);
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.click(screen.getByLabelText('Pet owner'));
    await user.click(next());
    expect(heading('Your pets')).toBeInTheDocument();
    expect(status()).toBe('Step 2 of 3: Your pets');
    await user.type(screen.getByLabelText(/Pet name/), 'Rex');
    await user.click(next());
    expect(status()).toBe('Step 3 of 3: Contact');
  });

  it('updates "N of M" and which step is last immediately when the controlling answer changes', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} initialValues={{ name: 'Ada' }} />);
    await user.click(next());
    expect(status()).toBe('Step 2 of 2: Contact');
    await user.click(back());
    await user.click(screen.getByLabelText('Pet owner'));
    // Three steps are visible now, so the first step still has Next and the announcement counts three.
    await user.click(next());
    expect(status()).toBe('Step 2 of 3: Your pets');
    await user.click(back());
    await user.click(screen.getByLabelText('Pet owner'));
    await user.click(next());
    expect(status()).toBe('Step 2 of 2: Contact');
    expect(submit()).toBeInTheDocument();
  });

  it('makes the current step the last one live when a later step is hidden by an answer', async () => {
    const user = userEvent.setup();
    const def: FormDef = {
      ...wizard,
      fields: [
        { kind: 'step', id: 'a', title: 'A', fields: [{ id: 'skip', type: 'checkbox', label: 'Skip the rest' }] },
        { kind: 'step', id: 'b', title: 'B', showIf: { field: 'skip', equals: false }, fields: [{ id: 'b1', type: 'text', label: 'B1' }] },
      ],
    };
    render(<Form definition={def} />);
    expect(next()).toBeInTheDocument();
    await user.click(screen.getByLabelText('Skip the rest'));
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(submit()).toBeInTheDocument();
    await user.click(screen.getByLabelText('Skip the rest'));
    expect(next()).toBeInTheDocument();
  });

  it('moves a current step that becomes hidden to the next visible step, else the previous one', async () => {
    const user = userEvent.setup();
    const def: FormDef = {
      ...wizard,
      fields: [
        { kind: 'step', id: 'a', title: 'A', fields: [{ id: 'gate', type: 'checkbox', label: 'Gate' }] },
        {
          kind: 'step',
          id: 'b',
          title: 'B',
          showIf: { field: 'gate', equals: true },
          fields: [{ id: 'b1', type: 'text', label: 'B1' }],
        },
        { kind: 'step', id: 'c', title: 'C', fields: [{ id: 'c1', type: 'text', label: 'C1' }] },
      ],
    };
    const { rerender } = render(<Form definition={def} initialValues={{ gate: true }} />);
    await user.click(next());
    expect(heading('B')).toBeInTheDocument();
    // Hidden step with a later visible one: the later one.
    const hiddenB = { ...(def.fields[1] as StepDef), showIf: { field: 'gate', equals: 'never' } } as const;
    const def2: FormDef = { ...def, fields: [def.fields[0]!, hiddenB, def.fields[2]!] };
    rerender(<Form definition={def2} initialValues={{ gate: true }} />);
    expect(heading('C')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'B' })).not.toBeInTheDocument();
  });

  it('falls back to the previous visible step when no later one is visible', async () => {
    const user = userEvent.setup();
    const def = (hideLast: boolean): FormDef => ({
      ...wizard,
      fields: [
        { kind: 'step', id: 'a', title: 'A', fields: [{ id: 'a1', type: 'text', label: 'A1' }] },
        { kind: 'step', id: 'b', title: 'B', showIf: hideLast ? { field: 'a1', equals: 'never' } : undefined, fields: [{ id: 'b1', type: 'text', label: 'B1' }] },
      ],
    });
    const { rerender } = render(<Form definition={def(false)} />);
    await user.click(next());
    expect(heading('B')).toBeInTheDocument();
    rerender(<Form definition={def(true)} />);
    expect(heading('A')).toBeInTheDocument();
  });

  it('shows only Submit when no step is visible, and submits', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const def: FormDef = {
      ...wizard,
      fields: [{ kind: 'step', id: 'a', title: 'A', showIf: { field: 'x', equals: 'y' }, fields: [{ id: 'x', type: 'text', label: 'X' }] }],
    };
    render(<Form definition={def} onSubmit={onSubmit} />);
    expect(screen.queryByRole('heading', { name: 'A' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    await user.click(submit());
    expect(onSubmit).toHaveBeenCalledWith({});
  });

  it('leaves the values of a hidden step out of what is submitted, even when they were answered earlier', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={wizard} onSubmit={onSubmit} initialValues={{ name: 'Ada', petName: 'Rex', email: 'a@b.c' }} />);
    await user.click(next());
    await user.click(submit());
    expect(onSubmit.mock.calls[0]![0]).toEqual({ name: 'Ada', hasPet: false, email: 'a@b.c' });
  });
});

describe('wizard submit', () => {
  it('navigates back to an earlier step with an error when Submit is pressed', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const def: FormDef = {
      ...wizard,
      fields: [
        { kind: 'step', id: 'a', title: 'A', fields: [{ id: 'name', type: 'text', label: 'Name', validation: { minLength: 3 } }] },
        { kind: 'step', id: 'b', title: 'B', fields: [{ id: 'email', type: 'text', label: 'Email' }] },
      ],
    };
    const { rerender } = render(<Form definition={def} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.click(next());
    expect(heading('B')).toBeInTheDocument();
    // The rule changes while the user is on the last step, so step A now fails.
    const stricter: FormDef = {
      ...def,
      fields: [
        { kind: 'step', id: 'a', title: 'A', fields: [{ id: 'name', type: 'text', label: 'Name', validation: { minLength: 5 } }] },
        def.fields[1]!,
      ],
    };
    rerender(<Form definition={stricter} onSubmit={onSubmit} />);
    await user.click(submit());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(heading('A')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveFocus();
    expect(screen.getByText(/at least 5/i)).toBeInTheDocument();
    expect(status()).toBe('Step 1 of 2: A');
  });
});

describe('repeats inside a step', () => {
  const def: FormDef = {
    ...wizard,
    fields: [
      {
        kind: 'step',
        id: 'family',
        title: 'Family',
        fields: [{ kind: 'repeat', id: 'kids', title: 'Kids', minItems: 2, fields: [{ id: 'kidName', type: 'text', label: 'Kid name', required: true }] }],
      },
      { kind: 'step', id: 'end', title: 'End', fields: [{ id: 'note', type: 'text', label: 'Note' }] },
    ],
  };

  it("blocks Next on the group's own error and focuses its Add button", async () => {
    const user = userEvent.setup();
    render(<Form definition={def} initialValues={{ kids: [{ kidName: 'Bo' }] }} />);
    await user.click(next());
    expect(screen.getByText('Add at least 2 items')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add item' })).toHaveFocus();
    expect(heading('Family')).toBeInTheDocument();
  });

  it("blocks Next on an item's field error, and keeps the items when going back", async () => {
    const user = userEvent.setup();
    render(<Form definition={def} initialValues={{ kids: [{}, { kidName: 'Al' }] }} />);
    await user.click(next());
    expect(screen.getByText('This field is required')).toBeInTheDocument();
    expect(screen.getAllByLabelText(/Kid name/)[0]).toHaveFocus();
    await user.type(screen.getAllByLabelText(/Kid name/)[0]!, 'Bo');
    await user.click(next());
    expect(heading('End')).toBeInTheDocument();
    await user.click(back());
    expect(screen.getAllByLabelText(/Kid name/)[0]).toHaveValue('Bo');
  });
});

describe('focus and announcements', () => {
  it('focuses the new step heading and announces "Step N of M: Title" after Next and Back', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} initialValues={{ name: 'Ada' }} />);
    expect(status()).toBe('');
    await user.click(next());
    expect(heading('Contact')).toHaveFocus();
    expect(status()).toBe('Step 2 of 2: Contact');
    await user.click(back());
    expect(heading('About you')).toHaveFocus();
    expect(status()).toBe('Step 1 of 2: About you');
  });

  it('keeps the live region polite and mounted across steps', async () => {
    const user = userEvent.setup();
    render(<Form definition={wizard} initialValues={{ name: 'Ada' }} />);
    const region = screen.getByRole('status');
    await user.click(next());
    expect(screen.getByRole('status')).toBe(region);
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('names each step as a region by its heading', () => {
    render(<Form definition={wizard} />);
    expect(screen.getByRole('region', { name: 'About you' })).toBeInTheDocument();
  });
});

describe('replaceable components', () => {
  it('renders through Steps and StepNav when replaced', async () => {
    const user = userEvent.setup();
    const seen: StepsProps[] = [];
    const Steps = (props: StepsProps) => {
      seen.push(props);
      return <div data-testid="steps">{props.children}</div>;
    };
    const StepNav = ({ isLast, nextLabel, submit }: StepNavProps) => <div data-testid="nav">{isLast ? submit : <button type="submit">{nextLabel}!</button>}</div>;
    render(<Form definition={wizard} initialValues={{ name: 'Ada' }} components={{ Steps, StepNav }} />);
    expect(within(screen.getByTestId('steps')).getByLabelText(/Name/)).toBeInTheDocument();
    expect(seen.at(-1)).toMatchObject({ index: 1, count: 2, title: 'About you' });
    await user.click(screen.getByRole('button', { name: 'Next!' }));
    expect(within(screen.getByTestId('nav')).getByRole('button', { name: 'Submit' })).toBeInTheDocument();
  });
});

describe('standard layout is untouched', () => {
  it('renders a stepped form without layout as sections with a single Submit and no Next or Back', () => {
    render(<Form definition={{ ...wizard, layout: undefined }} initialValues={{ hasPet: true }} />);
    expect(screen.getAllByRole('group')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(submit()).toBeInTheDocument();
  });
});

describe('wizard accessibility and messages', () => {
  it('has no axe violations on the first step, with errors showing, on a later step, and when disabled', async () => {
    const user = userEvent.setup();
    const { container } = render(<Form definition={wizard} />);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(next());
    expect(await axeViolations(container)).toEqual([]);
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.click(next());
    expect(await axeViolations(container)).toEqual([]);
    await user.click(submit());
    expect(await axeViolations(container)).toEqual([]);
    expect(await axeViolations(render(<Form definition={wizard} disabled />).container)).toEqual([]);
  });

  it('has no axe violations on a step with a repeating group', async () => {
    const def: FormDef = {
      ...wizard,
      fields: [{ kind: 'step', id: 'f', title: 'Family', fields: [{ kind: 'repeat', id: 'kids', title: 'Kids', fields: [{ id: 'k', type: 'text', label: 'Kid' }] }] }],
    };
    const { container } = render(<Form definition={def} initialValues={{ kids: [{}] }} />);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('leaves no built-in text untranslated in the pseudo-locale, including the announcement', async () => {
    const user = userEvent.setup();
    const messages = pseudo(defaultFormMessages);
    const { container } = render(
      <LoomFormsProvider messages={messages}>
        <Form definition={wizard} initialValues={{ name: '§Ada' }} />
      </LoomFormsProvider>,
    );
    expect(screen.getByRole('button', { name: '⟦Next⟧' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '⟦Next⟧' }));
    expect(screen.getByRole('button', { name: '⟦Back⟧' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '⟦Submit⟧' })).toBeInTheDocument();
    expect(status()).toMatch(/^⟦Step .* of .*: .*⟧$/);
    expect(untranslated(container).filter((text) => !wizard.fields.some((step) => 'title' in step && step.title === text))).toEqual(
      expect.not.arrayContaining(['Next', 'Back', 'Submit']),
    );
  });

  it('works in a right-to-left page with a custom catalog', async () => {
    const user = userEvent.setup();
    render(
      <div dir="rtl">
        <Form
          definition={wizard}
          initialValues={{ name: 'Ada' }}
          messages={{ next: 'التالي', back: 'السابق', stepAnnouncement: (n, m, title) => `الخطوة ${n} من ${m}: ${title}` }}
        />
      </div>,
    );
    await user.click(screen.getByRole('button', { name: 'التالي' }));
    expect(status()).toBe('الخطوة 2 من 2: Contact');
    expect(screen.getByRole('button', { name: 'السابق' }).closest('[dir="rtl"]')).toBeInTheDocument();
  });
});
