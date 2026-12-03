import { isContainer, isSection, MAX_SECTION_DEPTH, type FormDef, type FormItem, type RepeatDef, type SectionDef } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
import { dropKey, dropStops, nearestRect, placementFor, resolveDrop, type DragSource, type DropOver, type DropPlacement } from './drop';
import { insertItem, moveItem, type ParentId } from './model';

const field = (id: string): FormItem => ({ id, type: 'text', label: id.toUpperCase() });
const section = (id: string, fields: FormItem[]): SectionDef => ({ kind: 'section', id, title: id, fields });

/** a · s1 [ b · s2 [ c ] · empty [] ] · d */
const def: FormDef = {
  id: 'form',
  version: 1,
  fields: [field('a'), section('s1', [field('b'), section('s2', [field('c')]), section('empty', [])]), field('d')],
};

/** The definition as nested ids: `['a', ['s1', ['b', ...]], 'd']`. */
const shape = (items: readonly FormItem[]): unknown[] => items.map((item) => (isSection(item) ? [item.id, shape(item.fields)] : item.id));

const item = (id: string): DragSource => ({ kind: 'item', id });
const on = (id: string): DropOver => ({ kind: 'item', id });
const end = (parent: ParentId): DropOver => ({ kind: 'end', parent });

describe('resolveDrop', () => {
  // [description, source, over, placement, parent, index, shape after applying it]
  const moves: Array<[string, DragSource, DropOver, DropPlacement, ParentId, number, unknown[]]> = [
    ['root: before a later item', item('a'), on('d'), 'before', null, 1, [['s1', ['b', ['s2', ['c']], ['empty', []]]], 'a', 'd']],
    ['root: after the last item', item('a'), on('d'), 'after', null, 2, [['s1', ['b', ['s2', ['c']], ['empty', []]]], 'd', 'a']],
    ['root: before an earlier item', item('d'), on('a'), 'before', null, 0, ['d', 'a', ['s1', ['b', ['s2', ['c']], ['empty', []]]]]],
    ['root: end of the form', item('a'), end(null), 'inside', null, 2, [['s1', ['b', ['s2', ['c']], ['empty', []]]], 'd', 'a']],
    ['into a section: inside goes first', item('a'), on('s1'), 'inside', 's1', 0, [['s1', ['a', 'b', ['s2', ['c']], ['empty', []]]], 'd']],
    ['into a section: before a nested item', item('d'), on('c'), 'before', 's2', 0, ['a', ['s1', ['b', ['s2', ['d', 'c']], ['empty', []]]]]],
    ['into a section: after a nested item', item('a'), on('c'), 'after', 's2', 1, [['s1', ['b', ['s2', ['c', 'a']], ['empty', []]]], 'd']],
    ['into an empty section', item('d'), end('empty'), 'inside', 'empty', 0, ['a', ['s1', ['b', ['s2', ['c']], ['empty', ['d']]]]]],
    ['inside an empty section row', item('a'), on('empty'), 'inside', 'empty', 0, [['s1', ['b', ['s2', ['c']], ['empty', ['a']]]], 'd']],
    ['within a section', item('b'), on('empty'), 'before', 's1', 1, ['a', ['s1', [['s2', ['c']], 'b', ['empty', []]]], 'd']],
    ['out of a section, before a root item', item('c'), on('d'), 'before', null, 2, ['a', ['s1', ['b', ['s2', []], ['empty', []]]], 'c', 'd']],
    ['out of a section, to the end of its parent', item('c'), end('s1'), 'inside', 's1', 3, ['a', ['s1', ['b', ['s2', []], ['empty', []], 'c']], 'd']],
    ['a section, after another', item('s2'), on('empty'), 'after', 's1', 2, ['a', ['s1', ['b', ['empty', []], ['s2', ['c']]]], 'd']],
    ['a section to the root', item('s2'), on('a'), 'after', null, 1, ['a', ['s2', ['c']], ['s1', ['b', ['empty', []]]], 'd']],
  ];

  it.each(moves)('%s', (_name, source, over, placement, parent, index, after) => {
    const result = resolveDrop(def, source, over, placement);
    expect(result).toEqual({ ok: true, parent, index, unchanged: false });
    const moved = moveItem(def, (source as { id: string }).id, parent, index);
    expect(shape(moved.fields)).toEqual(after);
  });

  it.each<[string, DragSource, DropOver, DropPlacement]>([
    ['before itself', item('b'), on('b'), 'before'],
    ['after itself', item('b'), on('b'), 'after'],
    ['before the next item', item('a'), on('s1'), 'before'],
    ['after the previous item', item('d'), on('s1'), 'after'],
    ['the end of its own list, when last', item('d'), end(null), 'inside'],
  ])('reports a drop %s as unchanged', (_name, source, over, placement) => {
    const result = resolveDrop(def, source, over, placement);
    expect(result).toMatchObject({ ok: true, unchanged: true });
  });

  it.each<[string, DragSource, DropOver, DropPlacement, ParentId, number, unknown[]]>([
    ['a field before an item', { kind: 'new-field', type: 'text' }, on('b'), 'before', 's1', 0, ['a', ['s1', ['new', 'b', ['s2', ['c']], ['empty', []]]], 'd']],
    ['a field after the last item', { kind: 'new-field', type: 'text' }, on('d'), 'after', null, 3, ['a', ['s1', ['b', ['s2', ['c']], ['empty', []]]], 'd', 'new']],
    ['a section into an empty section', { kind: 'new-section' }, end('empty'), 'inside', 'empty', 0, ['a', ['s1', ['b', ['s2', ['c']], ['empty', [['new', []]]]]], 'd']],
    ['a field to the end of a section', { kind: 'new-field', type: 'text' }, end('s2'), 'inside', 's2', 1, ['a', ['s1', ['b', ['s2', ['c', 'new']], ['empty', []]]], 'd']],
  ])('places a palette drop: %s', (_name, source, over, placement, parent, index, after) => {
    const result = resolveDrop(def, source, over, placement);
    expect(result).toEqual({ ok: true, parent, index, unchanged: false });
    const created = source.kind === 'new-section' ? section('new', []) : field('new');
    expect(shape(insertItem(def, created, parent, index).fields)).toEqual(after);
  });

  it.each<[string, DragSource, DropOver | null, DropPlacement, string]>([
    ['a section inside itself', item('s1'), on('s1'), 'inside', 'into-itself'],
    ['a section before its own child', item('s1'), on('b'), 'before', 'into-itself'],
    ['a section into a nested section', item('s1'), on('c'), 'after', 'into-itself'],
    ['a section to the end of its descendant', item('s1'), end('empty'), 'inside', 'into-itself'],
    ['inside a field', item('a'), on('d'), 'inside', 'not-a-section'],
    ['onto an unknown item', item('a'), on('missing'), 'before', 'unknown-item'],
    ['to the end of an unknown section', item('a'), end('missing'), 'inside', 'unknown-item'],
    ['to the end of a field', item('a'), end('d'), 'inside', 'not-a-section'],
    ['an unknown item', item('missing'), on('a'), 'before', 'unknown-item'],
    ['nowhere', item('a'), null, 'before', 'unknown-item'],
  ])('refuses %s', (_name, source, over, placement, code) => {
    const result = resolveDrop(def, source, over, placement);
    expect(result).toMatchObject({ ok: false, code });
    expect(result.ok || result.reason.length > 0).toBe(true);
  });

  describe('the depth limit', () => {
    /** Sections nested MAX_SECTION_DEPTH deep: l1 [ l2 [ … [ leaf ] ] ], plus a two-level section beside them. */
    const chain = (level: number): SectionDef => section(`l${level}`, level === MAX_SECTION_DEPTH ? [field('leaf')] : [chain(level + 1)]);
    const deep: FormDef = { id: 'deep', version: 1, fields: [chain(1), section('outer', [section('inner', [])]), field('x')] };
    const innermost = `l${MAX_SECTION_DEPTH}`;

    it('lets a field go into the deepest section', () => {
      expect(resolveDrop(deep, item('x'), on(innermost), 'inside')).toMatchObject({ ok: true, parent: innermost });
      expect(resolveDrop(deep, { kind: 'new-field', type: 'text' }, end(innermost), 'inside')).toMatchObject({ ok: true });
    });

    it('refuses a section that would nest too deep, from the palette or the outline', () => {
      expect(resolveDrop(deep, { kind: 'new-section' }, on('leaf'), 'before')).toMatchObject({ ok: false, code: 'too-deep' });
      expect(resolveDrop(deep, { kind: 'new-section' }, end(innermost), 'inside')).toMatchObject({ ok: false, code: 'too-deep' });
      // `outer` is two levels high: it fits where one more level is left only if it is one level.
      expect(resolveDrop(deep, item('outer'), on(`l${MAX_SECTION_DEPTH - 1}`), 'inside')).toMatchObject({ ok: false, code: 'too-deep' });
      expect(resolveDrop(deep, item('inner'), on(`l${MAX_SECTION_DEPTH - 1}`), 'inside')).toMatchObject({ ok: true });
    });
  });

  it('never changes the definition', () => {
    const before = structuredClone(def);
    resolveDrop(def, item('s1'), on('c'), 'after');
    resolveDrop(def, item('a'), on('d'), 'after');
    expect(def).toEqual(before);
  });
});

describe('resolveDrop with repeating groups', () => {
  const group = (id: string, fields: FormItem[]): RepeatDef => ({ kind: 'repeat', id, title: id, fields });
  /** a · kids ⟳ [ k1 · ks [ k2 ] ] · empty ⟳ [] · box [ b ] */
  const family: FormDef = {
    id: 'family',
    version: 1,
    fields: [field('a'), group('kids', [field('k1'), section('ks', [field('k2')])]), group('empty', []), section('box', [field('b')])],
  };
  const tree = (items: readonly FormItem[]): unknown[] => items.map((entry) => (isContainer(entry) ? [entry.id, tree(entry.fields)] : entry.id));

  it.each<[string, DragSource, DropOver, DropPlacement, ParentId, number, unknown[]]>([
    ['into a group: inside goes first', item('a'), on('kids'), 'inside', 'kids', 0, [['kids', ['a', 'k1', ['ks', ['k2']]]], ['empty', []], ['box', ['b']]]],
    ['into a group: before an item in it', item('b'), on('k1'), 'before', 'kids', 0, ['a', ['kids', ['b', 'k1', ['ks', ['k2']]]], ['empty', []], ['box', []]]],
    ['into a section inside a group', item('a'), on('k2'), 'after', 'ks', 1, [['kids', ['k1', ['ks', ['k2', 'a']]]], ['empty', []], ['box', ['b']]]],
    ['into an empty group', item('a'), end('empty'), 'inside', 'empty', 0, [['kids', ['k1', ['ks', ['k2']]]], ['empty', ['a']], ['box', ['b']]]],
    ['a section into a group', item('box'), on('empty'), 'inside', 'empty', 0, ['a', ['kids', ['k1', ['ks', ['k2']]]], ['empty', [['box', ['b']]]]]],
    ['within a group', item('k1'), end('kids'), 'inside', 'kids', 1, ['a', ['kids', [['ks', ['k2']], 'k1']], ['empty', []], ['box', ['b']]]],
    ['out of a group', item('k2'), on('a'), 'before', null, 0, ['k2', 'a', ['kids', ['k1', ['ks', []]]], ['empty', []], ['box', ['b']]]],
    ['out of a group into a section', item('k1'), end('box'), 'inside', 'box', 1, ['a', ['kids', [['ks', ['k2']]]], ['empty', []], ['box', ['b', 'k1']]]],
    ['a group into a section', item('kids'), on('box'), 'inside', 'box', 0, ['a', ['empty', []], ['box', [['kids', ['k1', ['ks', ['k2']]]], 'b']]]],
    ['a group to the end of the form', item('kids'), end(null), 'inside', null, 3, ['a', ['empty', []], ['box', ['b']], ['kids', ['k1', ['ks', ['k2']]]]]],
  ])('%s', (_name, source, over, placement, parent, index, after) => {
    expect(resolveDrop(family, source, over, placement)).toEqual({ ok: true, parent, index, unchanged: false });
    expect(tree(moveItem(family, (source as { id: string }).id, parent, index).fields)).toEqual(after);
  });

  it('places new groups, and new fields and sections inside groups', () => {
    expect(resolveDrop(family, { kind: 'new-repeat' }, on('b'), 'after')).toEqual({ ok: true, parent: 'box', index: 1, unchanged: false });
    expect(resolveDrop(family, { kind: 'new-field', type: 'text' }, end('kids'), 'inside')).toMatchObject({ ok: true, parent: 'kids', index: 2 });
    expect(resolveDrop(family, { kind: 'new-section' }, on('empty'), 'inside')).toMatchObject({ ok: true, parent: 'empty', index: 0 });
  });

  it.each<[string, DragSource, DropOver, DropPlacement, string]>([
    ['a group into another', item('empty'), on('kids'), 'inside', 'repeat-in-repeat'],
    ['a group beside an item of another', item('empty'), on('k1'), 'after', 'repeat-in-repeat'],
    ['a group into a section inside another', item('empty'), end('ks'), 'inside', 'repeat-in-repeat'],
    ['a new group into a group', { kind: 'new-repeat' }, end('empty'), 'inside', 'repeat-in-repeat'],
    ['a new group into a section inside a group', { kind: 'new-repeat' }, on('k2'), 'before', 'repeat-in-repeat'],
    ['a group inside itself', item('kids'), on('kids'), 'inside', 'into-itself'],
    ['a group into its own section', item('kids'), end('ks'), 'inside', 'into-itself'],
  ])('refuses %s, with its reason', (_name, source, over, placement, code) => {
    const result = resolveDrop(family, source, over, placement);
    expect(result).toMatchObject({ ok: false, code });
    if (code === 'repeat-in-repeat') expect(result).toMatchObject({ reason: 'A repeating group cannot go inside another repeating group' });
  });

  it('refuses a section holding a group from going into a group', () => {
    const holder = insertItem(family, section('holder', [group('pets', [])]), null, 0);
    expect(resolveDrop(holder, item('holder'), on('empty'), 'inside')).toMatchObject({ ok: false, code: 'repeat-in-repeat' });
    expect(resolveDrop(holder, item('holder'), on('box'), 'inside')).toMatchObject({ ok: true });
  });

  it('counts a group toward the depth limit', () => {
    let chain: FormItem = field('leaf');
    for (let level = MAX_SECTION_DEPTH; level >= 1; level -= 1) chain = section(`l${level}`, [chain]);
    const deep = insertItem(family, chain, null, 0);
    expect(resolveDrop(deep, { kind: 'new-repeat' }, end(`l${MAX_SECTION_DEPTH}`), 'inside')).toMatchObject({ ok: false, code: 'too-deep' });
    expect(resolveDrop(deep, item('empty'), end(`l${MAX_SECTION_DEPTH - 1}`), 'inside')).toMatchObject({ ok: true });
    // `kids` is two levels high (it holds a section), so it no longer fits there.
    expect(resolveDrop(deep, item('kids'), end(`l${MAX_SECTION_DEPTH - 1}`), 'inside')).toMatchObject({ ok: false, code: 'too-deep' });
  });
});

describe('placementFor', () => {
  it('splits a field row into before and after, and a section row into before and inside', () => {
    expect([0, 0.49, 0.5, 1].map((fraction) => placementFor(false, fraction))).toEqual(['before', 'before', 'after', 'after']);
    expect([0, 0.49, 0.5, 1].map((fraction) => placementFor(true, fraction))).toEqual(['before', 'before', 'inside', 'inside']);
  });
});

describe('dropKey', () => {
  it('is equal for drops with the same outcome', () => {
    expect(dropKey(resolveDrop(def, item('a'), on('s1'), 'after'))).toBe(dropKey(resolveDrop(def, item('a'), on('d'), 'before')));
    expect(dropKey(resolveDrop(def, item('a'), on('b'), 'before'))).not.toBe(dropKey(resolveDrop(def, item('a'), on('b'), 'after')));
  });
});

describe('geometry', () => {
  const rows = [
    { value: 'top', rect: { top: 0, left: 0, width: 200, height: 30 } },
    { value: 'nested', rect: { top: 40, left: 20, width: 180, height: 30 } },
    { value: 'outer', rect: { top: 0, left: 0, width: 300, height: 100 } },
  ];

  it('picks the smallest rect containing the point', () => {
    expect(nearestRect({ x: 50, y: 50 }, rows)).toBe('nested');
    expect(nearestRect({ x: 250, y: 50 }, rows)).toBe('outer');
  });

  it('falls back to the nearest rect within reach, and to nothing beyond it', () => {
    const apart = rows.slice(0, 2);
    expect(nearestRect({ x: 100, y: 34 }, apart)).toBe('top');
    expect(nearestRect({ x: 100, y: 37 }, apart)).toBe('nested');
    expect(nearestRect({ x: 600, y: 10 }, apart)).toBeUndefined();
  });

  it('gives each item row two keyboard stops and each end area one, top to bottom', () => {
    const stops = dropStops([
      { value: 'end', kind: 'end', rect: { top: 100, left: 0, width: 100, height: 20 } },
      { value: 'row', kind: 'item', rect: { top: 0, left: 0, width: 100, height: 40 } },
    ]);
    expect(stops.map(({ value, point }) => [value, point.y])).toEqual([
      ['row', 10],
      ['row', 30],
      ['end', 110],
    ]);
  });
});
