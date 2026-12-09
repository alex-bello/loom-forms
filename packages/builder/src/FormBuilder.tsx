import { DndContext, DragOverlay } from '@dnd-kit/core';
import { isContainer, isRepeat, isStep, parseFormDef, type FormDef } from '@loom-forms/core';
import { defaultRegistry, Form, useLoomFormsContext, type FormComponents, type ReactFieldRegistry } from '@loom-forms/react';
import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Canvas, type CanvasAction } from './Canvas';
import { PaletteEntry, useBuilderDnd, type DragData } from './dnd';
import type { DragSource, DropResult } from './drop';
import { defaultExtensions, type BuilderExtensions } from './extensions';
import { useBuilderHistory } from './history';
import { issuesByItem } from './issues';
import { JsonView } from './JsonView';
import { BuilderMessagesProvider, resolveBuilderMessages, type BuilderMessages } from './messages';
import {
  BuilderError,
  createField,
  createRepeat,
  createSection,
  createStep,
  duplicateItem,
  findItem,
  insertItem,
  moveItem,
  removeItem,
  valuePathChanges,
  type ParentId,
  type ValuePathChange,
} from './model';
import { itemName, parentName } from './names';
import { PropertyPanel } from './PropertyPanel';

/** What a palette entry adds: a field of a registered type, a section, a step or a repeating group. */
type NewItemSource = Exclude<DragSource, { kind: 'item' }>;

export interface FormBuilderProps {
  /** The definition being edited. The builder is controlled: it never keeps its own copy. */
  definition: FormDef;
  /**
   * Called with a new definition after every edit, including definitions
   * that `checkDefinition` reports problems with (the builder shows them).
   */
  onChange(definition: FormDef): void;
  /** Field types for the palette and preview. Defaults to the provider's registry, then the built-ins. */
  registry?: ReactFieldRegistry;
  /** Layout components for the preview, merged over the provider's. */
  components?: Partial<FormComponents>;
  /** Builder options per field type (custom property editors, initial props), merged over the built-in ones. */
  extensions?: BuilderExtensions;
  /**
   * Overrides of the builder's English text and announcements (see
   * `BuilderMessages`). The forms inside it use `<LoomFormsProvider messages>`.
   * Keep the object stable (a constant or `useMemo`).
   */
  messages?: Partial<BuilderMessages>;
  className?: string;
}

type Tab = 'preview' | 'json';

/** Types the property panel's own forms use; a host's overrides of them are honored. */
const PANEL_TYPES = ['text', 'textarea', 'number', 'checkbox', 'select'];

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * A visual editor for form definitions: a palette of the registry's field
 * types, an outline of fields, sections and repeating groups, a property panel generated from
 * each type's `propsSchema`, a live preview through `<Form>`, and a JSON view
 * with import and export. Everything works with buttons and the keyboard.
 */
export function FormBuilder({
  definition,
  onChange,
  registry: registryProp,
  components: componentsProp,
  extensions: extensionsProp,
  messages: messagesProp,
  className,
}: FormBuilderProps) {
  const context = useLoomFormsContext();
  const messages = useMemo(() => resolveBuilderMessages(messagesProp), [messagesProp]);
  const registry = registryProp ?? context.registry ?? defaultRegistry;
  const components = useMemo(() => ({ ...context.components, ...componentsProp }), [context.components, componentsProp]);
  const panelRegistry = useMemo(
    () => defaultRegistry.with(...PANEL_TYPES.flatMap((type) => registry.get(type) ?? [])),
    [registry],
  );
  const extensions = useMemo(() => ({ ...defaultExtensions, ...extensionsProp }), [extensionsProp]);
  const history = useBuilderHistory(definition, onChange);

  const [selection, setSelection] = useState<{ id: string | null; token: number }>({ id: null, token: 0 });
  const [focusId, setFocusId] = useState<{ id: string | null; request: number }>();
  const [announcement, setAnnouncement] = useState('');
  const [tab, setTab] = useState<Tab>('preview');
  const tabsId = useId();
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  /** The tabs pattern: arrows (and Home, End) move between tabs and select them; Tab moves on to the panel. */
  const onTabKey = (event: KeyboardEvent) => {
    const order: Tab[] = ['preview', 'json'];
    const index = order.indexOf(tab);
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowDown' ? order[(index + 1) % order.length]
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? order[(index + order.length - 1) % order.length]
      : event.key === 'Home' ? order[0]
      : event.key === 'End' ? order[order.length - 1]
      : undefined;
    if (!next) return;
    event.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  };
  const [error, setError] = useState<string>();
  /** Value paths the last move changed, shown with the moved item until the selection or history moves on. */
  const [moveNote, setMoveNote] = useState<{ id: string; epoch: number; changes: ValuePathChange[] }>();

  // A selection that no longer exists (after undo or an import) falls back to the form.
  const selectedId = selection.id !== null && findItem(definition, selection.id) ? selection.id : null;
  const issues = useMemo(() => issuesByItem(definition, registry), [definition, registry]);

  // The preview shows the last definition that passes the schema, so a half-finished edit never breaks it.
  const lastValid = useRef<{ definition: FormDef; revision: number }>({ definition, revision: 0 });
  const valid = useMemo(() => parseFormDef(definition).success, [definition]);
  if (valid && lastValid.current.definition !== definition) {
    lastValid.current = { definition, revision: lastValid.current.revision + 1 };
  }

  const select = useCallback((id: string | null, focus = false) => {
    setSelection((current) => ({ id, token: current.token + 1 }));
    if (focus) setFocusId((current) => ({ id, request: (current?.request ?? 0) + 1 }));
  }, []);

  /** Runs a model edit, reporting refusals instead of throwing. Returns whether it was applied. */
  const apply = (run: () => FormDef, message: string, focus?: string | null): boolean => {
    try {
      const next = run();
      history.commit(next);
      // Any other edit ends a move's note; `move` sets a new one after this.
      setMoveNote(undefined);
      setError(undefined);
      setAnnouncement(message);
      if (focus !== undefined) select(focus, true);
      return true;
    } catch (cause) {
      const text = cause instanceof BuilderError ? messages.problem(cause.problem) : String(cause);
      setError(text);
      setAnnouncement(messages.notDone(text));
      return false;
    }
  };

  /** A new item for a palette entry. Sources keep field types named "section" or "repeat" apart from new containers. */
  const newItem = (source: NewItemSource) =>
    source.kind === 'new-section'
      ? createSection(definition, messages.section)
      : source.kind === 'new-step'
        ? createStep(definition, messages.step)
        : source.kind === 'new-repeat'
        ? createRepeat(definition, messages.repeat)
        : newField(source.type);

  const newField = (type: string) => {
    const fieldType = registry.get(type);
    const extension = extensions[type];
    const initialProps = typeof extension?.initialProps === 'function' ? extension.initialProps(messages) : extension?.initialProps;
    return createField(definition, type, registry, {
      ...(initialProps ? { initialProps } : {}),
      ...(fieldType ? { label: messages.typeLabel(type, fieldType.label) } : {}),
    });
  };

  const add = (source: NewItemSource) => {
    const item = newItem(source);
    const location = selectedId === null ? undefined : findItem(definition, selectedId);
    let parent: ParentId = null;
    let index = definition.fields.length;
    if (isStep(item)) {
      // Steps only go at the top level: after the selected item's top-level ancestor.
      let top = location;
      while (top && top.parent !== null) top = findItem(definition, top.parent);
      if (top) index = top.index + 1;
    } else if (location && isContainer(location.item)) {
      parent = location.item.id;
      index = location.item.fields.length;
    } else if (location) {
      parent = location.parent;
      index = location.index + 1;
    }
    if (definition.layout === 'wizard' && parent === null && !isStep(item)) {
      // A wizard holds only steps at the top level: a field goes to the end of the last step, if there is one.
      const last = [...definition.fields].reverse().find(isStep);
      if (last) {
        parent = last.id;
        index = last.fields.length;
      }
    }
    apply(() => insertItem(definition, item, parent, index), messages.added(itemName(item), parentName(definition, parent, messages)), item.id);
  };

  /** Moves an item, noting any value paths that change (fields into or out of a repeating group). */
  const move = (id: string, parent: ParentId, index: number, message: string, focus?: string) => {
    let changes: ValuePathChange[] = [];
    const applied = apply(
      () => {
        const next = moveItem(definition, id, parent, index);
        changes = valuePathChanges(definition, next);
        return next;
      },
      message,
      focus,
    );
    // The move is a commit, not an outside change, so the epoch stays as it is.
    if (applied) setMoveNote(changes.length > 0 ? { id, epoch: history.epoch, changes } : undefined);
    return applied;
  };

  const onAction = (action: CanvasAction) => {
    const location = findItem(definition, action.id);
    if (!location) return;
    const name = itemName(location.item);
    if (action.kind === 'move') {
      move(action.id, action.parent, action.index, messages.moved(name, action.index + 1, parentName(definition, action.parent, messages)), action.id);
    } else if (action.kind === 'duplicate') {
      let copyId = '';
      apply(
        () => {
          const result = duplicateItem(definition, action.id);
          copyId = result.id;
          return result.definition;
        },
        messages.duplicated(name),
      );
      if (copyId) select(copyId, true);
    } else {
      const siblings = location.parent === null ? definition.fields : (findItem(definition, location.parent)!.item as { fields: FormDef['fields'] }).fields;
      const neighbour = siblings[location.index + 1] ?? siblings[location.index - 1];
      apply(() => removeItem(definition, action.id), messages.deleted(name), neighbour?.id ?? location.parent);
    }
  };

  /** A drop is one `insertItem` or `moveItem`, so it is one undo step; a refused one changes nothing. */
  const onDrop = (data: DragData, result: DropResult) => {
    if (!result.ok) {
      const reason = messages.problem(result.problem);
      setError(reason);
      setAnnouncement(messages.notDropped(reason));
      return;
    }
    const { parent, index } = result;
    const where = parentName(definition, parent, messages);
    if (data.source.kind === 'item') {
      const { id } = data.source;
      if (result.unchanged) {
        setAnnouncement(messages.droppedInPlace(data.name));
        return;
      }
      if (move(id, parent, index, messages.moved(data.name, index + 1, where))) select(id);
      return;
    }
    const item = newItem(data.source);
    if (apply(() => insertItem(definition, item, parent, index), messages.addedAt(itemName(item), index + 1, where))) select(item.id);
  };
  const dnd = useBuilderDnd({ definition, onDrop, announce: setAnnouncement, messages });

  const onKeyDown = (event: KeyboardEvent) => {
    if (isEditable(event.target) || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    const run = key === 'z' && !event.shiftKey ? history.undo : (key === 'z' && event.shiftKey) || key === 'y' ? history.redo : undefined;
    if (!run) return;
    event.preventDefault();
    run();
    // The focused item may be gone after undo; keep focus in the outline so the next shortcut still reaches the builder.
    setFocusId((current) => ({ id: selectedId, request: (current?.request ?? 0) + 1 }));
  };

  return (
    <BuilderMessagesProvider messages={messages}>
      <div className={`lf-builder ${className ?? ''}`.trim()} onKeyDown={onKeyDown}>
        <div className="lf-builder-toolbar" role="toolbar" aria-label={messages.historyToolbar}>
          <button type="button" onClick={history.undo} disabled={!history.canUndo} aria-keyshortcuts="Control+Z Meta+Z">
            {messages.undo}
          </button>
          <button type="button" onClick={history.redo} disabled={!history.canRedo} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z">
            {messages.redo}
          </button>
          {error && (
            <p className="lf-builder-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <DndContext {...dnd.context}>
          <div className="lf-builder-main">
            <section className="lf-builder-palette" aria-label={messages.palette}>
              <h3>{messages.paletteHeading}</h3>
              <ul>
                {registry.list().map((fieldType) => {
                  const label = messages.typeLabel(fieldType.type, fieldType.label);
                  return (
                    <li key={fieldType.type}>
                      <PaletteEntry
                        source={{ kind: 'new-field', type: fieldType.type }}
                        label={label}
                        name={messages.newField(label)}
                        onAdd={() => add({ kind: 'new-field', type: fieldType.type })}
                      />
                    </li>
                  );
                })}
                <li>
                  <PaletteEntry source={{ kind: 'new-section' }} label={messages.section} name={messages.newSection} onAdd={() => add({ kind: 'new-section' })} />
                </li>
                <li>
                  <PaletteEntry source={{ kind: 'new-step' }} label={messages.step} name={messages.newStep} onAdd={() => add({ kind: 'new-step' })} />
                </li>
                <li>
                  <PaletteEntry source={{ kind: 'new-repeat' }} label={messages.repeat} name={messages.newRepeat} onAdd={() => add({ kind: 'new-repeat' })} />
                </li>
              </ul>
              <p className="lf-builder-hint">
                {(() => {
                  const selected = selectedId === null ? undefined : findItem(definition, selectedId)!.item;
                  if (!selected) return messages.addHintForm;
                  if (isRepeat(selected)) return messages.addHintRepeat;
                  if (isStep(selected)) return messages.addHintStep;
                  return isContainer(selected) ? messages.addHintSection : messages.addHintField;
                })()}{' '}
                {messages.dragHint}
              </p>
            </section>

            <section className="lf-builder-structure" aria-label={messages.structure}>
              <h3>{messages.structure}</h3>
              <Canvas
                definition={definition}
                registry={registry}
                selectedId={selectedId}
                issues={issues}
                focusId={focusId}
                onSelect={(id) => {
                  if (id !== moveNote?.id) setMoveNote(undefined);
                  select(id);
                }}
                onAction={onAction}
                drag={dnd.drag}
                dropStatus={dnd.status}
              />
            </section>

            <section className="lf-builder-panel" aria-label={messages.properties}>
              <PropertyPanel
                definition={definition}
                selectedId={selectedId}
                selectionToken={selection.token}
                epoch={history.epoch}
                registry={registry}
                panelRegistry={panelRegistry}
                extensions={extensions}
                issues={issues}
                commit={history.commit}
                movedValues={moveNote && moveNote.id === selectedId && moveNote.epoch === history.epoch ? moveNote.changes : undefined}
                onAnnounce={setAnnouncement}
                onRenamed={(id) => setSelection((current) => ({ ...current, id }))}
              />
            </section>

            <section className="lf-builder-output" aria-label={messages.output}>
              <div className="lf-builder-tabs" role="tablist" aria-label={messages.output} onKeyDown={onTabKey}>
                {(['preview', 'json'] as const).map((value) => (
                  <button
                    key={value}
                    ref={(node) => {
                      tabRefs.current[value] = node;
                    }}
                    id={`${tabsId}-${value}`}
                    type="button"
                    role="tab"
                    aria-selected={tab === value}
                    aria-controls={`${tabsId}-panel`}
                    tabIndex={tab === value ? 0 : -1}
                    onClick={() => setTab(value)}
                  >
                    {value === 'preview' ? messages.preview : messages.json}
                  </button>
                ))}
              </div>
              <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tab}`}>
                {tab === 'preview' ? (
                  <div className="lf-builder-preview">
                    {!valid && <p className="lf-builder-hint">{messages.previewHasErrors}</p>}
                    <Form key={lastValid.current.revision} definition={lastValid.current.definition} registry={registry} components={components} />
                  </div>
                ) : (
                  <JsonView
                    definition={definition}
                    onImport={(imported) => {
                      history.commit(imported);
                      select(null);
                      setAnnouncement(messages.imported(imported.title ?? imported.id));
                    }}
                  />
                )}
              </div>
            </section>
          </div>
          <DragOverlay dropAnimation={null}>{dnd.drag && <div className="lf-builder-overlay">{dnd.drag.data.name}</div>}</DragOverlay>
        </DndContext>

        <div className="lf-builder-sr" role="status" aria-live="polite">
          {announcement}
        </div>
      </div>
    </BuilderMessagesProvider>
  );
}
