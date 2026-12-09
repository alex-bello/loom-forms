import { parseFormDef, type FormDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import { resolveDrop } from './drop';
import { BuilderError, insertItem, moveItem, placementProblem, setLayout } from './model';

const standard: FormDef = {
  id: 'f',
  version: 1,
  fields: [
    { id: 'name', type: 'text' },
    { kind: 'step', id: 'step1', title: 'Existing', fields: [{ id: 'email', type: 'text' }] },
    { kind: 'section', id: 'sec', title: 'Sec', fields: [{ id: 'note', type: 'text' }] },
  ],
};
const wizard: FormDef = { ...standard, layout: 'wizard', fields: [{ kind: 'step', id: 'a', title: 'A', fields: [{ id: 'x', type: 'text' }] }, { kind: 'step', id: 'b', title: 'B', fields: [] }] };

describe('setLayout', () => {
  it('wraps loose top-level items into one new first step with an unused id, keeping existing steps', () => {
    const next = setLayout(standard, 'wizard', 'Start');
    expect(next.layout).toBe('wizard');
    expect(next.fields.map((item) => item.id)).toEqual(['step2', 'step1']);
    expect(next.fields[0]).toMatchObject({ kind: 'step', title: 'Start', fields: [{ id: 'name' }, { id: 'sec' }] });
    expect(parseFormDef(next).success).toBe(true);
    expect(standard.layout).toBeUndefined();
  });

  it('only sets the layout when nothing is loose', () => {
    expect(setLayout(wizard, 'standard').fields).toEqual(wizard.fields);
    const onlySteps: FormDef = { ...standard, fields: [standard.fields[1]!] };
    expect(setLayout(onlySteps, 'wizard')).toEqual({ ...onlySteps, layout: 'wizard' });
  });

  it('is lossless: back to standard keeps the steps as they are', () => {
    const there = setLayout(standard, 'wizard');
    const back = setLayout(there, 'standard');
    expect(back.layout).toBeUndefined();
    expect(back.fields).toEqual(there.fields);
    expect(setLayout(back, 'wizard')).toEqual(there);
  });

  it('refuses to wrap items that would nest too deep', () => {
    let deep: FormDef['fields'][number] = { id: 'leaf', type: 'text' };
    for (let n = 0; n < 4; n += 1) deep = { kind: 'section', id: `s${n}`, fields: [deep] };
    expect(() => setLayout({ ...standard, fields: [deep] }, 'wizard')).toThrow(BuilderError);
  });
});

describe('a wizard top level holds only steps', () => {
  it('refuses a non-step at the root, with a reason, in the model', () => {
    const field = { id: 'n', type: 'text' } as const;
    expect(placementProblem(wizard, field, null)).toEqual({ kind: 'wizard-needs-step' });
    expect(placementProblem(wizard, field, 'a')).toBeUndefined();
    expect(placementProblem(standard, field, null)).toBeUndefined();
    expect(() => insertItem(wizard, field, null, 0)).toThrow(/only steps at the top level/);
    expect(() => moveItem(wizard, 'x', null, 0)).toThrow(BuilderError);
  });

  it('resolveDrop refuses new and existing non-steps at the root and allows steps and drops into a step', () => {
    for (const active of [{ kind: 'new-field', type: 'text' }, { kind: 'new-section' }, { kind: 'new-repeat' }, { kind: 'item', id: 'x' }] as const) {
      for (const [over, placement] of [[{ kind: 'end', parent: null }, 'before'], [{ kind: 'item', id: 'b' }, 'after']] as const) {
        const result = resolveDrop(wizard, active, over, placement);
        expect(result).toMatchObject({ ok: false, code: 'wizard-needs-step' });
        expect(!result.ok && result.reason).toMatch(/only steps at the top level/);
      }
    }
    expect(resolveDrop(wizard, { kind: 'new-step' }, { kind: 'end', parent: null })).toMatchObject({ ok: true, parent: null, index: 2 });
    expect(resolveDrop(wizard, { kind: 'new-field', type: 'text' }, { kind: 'end', parent: 'b' })).toMatchObject({ ok: true, parent: 'b', index: 0 });
    expect(resolveDrop(wizard, { kind: 'item', id: 'a' }, { kind: 'item', id: 'b' }, 'after')).toMatchObject({ ok: true, parent: null, index: 1 });
  });

  it('leaves standard forms as before', () => {
    expect(resolveDrop(standard, { kind: 'new-field', type: 'text' }, { kind: 'end', parent: null })).toMatchObject({ ok: true, parent: null });
  });
});
