import { DndContext, DragOverlay } from '@dnd-kit/core';
import { isSection, parseFormDef, type FormDef } from '@loom-forms/core';
import { defaultRegistry, Form, useLoomFormsContext, type FormComponents, type ReactFieldRegistry } from '@loom-forms/react';
import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Canvas, type CanvasAction } from './Canvas';
import { PaletteEntry, useBuilderDnd, type DragData } from './dnd';
import type { DragSource, DropResult } from './drop';
import { defaultExtensions, type BuilderExtensions } from './extensions';
import { useBuilderHistory } from './history';
import { issuesByItem } from './issues';
import { JsonView } from './JsonView';
import { BuilderError, createField, createSection, duplicateItem, findItem, insertItem, moveItem, removeItem, type ParentId } from './model';
import { itemName, parentName } from './names';
import { PropertyPanel } from './PropertyPanel';

/** What a palette entry adds: a field of a registered type, or a section. */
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
 * types, an outline of fields and sections, a property panel generated from
 * each type's `propsSchema`, a live preview through `<Form>`, and a JSON view
 * with import and export. Everything works with buttons and the keyboard.
 */
export function FormBuilder({ definition, onChange, registry: registryProp, components: componentsProp, extensions: extensionsProp, className }: FormBuilderProps) {
  const context = useLoomFormsContext();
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
  const [error, setError] = useState<string>();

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
      setError(undefined);
      setAnnouncement(message);
      if (focus !== undefined) select(focus, true);
      return true;
    } catch (cause) {
      const text = cause instanceof BuilderError ? cause.message : String(cause);
      setError(text);
      setAnnouncement(`Not done: ${text}`);
      return false;
    }
  };

  /** A new item for a palette entry. Sources keep a field type named "section" apart from a new section. */
  const newItem = (source: NewItemSource) =>
    source.kind === 'new-section' ? createSection(definition) : createField(definition, source.type, registry, extensions[source.type]);

  const add = (source: NewItemSource) => {
    const item = newItem(source);
    const location = selectedId === null ? undefined : findItem(definition, selectedId);
    let parent: ParentId = null;
    let index = definition.fields.length;
    if (location && isSection(location.item)) {
      parent = location.item.id;
      index = location.item.fields.length;
    } else if (location) {
      parent = location.parent;
      index = location.index + 1;
    }
    apply(() => insertItem(definition, item, parent, index), `Added ${itemName(item)} to ${parentName(definition, parent)}.`, item.id);
  };

  const onAction = (action: CanvasAction) => {
    const location = findItem(definition, action.id);
    if (!location) return;
    const name = itemName(location.item);
    if (action.kind === 'move') {
      apply(
        () => moveItem(definition, action.id, action.parent, action.index),
        `Moved ${name} to position ${action.index + 1} in ${parentName(definition, action.parent)}.`,
        action.id,
      );
    } else if (action.kind === 'duplicate') {
      let copyId = '';
      apply(
        () => {
          const result = duplicateItem(definition, action.id);
          copyId = result.id;
          return result.definition;
        },
        `Duplicated ${name}.`,
      );
      if (copyId) select(copyId, true);
    } else {
      const siblings = location.parent === null ? definition.fields : (findItem(definition, location.parent)!.item as { fields: FormDef['fields'] }).fields;
      const neighbour = siblings[location.index + 1] ?? siblings[location.index - 1];
      apply(() => removeItem(definition, action.id), `Deleted ${name}.`, neighbour?.id ?? location.parent);
    }
  };

  /** A drop is one `insertItem` or `moveItem`, so it is one undo step; a refused one changes nothing. */
  const onDrop = (data: DragData, result: DropResult) => {
    if (!result.ok) {
      setError(result.reason);
      setAnnouncement(`Not dropped: ${result.reason}.`);
      return;
    }
    const { parent, index } = result;
    const where = `position ${index + 1} in ${parentName(definition, parent)}`;
    if (data.source.kind === 'item') {
      const { id } = data.source;
      if (result.unchanged) {
        setAnnouncement(`Dropped ${data.name} where it was.`);
        return;
      }
      if (apply(() => moveItem(definition, id, parent, index), `Moved ${data.name} to ${where}.`)) select(id);
      return;
    }
    const item = newItem(data.source);
    if (apply(() => insertItem(definition, item, parent, index), `Added ${itemName(item)} at ${where}.`)) select(item.id);
  };
  const dnd = useBuilderDnd({ definition, onDrop, announce: setAnnouncement });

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
    <div className={`lf-builder ${className ?? ''}`.trim()} onKeyDown={onKeyDown}>
      <div className="lf-builder-toolbar" role="toolbar" aria-label="History">
        <button type="button" onClick={history.undo} disabled={!history.canUndo} aria-keyshortcuts="Control+Z Meta+Z">
          Undo
        </button>
        <button type="button" onClick={history.redo} disabled={!history.canRedo} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z">
          Redo
        </button>
        {error && (
          <p className="lf-builder-error" role="alert">
            {error}
          </p>
        )}
      </div>

      <DndContext {...dnd.context}>
        <div className="lf-builder-main">
          <section className="lf-builder-palette" aria-label="Palette">
            <h3>Add</h3>
            <ul>
              {registry.list().map((fieldType) => (
                <li key={fieldType.type}>
                  <PaletteEntry
                    source={{ kind: 'new-field', type: fieldType.type }}
                    label={fieldType.label}
                    name={`new ${fieldType.label} field`}
                    onAdd={() => add({ kind: 'new-field', type: fieldType.type })}
                  />
                </li>
              ))}
              <li>
                <PaletteEntry source={{ kind: 'new-section' }} label="Section" name="new section" onAdd={() => add({ kind: 'new-section' })} />
              </li>
            </ul>
            <p className="lf-builder-hint">
              {selectedId === null
                ? 'Adds to the end of the form.'
                : isSection(findItem(definition, selectedId)!.item)
                  ? 'Adds to the end of the selected section.'
                  : 'Adds after the selected field.'}{' '}
              Or drag an entry onto the structure.
            </p>
          </section>

          <section className="lf-builder-structure" aria-label="Structure">
            <h3>Structure</h3>
            <Canvas
              definition={definition}
              registry={registry}
              selectedId={selectedId}
              issues={issues}
              focusId={focusId}
              onSelect={(id) => select(id)}
              onAction={onAction}
              drag={dnd.drag}
              dropStatus={dnd.status}
            />
          </section>

          <section className="lf-builder-panel" aria-label="Properties">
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
              onRenamed={(id) => setSelection((current) => ({ ...current, id }))}
            />
          </section>

          <section className="lf-builder-output" aria-label="Output">
            <div className="lf-builder-tabs" role="tablist" aria-label="Output">
              {(['preview', 'json'] as const).map((value) => (
                <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}>
                  {value === 'preview' ? 'Preview' : 'JSON'}
                </button>
              ))}
            </div>
            <div role="tabpanel" aria-label={tab === 'preview' ? 'Preview' : 'JSON'}>
              {tab === 'preview' ? (
                <div className="lf-builder-preview">
                  {!valid && <p className="lf-builder-hint">The definition has errors; showing the last valid version.</p>}
                  <Form key={lastValid.current.revision} definition={lastValid.current.definition} registry={registry} components={components} />
                </div>
              ) : (
                <JsonView
                  definition={definition}
                  onImport={(imported) => {
                    history.commit(imported);
                    select(null);
                    setAnnouncement(`Imported ${imported.title ?? imported.id}.`);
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
  );
}
