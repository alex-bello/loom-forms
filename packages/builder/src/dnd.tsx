import {
  KeyboardCode,
  KeyboardSensor,
  MeasuringStrategy,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DndContextProps,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import type { FormDef, FormItem } from '@loom-forms/core';
import { useCallback, useMemo, useRef, useState, type PointerEventHandler } from 'react';
import { dropKey, dropStops, nearestRect, placementFor, resolveDrop, type DragSource, type DropOver, type DropPlacement, type DropRect, type DropResult, type Point } from './drop';
import { findItem } from './model';
import { parentName } from './names';

/** Data on every draggable: what it is and how to name it in announcements. */
export interface DragData {
  source: DragSource;
  name: string;
}

/** Data on every drop area. */
export interface DropData {
  over: DropOver;
  /** The row is a section's, so its lower half means `inside`. */
  section: boolean;
}

export interface DropTarget {
  over: DropOver;
  placement: DropPlacement;
  result: DropResult;
  key: string;
}

export interface DragState {
  data: DragData;
  target?: DropTarget;
}

export const DRAG_INSTRUCTIONS =
  'To pick up an item, press Space or Enter. Use the up and down arrow keys to choose where it goes, then press Space or Enter to drop it there, or Escape to cancel.';

/** The builder announces through its own live region, so dnd-kit's stays quiet. */
const silent: Announcements = {
  onDragStart: () => undefined,
  onDragMove: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
};

const overId = (over: DropOver | undefined) => (over === undefined ? '' : over.kind === 'item' ? `item:${over.id}` : `end:${over.parent ?? ''}`);

/** Names like "new section" start a sentence with a capital. */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The announcement for a drop target: the position it would take, or why it is refused. */
export function describeDrop(def: Pick<FormDef, 'fields'>, data: DragData, result: DropResult): string {
  if (!result.ok) return sentence(`${data.name} cannot go here: ${result.reason}.`);
  if (result.unchanged) return sentence(`${data.name} would stay where it is.`);
  const siblings: readonly FormItem[] = result.parent === null ? def.fields : ((findItem(def, result.parent)?.item as { fields?: FormItem[] }).fields ?? []);
  const moving = data.source.kind === 'item' ? findItem(def, data.source.id) : undefined;
  const count = siblings.length + (moving?.parent === result.parent ? 0 : 1);
  return sentence(`${data.name}: position ${result.index + 1} of ${count} in ${parentName(def, result.parent)}.`);
}

interface BuilderDndOptions {
  definition: FormDef;
  /** A drop over a drop area, refused or not. Cancelled drags and drops elsewhere don't call it. */
  onDrop(data: DragData, result: DropResult): void;
  announce(message: string): void;
}

/**
 * Drag-and-drop for the builder: one `DndContext` over the palette and the
 * outline. The pointer picks the drop area under it; the keyboard steps
 * through every distinct drop position. Both resolve through `resolveDrop`.
 */
export function useBuilderDnd({ definition, onDrop, announce }: BuilderDndOptions) {
  const definitionRef = useRef(definition);
  definitionRef.current = definition;
  const point = useRef<Point | undefined>(undefined);
  const [drag, setDrag] = useState<DragState | null>(null);
  const current = useRef<DragState | null>(null);
  const update = (next: DragState | null) => {
    current.current = next;
    setDrag(next);
  };

  const targetFor = useCallback((data: DragData, droppable: DropData | undefined, rect: DropRect | undefined, at: Point | undefined): DropTarget | undefined => {
    if (!droppable) return undefined;
    const fraction = rect && at && rect.height > 0 ? (at.y - rect.top) / rect.height : 0;
    // Over its own row, an item stays where it is (rather than a section going "inside" itself).
    const own = data.source.kind === 'item' && droppable.over.kind === 'item' && droppable.over.id === data.source.id;
    const placement: DropPlacement = droppable.over.kind === 'end' ? 'inside' : own ? 'before' : placementFor(droppable.section, fraction);
    const result = resolveDrop(definitionRef.current, data.source, droppable.over, placement);
    return { over: droppable.over, placement, result, key: dropKey(result) };
  }, []);

  /** The drop area under the pointer (or, for the keyboard, under the dragged item's center). */
  const collisionDetection = useCallback<CollisionDetection>(({ collisionRect, droppableContainers, droppableRects, pointerCoordinates }) => {
    const at = pointerCoordinates ?? { x: collisionRect.left + collisionRect.width / 2, y: collisionRect.top + collisionRect.height / 2 };
    point.current = at;
    const candidates = droppableContainers.flatMap((container) => {
      const rect = droppableRects.get(container.id);
      return rect && !container.disabled ? [{ value: container, rect }] : [];
    });
    const hit = nearestRect(at, candidates);
    return hit ? [{ id: hit.id, data: { droppableContainer: hit, value: 0 } }] : [];
  }, []);

  /** Arrow keys jump to the next stop that changes the outcome, so no key press is wasted. */
  const coordinateGetter = useCallback<KeyboardCoordinateGetter>(
    (event, { context }) => {
      const down = event.code === KeyboardCode.Down;
      if (!down && event.code !== KeyboardCode.Up) return undefined;
      event.preventDefault();
      const state = current.current;
      const { collisionRect, droppableContainers, droppableRects } = context;
      if (!state || !collisionRect) return undefined;
      const centerY = collisionRect.top + collisionRect.height / 2;
      const candidates = droppableContainers.getEnabled().flatMap((container) => {
        const rect = droppableRects.get(container.id);
        const data = container.data.current as DropData | undefined;
        return rect && data ? [{ value: { data, rect }, rect, kind: data.over.kind }] : [];
      });
      const stops = dropStops(candidates);
      const ahead = down ? stops.filter((stop) => stop.point.y > centerY + 0.5) : stops.filter((stop) => stop.point.y < centerY - 0.5).reverse();
      for (const stop of ahead) {
        const target = targetFor(state.data, stop.value.data, stop.value.rect, stop.point);
        if (target && target.key !== state.target?.key) {
          return { x: stop.point.x - collisionRect.width / 2, y: stop.point.y - collisionRect.height / 2 };
        }
      }
      return undefined;
    },
    [targetFor],
  );

  const sensors = useSensors(
    // A short distance keeps clicks on palette entries and outline rows working.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  );

  const onDragStart = ({ active }: DragStartEvent) => {
    const data = active.data.current as DragData;
    update({ data });
    announce(`Picked up ${data.name}.`);
  };

  const onDragMove = ({ over }: DragMoveEvent) => {
    const state = current.current;
    if (!state) return;
    const target = targetFor(state.data, over?.data.current as DropData | undefined, over?.rect, point.current);
    const previous = state.target;
    if (target?.key === previous?.key && target?.placement === previous?.placement && overId(target?.over) === overId(previous?.over)) return;
    update({ ...state, target });
    if (target && target.key !== previous?.key) announce(describeDrop(definitionRef.current, state.data, target.result));
    else if (!target && previous) announce(sentence(`${state.data.name} is not over the structure.`));
  };

  const onDragEnd = ({ over }: DragEndEvent) => {
    const state = current.current;
    update(null);
    if (!state) return;
    const target = targetFor(state.data, over?.data.current as DropData | undefined, over?.rect, point.current);
    if (!target) {
      announce(`Not dropped: ${state.data.name} was not over the structure.`);
      return;
    }
    onDrop(state.data, target.result);
  };

  const onDragCancel = () => {
    const state = current.current;
    update(null);
    if (state) announce(state.data.source.kind === 'item' ? `Cancelled. ${state.data.name} stays where it was.` : 'Cancelled. Nothing was added.');
  };

  const context: DndContextProps = {
    sensors,
    collisionDetection,
    // Drop areas at the end of each list appear while dragging, so keep measuring.
    measuring: { droppable: { strategy: MeasuringStrategy.Always } },
    accessibility: { announcements: silent, screenReaderInstructions: { draggable: DRAG_INSTRUCTIONS } },
    onDragStart,
    onDragMove,
    onDragOver: onDragMove,
    onDragEnd,
    onDragCancel,
  };
  const status = useMemo(() => {
    if (!drag) return undefined;
    if (!drag.target) return { text: `Dragging ${drag.data.name}: move it over the structure.`, refused: false };
    return { text: describeDrop(definition, drag.data, drag.target.result), refused: !drag.target.result.ok };
  }, [definition, drag]);

  return { drag, context, status };
}

/** A palette entry: click to add next to the selection, or drag it onto the outline with the pointer. */
export function PaletteEntry({ source, label, name, onAdd }: { source: DragSource; label: string; name: string; onAdd(): void }) {
  const id = source.kind === 'new-field' ? `palette:field:${source.type}` : 'palette:section';
  const data: DragData = { source, name };
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, data });
  return (
    <button
      type="button"
      ref={setNodeRef}
      onPointerDown={listeners?.onPointerDown as PointerEventHandler | undefined}
      onClick={onAdd}
      data-dragging={isDragging || undefined}
    >
      {label}
    </button>
  );
}
