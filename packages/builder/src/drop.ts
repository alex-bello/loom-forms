import { isSection, MAX_SECTION_DEPTH, type FormDef } from '@loom-forms/core';
import { findItem, sectionHeight, type BuilderErrorCode, type ParentId } from './model';

/**
 * Drag-and-drop resolution, free of React and of any drag library: where a
 * drop would put the dragged item, or why it cannot go there. The builder's
 * drag-and-drop calls this on every move (to show and announce the target)
 * and on the drop, then applies the result with one `insertItem` or
 * `moveItem`.
 */

/** What is being dragged: an existing item, or a new one from the palette. */
export type DragSource = { kind: 'item'; id: string } | { kind: 'new-field'; type: string } | { kind: 'new-section' };

/** What it is over: an item's row, or the end of a list (the root's or a section's). */
export type DropOver = { kind: 'item'; id: string } | { kind: 'end'; parent: ParentId };

/** Where on an item's row: before it, after it, or (for a section) inside it, first. */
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
  | { ok: false; code: BuilderErrorCode; reason: string };

const refuse = (code: BuilderErrorCode, reason: string): DropResult => ({ ok: false, code, reason });

/** `before` in the upper half of a row; below that, `after` a field or `inside` a section. */
export function placementFor(section: boolean, fraction: number): DropPlacement {
  if (fraction < 0.5) return 'before';
  return section ? 'inside' : 'after';
}

/**
 * Resolves a drop to `{ parent, index }`, or refuses it with a reason:
 * an unknown item or target, `inside` a field, a section into itself or a
 * section inside it, or nesting deeper than `MAX_SECTION_DEPTH`.
 */
export function resolveDrop(
  def: Pick<FormDef, 'fields'>,
  active: DragSource,
  over: DropOver | null | undefined,
  placement: DropPlacement = 'before',
): DropResult {
  if (!over) return refuse('unknown-item', 'There is nowhere to drop it here');
  const moving = active.kind === 'item' ? findItem(def, active.id) : undefined;
  if (active.kind === 'item' && !moving) return refuse('unknown-item', `No item "${active.id}"`);

  let parent: ParentId;
  let index: number;
  if (over.kind === 'end') {
    parent = over.parent;
    if (parent === null) {
      index = def.fields.length;
    } else {
      const section = findItem(def, parent);
      if (!section) return refuse('unknown-item', `No section "${parent}"`);
      if (!isSection(section.item)) return refuse('not-a-section', `"${parent}" is a field, not a section`);
      index = section.item.fields.length;
    }
  } else {
    const target = findItem(def, over.id);
    if (!target) return refuse('unknown-item', `No item "${over.id}"`);
    if (placement === 'inside') {
      if (!isSection(target.item)) return refuse('not-a-section', `"${over.id}" is a field, not a section`);
      parent = target.item.id;
      index = 0;
    } else {
      parent = target.parent;
      index = target.index + (placement === 'after' ? 1 : 0);
    }
  }

  if (moving && isSection(moving.item) && parent !== null && (parent === moving.item.id || findItem(moving.item, parent))) {
    return refuse('into-itself', 'A section cannot go inside itself or a section inside it');
  }
  const height = moving ? sectionHeight(moving.item) : active.kind === 'new-section' ? 1 : 0;
  const depth = parent === null ? 0 : findItem(def, parent)!.depth + 1;
  if (depth + height > MAX_SECTION_DEPTH) return refuse('too-deep', `Sections may nest at most ${MAX_SECTION_DEPTH} levels deep`);

  let unchanged = false;
  if (moving && moving.parent === parent) {
    if (moving.index < index) index -= 1;
    unchanged = index === moving.index;
  }
  return { ok: true, parent, index, unchanged };
}

/** A key that is equal for drops with the same outcome, so repeated positions can be skipped. */
export function dropKey(result: DropResult): string {
  return result.ok ? `ok:${result.parent ?? ''}:${result.index}` : `no:${result.reason}`;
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
