import { Form, LoomFormsProvider, parseFormDef, renderMarkdown, renderText, type FormDef, type FormValues } from '@loom-forms/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { baseUiComponents } from './adapters/baseui';
import { registries } from './registries';
import sample from './sample-form.json';
import { axeViolations } from './test/axe';

const parsed = parseFormDef(sample);
if (!parsed.success) throw new Error('The sample form is invalid');
const definition: FormDef = parsed.data;

const renderers: Array<[string, keyof typeof registries, (children: ReactNode) => ReactNode]> = [
  ['the unstyled defaults', 'default', (children) => children],
  ['the Base UI adapter', 'baseui', (children) => <LoomFormsProvider components={baseUiComponents}>{children}</LoomFormsProvider>],
];

/** Answers that pass validation, with two children: the second has allergies, the first an unanswered optional box. */
const answers: FormValues = {
  name: 'Ada Lovelace',
  contact: { email: 'ada@example.com' },
  ticket: 'standard',
  terms: true,
  children: [
    { childName: 'Byron', childAge: 8 },
    { childName: 'Annabella', childAge: 5, childAllergies: true, childAllergyDetails: 'Peanuts' },
  ],
};

describe.each(renderers)('the sample form’s repeating group with %s', (_name, renderer, wrap) => {
  const registry = registries[renderer];

  it('edit: adds, fills, moves and removes children with the keyboard, then submits them in order', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const { container } = render(wrap(<Form definition={definition} registry={registry} initialValues={{ ...answers, children: [] }} onSubmit={onSubmit} />));
    const group = screen.getByRole('group', { name: 'Children attending' });

    // Add the first child from the keyboard: focus moves into the new item.
    within(group).getByRole('button', { name: 'Add Child' }).focus();
    await user.keyboard('{Enter}');
    expect(within(group).getByRole('textbox', { name: /Child's name/ })).toHaveFocus();
    expect(document.querySelector('.lf-announcer')).toHaveTextContent('Child 1 added');
    await user.keyboard('Byron');

    await user.click(within(group).getByRole('button', { name: 'Add Child' }));
    await user.keyboard('Annabella');
    const second = within(group).getByRole('group', { name: 'Child 2' });
    // The condition is scoped to its own item: ticking the box shows the details for this child only.
    expect(within(second).queryByLabelText(/Allergy details/)).not.toBeInTheDocument();
    await user.click(within(second).getByRole('checkbox', { name: 'Has allergies' }));
    expect(within(second).getByLabelText(/Allergy details/)).toBeInTheDocument();
    expect(within(within(group).getByRole('group', { name: 'Child 1' })).queryByLabelText(/Allergy details/)).not.toBeInTheDocument();
    await user.type(within(second).getByLabelText(/Allergy details/), 'Peanuts');
    for (const [index, age] of ['8', '5'].entries()) {
      await user.type(within(within(group).getByRole('group', { name: `Child ${index + 1}` })).getByLabelText(/^Age/), age);
    }

    // Move Annabella up. Her Move up button is now disabled, so focus goes to her heading.
    await user.click(within(second).getByRole('button', { name: 'Move Child 2 up' }));
    expect(document.querySelector('.lf-announcer')).toHaveTextContent('Child 2 is now Child 1');
    expect(within(group).getByRole('heading', { name: 'Child 1' })).toHaveFocus();
    expect(within(within(group).getByRole('group', { name: 'Child 1' })).getByLabelText(/Child's name/)).toHaveValue('Annabella');
    // …and back down, keeping focus on the same button while it can still be used.
    await user.click(within(group).getByRole('button', { name: 'Move Child 1 down' }));
    expect(within(group).getByRole('heading', { name: 'Child 2' })).toHaveFocus();
    // Add a third child and remove it again: focus goes to the previous item's heading.
    await user.click(within(group).getByRole('button', { name: 'Add Child' }));
    await user.click(within(group).getByRole('button', { name: 'Remove Child 3' }));
    expect(document.querySelector('.lf-announcer')).toHaveTextContent('Child 3 removed');
    expect(within(group).getByRole('heading', { name: 'Child 2' })).toHaveFocus();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole('button', { name: /submit/i }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // New items start with each field's default, so the unticked box is submitted as false.
    expect(onSubmit.mock.calls[0]![0].children).toEqual((answers.children as object[]).map((child) => ({ childAllergies: false, ...child })));
  });

  it('edit: shows errors inside the item they belong to and focuses the first one on submit', async () => {
    const user = userEvent.setup();
    const { container } = render(wrap(<Form definition={definition} registry={registry} initialValues={{ ...answers, children: [{ childName: 'Byron', childAge: 30 }] }} />));
    await user.click(screen.getByRole('button', { name: /submit/i }));
    const first = screen.getByRole('group', { name: 'Child 1' });
    expect(within(first).getByLabelText(/^Age/)).toHaveFocus();
    expect(within(first).getByText('Must be at most 11')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('display: shows each child under its heading, with per-item conditions', async () => {
    const { container } = render(wrap(<Form mode="display" definition={definition} registry={registry} values={answers} />));
    const group = screen.getByRole('group', { name: 'Children attending' });
    const [first, second] = [within(group).getByRole('group', { name: 'Child 1' }), within(group).getByRole('group', { name: 'Child 2' })];
    expect(within(first).getByText('Byron')).toBeInTheDocument();
    expect(within(first).queryByText('Allergy details')).not.toBeInTheDocument();
    expect(within(second).getByText('Peanuts')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('text: lists each child under its own heading', () => {
    const text = renderText(definition, answers, registry);
    // Byron's allergy box was never answered, so it is left out.
    expect(text).toContain("Children attending\nChild 1\nChild's name: Byron\nAge: 8\n\nChild 2\nChild's name: Annabella\nAge: 5\nHas allergies: Yes");
    expect(text).toContain('Allergy details: Peanuts');
    expect(text.match(/Allergy details/g)).toHaveLength(1);
  });

  it('markdown: gives the group and each child a heading', () => {
    const markdown = renderMarkdown(definition, answers, registry, { title: true });
    // Under the form's own title (##), like a top-level section.
    expect(markdown).toMatch(/^### Children attending$/m);
    expect(markdown).toMatch(/^#### Child 1$/m);
    expect(markdown).toMatch(/^#### Child 2$/m);
  });
});
