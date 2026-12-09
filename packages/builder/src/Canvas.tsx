import { useDraggable, useDroppable } from '@dnd-kit/core';
import { isContainer, isRepeat, isSection, isStep, type FormDef, type FormItem } from '@loom-forms/core';
import type { ReactFieldRegistry } from '@loom-forms/react';
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEventHandler } from 'react';
import type { DragData, DragState, DropData } from './dnd';
import type { ItemIssue } from './issues';
import { findItem, listItems, placementProblem, type ParentId } from './model';
import { useBuilderMessages, type BuilderMessages } from './messages';
import { itemName, parentName } from './names';

export type CanvasAction =
  | { kind: 'move'; id: string; parent: ParentId; index: number }
  | { kind: 'duplicate'; id: string }
  | { kind: 'remove'; id: string };

export interface CanvasProps {
  definition: FormDef;
  registry: ReactFieldRegistry;
  selectedId: string | null;
  issues: ReadonlyMap<string, readonly ItemIssue[]>;
  /** An item to move keyboard focus to after the next render. */
  focusId: { id: string | null; request: number } | undefined;
  onSelect(id: string | null): void;
  onAction(action: CanvasAction): void;
  /** The drag in progress, if any: shows drop areas and the drop indicator. */
  drag?: DragState | null;
  /** What dropping now would do, shown above the outline while dragging. */
  dropStatus?: { text: string; refused: boolean };
}

type OutlineContext = Pick<CanvasProps, 'definition' | 'registry' | 'selectedId' | 'issues' | 'onSelect' | 'onAction' | 'drag'> & {
  moveLabel: string;
  messages: BuilderMessages;
};

/**
 * Sections and repeating groups (and the root) an item can be moved into: not
 * itself, not inside itself, not a repeating group into another, not too deep.
 */
function moveTargets(definition: FormDef, id: string, messages: BuilderMessages): Array<{ parent: ParentId; label: string }> {
  const location = findItem(definition, id)!;
  const inside = isContainer(location.item) ? new Set(listItems(location.item).map(({ item }) => item.id)) : new Set<string>();
  const targets: Array<{ parent: ParentId; label: string }> = placementProblem(definition, location.item, null) ? [] : [{ parent: null, label: messages.topLevel }];
  for (const { item, depth } of listItems(definition)) {
    if (!isContainer(item) || item.id === id || inside.has(item.id)) continue;
    if (placementProblem(definition, location.item, item.id)) continue;
    // Groups are named like the destination in announcements, so "Children" the group and "Children" a section differ.
    const name = isRepeat(item) ? messages.inRepeat(itemName(item)) : isStep(item) ? messages.inStep(itemName(item)) : itemName(item);
    targets.push({ parent: item.id, label: `${'  '.repeat(depth)}${name}` });
  }
  return targets;
}

/**
 * A drop area at the end of a list. It always takes up its space (and is only
 * visible while dragging), so starting a drag never shifts the rows. For an
 * empty section or form it is the visible empty-state message.
 */
function EndZone({ parent, label, ctx, as: Tag }: { parent: ParentId; label: string; ctx: OutlineContext; as: 'li' | 'p' }) {
  const data: DropData = { over: { kind: 'end', parent }, section: false };
  const { setNodeRef } = useDroppable({ id: `end:${parent ?? ''}`, data });
  const target = ctx.drag?.target;
  const here = target?.over.kind === 'end' && target.over.parent === parent;
  return (
    <Tag
      ref={setNodeRef as (node: HTMLElement | null) => void}
      className="lf-builder-empty lf-builder-drop-end"
      data-drop={here ? 'inside' : undefined}
      data-drop-refused={(here && !target.result.ok) || undefined}
      aria-hidden={Tag === 'li' || undefined}
    >
      {label}
    </Tag>
  );
}

const ROOT = '\u0000root';

/**
 * "Move to…": choose a destination, then press Move. Choosing alone does
 * nothing, because on some systems the arrow keys change a closed dropdown's
 * value as you browse it (WCAG 3.2.2, On Input).
 */
function MoveTo({ item, parent, ctx }: { item: FormItem; parent: ParentId; ctx: OutlineContext }) {
  const { definition, onAction, moveLabel, messages } = ctx;
  const [destination, setDestination] = useState('');
  const name = itemName(item);
  const move = () => {
    if (destination === '') return;
    const target = destination === ROOT ? null : destination;
    const length = target === null ? definition.fields.length : (findItem(definition, target)?.item as { fields: FormItem[] }).fields.length;
    onAction({ kind: 'move', id: item.id, parent: target, index: length });
  };
  return (
    <>
      <label className="lf-builder-move" htmlFor={moveLabel}>
        <span className="lf-builder-sr">{messages.moveTo(name)}</span>
        <select id={moveLabel} value={destination} onChange={(event) => setDestination(event.target.value)}>
          <option value="">{messages.moveToPlaceholder}</option>
          {moveTargets(definition, item.id, messages)
            .filter((option) => option.parent !== parent)
            .map((option) => (
              <option key={option.parent ?? ROOT} value={option.parent ?? ROOT}>
                {option.label}
              </option>
            ))}
        </select>
      </label>
      <button type="button" disabled={destination === ''} onClick={move}>
        {messages.moveApply}
      </button>
    </>
  );
}

function OutlineList({ items, parent, ctx }: { items: readonly FormItem[]; parent: ParentId; ctx: OutlineContext }) {
  return (
    <ol className="lf-builder-outline">
      {items.map((item, index) => (
        <OutlineItem key={item.id} item={item} parent={parent} index={index} count={items.length} ctx={ctx} />
      ))}
      <EndZone as="li" parent={parent} label={ctx.messages.endOf(parentName(ctx.definition, parent, ctx.messages))} ctx={ctx} />
    </ol>
  );
}

function OutlineItem({ item, parent, index, count, ctx }: { item: FormItem; parent: ParentId; index: number; count: number; ctx: OutlineContext }) {
  const { definition, registry, selectedId, issues, onSelect, onAction, messages } = ctx;
  const selected = item.id === selectedId;
  const itemIssues = issues.get(item.id) ?? [];
  const errors = itemIssues.filter((issue) => issue.severity === 'error').length;
  const fieldType = isContainer(item) ? undefined : registry.get(item.type);
  const kind = isSection(item)
    ? messages.section
    : isStep(item)
      ? messages.step
      : isRepeat(item)
        ? messages.repeat
        : fieldType
          ? messages.typeLabel(fieldType.type, fieldType.label)
          : messages.unknownType(item.type);
  const name = itemName(item);

  const dragData: DragData = { source: { kind: 'item', id: item.id }, name };
  const dropData: DropData = { over: { kind: 'item', id: item.id }, section: isContainer(item) };
  const { attributes, listeners, setNodeRef: setDragRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: `item:${item.id}`,
    data: dragData,
    attributes: { roleDescription: messages.draggable },
  });
  const { setNodeRef: setDropRef } = useDroppable({ id: `item:${item.id}`, data: dropData });
  const rowRef = useCallback(
    (node: HTMLElement | null) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef],
  );
  const target = ctx.drag?.target;
  const here = target?.over.kind === 'item' && target.over.id === item.id;

  const rowKeys = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const to = event.key === 'ArrowUp' ? index - 1 : index + 1;
    if (to >= 0 && to < count) onAction({ kind: 'move', id: item.id, parent, index: to });
  };

  return (
    <li className="lf-builder-item" data-kind={isSection(item) ? 'section' : isStep(item) ? 'step' : isRepeat(item) ? 'repeat' : 'field'} data-selected={selected || undefined} data-dragging={isDragging || undefined}>
      <div className="lf-builder-row" ref={rowRef} data-drop={here ? target.placement : undefined} data-drop-refused={(here && !target.result.ok) || undefined}>
        <button type="button" className="lf-builder-handle" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={messages.drag(name)}>
          <span aria-hidden="true">⠿</span>
        </button>
        <button
          type="button"
          className="lf-builder-select"
          data-select-id={item.id}
          aria-pressed={selected}
          onClick={() => onSelect(item.id)}
          onKeyDown={rowKeys}
          onPointerDown={listeners?.onPointerDown as PointerEventHandler | undefined}
        >
          <span className="lf-builder-name">{name}</span>{' '}
          <span className="lf-builder-meta">
            {kind} · <code>{item.id}</code>
          </span>
          {itemIssues.length > 0 && (
            <span
              className="lf-builder-badge"
              data-severity={errors > 0 ? 'error' : 'warning'}
              aria-label={messages.problems(itemIssues.length)}
            >
              {itemIssues.length}
            </span>
          )}
          {!fieldType && !isContainer(item) && <span className="lf-builder-badge" data-severity="warning">?</span>}
        </button>
        {selected && (
          <div className="lf-builder-row-actions" role="toolbar" aria-label={messages.itemActions(name)}>
            <button type="button" aria-label={messages.moveUp(name)} disabled={index === 0} onClick={() => onAction({ kind: 'move', id: item.id, parent, index: index - 1 })}>
              ↑
            </button>
            <button type="button" aria-label={messages.moveDown(name)} disabled={index === count - 1} onClick={() => onAction({ kind: 'move', id: item.id, parent, index: index + 1 })}>
              ↓
            </button>
            <MoveTo item={item} parent={parent} ctx={ctx} />
            <button type="button" aria-label={messages.duplicateItem(name)} onClick={() => onAction({ kind: 'duplicate', id: item.id })}>
              {messages.duplicate}
            </button>
            <button type="button" aria-label={messages.deleteItem(name)} onClick={() => onAction({ kind: 'remove', id: item.id })}>
              {messages.delete}
            </button>
          </div>
        )}
      </div>
      {isContainer(item) &&
        (item.fields.length > 0 ? (
          <OutlineList items={item.fields} parent={item.id} ctx={ctx} />
        ) : (
          <EndZone as="p" parent={item.id} label={isRepeat(item) ? messages.emptyRepeat : isStep(item) ? messages.emptyStep : messages.emptySection} ctx={ctx} />
        ))}
    </li>
  );
}

/**
 * The definition as an outline. Each item is a button that selects it; the
 * selected item gets a toolbar (move up and down, move to a section or
 * repeating group, duplicate, delete). Alt+↑ and Alt+↓ move the selected item. Each row also
 * has a drag handle: drag it with the pointer, or press Space or Enter on it
 * and move with the arrow keys.
 */
export function Canvas({ definition, registry, selectedId, issues, focusId, onSelect, onAction, drag, dropStatus }: CanvasProps) {
  const root = useRef<HTMLDivElement>(null);
  const moveLabel = useId();
  const messages = useBuilderMessages();

  useEffect(() => {
    if (!focusId) return;
    const buttons = [...(root.current?.querySelectorAll<HTMLElement>('[data-select-id]') ?? [])];
    // Falls back to the form row when the item no longer exists (for example after undo).
    const target = buttons.find((button) => button.dataset.selectId === (focusId.id ?? '')) ?? buttons[0];
    target?.focus();
  }, [focusId]);

  const ctx: OutlineContext = { definition, registry, selectedId, issues, onSelect, onAction, drag, moveLabel, messages };
  const formIssues = issues.get('') ?? [];
  return (
    <div className="lf-builder-canvas" ref={root} data-dragging={drag ? true : undefined}>
      <button
        type="button"
        className="lf-builder-select lf-builder-form-row"
        data-select-id=""
        aria-pressed={selectedId === null}
        onClick={() => onSelect(null)}
      >
        <span className="lf-builder-name">{definition.title || definition.id}</span>{' '}
        <span className="lf-builder-meta">{messages.formSettings}</span>
        {formIssues.length > 0 && (
          <span className="lf-builder-badge" data-severity="error" aria-label={messages.problems(formIssues.length)}>
            {formIssues.length}
          </span>
        )}
      </button>
      {definition.fields.length > 0 ? (
        <OutlineList items={definition.fields} parent={null} ctx={ctx} />
      ) : (
        <EndZone as="p" parent={null} label={messages.emptyForm} ctx={ctx} />
      )}
      {/* Below the outline, so it appearing doesn't move any drop area. */}
      {dropStatus && (
        <p className="lf-builder-drop-status" data-refused={dropStatus.refused || undefined}>
          {dropStatus.text}
        </p>
      )}
    </div>
  );
}
