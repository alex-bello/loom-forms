import { coreRegistry, parseFormDef, type FormDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import { resolveDrop } from './drop';
import { issuesByItem } from './issues';
import {
  BuilderError,
  createStep,
  duplicateItem,
  findItem,
  holdsRepeat,
  insertItem,
  moveItem,
  placementProblem,
  removeItem,
  renameItem,
  updateItem,
  valuePath,
  valuePathChanges,
} from './model';

const def: FormDef = {
  id: 'f',
  version: 1,
  fields: [
    { id: 'kind', type: 'text' },
    { kind: 'repeat', id: 'kids', fields: [{ id: 'kidName', type: 'text' }] },
    {
      kind: 'step',
      id: 'extra',
      title: 'Extra',
      showIf: { field: 'kind', isNotEmpty: true },
      fields: [
        { id: 'note', type: 'text' },
        { id: 'later', type: 'text', showIf: { field: 'note', isNotEmpty: true } },
      ],
    },
    { id: 'tail', type: 'text', showIf: { field: 'extra', isNotEmpty: true } },
  ],
};

describe('steps in the builder model', () => {
  it('holds no value: no value path, and a field moved out of it into a repeat reports only that field', () => {
    expect(valuePath(def, 'extra')).toBeUndefined();
    const into = moveItem(def, 'note', 'kids', 0);
    expect(valuePathChanges(def, into)).toEqual([{ id: 'note', from: 'note', to: 'kids[].note' }]);
    expect(valuePathChanges(into, def).map(({ id }) => id)).toEqual(['note']);
  });

  it('duplicates a step without renaming it in conditions', () => {
    const { definition, id } = duplicateItem(def, 'extra');
    expect(id).not.toBe('extra');
    expect(findItem(definition, 'tail')!.item).toMatchObject({ showIf: { field: 'extra' } });
    const copy = findItem(definition, id)!.item as { fields: Array<{ id: string; showIf?: unknown }> };
    expect(copy.fields[1]!.showIf).toEqual({ field: copy.fields[0]!.id, isNotEmpty: true });
  });

  it('renames a step by id only, rewriting no conditions', () => {
    const next = renameItem(def, 'extra', 'more');
    expect(findItem(next, 'more')!.item).toMatchObject({ kind: 'step' });
    expect(findItem(next, 'tail')!.item).toMatchObject({ showIf: { field: 'extra' } });
    expect(findItem(next, 'later')!.item).toMatchObject({ showIf: { field: 'note' } });
  });

  it('refuses to drop a step holding a repeat into a repeat (steps are top-level only)', () => {
    const holder: FormDef = {
      id: 'g',
      version: 1,
      fields: [
        { kind: 'repeat', id: 'a', fields: [] },
        { kind: 'step', id: 's', title: 'S', fields: [{ kind: 'repeat', id: 'b', fields: [] }] },
      ],
    };
    expect(holdsRepeat(holder.fields[1]!)).toBe(true);
    expect(() => moveItem(holder, 's', 'a', 0)).toThrow(BuilderError);
    expect(() => insertItem(holder, holder.fields[1]!, 'a', 0)).toThrow(BuilderError);
    expect(() => moveItem(holder, 's', 'a', 0)).toThrow(/top level/);
  });

  it('attributes an issue inside a step to the step', () => {
    const bad: FormDef = {
      id: 'f',
      version: 1,
      fields: [{ kind: 'step', id: 's', title: 'S', showIf: { field: 'missing', equals: 1 }, fields: [{ id: 'a', type: 'text' }] }],
    };
    const issues = issuesByItem(bad, coreRegistry);
    expect(issues.get('s')?.some(({ property }) => property.startsWith('showIf'))).toBe(true);
    expect(issues.has('')).toBe(false);
  });
});

const flat: FormDef = {
  id: 'f',
  version: 1,
  fields: [
    { kind: 'step', id: 'one', title: 'One', fields: [{ id: 'a', type: 'text' }] },
    { kind: 'step', id: 'two', title: 'Two', fields: [{ kind: 'section', id: 'sec', fields: [] }, { kind: 'repeat', id: 'rep', fields: [] }] },
    { id: 'loose', type: 'text' },
  ],
};
const ids = (items: readonly { id: string }[]) => items.map((item) => item.id);

describe('creating and editing steps', () => {
  it('createStep makes an empty step with an unused id and a title', () => {
    expect(createStep(flat)).toEqual({ kind: 'step', id: 'step1', title: 'Step', fields: [] });
    expect(createStep({ fields: [{ kind: 'step', id: 'step1', title: 'x', fields: [] }] }, 'Etappe')).toMatchObject({ id: 'step2', title: 'Etappe' });
    expect(parseFormDef(insertItem(flat, createStep(flat), null, 1)).success).toBe(true);
  });

  it('edits title, description and showIf, and removes cleared keys', () => {
    let next = updateItem(flat, 'one', { title: 'Uno', description: 'First', showIf: { field: 'loose', isNotEmpty: true } });
    expect(findItem(next, 'one')!.item).toMatchObject({ kind: 'step', title: 'Uno', description: 'First', showIf: { field: 'loose' } });
    next = updateItem(next, 'one', { description: undefined, showIf: undefined });
    expect(findItem(next, 'one')!.item).toEqual({ kind: 'step', id: 'one', title: 'Uno', fields: [{ id: 'a', type: 'text' }] });
  });

  it('sets and clears columns, keeps them through duplicate, and round-trips through the schema', () => {
    let next = updateItem(flat, 'one', { columns: 3 });
    expect(findItem(next, 'one')!.item).toMatchObject({ kind: 'step', id: 'one', columns: 3 });
    const { definition, id } = duplicateItem(next, 'one');
    expect(findItem(definition, id)!.item).toMatchObject({ columns: 3 });
    const parsed = parseFormDef(JSON.parse(JSON.stringify(definition)));
    expect(parsed.success && parsed.data).toEqual(definition);
    next = updateItem(next, 'one', { columns: undefined });
    expect(findItem(next, 'one')!.item).not.toHaveProperty('columns');
  });

  it('reorders, duplicates (with fresh ids for everything inside) and deletes steps', () => {
    expect(ids(moveItem(flat, 'two', null, 0).fields)).toEqual(['two', 'one', 'loose']);
    const { definition, id } = duplicateItem(flat, 'two');
    expect(ids(definition.fields)).toEqual(['one', 'two', id, 'loose']);
    const copy = findItem(definition, id)!.item as { fields: Array<{ id: string }> };
    expect(copy.fields.map((field) => field.id).every((fieldId) => !['sec', 'rep'].includes(fieldId))).toBe(true);
    expect(parseFormDef(definition).success).toBe(true);
    expect(ids(removeItem(flat, 'one').fields)).toEqual(['two', 'loose']);
  });

  it('round-trips through JSON and the schema unchanged', () => {
    const withOne = insertItem(flat, createStep(flat), null, 0);
    const built = insertItem(updateItem(withOne, 'step1', { title: 'Intro', description: 'Hi' }), createStep(withOne, 'S'), null, 5);
    const parsed = parseFormDef(JSON.parse(JSON.stringify(built)));
    expect(parsed.success && parsed.data).toEqual(built);
  });
});

describe('where a step may go', () => {
  it('only at the top level: refused inside a step, section or repeat, with a reason', () => {
    const step = createStep(flat);
    for (const parent of ['one', 'sec', 'rep']) {
      expect(placementProblem(flat, step, parent)).toEqual({ kind: 'step-not-top-level' });
      expect(() => insertItem(flat, step, parent, 0)).toThrow(/top level/);
      expect(() => moveItem(flat, 'two', parent === 'one' ? 'sec' : 'one', 0)).toThrow(BuilderError);
    }
    expect(placementProblem(flat, step, null)).toBeUndefined();
  });

  it('resolveDrop refuses a new or existing step into a container and says why', () => {
    for (const over of [{ kind: 'end', parent: 'one' }, { kind: 'item', id: 'sec' }, { kind: 'item', id: 'rep' }] as const) {
      const placement = over.kind === 'item' ? 'inside' : 'before';
      for (const active of [{ kind: 'new-step' }, { kind: 'item', id: 'one' }] as const) {
        if (active.kind === 'item' && over.kind === 'end' && over.parent === 'one') continue; // dropping a step into itself is "into-own-tree"
        const result = resolveDrop(flat, active, over, placement);
        expect(result).toMatchObject({ ok: false, code: 'step-not-top-level', problem: { kind: 'step-not-top-level' } });
        expect(!result.ok && result.reason).toMatch(/only go at the top level/);
      }
    }
  });

  it('resolveDrop allows steps at the root, before, after and at the end', () => {
    expect(resolveDrop(flat, { kind: 'new-step' }, { kind: 'item', id: 'two' }, 'before')).toMatchObject({ ok: true, parent: null, index: 1 });
    expect(resolveDrop(flat, { kind: 'item', id: 'one' }, { kind: 'item', id: 'two' }, 'after')).toMatchObject({ ok: true, parent: null, index: 1, unchanged: false });
    expect(resolveDrop(flat, { kind: 'item', id: 'one' }, { kind: 'end', parent: null })).toMatchObject({ ok: true, parent: null, index: 2 });
    // Fields and sections still drop into a step.
    expect(resolveDrop(flat, { kind: 'new-field', type: 'text' }, { kind: 'item', id: 'one' }, 'inside')).toMatchObject({ ok: true, parent: 'one', index: 0 });
    expect(resolveDrop(flat, { kind: 'new-section' }, { kind: 'end', parent: 'one' })).toMatchObject({ ok: true, parent: 'one' });
  });
});

describe('problems on a step', () => {
  it('shows a forward-referencing showIf on the step that has it', () => {
    const forward: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { kind: 'step', id: 'first', title: 'First', showIf: { field: 'later', isNotEmpty: true }, fields: [{ id: 'a', type: 'text' }] },
        { kind: 'step', id: 'second', title: 'Second', fields: [{ id: 'later', type: 'text' }] },
      ],
    };
    const issues = issuesByItem(forward, coreRegistry);
    expect(issues.get('first')?.some(({ property }) => property.startsWith('showIf'))).toBe(true);
    expect(issues.has('second')).toBe(false);
  });
});
