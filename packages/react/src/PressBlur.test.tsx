import type { FormDef } from '@loom-forms/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Form } from './Form';
import { PRESS_SETTLE_MS } from './pointerPress';
import { axeViolations } from './test/axe';
import type { FieldWrapperProps, FormRootProps, SubmitButtonProps } from './types';

/**
 * A pointer press on Submit blurs the field above it. In a browser, if that
 * field's error appeared at once the layout would shift, the button would move
 * from under the pointer and the click would land on the form instead. jsdom
 * has no layout, so these tests check the cause (no error while the pointer is
 * down) and the effect (one click submits).
 */

const REQUIRED = 'This field is required';

const definition: FormDef = {
  id: 'f',
  version: 1,
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true },
    { id: 'email', type: 'text', label: 'Email', required: true },
  ],
};

/** A primary-button pointer event with no browser behind it (user-event cannot release outside the page). */
const fire = (type: string) => document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 }));
const submit = () => screen.getByRole('button', { name: 'Submit' });
const press = (user: ReturnType<typeof userEvent.setup>, target: Element) =>
  user.pointer({ keys: '[MouseLeft>]', target });
const release = (user: ReturnType<typeof userEvent.setup>) => user.pointer({ keys: '[/MouseLeft]' });

describe('a blur caused by a pointer press', () => {
  it('holds the error of the field that was left until the click, then shows it', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} />);
    await user.click(screen.getByLabelText(/Name/));

    await press(user, submit());
    expect(screen.getByLabelText(/Name/)).not.toHaveFocus();
    expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();

    await release(user);
    // The submit attempt shows every error.
    expect(screen.getAllByText(REQUIRED)).toHaveLength(2);
  });

  it('lets one click on Submit submit a valid form', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={definition} onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText(/Name/), 'Ada');
    await user.type(screen.getByLabelText(/Email/), 'ada@example.com');

    await press(user, submit());
    await release(user);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Ada', email: 'ada@example.com' });
  });

  it('focuses the first invalid control after a click on Submit that blurred an invalid field', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={definition} onSubmit={onSubmit} />);
    await user.click(screen.getByLabelText(/Email/));

    await press(user, submit());
    await release(user);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Name/)).toHaveFocus();
    expect(screen.getByLabelText(/Name/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the error once the pointer is released away from any click', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Form definition={definition} />
        <p>Elsewhere</p>
      </>,
    );
    await user.click(screen.getByLabelText(/Name/));
    await press(user, screen.getByText('Elsewhere'));
    expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();
    await release(user);
    expect(screen.getByText(REQUIRED)).toBeInTheDocument();
  });

  it('shows the error after the settle time when the press never ends in a click', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<Form definition={definition} />);
      const name = screen.getByLabelText(/Name/);
      act(() => name.focus());
      // A press whose pointer is released outside the page: a `pointerup` and no `click`.
      act(() => {
        fire('pointerdown');
        name.blur();
      });
      expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();
      act(() => {
        fire('pointerup');
        vi.advanceTimersByTime(PRESS_SETTLE_MS - 1);
      });
      expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(screen.getByText(REQUIRED)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds a blur that arrives after pointerup, as touch browsers send it, until the click', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<Form definition={definition} />);
      const name = screen.getByLabelText(/Name/);
      act(() => name.focus());
      act(() => {
        fire('pointerdown');
        fire('pointerup');
      });
      act(() => name.blur()); // The compatibility `mousedown` moves focus.
      expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();
      act(() => {
        fire('click');
      });
      expect(screen.getByText(REQUIRED)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends the hold at a key press, so Tab shows the error of the field it leaves at once', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} />);
    await user.click(screen.getByLabelText(/Name/));
    // A press whose `pointerup` never arrived.
    act(() => {
      fire('pointerdown');
    });
    await user.tab();
    expect(screen.getByText(REQUIRED)).toBeInTheDocument();
    act(() => {
      fire('pointerup');
      fire('click');
    });
  });

  it('ignores presses of other buttons', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} />);
    await user.click(screen.getByLabelText(/Name/));
    await user.pointer({ keys: '[MouseRight>]', target: submit() });
    expect(screen.getByText(REQUIRED)).toBeInTheDocument();
    await user.pointer({ keys: '[/MouseRight]' });
  });

  it('still shows the error at once when focus leaves with the keyboard', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} />);
    await user.click(screen.getByLabelText(/Name/));
    await user.tab();
    expect(screen.getByText(REQUIRED)).toBeInTheDocument();
  });

  it('applies nothing, and warns of nothing, when the form unmounts during a press', async () => {
    const user = userEvent.setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<Form definition={definition} />);
    await user.click(screen.getByLabelText(/Name/));
    await press(user, submit());
    unmount();
    await release(user);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('shows errors on blur at once again once the press is over', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Form definition={definition} />
        <p>Elsewhere</p>
      </>,
    );
    await user.click(screen.getByLabelText(/Name/));
    await press(user, screen.getByText('Elsewhere'));
    await release(user);
    expect(screen.getByText(REQUIRED)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Email/));
    await user.tab();
    expect(screen.getAllByText(REQUIRED)).toHaveLength(2);
  });
});

describe('with replaced layout components', () => {
  // Nothing here knows about presses: the rule sits below the components.
  const components = {
    Root: ({ onSubmit, children }: FormRootProps) => (
      <form noValidate onSubmit={onSubmit} data-testid="root">
        {children}
      </form>
    ),
    FieldWrapper: ({ label, controlId, error, errorId, children }: FieldWrapperProps) => (
      <section>
        <label htmlFor={controlId}>{label}</label>
        {children}
        {error && <em id={errorId}>{error}</em>}
      </section>
    ),
    SubmitButton: ({ children }: SubmitButtonProps) => <input type="submit" value={String(children)} />,
  };

  it('holds the error and lets one click on the replaced submit button submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const filled: FormDef = { ...definition, fields: [{ id: 'name', type: 'text', label: 'Name', required: true }] };
    render(<Form definition={filled} components={components} onSubmit={onSubmit} />);
    const input = screen.getByLabelText('Name');
    await user.type(input, 'a');
    await user.clear(input);
    const button = screen.getByRole('button', { name: 'Submit' });

    await press(user, button);
    expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();
    await release(user);
    expect(screen.getByText(REQUIRED)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.type(input, 'Ada');
    await press(user, button);
    await release(user);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('a date range', () => {
  const stay: FormDef = { id: 'f', version: 1, fields: [{ id: 'stay', type: 'date-range', label: 'Stay' }] };
  const start = () => screen.getByLabelText('Start date');
  const end = () => screen.getByLabelText('End date');

  it('keeps reporting an error only once focus has left the group, whatever the press', async () => {
    const user = userEvent.setup();
    render(<Form definition={stay} />);
    await user.click(start());
    fireEvent.change(start(), { target: { value: '2026-12-03' } });

    // A press on the other control of the group does not leave the group.
    await press(user, end());
    await release(user);
    expect(screen.queryByText('Enter both a start date and an end date')).not.toBeInTheDocument();
    expect(end()).toHaveFocus();

    // A press on Submit does: the error is held, then shown by the submit.
    await press(user, screen.getByRole('button', { name: 'Submit' }));
    expect(screen.queryByText('Enter both a start date and an end date')).not.toBeInTheDocument();
    await release(user);
    expect(screen.getByText('Enter both a start date and an end date')).toBeInTheDocument();
    expect(start()).toHaveFocus();
  });
});

describe('a repeating group', () => {
  const household: FormDef = {
    id: 'h',
    version: 1,
    fields: [
      {
        kind: 'repeat',
        id: 'children',
        itemLabel: 'Child',
        fields: [{ id: 'name', type: 'text', label: 'Name', required: true }],
      },
    ],
  };
  const item = (label: string) => within(screen.getByRole('group', { name: label }));

  it('keeps a held mark with its item when a press on Move reorders the items', async () => {
    const user = userEvent.setup();
    render(<Form definition={household} initialValues={{ children: [{ name: 'Ada' }, { name: '' }, { name: '' }] }} />);
    await user.click(item('Child 2').getByLabelText(/^Name/));

    await press(user, screen.getByRole('button', { name: 'Move Child 2 up' }));
    expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();
    await release(user);
    // The item that was left is now first; its untouched neighbour shows nothing.
    expect(item('Child 1').getByText(REQUIRED)).toBeInTheDocument();
    expect(item('Child 3').queryByText(REQUIRED)).not.toBeInTheDocument();
  });

  it('does not put a held mark on the neighbour that takes the place of a removed item', async () => {
    const user = userEvent.setup();
    render(<Form definition={household} initialValues={{ children: [{ name: 'Ada' }, { name: '' }, { name: '' }] }} />);
    await user.click(item('Child 2').getByLabelText(/^Name/));

    await press(user, screen.getByRole('button', { name: 'Remove Child 2' }));
    await release(user);
    expect(screen.queryByRole('group', { name: 'Child 3' })).not.toBeInTheDocument();
    expect(screen.queryByText(REQUIRED)).not.toBeInTheDocument();
  });
});

describe('accessibility while an error is held', () => {
  it('has no axe violations while the press is held or after it ends', async () => {
    const user = userEvent.setup();
    const { container } = render(<Form definition={definition} />);
    await user.click(screen.getByLabelText(/Name/));
    await press(user, submit());
    expect(await axeViolations(container)).toEqual([]);
    await release(user);
    expect(screen.getAllByText(REQUIRED)).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);
  });
});
