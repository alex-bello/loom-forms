import { checkDefinition, coreRegistry, parseFormDef, type FormDef, type ValidationRule } from '@loom-forms/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FormBuilder } from './FormBuilder';
import { findItem, renameItem } from './model';

const rule: ValidationRule = { if: { field: 'started', isNotEmpty: true }, require: { field: 'ended', gte: { field: 'started' } }, message: 'End must not be before start' };

const initial: FormDef = {
  id: 'scan',
  version: 1,
  fields: [
    { id: 'started', type: 'date', label: 'Started' },
    { id: 'ended', type: 'date', label: 'Ended' },
    { id: 'score', type: 'number', label: 'Score', validation: { min: 0 } },
  ],
};

function setup(start: FormDef = initial) {
  let current = start;
  function Harness() {
    const [definition, setDefinition] = useState(start);
    current = definition;
    return <FormBuilder definition={definition} onChange={setDefinition} />;
  }
  const user = userEvent.setup();
  render(<Harness />);
  return { user, definition: () => current };
}

const structure = () => within(screen.getByRole('region', { name: 'Structure' }));
const selectItem = (user: ReturnType<typeof userEvent.setup>, id: string) =>
  user.click(structure().getAllByRole('button').find((button) => button.dataset.selectId === id)!);
const change = (control: HTMLElement, value: string) => fireEvent.change(control, { target: { value } });

afterEach(cleanup);

describe('the Rules box on the field panel', () => {
  it('stores valid rules on the field, for a date field too, and shows them back', async () => {
    const { user, definition } = setup();
    await selectItem(user, 'ended');
    change(screen.getByLabelText('Rules (JSON)'), JSON.stringify([rule]));
    expect(findItem(definition(), 'ended')?.item).toMatchObject({ validation: { rules: [rule] } });
    expect(parseFormDef(definition()).success).toBe(true);
    expect(checkDefinition(definition(), coreRegistry)).toEqual([]);
    // Selecting something else and coming back reads the stored value.
    await selectItem(user, 'started');
    await selectItem(user, 'ended');
    expect(JSON.parse((screen.getByLabelText('Rules (JSON)') as HTMLTextAreaElement).value)).toEqual([rule]);
  });

  it('removes the rules when the box is emptied, and leaves `validation` out when nothing else is set', async () => {
    const { user, definition } = setup({ ...initial, fields: [{ id: 'ended', type: 'date', validation: { rules: [rule] } }] });
    await selectItem(user, 'ended');
    change(screen.getByLabelText('Rules (JSON)'), '');
    expect(findItem(definition(), 'ended')?.item).toEqual({ id: 'ended', type: 'date' });
  });

  it('refuses invalid rules and says why, without applying them', async () => {
    const { user, definition } = setup();
    await selectItem(user, 'ended');
    const box = screen.getByLabelText('Rules (JSON)');
    change(box, '{"not": "an array"}');
    expect(screen.getByRole('alert')).toHaveTextContent('Rules must be an array of rules');
    change(box, '[{"require": {"field": "started", "isNotEmpty": true}, "message": ""}]');
    expect(screen.getByRole('alert')).toHaveTextContent('[0].message');
    change(box, '[{"require": {"field": "started", "isNotEmpty": true}}]');
    expect(screen.getByRole('alert')).toHaveTextContent('[0].message');
    expect(findItem(definition(), 'ended')?.item).toEqual({ id: 'ended', type: 'date', label: 'Ended' });
  });

  it('keeps the rules when the other validation settings change, and the other way round', async () => {
    const { user, definition } = setup({ ...initial, fields: [{ id: 'score', type: 'number', label: 'Score', validation: { min: 0 } }] });
    await selectItem(user, 'score');
    const rules = [{ require: { field: 'score', lte: 100 }, message: 'At most 100' }];
    change(screen.getByLabelText('Rules (JSON)'), JSON.stringify(rules));
    expect(findItem(definition(), 'score')?.item).toMatchObject({ validation: { min: 0, rules } });
    // The panel form was mounted before the rules existed; its next change must not drop them.
    change(screen.getByLabelText('Minimum value'), '5');
    expect(findItem(definition(), 'score')?.item).toMatchObject({ validation: { min: 5, rules } });
    change(screen.getByLabelText('Minimum value'), '');
    expect(findItem(definition(), 'score')?.item).toMatchObject({ validation: { rules } });
    change(screen.getByLabelText('Rules (JSON)'), '');
    expect(findItem(definition(), 'score')?.item).not.toHaveProperty('validation');
  });
});

describe('the Settings box on the form panel', () => {
  it('stores settings on the form and shows them back', async () => {
    const { definition } = setup();
    change(screen.getByLabelText('Settings (JSON)'), '{"passThreshold": 70, "label": "x", "strict": true}');
    expect(definition().settings).toEqual({ passThreshold: 70, label: 'x', strict: true });
    expect(parseFormDef(definition()).success).toBe(true);
  });

  it('removes them when emptied', async () => {
    const { definition } = setup({ ...initial, settings: { passThreshold: 70 } });
    expect((screen.getByLabelText('Settings (JSON)') as HTMLTextAreaElement).value).toContain('passThreshold');
    change(screen.getByLabelText('Settings (JSON)'), '');
    expect(definition()).not.toHaveProperty('settings');
  });

  it.each([
    ['[1]', 'Settings must be a JSON object'],
    ['{"a.b": 1}', 'a.b'],
    ['{"a": null}', 'a'],
    ['{"a": [1]}', 'a'],
  ])('refuses %s', (text, message) => {
    const { definition } = setup();
    change(screen.getByLabelText('Settings (JSON)'), text);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(definition()).not.toHaveProperty('settings');
  });
});

describe('renaming a field', () => {
  it('follows the field into operands and rules, including its own', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'started', type: 'date' },
        { id: 'ended', type: 'date', validation: { rules: [rule] } },
        { id: 'other', type: 'date', showIf: { field: 'ended', gt: { field: 'started' } } },
      ],
    };
    const renamed = renameItem(renameItem(def, 'started', 'begin'), 'ended', 'finish');
    expect(findItem(renamed, 'finish')?.item).toMatchObject({
      validation: { rules: [{ if: { field: 'begin', isNotEmpty: true }, require: { field: 'finish', gte: { field: 'begin' } }, message: rule.message }] },
    });
    expect(findItem(renamed, 'other')?.item.showIf).toEqual({ field: 'finish', gt: { field: 'begin' } });
    expect(checkDefinition(renamed, coreRegistry)).toEqual([]);
  });
});
