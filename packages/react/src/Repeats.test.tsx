import type { FormDef } from '@loom-forms/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLayoutEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Form } from './Form';
import { axeViolations } from './test/axe';
import { defaultRegistry, textField } from './fields/builtins';

import { defineFieldType, type FieldEditProps, type RepeatItemProps, type RepeatProps } from './types';

const definition: FormDef = {
  id: 'household',
  version: 1,
  fields: [
    { id: 'email', type: 'text', label: 'Email' },
    {
      kind: 'repeat',
      id: 'children',
      title: 'Children',
      description: 'Everyone under 18.',
      itemLabel: 'Child',
      minItems: 1,
      maxItems: 3,
      fields: [
        { id: 'name', type: 'text', label: 'Name', required: true },
        { id: 'age', type: 'number', label: 'Age' },
        { id: 'school', type: 'text', label: 'School', showIf: { field: 'age', gte: 5 } },
      ],
    },
  ],
};

const names = () => screen.getAllByLabelText(/^Name/).map((input) => (input as HTMLInputElement).value);
const status = () => screen.getByRole('status');

describe('repeating groups in the edit form', () => {
  it('starts with minItems items and labels each item and button', () => {
    render(<Form definition={definition} />);
    const group = screen.getByRole('group', { name: 'Children' });
    expect(group).toHaveAccessibleDescription('Everyone under 18.');
    expect(within(group).getByRole('group', { name: 'Child 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Child 1' })).toBeDisabled(); // at minItems
    expect(screen.getByRole('button', { name: 'Move Child 1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add Child' })).toBeEnabled();
  });

  it('adds, removes and moves items with the keyboard alone, moving focus and announcing each action', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Form definition={definition} initialValues={{ children: [{ name: 'Ada' }] }} onChange={onChange} />);

    // Add: focus lands on the new item's first control.
    screen.getByRole('button', { name: 'Add Child' }).focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(within(screen.getByRole('group', { name: 'Child 2' })).getByLabelText(/^Name/));
    expect(status()).toHaveTextContent('Child 2 added');
    await user.keyboard('Bo');
    expect(names()).toEqual(['Ada', 'Bo']);

    // Move: focus stays on the same button of the moved item, or its heading once that button is disabled.
    screen.getByRole('button', { name: 'Move Child 2 up' }).focus();
    await user.keyboard('{Enter}');
    expect(names()).toEqual(['Bo', 'Ada']);
    expect(status()).toHaveTextContent('Child 2 is now Child 1');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Child 1' }));
    screen.getByRole('button', { name: 'Move Child 1 down' }).focus();
    await user.keyboard('{Enter}');
    expect(names()).toEqual(['Ada', 'Bo']);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Child 2' }));

    // Add a third, then the limit disables Add.
    await user.click(screen.getByRole('button', { name: 'Add Child' }));
    expect(screen.getByRole('button', { name: 'Add Child' })).toBeDisabled();

    // Remove the middle item: focus moves to the next item's heading.
    screen.getByRole('button', { name: 'Remove Child 2' }).focus();
    await user.keyboard('{Enter}');
    expect(names()).toEqual(['Ada', '']);
    expect(status()).toHaveTextContent('Child 2 removed');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Child 2' }));

    // Remove the last item: focus moves to the previous item's heading.
    screen.getByRole('button', { name: 'Remove Child 2' }).focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Child 1' }));
    expect(screen.getByRole('button', { name: 'Remove Child 1' })).toBeDisabled();

    expect(onChange).toHaveBeenLastCalledWith({ email: '', children: [{ name: 'Ada', age: null, school: '' }] });
  });

  it('focuses the new item’s first control even when its component applies the id one render late', async () => {
    // Like Base UI's Field, which registers the id it is given in a layout effect of its own.
    function LateId({ id, value, onChange }: FieldEditProps<string>) {
      const [applied, setApplied] = useState<string>();
      useLayoutEffect(() => setApplied(id), [id]);
      return <input id={applied} aria-label="Late" value={value ?? ''} onChange={(event) => onChange(event.target.value)} />;
    }
    const registry = defaultRegistry.with(defineFieldType({ ...textField, Edit: LateId }));
    const user = userEvent.setup();
    render(<Form definition={definition} registry={registry} initialValues={{ children: [{ name: 'Ada' }] }} />);
    await user.click(screen.getByRole('button', { name: 'Add Child' }));
    expect(within(screen.getByRole('group', { name: 'Child 2' })).getByRole('textbox', { name: 'Late' })).toHaveFocus();
  });

  it('moves focus to Add when the only item is removed', async () => {
    const user = userEvent.setup();
    const optional: FormDef = { ...definition, fields: [{ ...(definition.fields[1] as object), minItems: 0 } as FormDef['fields'][number]] };
    render(<Form definition={optional} initialValues={{ children: [{ name: 'Ada' }] }} />);
    await user.click(screen.getByRole('button', { name: 'Remove Child 1' }));
    expect(screen.queryByRole('group', { name: 'Child 1' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add Child' }));
  });

  it('keeps errors and touched state with their items when another is removed or moved', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} initialValues={{ children: [{ name: 'Ada' }, { name: '' }, { name: 'Cy' }] }} />);
    // Touch the empty second name so its error shows.
    await user.click(within(screen.getByRole('group', { name: 'Child 2' })).getByLabelText(/^Name/));
    await user.tab();
    const errorOf = (item: string) => within(screen.getByRole('group', { name: item })).queryByText('This field is required');
    expect(errorOf('Child 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Move Child 2 up' }));
    expect(names()).toEqual(['', 'Ada', 'Cy']);
    expect(errorOf('Child 1')).toBeInTheDocument();
    expect(errorOf('Child 2')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove Child 2' }));
    expect(names()).toEqual(['', 'Cy']);
    expect(errorOf('Child 1')).toBeInTheDocument();
    expect(errorOf('Child 2')).not.toBeInTheDocument();
    const name = within(screen.getByRole('group', { name: 'Child 1' })).getByLabelText(/^Name/);
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription('This field is required');
  });

  it('shows conditions per item', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} initialValues={{ children: [{ name: 'Ada', age: 7 }, { name: 'Bo', age: 3 }] }} />);
    expect(within(screen.getByRole('group', { name: 'Child 1' })).getByLabelText('School')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Child 2' })).queryByLabelText('School')).not.toBeInTheDocument();
    const age = within(screen.getByRole('group', { name: 'Child 2' })).getByLabelText('Age');
    await user.clear(age);
    await user.type(age, '6');
    expect(within(screen.getByRole('group', { name: 'Child 2' })).getByLabelText('School')).toBeInTheDocument();
  });

  it('focuses the first invalid control inside an item after a failed submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={definition} initialValues={{ children: [{ name: 'Ada' }, { name: '' }] }} onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(within(screen.getByRole('group', { name: 'Child 2' })).getByLabelText(/^Name/));
  });

  it('shows the group error and focuses Add when there are too few items', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} initialValues={{ children: [] }} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    const group = screen.getByRole('group', { name: 'Children' });
    expect(within(group).getByText('Add at least 1 item')).toBeInTheDocument();
    expect(group).toHaveAccessibleDescription('Everyone under 18. Add at least 1 item');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add Child' }));
  });

  it('submits arrays with hidden children removed per item', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <Form
        definition={definition}
        initialValues={{ children: [{ name: 'Ada', age: 7, school: 'Elm' }, { name: 'Bo', age: 3, school: 'stale' }] }}
        onSubmit={onSubmit}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({
      email: '',
      children: [{ name: 'Ada', age: 7, school: 'Elm' }, { name: 'Bo', age: 3 }],
    });
  });

  it('disables every item button when the form is disabled', () => {
    render(<Form definition={definition} disabled initialValues={{ children: [{ name: 'A' }, { name: 'B' }] }} />);
    for (const button of within(screen.getByRole('group', { name: 'Children' })).getAllByRole('button')) expect(button).toBeDisabled();
  });

  it('renders replacement Repeat and RepeatItem components with the props they need', async () => {
    const user = userEvent.setup();
    const Repeat = ({ title, ids, onAdd, addLabel, canAdd, children }: RepeatProps) => (
      <section aria-label={title}>
        {children}
        <button type="button" id={ids.add} onClick={onAdd} disabled={!canAdd}>
          {addLabel}
        </button>
      </section>
    );
    const RepeatItem = ({ heading, ids, labels, onRemove, canRemove, children }: RepeatItemProps) => (
      <article aria-labelledby={ids.heading}>
        <h4 id={ids.heading} tabIndex={-1}>
          {heading}
        </h4>
        <button type="button" id={ids.remove} onClick={onRemove} disabled={!canRemove}>
          {labels.remove}
        </button>
        {children}
      </article>
    );
    render(<Form definition={definition} components={{ Repeat, RepeatItem }} />);
    await user.click(screen.getByRole('button', { name: 'Add Child' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(document.activeElement).toBe(within(screen.getAllByRole('article')[1]!).getByLabelText(/^Name/));
  });

  it('has no axe violations pristine, with errors and with a group error', async () => {
    const user = userEvent.setup();
    const { container, unmount } = render(<Form definition={definition} initialValues={{ children: [{ name: '' }, { name: 'Bo', age: 9 }] }} />);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await axeViolations(container)).toEqual([]);
    unmount();
    const empty = render(<Form definition={definition} initialValues={{ children: [] }} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await axeViolations(empty.container)).toEqual([]);
  });
});

describe('repeating groups in the read-only view', () => {
  it('leaves out a section whose only repeating group is hidden by its own showIf', () => {
    const def: FormDef = {
      id: 'household',
      version: 1,
      fields: [
        { id: 'show', type: 'checkbox', label: 'Show children' },
        {
          kind: 'section',
          id: 'family',
          title: 'Family',
          fields: [{ kind: 'repeat', id: 'children', title: 'Children', showIf: { field: 'show', equals: true }, fields: [{ id: 'name', type: 'text', label: 'Name' }] }],
        },
      ],
    };
    render(<Form mode="display" definition={def} values={{ show: false, children: [{ name: 'Ada' }] }} />);
    expect(screen.queryByRole('group', { name: 'Family' })).toBeNull();
    expect(screen.queryByText('Ada')).toBeNull();
  });

  it('shows a section whose only repeating group has no items or no value, with the empty text', () => {
    const def: FormDef = {
      id: 'household',
      version: 1,
      fields: [{ kind: 'section', id: 'family', title: 'Family', fields: [{ kind: 'repeat', id: 'children', title: 'Children', fields: [{ id: 'name', type: 'text', label: 'Name' }] }] }],
    };
    const { unmount } = render(<Form mode="display" definition={def} values={{ children: [] }} emptyText="none" />);
    expect(within(within(screen.getByRole('group', { name: 'Family' })).getByRole('group', { name: 'Children' })).getByText('none')).toBeInTheDocument();
    unmount();
    // Answers stored before the group was added have no value for it: the same.
    render(<Form mode="display" definition={def} values={{}} emptyText="none" />);
    expect(within(within(screen.getByRole('group', { name: 'Family' })).getByRole('group', { name: 'Children' })).getByText('none')).toBeInTheDocument();
  });

  it('shows both levels when a section holds only a nested section with a repeating group', async () => {
    const def: FormDef = {
      id: 'household',
      version: 1,
      fields: [
        {
          kind: 'section',
          id: 'outer',
          title: 'Household',
          fields: [{ kind: 'section', id: 'inner', title: 'Family', fields: [{ kind: 'repeat', id: 'children', title: 'Children', itemLabel: 'Child', fields: [{ id: 'name', type: 'text', label: 'Name' }] }] }],
        },
      ],
    };
    const { container } = render(<Form mode="display" definition={def} values={{ children: [{ name: 'Ada' }] }} />);
    const inner = within(screen.getByRole('group', { name: 'Household' })).getByRole('group', { name: 'Family' });
    expect(within(inner).getByText('Ada')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows a section whose only content is a repeating group, and hides it with the section', () => {
    const inSection: FormDef = {
      id: 'household',
      version: 1,
      fields: [
        { id: 'show', type: 'checkbox', label: 'Show family' },
        {
          kind: 'section',
          id: 'family',
          title: 'Family',
          showIf: { field: 'show', equals: true },
          fields: [{ kind: 'repeat', id: 'children', title: 'Children', itemLabel: 'Child', fields: [{ id: 'name', type: 'text', label: 'Name' }] }],
        },
      ],
    };
    const { unmount } = render(<Form mode="display" definition={inSection} values={{ show: true, children: [{ name: 'Ada' }] }} />);
    const family = screen.getByRole('group', { name: 'Family' });
    expect(within(family).getByRole('group', { name: 'Children' })).toBeInTheDocument();
    expect(within(family).getByText('Ada')).toBeInTheDocument();
    unmount();
    render(<Form mode="display" definition={inSection} values={{ show: false, children: [{ name: 'Ada' }] }} />);
    expect(screen.queryByRole('group', { name: 'Family' })).toBeNull();
    expect(screen.queryByText('Ada')).toBeNull();
  });

  const values = { email: 'a@example.com', children: [{ name: 'Ada', age: 7, school: 'Elm' }, { name: 'Bo', age: null }] };

  it('shows each item under its heading, with empty values and per-item conditions', async () => {
    const { container } = render(<Form mode="display" definition={definition} values={values} />);
    const group = screen.getByRole('group', { name: 'Children' });
    const first = within(group).getByRole('group', { name: 'Child 1' });
    const second = within(group).getByRole('group', { name: 'Child 2' });
    expect(within(first).getByText('Elm')).toBeInTheDocument();
    expect(within(second).getByText('Bo')).toBeInTheDocument();
    expect(within(second).getByText('—')).toBeInTheDocument(); // age, unanswered
    expect(within(second).queryByText('School')).not.toBeInTheDocument(); // hidden by its age
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows the empty text for a group without items, and says how many items past the cap are not shown', () => {
    const { unmount } = render(<Form mode="display" definition={definition} values={{ children: [] }} emptyText="none" />);
    expect(within(screen.getByRole('group', { name: 'Children' })).getByText('none')).toBeInTheDocument();
    unmount();
    render(<Form mode="display" definition={definition} values={{ children: Array.from({ length: 103 }, (_v, i) => ({ name: `n${i}` })) }} />);
    expect(screen.getByText('…and 3 more items')).toBeInTheDocument();
    expect(screen.queryByText('n100')).not.toBeInTheDocument();
  });

  it('puts item headings one level below the closest heading, never skipping a level', () => {
    const titled = { ...definition, title: 'Household' };
    const level = (name: string) => screen.getByRole('heading', { name }).tagName;
    const { unmount } = render(<Form definition={titled} />);
    // Edit mode: the group title is a legend, so items sit under the form's h2.
    expect([level('Household'), level('Child 1')]).toEqual(['H2', 'H3']);
    unmount();
    const { unmount: unmountDisplay } = render(<Form mode="display" definition={titled} values={values} />);
    expect([level('Household'), level('Children'), level('Child 1')]).toEqual(['H2', 'H3', 'H4']);
    unmountDisplay();
    const untitled = { ...titled, fields: [definition.fields[0]!, { ...(definition.fields[1] as object), title: undefined } as FormDef['fields'][number]] };
    render(<Form mode="display" definition={untitled} values={values} />);
    expect(level('Child 1')).toBe('H3');
  });

  it('leaves out a hidden group', () => {
    const hidden: FormDef = {
      ...definition,
      fields: [definition.fields[0]!, { ...(definition.fields[1] as object), showIf: { field: 'email', isNotEmpty: true } } as FormDef['fields'][number]],
    };
    render(<Form mode="display" definition={hidden} values={{ children: [{ name: 'Ada' }] }} />);
    expect(screen.queryByText('Children')).not.toBeInTheDocument();
  });
});
