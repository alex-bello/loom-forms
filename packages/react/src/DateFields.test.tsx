import type { FormDef } from '@loom-forms/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LoomFormsProvider } from './context';
import { defaultRegistry } from './fields/builtins';
import { Form } from './Form';
import { defaultFormMessages } from './messages';
import { axeViolations } from './test/axe';
import { pseudo, untranslated } from './test/pseudo';

const trip: FormDef = {
  id: 'trip',
  version: 1,
  fields: [
    { id: 'arrival', type: 'date', label: 'Arrival', props: { min: '2026-12-01', max: '2026-12-31' } },
    { id: 'slot', type: 'datetime', label: 'Slot', props: { min: '2026-12-03T09:00' } },
    {
      id: 'stay',
      type: 'date-range',
      label: 'Stay',
      required: true,
      description: 'Nights you will be here.',
      props: { min: '2026-12-01', max: '2026-12-31' },
    },
  ],
};

const arrival = () => screen.getByLabelText('Arrival');
const slot = () => screen.getByLabelText('Slot');
const start = () => screen.getByLabelText('Start date');
const end = () => screen.getByLabelText('End date');
const change = (control: HTMLElement, value: string) => fireEvent.change(control, { target: { value } });

describe('the built-in date controls', () => {
  it('are registered with the other built-ins', () => {
    expect(['date', 'datetime', 'date-range'].map((type) => defaultRegistry.has(type))).toEqual([true, true, true]);
  });

  it('render native controls and pass the author’s bounds to them', () => {
    render(<Form definition={trip} />);
    expect(arrival()).toHaveAttribute('type', 'date');
    expect(arrival()).toHaveAttribute('min', '2026-12-01');
    expect(arrival()).toHaveAttribute('max', '2026-12-31');
    expect(slot()).toHaveAttribute('type', 'datetime-local');
    expect(slot()).toHaveAttribute('min', '2026-12-03T09:00');
    expect(slot()).toHaveAttribute('max', '9999-12-31T23:59'); // none was given, so the year stops at four digits
    expect(start()).toHaveAttribute('type', 'date');
    expect(end()).toHaveAttribute('type', 'date');
    expect(start()).toHaveAttribute('min', '2026-12-01');
    expect(start()).toHaveAttribute('max', '2026-12-31');
  });

  it('show the stored value, and nothing for a value they cannot show', () => {
    const { rerender } = render(<Form definition={trip} initialValues={{ arrival: '2026-12-03', slot: '2026-12-03T14:30', stay: { start: '2026-12-03', end: '2026-12-10' } }} />);
    expect(arrival()).toHaveValue('2026-12-03');
    expect(slot()).toHaveValue('2026-12-03T14:30');
    expect(start()).toHaveValue('2026-12-03');
    expect(end()).toHaveValue('2026-12-10');
    rerender(<Form key="odd" definition={trip} initialValues={{ arrival: 42, slot: { x: 1 }, stay: 'banana' }} />);
    expect([arrival(), slot(), start(), end()].map((control) => (control as HTMLInputElement).value)).toEqual(['', '', '', '']);
  });

  it('start empty, with the range’s controls empty too', () => {
    render(<Form definition={trip} />);
    expect([arrival(), slot(), start(), end()].map((control) => (control as HTMLInputElement).value)).toEqual(['', '', '', '']);
  });

  it('report what is typed as the type’s own string, and null when cleared', () => {
    const onChange = vi.fn();
    render(<Form definition={trip} onChange={onChange} />);
    const last = () => onChange.mock.lastCall![0];
    change(arrival(), '2026-12-03');
    change(slot(), '2026-12-03T14:30');
    change(start(), '2026-12-05');
    expect(last()).toEqual({ arrival: '2026-12-03', slot: '2026-12-03T14:30', stay: { start: '2026-12-05', end: null } });
    change(end(), '2026-12-07');
    expect(last().stay).toEqual({ start: '2026-12-05', end: '2026-12-07' });
    change(arrival(), '');
    change(slot(), '');
    change(end(), '');
    expect(last()).toEqual({ arrival: null, slot: null, stay: { start: '2026-12-05', end: null } });
    change(start(), '');
    expect(last().stay).toEqual({ start: null, end: null });
  });

  it('give the range a new object each time, not the one the form started from', () => {
    const onChange = vi.fn();
    render(<Form definition={trip} onChange={onChange} />);
    change(start(), '2026-12-05');
    const first = onChange.mock.lastCall![0].stay;
    change(end(), '2026-12-06');
    expect(onChange.mock.lastCall![0].stay).not.toBe(first);
    expect(first).toEqual({ start: '2026-12-05', end: null });
  });

  it('are disabled with the form', () => {
    render(<Form definition={trip} disabled />);
    for (const control of [arrival(), slot(), start(), end()]) expect(control).toBeDisabled();
  });

  it('label the range’s controls from the catalog', () => {
    render(<Form definition={trip} messages={{ rangeStart: 'Von', rangeEnd: 'Bis' }} />);
    expect(screen.getByLabelText('Von')).toBeInTheDocument();
    expect(screen.getByLabelText('Bis')).toBeInTheDocument();
    expect(screen.queryByLabelText('Start date')).not.toBeInTheDocument();
  });
});

describe('the end of a date range', () => {
  it('cannot be picked before the start, nor before props.min', () => {
    render(<Form definition={trip} />);
    expect(end()).toHaveAttribute('min', '2026-12-01');
    change(start(), '2026-12-10');
    expect(end()).toHaveAttribute('min', '2026-12-10');
    change(start(), '2026-11-01'); // before props.min: the bound wins
    expect(end()).toHaveAttribute('min', '2026-12-01');
    change(start(), '');
    expect(end()).toHaveAttribute('min', '2026-12-01');
  });

  it('follows the start when the range has no bounds', () => {
    render(<Form definition={{ id: 'f', version: 1, fields: [{ id: 'stay', type: 'date-range', label: 'Stay' }] }} />);
    expect(end()).not.toHaveAttribute('min');
    change(start(), '2026-12-10');
    expect(end()).toHaveAttribute('min', '2026-12-10');
    expect(start()).toHaveAttribute('max', '9999-12-31');
    expect(end()).toHaveAttribute('max', '9999-12-31');
  });

  it('are capped at the year 9999 when the author gave no upper bound, so a browser cannot report a five-digit year', () => {
    render(
      <Form
        definition={{
          id: 'f',
          version: 1,
          fields: [
            { id: 'day', type: 'date', label: 'Day' },
            { id: 'moment', type: 'datetime', label: 'Moment' },
            { id: 'stay', type: 'date-range', label: 'Stay' },
          ],
        }}
      />,
    );
    expect(screen.getByLabelText('Day')).toHaveAttribute('max', '9999-12-31');
    expect(screen.getByLabelText('Moment')).toHaveAttribute('max', '9999-12-31T23:59');
    expect(start()).toHaveAttribute('max', '9999-12-31');
    expect(end()).toHaveAttribute('max', '9999-12-31');
  });

  it('pass only bounds that have the type’s format, and fall back to the cap for a bad max', () => {
    render(
      <Form
        definition={{
          id: 'f',
          version: 1,
          fields: [
            { id: 'day', type: 'date', label: 'Day', props: { min: 'tomorrow', max: '2026-12-31T10:00' } },
            { id: 'moment', type: 'datetime', label: 'Moment', props: { min: '2026-12-03', max: 'soon' } },
            { id: 'stay', type: 'date-range', label: 'Stay', props: { min: 'whenever', max: 7 } },
          ],
        }}
      />,
    );
    const day = screen.getByLabelText('Day');
    expect(day).not.toHaveAttribute('min');
    expect(day).toHaveAttribute('max', '9999-12-31');
    expect(screen.getByLabelText('Moment')).not.toHaveAttribute('min');
    expect(screen.getByLabelText('Moment')).toHaveAttribute('max', '9999-12-31T23:59');
    expect(start()).not.toHaveAttribute('min');
    // The end still follows the start, as a bad `min` is not mistaken for a date.
    change(start(), '2026-12-10');
    expect(end()).toHaveAttribute('min', '2026-12-10');
  });
});

describe('the group of a date range', () => {
  it('is named by the field’s label, with each control named by its own', () => {
    render(<Form definition={trip} />);
    const group = screen.getByRole('group', { name: 'Stay' });
    expect(within(group).getByLabelText('Start date')).toBe(start());
    expect(within(group).getByLabelText('End date')).toBe(end());
    expect(start()).toHaveAttribute('name', 'stay.start');
    expect(end()).toHaveAttribute('name', 'stay.end');
    expect(start().id).not.toBe(end().id);
  });

  it('marks both controls as required, without the native attribute', () => {
    render(<Form definition={trip} />);
    for (const control of [start(), end()]) {
      expect(control).toHaveAttribute('aria-required', 'true');
      expect(control).not.toHaveAttribute('required');
    }
  });

  it('reports the field as left only when focus leaves it, not when it moves between the two controls', async () => {
    const user = userEvent.setup();
    render(<Form definition={trip} />);
    await user.click(start());
    await user.tab();
    expect(end()).toHaveFocus();
    expect(screen.queryByText('This field is required')).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByText('This field is required')).toBeInTheDocument();
  });

  it('describes both controls by the field’s description and its error, and marks both invalid', async () => {
    const user = userEvent.setup();
    render(<Form definition={trip} />);
    const description = screen.getByText('Nights you will be here.');
    for (const control of [start(), end()]) {
      expect(control.getAttribute('aria-describedby')).toBe(description.id);
      expect(control).not.toHaveAttribute('aria-invalid');
    }
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    const error = screen.getByText('This field is required');
    for (const control of [start(), end()]) {
      expect(control).toHaveAttribute('aria-invalid', 'true');
      expect(control.getAttribute('aria-describedby')!.split(' ')).toEqual([description.id, error.id]);
    }
  });

  it('puts focus on the start when a submit fails on it', async () => {
    const user = userEvent.setup();
    render(<Form definition={{ ...trip, fields: [trip.fields[2]!] }} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(start()).toHaveFocus();
  });
});

describe('validation of the date controls', () => {
  const submit = async (values: Record<string, unknown>) => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={trip} initialValues={values} onSubmit={onSubmit} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    return onSubmit;
  };

  it('submits valid answers as they are stored', async () => {
    const onSubmit = await submit({ arrival: '2026-12-03', slot: '2026-12-03T14:30', stay: { start: '2026-12-03', end: '2026-12-10' } });
    expect(onSubmit).toHaveBeenCalledWith({ arrival: '2026-12-03', slot: '2026-12-03T14:30', stay: { start: '2026-12-03', end: '2026-12-10' } });
  });

  it('submits an optional date and datetime left empty as null', async () => {
    const onSubmit = await submit({ stay: { start: '2026-12-03', end: '2026-12-03' } });
    expect(onSubmit).toHaveBeenCalledWith({ arrival: null, slot: null, stay: { start: '2026-12-03', end: '2026-12-03' } });
  });

  it('blocks a required range left empty, with the required message', async () => {
    const onSubmit = await submit({});
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('This field is required')).toBeInTheDocument();
  });

  it.each([
    ['one end alone', { start: '2026-12-03', end: null }, 'Enter both a start date and an end date'],
    ['the end before the start', { start: '2026-12-10', end: '2026-12-03' }, 'The end date must not be before the start date'],
    ['a start before props.min', { start: '2026-11-30', end: '2026-12-02' }, 'Must be on or after 2026-12-01'],
    ['an end after props.max', { start: '2026-12-30', end: '2027-01-02' }, 'Must be on or before 2026-12-31'],
  ])('blocks %s', async (_name, stay, message) => {
    const onSubmit = await submit({ stay });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getAllByText(message)).toHaveLength(1); // one message for the field, not one per control
  });

  it('blocks a date outside its bounds once it has been left', async () => {
    const user = userEvent.setup();
    render(<Form definition={trip} />);
    change(arrival(), '2026-11-30');
    await user.click(arrival());
    await user.tab();
    expect(screen.getByText('Must be on or after 2026-12-01')).toBeInTheDocument();
  });

  it('writes the messages of the catalog in use', async () => {
    const user = userEvent.setup();
    render(
      <Form
        definition={trip}
        initialValues={{ stay: { start: '2026-12-03', end: null } }}
        messages={{ incompleteRange: () => 'Beide Daten angeben', submit: 'Senden' }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Senden' }));
    expect(screen.getByText('Beide Daten angeben')).toBeInTheDocument();
  });
});

describe('the date types in other layouts', () => {
  it('give every item of a repeating group its own range', async () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [{ kind: 'repeat', id: 'trips', itemLabel: 'Trip', minItems: 2, fields: [{ id: 'dates', type: 'date-range', label: 'Dates' }] }],
    };
    const onChange = vi.fn();
    render(<Form definition={def} onChange={onChange} />);
    const starts = screen.getAllByLabelText('Start date');
    expect(starts).toHaveLength(2);
    expect(starts.map((control) => control.getAttribute('name'))).toEqual(['trips[0].dates.start', 'trips[1].dates.start']);
    change(starts[1]!, '2026-12-05');
    expect(onChange.mock.lastCall![0]).toEqual({
      trips: [{ dates: { start: null, end: null } }, { dates: { start: '2026-12-05', end: null } }],
    });
    expect((starts[0] as HTMLInputElement).value).toBe('');
    expect((screen.getAllByLabelText('Start date')[1] as HTMLInputElement).value).toBe('2026-12-05');
  });

  it('sit in a section with columns', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        {
          kind: 'section',
          id: 'when',
          title: 'When',
          columns: 2,
          fields: [
            { id: 'day', type: 'date', label: 'Day' },
            { id: 'stay', type: 'date-range', label: 'Stay', span: 2 },
          ],
        },
      ],
    };
    render(<Form definition={def} />);
    const section = screen.getByRole('group', { name: 'When' });
    expect(within(section).getByLabelText('Day')).toHaveAttribute('type', 'date');
    expect(within(section).getByRole('group', { name: 'Stay' })).toBeInTheDocument();
  });

  it('can be hidden by a condition on a date, and then are not validated', async () => {
    const user = userEvent.setup();
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'day', type: 'date', label: 'Day' },
        { id: 'late', type: 'date-range', label: 'Late stay', required: true, showIf: { field: 'day', gt: '2026-12-14' } },
      ],
    };
    const onSubmit = vi.fn();
    render(<Form definition={def} onSubmit={onSubmit} />);
    expect(screen.queryByRole('group', { name: 'Late stay' })).not.toBeInTheDocument();
    change(screen.getByLabelText('Day'), '2026-12-14');
    expect(screen.queryByRole('group', { name: 'Late stay' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({ day: '2026-12-14' });
    change(screen.getByLabelText('Day'), '2026-12-15');
    expect(screen.getByRole('group', { name: 'Late stay' })).toBeInTheDocument();
  });
});

describe('the read-only view of the date types', () => {
  it('shows the stored text, the ISO interval for a range, and the empty text for the rest', () => {
    render(<Form mode="display" definition={trip} values={{ arrival: '2026-12-03', stay: { start: '2026-12-03', end: '2026-12-10' } }} />);
    expect(screen.getByText('2026-12-03')).toBeInTheDocument();
    expect(screen.getByText('2026-12-03/2026-12-10')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(1); // the datetime
  });

  it('shows an empty range as not answered, and a half-filled one as it is stored', () => {
    const { rerender } = render(<Form mode="display" definition={trip} values={{ stay: { start: null, end: null } }} />);
    expect(screen.getAllByText('—')).toHaveLength(3);
    rerender(<Form mode="display" definition={trip} values={{ stay: { start: '2026-12-03', end: null } }} />);
    expect(screen.getByText('{"start":"2026-12-03","end":null}')).toBeInTheDocument();
  });
});

describe('accessibility of the date types (axe)', () => {
  it('has no violations pristine, with errors, and when disabled', async () => {
    const user = userEvent.setup();
    const { container, unmount } = render(<Form definition={trip} />);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByText('This field is required')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    unmount();
    const disabled = render(<Form definition={trip} disabled />);
    expect(await axeViolations(disabled.container)).toEqual([]);
  });

  it('has no violations with a half-filled range showing its error', async () => {
    const user = userEvent.setup();
    const { container } = render(<Form definition={trip} initialValues={{ stay: { start: '2026-12-03', end: null } }} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByText('Enter both a start date and an end date')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('the pseudo-locale and the date types', () => {
  const sample: FormDef = {
    id: 'f',
    version: 1,
    fields: [
      { id: 'day', type: 'date', label: '§Day', props: { min: '2026-12-01' } },
      { id: 'when', type: 'datetime', label: '§When' },
      { id: 'stay', type: 'date-range', label: '§Stay', required: true, description: '§Nights' },
    ],
  };

  it('leaves no built-in text untranslated, errors included', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <LoomFormsProvider messages={pseudo(defaultFormMessages)}>
        <Form definition={sample} initialValues={{ day: '2026-11-01', when: 'soon', stay: { start: '2026-12-03', end: null } }} />
      </LoomFormsProvider>,
    );
    await user.click(screen.getByRole('button', { name: '⟦Submit⟧' }));
    expect(screen.getByText('⟦Must be on or after 2026-12-01⟧')).toBeInTheDocument();
    expect(screen.getByText('⟦Enter a valid date and time⟧')).toBeInTheDocument();
    expect(screen.getByText('⟦Enter both a start date and an end date⟧')).toBeInTheDocument();
    expect(screen.getByLabelText('⟦Start date⟧')).toBeInTheDocument();
    expect(untranslated(container)).toEqual([]);
  });

  it('does the same for the other errors of a range', async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(
      <Form definition={sample} messages={pseudo(defaultFormMessages)} initialValues={{ stay: { start: '2026-12-05', end: '2026-12-01' } }} />,
    );
    await user.click(screen.getByRole('button', { name: '⟦Submit⟧' }));
    expect(screen.getByText('⟦The end date must not be before the start date⟧')).toBeInTheDocument();
    expect(untranslated(container)).toEqual([]);
    rerender(<Form key="x" definition={sample} messages={pseudo(defaultFormMessages)} initialValues={{ stay: 'nope' }} />);
    await user.click(screen.getByRole('button', { name: '⟦Submit⟧' }));
    expect(screen.getByText('⟦Enter a valid date range⟧')).toBeInTheDocument();
    expect(untranslated(container)).toEqual([]);
  });
});
