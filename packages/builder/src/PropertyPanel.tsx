import {
  conditionSchema,
  formatIssuePath,
  getPath,
  isFieldEmpty,
  isSection,
  resolveFieldProps,
  type FieldDef,
  type FormDef,
  type FormItem,
  type FormValues,
  type SectionDef,
} from '@loom-forms/core';
import { Form, type FormComponents, type ReactFieldRegistry } from '@loom-forms/react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { BuilderExtensions } from './extensions';
import type { ItemIssue } from './issues';
import { JsonBox } from './JsonBox';
import { BuilderError, findItem, renameItem, updateForm, updateItem } from './model';
import { applyPropChange, jsonEqual, propsFormFromSchema } from './propsForm';

const FIELD_PANEL: FormDef = {
  id: 'lf-builder-field',
  version: 1,
  fields: [
    { id: 'id', type: 'text', label: 'ID', required: true, description: 'The key of this value in submitted data.' },
    { id: 'label', type: 'text', label: 'Label' },
    { id: 'description', type: 'textarea', label: 'Description', props: { rows: 2 } },
    { id: 'placeholder', type: 'text', label: 'Placeholder' },
    { id: 'required', type: 'checkbox', label: 'Required' },
    { id: 'disabled', type: 'checkbox', label: 'Disabled' },
    { id: 'span', type: 'number', label: 'Column span', description: 'Columns this field spans in its section (1–4).', validation: { min: 1, max: 4 }, props: { step: 1 } },
    {
      kind: 'section',
      id: 'rules',
      title: 'Validation',
      columns: 2,
      fields: [
        { id: 'validation.min', type: 'number', label: 'Minimum value' },
        { id: 'validation.max', type: 'number', label: 'Maximum value' },
        { id: 'validation.minLength', type: 'number', label: 'Minimum length', validation: { min: 0 }, props: { step: 1 } },
        { id: 'validation.maxLength', type: 'number', label: 'Maximum length', validation: { min: 0 }, props: { step: 1 } },
        { id: 'validation.pattern', type: 'text', label: 'Pattern', description: 'A regular expression; use ^ and $ to match the whole value.' },
        { id: 'validation.patternMessage', type: 'text', label: 'Pattern message' },
      ],
    },
  ],
};
const FIELD_KEYS = ['id', 'label', 'description', 'placeholder', 'required', 'disabled', 'span', 'validation'] as const;

const SECTION_PANEL: FormDef = {
  id: 'lf-builder-section',
  version: 1,
  fields: [
    { id: 'id', type: 'text', label: 'ID', required: true },
    { id: 'title', type: 'text', label: 'Title' },
    { id: 'description', type: 'textarea', label: 'Description', props: { rows: 2 } },
    { id: 'columns', type: 'number', label: 'Columns', description: 'Grid columns for this section (1–4).', validation: { min: 1, max: 4 }, props: { step: 1 } },
  ],
};
const SECTION_KEYS = ['id', 'title', 'description', 'columns'] as const;

const FORM_PANEL: FormDef = {
  id: 'lf-builder-form',
  version: 1,
  fields: [
    { id: 'id', type: 'text', label: 'Form ID', required: true },
    { id: 'title', type: 'text', label: 'Title' },
    { id: 'description', type: 'textarea', label: 'Description', props: { rows: 2 } },
  ],
};
const FORM_KEYS = ['id', 'title', 'description'] as const;

/** Panel forms have no submit button: every change is applied as it happens. */
const panelComponents: Partial<FormComponents> = { SubmitButton: () => null };

/** Empty strings, `null` and `false` mean "not set"; an object with nothing set is not set either. */
function normalize(value: unknown): unknown {
  if (value === '' || value === null || value === false) return undefined;
  if (typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, inner]) => [key, normalize(inner)] as const)
      .filter(([, inner]) => inner !== undefined);
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  }
  return value;
}

function pick(source: object, keys: readonly string[]): FormValues {
  return Object.fromEntries(keys.map((key) => [key, (source as Record<string, unknown>)[key]]));
}

/**
 * A panel form: renders `definition` with `<Form>` and reports the keys whose
 * values changed since the last report, normalized.
 */
function PanelForm({
  definition,
  initialValues,
  keys,
  registry,
  onChanges,
  label,
  raw = false,
}: {
  definition: FormDef;
  initialValues: FormValues;
  keys: readonly string[];
  registry: ReactFieldRegistry;
  onChanges(changes: Record<string, unknown>): void;
  label: string;
  /**
   * Report values as entered instead of normalized (`false`, `''` and `null`
   * as "not set"). Type settings need this: `false` must be storable when the
   * type's default is `true`, and `applyPropChange` decides what is left out.
   */
  raw?: boolean;
}) {
  const last = useRef(pick(initialValues, keys));
  return (
    <div className="lf-builder-panel-form" aria-label={label} role="group">
      <Form
        definition={definition}
        registry={registry}
        components={panelComponents}
        initialValues={initialValues}
        onChange={(values) => {
          const changes: Record<string, unknown> = {};
          for (const key of keys) {
            const entered = getPath(values, key) ?? values[key];
            const value = normalize(entered);
            if (!jsonEqual(normalize(last.current[key]), value)) changes[key] = raw ? entered : value;
          }
          last.current = pick(values, keys);
          if (Object.keys(changes).length > 0) onChanges(changes);
        }}
      />
    </div>
  );
}

function IssueList({ issues }: { issues: readonly ItemIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="lf-builder-issues" aria-label="Problems">
      {issues.map((issue, index) => (
        <li key={index} data-severity={issue.severity}>
          {issue.property && <code>{issue.property}</code>} {issue.message}
        </li>
      ))}
    </ul>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="lf-builder-group">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

export interface PropertyPanelProps {
  definition: FormDef;
  selectedId: string | null;
  /** Changes when a different item is selected (not when the selected item is renamed). */
  selectionToken: number;
  epoch: number;
  registry: ReactFieldRegistry;
  panelRegistry: ReactFieldRegistry;
  extensions: BuilderExtensions;
  issues: ReadonlyMap<string, readonly ItemIssue[]>;
  commit(next: FormDef, mergeKey?: string): void;
  onRenamed(newId: string): void;
}

function conditionProblems(value: unknown): string[] {
  const result = conditionSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => `${formatIssuePath(issue.path) || '(condition)'}: ${issue.message}`);
}

/** Properties of the selected item, or of the form when nothing is selected. */
export function PropertyPanel(props: PropertyPanelProps) {
  const { definition, selectedId } = props;
  const location = selectedId === null ? undefined : findItem(definition, selectedId);
  const key = `${props.selectionToken}:${props.epoch}`;
  if (!location) return <FormProperties key={key} {...props} />;
  return isSection(location.item) ? (
    <SectionProperties key={key} {...props} section={location.item} />
  ) : (
    <FieldProperties key={key} {...props} field={location.item} />
  );
}

function FormProperties({ definition, panelRegistry, issues, commit }: PropertyPanelProps) {
  const [error, setError] = useState<string>();
  return (
    <div className="lf-builder-properties">
      <h3>Form</h3>
      <IssueList issues={issues.get('') ?? []} />
      <PanelForm
        label="Form properties"
        definition={FORM_PANEL}
        initialValues={pick(definition, FORM_KEYS)}
        keys={FORM_KEYS}
        registry={panelRegistry}
        onChanges={(changes) => {
          try {
            commit(updateForm(definition, changes), `form:${Object.keys(changes).join(',')}`);
            setError(undefined);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
          }
        }}
      />
      {error && <p className="lf-builder-error" role="alert">{error}</p>}
      <p className="lf-builder-hint">
        Version {definition.version}: assigned by the store when the definition is saved.
        {definition.migrations && ` ${definition.migrations.length} migration step(s); edit them in the JSON view.`}
      </p>
    </div>
  );
}

/** Applies a rename through the model, reporting a refusal instead of throwing. */
function useRename(props: PropertyPanelProps, item: FormItem) {
  const [error, setError] = useState<string>();
  const rename = (definition: FormDef, newId: unknown): FormDef | undefined => {
    try {
      const next = renameItem(definition, item.id, typeof newId === 'string' ? newId : '');
      setError(undefined);
      return next;
    } catch (cause) {
      setError(cause instanceof BuilderError ? `ID not changed: ${cause.message}` : String(cause));
      return undefined;
    }
  };
  return { rename, error };
}

function SectionProperties(props: PropertyPanelProps & { section: SectionDef }) {
  const { definition, section, panelRegistry, issues, commit, onRenamed, selectionToken } = props;
  const { rename, error } = useRename(props, section);
  return (
    <div className="lf-builder-properties">
      <h3>Section: {section.title ?? section.id}</h3>
      <IssueList issues={issues.get(section.id) ?? []} />
      <PanelForm
        label="Section properties"
        definition={SECTION_PANEL}
        initialValues={pick(section, SECTION_KEYS)}
        keys={SECTION_KEYS}
        registry={panelRegistry}
        onChanges={(changes) => {
          const { id, ...rest } = changes;
          let next: FormDef | undefined = definition;
          let currentId = section.id;
          if ('id' in changes) {
            next = rename(definition, id);
            if (!next) return;
            currentId = id as string;
          }
          if (Object.keys(rest).length > 0) next = updateItem(next, currentId, rest);
          commit(next, `${selectionToken}:${Object.keys(changes).join(',')}`);
          if (currentId !== section.id) onRenamed(currentId);
        }}
      />
      {error && <p className="lf-builder-error" role="alert">{error}</p>}
      <ShowIfEditor {...props} item={section} />
    </div>
  );
}

function ShowIfEditor({ definition, item, commit, selectionToken }: PropertyPanelProps & { item: FormItem }) {
  return (
    <Group title="Visibility">
      <JsonBox
        label="Show only when (showIf)"
        description='A condition as JSON, e.g. {"field": "attending", "equals": true}. Leave empty to always show.'
        value={item.showIf}
        validate={conditionProblems}
        onChange={(showIf) => commit(updateItem(definition, item.id, { showIf: showIf as FieldDef['showIf'] }), `${selectionToken}:showIf`)}
      />
    </Group>
  );
}

function FieldProperties(props: PropertyPanelProps & { field: FieldDef }) {
  const { definition, field, registry, panelRegistry, extensions, issues, commit, onRenamed, selectionToken } = props;
  const fieldType = registry.get(field.type);
  const { rename, error } = useRename(props, field);
  const renamedFrom = useRef(field.id).current;

  return (
    <div className="lf-builder-properties">
      <h3>
        Field: {field.label ?? field.id} <span className="lf-builder-type">{fieldType?.label ?? `Unknown type "${field.type}"`}</span>
      </h3>
      <IssueList issues={issues.get(field.id) ?? []} />
      <PanelForm
        label="Field properties"
        definition={FIELD_PANEL}
        initialValues={pick(field, FIELD_KEYS)}
        keys={FIELD_KEYS}
        registry={panelRegistry}
        onChanges={(changes) => {
          const { id, ...rest } = changes;
          let next: FormDef | undefined = definition;
          let currentId = field.id;
          if ('id' in changes) {
            next = rename(definition, id);
            if (!next) return;
            currentId = id as string;
          }
          if (Object.keys(rest).length > 0) next = updateItem(next, currentId, rest);
          commit(next, `${selectionToken}:${Object.keys(changes).join(',')}`);
          if (currentId !== field.id) onRenamed(currentId);
        }}
      />
      {error && <p className="lf-builder-error" role="alert">{error}</p>}
      {field.id !== renamedFrom && (
        <p className="lf-builder-hint" role="note">
          Renamed from <code>{renamedFrom}</code>. Submissions already stored keep the old key: add{' '}
          <code>{`{ "op": "rename", "from": "${renamedFrom}", "to": "${field.id}" }`}</code> to the next version's migrations.
        </p>
      )}
      <Group title="Default value">
        <DefaultValueEditor {...props} />
      </Group>
      <Group title={`${fieldType?.label ?? field.type} settings`}>
        <PropsEditor definition={definition} field={field} fieldType={fieldType} extensions={extensions} panelRegistry={panelRegistry} commit={commit} selectionToken={selectionToken} />
      </Group>
      <ShowIfEditor {...props} item={field} />
    </div>
  );
}

function DefaultValueEditor({ definition, field, registry, commit, selectionToken }: PropertyPanelProps & { field: FieldDef }) {
  const fieldType = registry.get(field.type);
  const apply = (value: unknown) => commit(updateItem(definition, field.id, { defaultValue: value }), `${selectionToken}:defaultValue`);
  if (!fieldType) {
    return <JsonBox label="Default value (JSON)" value={field.defaultValue} onChange={apply} />;
  }
  // The field edits its own default, with its own control.
  const single: FormDef = {
    id: 'lf-builder-default',
    version: 1,
    fields: [{ id: field.id, type: field.type, label: 'Default value', ...(field.props ? { props: field.props } : {}) }],
  };
  return (
    <div className="lf-builder-panel-form">
      <Form
        definition={single}
        registry={registry}
        components={panelComponents}
        initialValues={field.defaultValue === undefined ? {} : (setDefault({}, field.id, field.defaultValue) as FormValues)}
        onChange={(values) => {
          const value = getPath(values, field.id);
          apply(isFieldEmpty(fieldType, value) ? undefined : value);
        }}
      />
    </div>
  );
}

function setDefault(target: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const segments = path.split('.');
  let node = target;
  for (const segment of segments.slice(0, -1)) node = (node[segment] = {}) as Record<string, unknown>;
  node[segments.at(-1)!] = value;
  return target;
}

function PropsEditor({
  definition,
  field,
  fieldType,
  extensions,
  panelRegistry,
  commit,
  selectionToken,
}: Pick<PropertyPanelProps, 'definition' | 'extensions' | 'panelRegistry' | 'commit' | 'selectionToken'> & {
  field: FieldDef;
  fieldType: ReturnType<ReactFieldRegistry['get']>;
}) {
  const resolved = resolveFieldProps(fieldType, field);
  const form = useMemo(() => propsFormFromSchema(fieldType?.propsSchema), [fieldType]);
  const defaults = fieldType?.defaultProps;
  const store = (props: Record<string, unknown> | undefined) =>
    commit(updateItem(definition, field.id, { props }), `${selectionToken}:props`);
  const validateWith = (candidate: Record<string, unknown>, key?: string): string[] => {
    const result = fieldType?.propsSchema?.safeParse(candidate);
    if (!result || result.success) return [];
    return result.error.issues
      .filter((issue) => key === undefined || issue.path[0] === key)
      .map((issue) => `${formatIssuePath(issue.path) || '(props)'}: ${issue.message}`);
  };

  const Custom = fieldType ? extensions[field.type]?.PropsEditor : undefined;
  if (Custom) {
    return (
      <Custom
        field={field}
        fieldType={fieldType}
        props={resolved}
        onChange={(next) => {
          let props: Record<string, unknown> | undefined = undefined;
          for (const [key, value] of Object.entries(next)) props = applyPropChange(props, key, value, defaults, form.required);
          store(props);
        }}
      />
    );
  }

  if (!fieldType || form.wholeJson) {
    return (
      <JsonBox
        label="Props (JSON)"
        value={field.props}
        validate={(value) =>
          typeof value !== 'object' || value === null || Array.isArray(value) ? ['Props must be a JSON object'] : validateWith({ ...defaults, ...(value as object) })
        }
        onChange={(value) => store(value === undefined ? undefined : (value as Record<string, unknown>))}
      />
    );
  }

  const known = new Set([...form.definition.fields.map((item) => item.id), ...form.jsonKeys]);
  const jsonKeys = [...form.jsonKeys, ...Object.keys(field.props ?? {}).filter((key) => !known.has(key))];
  const fieldKeys = form.definition.fields.map((item) => item.id);
  return (
    <>
      {fieldKeys.length > 0 && (
        <PanelForm
          label={`${fieldType.label} settings`}
          definition={form.definition}
          initialValues={pick(resolved, fieldKeys)}
          keys={fieldKeys}
          registry={panelRegistry}
          raw
          onChanges={(changes) => {
            let props = field.props;
            for (const [key, value] of Object.entries(changes)) props = applyPropChange(props, key, value, defaults, form.required);
            store(props);
          }}
        />
      )}
      {jsonKeys.map((key) => (
        <JsonBox
          key={key}
          label={`${key} (JSON)`}
          value={resolved[key]}
          validate={(value) => validateWith({ ...resolved, [key]: value }, key)}
          onChange={(value) => store(applyPropChange(field.props, key, value, defaults, form.required))}
        />
      ))}
      {fieldKeys.length === 0 && jsonKeys.length === 0 && <p className="lf-builder-hint">This type has no settings.</p>}
    </>
  );
}
