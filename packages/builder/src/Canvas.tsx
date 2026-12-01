import { isSection, MAX_SECTION_DEPTH, type FormDef, type FormItem } from '@loom-forms/core';
import type { ReactFieldRegistry } from '@loom-forms/react';
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import type { ItemIssue } from './issues';
import { findItem, listItems, type ParentId } from './model';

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
}

/** A readable name for an item: its label or title, falling back to its ID. */
export function itemName(item: FormItem): string {
  return (isSection(item) ? item.title : item.label) || item.id;
}

function sectionHeight(item: FormItem): number {
  return isSection(item) ? 1 + Math.max(0, ...item.fields.map(sectionHeight)) : 0;
}

/** Sections (and the root) an item can be moved into: not itself, not inside itself, not too deep. */
function moveTargets(definition: FormDef, id: string): Array<{ parent: ParentId; label: string }> {
  const location = findItem(definition, id)!;
  const height = sectionHeight(location.item);
  const inside = isSection(location.item) ? new Set(listItems(location.item).map(({ item }) => item.id)) : new Set<string>();
  const targets: Array<{ parent: ParentId; label: string }> = [{ parent: null, label: 'Form (top level)' }];
  for (const { item, depth } of listItems(definition)) {
    if (!isSection(item) || item.id === id || inside.has(item.id)) continue;
    if (depth + 1 + height > MAX_SECTION_DEPTH) continue;
    targets.push({ parent: item.id, label: `${'  '.repeat(depth)}${itemName(item)}` });
  }
  return targets;
}

/**
 * The definition as an outline. Each item is a button that selects it; the
 * selected item gets a toolbar (move up and down, move to a section,
 * duplicate, delete). Alt+↑ and Alt+↓ move the selected item.
 */
export function Canvas({ definition, registry, selectedId, issues, focusId, onSelect, onAction }: CanvasProps) {
  const root = useRef<HTMLDivElement>(null);
  const moveLabel = useId();

  useEffect(() => {
    if (!focusId) return;
    const buttons = [...(root.current?.querySelectorAll<HTMLElement>('[data-select-id]') ?? [])];
    // Falls back to the form row when the item no longer exists (for example after undo).
    const target = buttons.find((button) => button.dataset.selectId === (focusId.id ?? '')) ?? buttons[0];
    target?.focus();
  }, [focusId]);

  const rowKeys = (event: KeyboardEvent, id: string, parent: ParentId, index: number, count: number) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const to = event.key === 'ArrowUp' ? index - 1 : index + 1;
    if (to >= 0 && to < count) onAction({ kind: 'move', id, parent, index: to });
  };

  const renderItems = (items: readonly FormItem[], parent: ParentId) => (
    <ol className="lf-builder-outline">
      {items.map((item, index) => {
        const selected = item.id === selectedId;
        const itemIssues = issues.get(item.id) ?? [];
        const errors = itemIssues.filter((issue) => issue.severity === 'error').length;
        const fieldType = isSection(item) ? undefined : registry.get(item.type);
        const kind = isSection(item) ? 'Section' : (fieldType?.label ?? `Unknown type "${item.type}"`);
        const name = itemName(item);
        return (
          <li key={item.id} className="lf-builder-item" data-kind={isSection(item) ? 'section' : 'field'} data-selected={selected || undefined}>
            <div className="lf-builder-row">
              <button
                type="button"
                className="lf-builder-select"
                data-select-id={item.id}
                aria-pressed={selected}
                onClick={() => onSelect(item.id)}
                onKeyDown={(event) => rowKeys(event, item.id, parent, index, items.length)}
              >
                <span className="lf-builder-name">{name}</span>{' '}
                <span className="lf-builder-meta">
                  {kind} · <code>{item.id}</code>
                </span>
                {itemIssues.length > 0 && (
                  <span
                    className="lf-builder-badge"
                    data-severity={errors > 0 ? 'error' : 'warning'}
                    aria-label={`${itemIssues.length} ${itemIssues.length === 1 ? 'problem' : 'problems'}`}
                  >
                    {itemIssues.length}
                  </span>
                )}
                {!fieldType && !isSection(item) && <span className="lf-builder-badge" data-severity="warning">?</span>}
              </button>
              {selected && (
                <div className="lf-builder-row-actions" role="toolbar" aria-label={`Actions for ${name}`}>
                  <button type="button" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onAction({ kind: 'move', id: item.id, parent, index: index - 1 })}>
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${name} down`}
                    disabled={index === items.length - 1}
                    onClick={() => onAction({ kind: 'move', id: item.id, parent, index: index + 1 })}
                  >
                    ↓
                  </button>
                  <label className="lf-builder-move" htmlFor={moveLabel}>
                    <span className="lf-builder-sr">Move {name} to</span>
                    <select
                      id={moveLabel}
                      value=""
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value === '') return;
                        const target = value === '\u0000root' ? null : value;
                        const length = target === null ? definition.fields.length : (findItem(definition, target)?.item as { fields: FormItem[] }).fields.length;
                        onAction({ kind: 'move', id: item.id, parent: target, index: length });
                      }}
                    >
                      <option value="">Move to…</option>
                      {moveTargets(definition, item.id)
                        .filter((target) => target.parent !== parent)
                        .map((target) => (
                          <option key={target.parent ?? '\u0000root'} value={target.parent ?? '\u0000root'}>
                            {target.label}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button type="button" aria-label={`Duplicate ${name}`} onClick={() => onAction({ kind: 'duplicate', id: item.id })}>
                    Duplicate
                  </button>
                  <button type="button" aria-label={`Delete ${name}`} onClick={() => onAction({ kind: 'remove', id: item.id })}>
                    Delete
                  </button>
                </div>
              )}
            </div>
            {isSection(item) &&
              (item.fields.length > 0 ? renderItems(item.fields, item.id) : <p className="lf-builder-empty">Empty section: select it and add items from the palette.</p>)}
          </li>
        );
      })}
    </ol>
  );

  const formIssues = issues.get('') ?? [];
  return (
    <div className="lf-builder-canvas" ref={root}>
      <button
        type="button"
        className="lf-builder-select lf-builder-form-row"
        data-select-id=""
        aria-pressed={selectedId === null}
        onClick={() => onSelect(null)}
      >
        <span className="lf-builder-name">{definition.title || definition.id}</span>{' '}
        <span className="lf-builder-meta">Form settings</span>
        {formIssues.length > 0 && (
          <span className="lf-builder-badge" data-severity="error" aria-label={`${formIssues.length} ${formIssues.length === 1 ? 'problem' : 'problems'}`}>
            {formIssues.length}
          </span>
        )}
      </button>
      {definition.fields.length > 0 ? renderItems(definition.fields, null) : <p className="lf-builder-empty">No fields yet: add one from the palette.</p>}
    </div>
  );
}
