import { isContainer, type FormDef, type FormItem } from '@loom-forms/core';
import { describeProblem, findItem, placementProblem, problemCode, type BuilderErrorCode, type BuilderProblem, type ParentId } from './model';

/**
 * Drag-and-drop resolution, free of React and of any drag library: where a
 * drop would put the dragged item, or why it cannot go there. The builder's
 * drag-and-drop calls this on every move (to show and announce the target)
 * and on the drop, then applies the result with one `insertItem` or
 * `moveItem`.
 */

/**
 * What is being dragged: an existing item, or a new one from the palette. New
 * sections and repeating groups have their own kinds, so a custom field type
 * named "section" or "repeat" still adds a field.
 */
export type DragSource = { kind: 'item'; id: string } | { kind: 'new-field'; type: string } | { kind: 'new-section' } | { kind: 'new-step' } | { kind: 'new-repeat' };

/** What it is over: an item's row, or the end of a list (the root's, a section's or a repeating group's). */
export type DropOver = { kind: 'item'; id: string } | { kind: 'end'; parent: ParentId };

/** Where on an item's row: before it, after it, or (for a section or repeating group) inside it, first. */
export type DropPlacement = 'before' | 'after' | 'inside';

export type DropResult =
  | {
      ok: true;
      parent: ParentId;
      /** Position in the target list, counted the way `moveItem` counts it (after the item is taken out). */
      index: number;
      /** The item would end up where it already is. */
      unchanged: boolean;
    }
  | {
      ok: false;
      code: BuilderErrorCode;
      /** The English text; the builder shows `BuilderMessages.problem(problem)` instead. */
      reason: string;
      problem: BuilderProblem;
    };

const refuse = (problem: BuilderProblem): DropResult => ({ ok: false, code: problemCode(problem), reason: describeProblem(problem), problem });

/** `before` in the upper half of a row; below that, `after` a field or `inside` a section or repeating group. */
export function placementFor(container: boolean, fraction: number): DropPlacement {
  if (fraction < 0.5) return 'before';
  return container ? 'inside' : 'after';
}

/** The shape of a new item, for the nesting checks: only containment matters. */
const NEW_ITEMS: Record<Exclude<DragSource['kind'], 'item'>, FormItem> = {
  'new-field': { id: 'new', type: 'text' },
  'new-section': { kind: 'section', id: 'new', fields: [] },
  'new-step': { kind: 'step', id: 'new', title: 'New', fields: [] },
  'new-repeat': { kind: 'repeat', id: 'new', fields: [] },
};

/**
 * Resolves a drop to `{ parent, index }`, or refuses it with a reason:
 * an unknown item or target, `inside` a field, a section or repeating group
 * into itself or anything inside it, a step anywhere but the top level, a
 * repeating group inside another one, or nesting deeper than `MAX_SECTION_DEPTH`.
 */
export function resolveDrop(
  def: Pick<FormDef, 'fields'>,
  active: DragSource,
  over: DropOver | null | undefined,
  placement: DropPlacement = 'before',
): DropResult {
  if (!over) return refuse({ kind: 'nowhere' });
  const moving = active.kind === 'item' ? findItem(def, active.id) : undefined;
  if (active.kind === 'item' && !moving) return refuse({ kind: 'no-item', id: active.id });

  let parent: ParentId;
  let index: number;
  if (over.kind === 'end') {
    parent = over.parent;
    if (parent === null) {
      index = def.fields.length;
    } else {
      const container = findItem(def, parent);
      if (!container) return refuse({ kind: 'no-section', id: parent });
      if (!isContainer(container.item)) return refuse({ kind: 'not-a-section', id: parent });
      index = container.item.fields.length;
    }
  } else {
    const target = findItem(def, over.id);
    if (!target) return refuse({ kind: 'no-item', id: over.id });
    if (placement === 'inside') {
      if (!isContainer(target.item)) return refuse({ kind: 'not-a-section', id: over.id });
      parent = target.item.id;
      index = 0;
    } else {
      parent = target.parent;
      index = target.index + (placement === 'after' ? 1 : 0);
    }
  }

  if (moving && isContainer(moving.item) && parent !== null && (parent === moving.item.id || findItem(moving.item, parent))) {
    return refuse({ kind: 'into-own-tree' });
  }
  const problem = placementProblem(def, moving ? moving.item : NEW_ITEMS[active.kind as keyof typeof NEW_ITEMS], parent);
  if (problem) return refuse(problem);

  let unchanged = false;
  if (moving && moving.parent === parent) {
    if (moving.index < index) index -= 1;
    unchanged = index === moving.index;
  }
  return { ok: true, parent, index, unchanged };
}

/** A key that is equal for drops with the same outcome, so repeated positions can be skipped. */
export function dropKey(result: DropResult): string {
  return result.ok ? `ok:${result.parent ?? ''}:${result.index}` : `no:${JSON.stringify(result.problem)}`;
}

// ---- Geometry, for pointer hit-testing and keyboard steps ----

export interface DropRect {
  top: number;
  left: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}

function distance(point: Point, rect: DropRect): number {
  const dx = Math.max(rect.left - point.x, 0, point.x - (rect.left + rect.width));
  const dy = Math.max(rect.top - point.y, 0, point.y - (rect.top + rect.height));
  return Math.hypot(dx, dy);
}

/**
 * The candidate whose rect contains the point (the smallest, if several do),
 * else the nearest one within `reach` pixels.
 */
export function nearestRect<T>(point: Point, candidates: ReadonlyArray<{ value: T; rect: DropRect }>, reach = 24): T | undefined {
  let best: { value: T; distance: number; area: number } | undefined;
  for (const { value, rect } of candidates) {
    const d = distance(point, rect);
    const area = rect.width * rect.height;
    if (d > reach) continue;
    if (!best || d < best.distance || (d === best.distance && area < best.area)) best = { value, distance: d, area };
  }
  return best?.value;
}

/**
 * Points a keyboard drag can stop at, top to bottom: a quarter and three
 * quarters down each item row (before, and after or inside), and the middle
 * of each end-of-list area.
 */
export function dropStops<T>(candidates: ReadonlyArray<{ value: T; rect: DropRect; kind: DropOver['kind'] }>): Array<{ value: T; point: Point }> {
  const stops: Array<{ value: T; point: Point }> = [];
  for (const { value, rect, kind } of candidates) {
    const x = rect.left + rect.width / 2;
    const fractions = kind === 'item' ? [0.25, 0.75] : [0.5];
    for (const fraction of fractions) stops.push({ value, point: { x, y: rect.top + rect.height * fraction } });
  }
  return stops.sort((a, b) => a.point.y - b.point.y);
}
