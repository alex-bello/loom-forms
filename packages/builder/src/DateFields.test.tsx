import { checkDefinition, coreRegistry, parseFormDef, type FormDef } from '@loom-forms/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FormBuilder } from './FormBuilder';
import { findItem } from './model';

const empty: FormDef = { id: 'trip', version: 1, title: 'Trip', fields: [] };

/** A controlled builder that exposes the definition it last emitted. */
function setup(initial: FormDef = empty) {
  let current = initial;
  function Harness() {
    const [definition, setDefinition] = useState(initial);
    current = definition;
    return <FormBuilder definition={definition} onChange={setDefinition} />;
  }
  const user = userEvent.setup();
  render(<Harness />);
  return { user, definition: () => current };
}

const palette = () => within(screen.getByRole('region', { name: 'Palette' }));
const structure = () => within(screen.getByRole('region', { name: 'Structure' }));
const problems = () => screen.queryByRole('list', { name: 'Problems' });
const selectItem = (user: ReturnType<typeof userEvent.setup>, id: string) =>
  user.click(structure().getAllByRole('button').find((button) => button.dataset.selectId === id)!);
const setting = (group: string, label: string) => within(screen.getByRole('group', { name: group })).getByLabelText(label);
const defaults = () => within(screen.getByRole('heading', { name: 'Default value' }).parentElement!);
const change = (control: HTMLElement, value: string) => fireEvent.change(control, { target: { value } });

afterEach(cleanup);

describe('the date types in the builder', () => {
  it('lists them in the palette after the other built-ins', () => {
    setup();
    const names = palette()
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(names.slice(names.indexOf('Dropdown') + 1, names.indexOf('Dropdown') + 4)).toEqual(['Date', 'Date and time', 'Date range']);
  });

  it('adds each as a field with a valid ID and its type’s label', async () => {
    const { user, definition } = setup();
    await user.click(palette().getByRole('button', { name: 'Date' }));
    await user.click(palette().getByRole('button', { name: 'Date and time' }));
    await user.click(palette().getByRole('button', { name: 'Date range' }));
    expect(definition().fields).toEqual([
      { id: 'date1', type: 'date', label: 'Date' },
      { id: 'datetime1', type: 'datetime', label: 'Date and time' },
      // The hyphen of the type name is not allowed in a field ID.
      { id: 'date_range1', type: 'date-range', label: 'Date range' },
    ]);
    expect(parseFormDef(definition()).success).toBe(true);
    expect(checkDefinition(definition(), coreRegistry)).toEqual([]);
    expect(problems()).toBeNull();
  });

  it.each([
    ['date', 'date1', 'Date settings', '2026-12-01', '2026-12-31'],
    ['datetime', 'datetime1', 'Date and time settings', '2026-12-03T09:00', '2026-12-03T17:00'],
    ['date-range', 'date_range1', 'Date range settings', '2026-12-01', '2026-12-31'],
  ])('edits the bounds of a %s as two text settings, keeping the JSON minimal', async (type, id, group, min, max) => {
    const { user, definition } = setup({ ...empty, fields: [{ id, type }] });
    await selectItem(user, id);
    expect(within(screen.getByRole('group', { name: group })).getAllByRole('textbox')).toHaveLength(2); // Min and Max, as text
    const item = () => findItem(definition(), id)?.item;
    change(setting(group, 'Min'), min);
    expect(item()).toMatchObject({ props: { min } });
    change(setting(group, 'Max'), max);
    expect(item()).toMatchObject({ props: { min, max } });
    expect(problems()).toBeNull();
    change(setting(group, 'Min'), '');
    expect(item()).toMatchObject({ props: { max } });
    change(setting(group, 'Max'), '');
    expect(item()).not.toHaveProperty('props');
  });

  it('lists a bound that is not a valid date, and a min after the max, as problems', async () => {
    const { user, definition } = setup({ ...empty, fields: [{ id: 'when', type: 'date' }] });
    await selectItem(user, 'when');
    change(setting('Date settings', 'Min'), '2026-1');
    expect(problems()).toHaveTextContent('Must be a valid date (YYYY-MM-DD)');
    change(setting('Date settings', 'Min'), '2026-12-31');
    change(setting('Date settings', 'Max'), '2026-12-01');
    expect(problems()).toHaveTextContent('min must not be after max');
    change(setting('Date settings', 'Max'), '2026-12-31');
    expect(problems()).toBeNull();
    expect(findItem(definition(), 'when')?.item).toMatchObject({ props: { min: '2026-12-31', max: '2026-12-31' } });
  });

  it('edits a date’s default value with its own control, and a datetime’s', async () => {
    const { user, definition } = setup({ ...empty, fields: [{ id: 'day', type: 'date', label: 'Day' }, { id: 'slot', type: 'datetime', label: 'Slot' }] });
    await selectItem(user, 'day');
    change(defaults().getByLabelText('Default value'), '2026-12-03');
    expect(findItem(definition(), 'day')?.item).toMatchObject({ defaultValue: '2026-12-03' });
    change(defaults().getByLabelText('Default value'), '');
    expect(findItem(definition(), 'day')?.item).not.toHaveProperty('defaultValue');
    await selectItem(user, 'slot');
    change(defaults().getByLabelText('Default value'), '2026-12-03T14:30');
    expect(findItem(definition(), 'slot')?.item).toMatchObject({ defaultValue: '2026-12-03T14:30' });
  });

  it('edits a range’s default value with its two controls, and drops it once both are cleared', async () => {
    const { user, definition } = setup({ ...empty, fields: [{ id: 'stay', type: 'date-range', label: 'Stay' }] });
    await selectItem(user, 'stay');
    const item = () => findItem(definition(), 'stay')?.item;
    const start = () => defaults().getByLabelText('Start date');
    const end = () => defaults().getByLabelText('End date');
    change(start(), '2026-12-03');
    // What is typed is stored, a half-filled range included; defaults are not validated (design D6).
    expect(item()).toMatchObject({ defaultValue: { start: '2026-12-03', end: null } });
    change(end(), '2026-12-10');
    expect(item()).toMatchObject({ defaultValue: { start: '2026-12-03', end: '2026-12-10' } });
    change(start(), '');
    change(end(), '');
    expect(item()).not.toHaveProperty('defaultValue');
  });

  it('keeps the bounds of a field on the controls of its default value', async () => {
    const { user } = setup({ ...empty, fields: [{ id: 'stay', type: 'date-range', label: 'Stay', props: { min: '2026-12-01', max: '2026-12-31' } }] });
    await selectItem(user, 'stay');
    expect(defaults().getByLabelText('Start date')).toHaveAttribute('min', '2026-12-01');
    expect(defaults().getByLabelText('End date')).toHaveAttribute('max', '2026-12-31');
  });
});
