import { coreRegistry, type FormDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import { issuesByItem } from './issues';
import { BuilderError, duplicateItem, findItem, holdsRepeat, insertItem, moveItem, renameItem, valuePath, valuePathChanges } from './model';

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
  it('holds no value: no value path, and moving it into or out of a repeat reports only its fields', () => {
    expect(valuePath(def, 'extra')).toBeUndefined();
    const into = moveItem(def, 'extra', 'kids', 0);
    expect(valuePathChanges(def, into)).toEqual([
      { id: 'note', from: 'note', to: 'kids[].note' },
      { id: 'later', from: 'later', to: 'kids[].later' },
    ]);
    expect(valuePathChanges(into, def).map(({ id }) => id)).toEqual(['note', 'later']);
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

  it('refuses to drop a step holding a repeat into a repeat', () => {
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
