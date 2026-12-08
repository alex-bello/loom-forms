import { checkDefinition, Form, validateForm, type FormDef, type FormValues } from '@loom-forms/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { registries } from '../registries';
import { endDateField } from './endDate';

const trip: FormDef = {
  id: 'trip',
  version: 1,
  fields: [
    { id: 'start', type: 'date', label: 'Start' },
    { id: 'end', type: 'end-date', label: 'End' },
  ],
};

describe('the end-date field type', () => {
  it('registers in both playground registries and passes checkDefinition', () => {
    expect(registries.default.get('end-date')).toBe(endDateField);
    expect(registries.baseui.get('end-date')).toBe(endDateField);
    expect(checkDefinition(trip, registries.default)).toEqual([]);
  });

  it('validates against another field through the form context, with validateForm', () => {
    const errors = (values: FormValues) => validateForm(trip, values, registries.default);
    expect(errors({ start: '2026-05-10', end: '2026-05-09' })).toEqual({ end: 'The end date must not be before 2026-05-10' });
    expect(errors({ start: '2026-05-10', end: '2026-05-10' })).toEqual({});
    expect(errors({ start: '2026-05-10', end: null })).toEqual({});
    expect(errors({ end: '2026-05-09' })).toEqual({});
  });

  it('copes without a form context and with malformed values', () => {
    const field = trip.fields[1]!;
    expect(endDateField.validate!('2026-05-09', field as never)).toBeUndefined();
    for (const odd of [undefined, 42, 'soon']) {
      expect(endDateField.isEmpty!(odd as never)).toBe(true);
      expect(endDateField.validate!(odd as never, field as never)).toBeUndefined();
      expect(endDateField.toText(odd as never, field as never)).toBe('');
    }
  });

  it('shows the error in the form once the end date is before the start', async () => {
    const user = userEvent.setup();
    const submitted: FormValues[] = [];
    render(<Form definition={trip} registry={registries.default} onSubmit={(values) => void submitted.push(values)} />);
    await user.type(screen.getByLabelText('Start'), '2026-05-10');
    await user.type(screen.getByLabelText('End'), '2026-05-09');
    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(await screen.findByText('The end date must not be before 2026-05-10')).toBeInTheDocument();
    expect(submitted).toEqual([]);
    await user.clear(screen.getByLabelText('End'));
    await user.type(screen.getByLabelText('End'), '2026-05-11');
    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(submitted).toHaveLength(1);
  });
});
