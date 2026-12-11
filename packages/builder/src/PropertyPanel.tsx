import {
  conditionSchema,
  FIELD_ID_PATTERN,
  formDefSchema,
  MAX_FIELD_RULES,
  validationRuleSchema,
  formatIssuePath,
  getPath,
  isDateFieldType,
  isFieldEmpty,
  isRepeat,
  isSection,
  isStep,
  MAX_REPEAT_ITEMS,
  resolveFieldProps,
  type FieldDef,
  type FormDef,
  type FormItem,
  type FormValues,
  type RepeatDef,
  type SectionDef,
  type StepDef,
} from '@loom-forms/core';
import { Form, type FormComponents, type ReactFieldRegistry } from '@loom-forms/react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { BuilderExtensions } from './extensions';
import type { ItemIssue } from './issues';
import { JsonBox } from './JsonBox';
import { BuilderError, findItem, renameItem, setLayout, updateForm, updateItem, valuePath, type ValuePathChange } from './model';
import { useBuilderMessages, type BuilderMessages } from './messages';
import { itemName } from './names';
import { applyPropChange, jsonEqual, propsFormFromSchema } from './propsForm';

/**
 * The ID box checks the format itself, so a bad ID is marked on the field (and
 * read with it), not only in the alert below the panel when the rename is refused.
 */
const idRules = (m: BuilderMessages) => ({
  pattern: FIELD_ID_PATTERN.source,
  patternMessage: m.problem({ kind: 'id-format', id: '' }),
});

function rulesSection(m: BuilderMessages): SectionDef {
  return {
    kind: 'section',
    id: 'rules',
    title: m.validation,
    columns: 2,
    fields: [
      { id: 'validation.min', type: 'number', label: m.minValue },
      { id: 'validation.max', type: 'number', label: m.maxValue },
      { id: 'validation.minLength', type: 'number', label: m.minLength, validation: { min: 0 }, props: { step: 1 } },
      { id: 'validation.maxLength', type: 'number', label: m.maxLength, validation: { min: 0 }, props: { step: 1 } },
      { id: 'validation.pattern', type: 'text', label: m.pattern, description: m.patternDescription },
      { id: 'validation.patternMessage', type: 'text', label: m.patternMessage },
    ],
  };
}

/**
 * `withRules` is false for the date types: the numeric rules never apply to a
 * date, a range is an object, and the string rules are meaningless on a
 * fixed-width date string. Their bounds are `props.min` and `props.max`, under
 * the type's own settings.
 */
function fieldPanel(m: BuilderMessages, withRules: boolean, spanHasEffect: boolean): FormDef {
  return {
    id: 'lf-builder-field',
    version: 1,
    fields: [
      { id: 'id', type: 'text', label: m.id, required: true, description: m.idDescription, validation: idRules(m) },
      { id: 'label', type: 'text', label: m.label },
      { id: 'description', type: 'textarea', label: m.description, props: { rows: 2 } },
      { id: 'placeholder', type: 'text', label: m.placeholder },
      { id: 'required', type: 'checkbox', label: m.required },
      { id: 'disabled', type: 'checkbox', label: m.disabled },
      { id: 'span', type: 'number', label: m.span, description: spanHasEffect ? m.spanDescription : m.spanNoEffect, validation: { min: 1, max: 4 }, props: { step: 1 } },
      ...(withRules ? [rulesSection(m)] : []),
    ],
  };
}
/**
 * The columns a field's span is clamped to: the form's, a section's, a step's
 * or a repeating group's `columns`, or 1 for anything unset.
 */
function containerColumns(definition: FormDef, parent: string | null): number {
  if (parent === null) return definition.columns ?? 1;
  const container = findItem(definition, parent)?.item;
  return container && (isSection(container) || isStep(container) || isRepeat(container)) ? (container.columns ?? 1) : 1;
}

const FIELD_KEYS = ['id', 'label', 'description', 'placeholder', 'required', 'disabled', 'span', 'validation'] as const;
/**
 * Without the rules section, `validation` is not a key of the panel either, so
 * the panel never reports it as changed and never touches a `validation` the
 * author's JSON already has, whatever the form does with values it does not show.
 */
const fieldKeys = (withRules: boolean): readonly string[] => (withRules ? FIELD_KEYS : FIELD_KEYS.filter((key) => key !== 'validation'));

function sectionPanel(m: BuilderMessages, spanHasEffect: boolean): FormDef {
  return {
    id: 'lf-builder-section',
    version: 1,
    fields: [
      { id: 'id', type: 'text', label: m.id, required: true, validation: idRules(m) },
      { id: 'title', type: 'text', label: m.title },
      { id: 'description', type: 'textarea', label: m.description, props: { rows: 2 } },
      { id: 'columns', type: 'number', label: m.columns, description: m.columnsDescription, validation: { min: 1, max: 4 }, props: { step: 1 } },
      { id: 'span', type: 'number', label: m.span, description: spanHasEffect ? m.sectionSpanDescription : m.spanNoEffect, validation: { min: 1, max: 4 }, props: { step: 1 } },
    ],
  };
}
const SECTION_KEYS = ['id', 'title', 'description', 'columns', 'span'] as const;

function stepPanel(m: BuilderMessages): FormDef {
  return {
    id: 'lf-builder-step',
    version: 1,
    fields: [
      { id: 'id', type: 'text', label: m.id, required: true, validation: idRules(m) },
      { id: 'title', type: 'text', label: m.title },
      { id: 'description', type: 'textarea', label: m.description, props: { rows: 2 } },
      { id: 'columns', type: 'number', label: m.columns, description: m.stepColumnsDescription, validation: { min: 1, max: 4 }, props: { step: 1 } },
    ],
  };
}
const STEP_KEYS = ['id', 'title', 'description', 'columns'] as const;

function repeatPanel(m: BuilderMessages): FormDef {
  return {
    id: 'lf-builder-repeat',
    version: 1,
    fields: [
      { id: 'id', type: 'text', label: m.id, required: true, description: m.idDescription, validation: idRules(m) },
      { id: 'title', type: 'text', label: m.title },
      { id: 'description', type: 'textarea', label: m.description, props: { rows: 2 } },
      { id: 'itemLabel', type: 'text', label: m.itemLabel, description: m.itemLabelDescription },
      {
        kind: 'section',
        id: 'counts',
        columns: 2,
        fields: [
          {
            id: 'minItems',
            type: 'number',
            label: m.minItems,
            description: m.minItemsDescription(MAX_REPEAT_ITEMS),
            validation: { min: 0, max: MAX_REPEAT_ITEMS },
            props: { step: 1 },
          },
          {
            id: 'maxItems',
            type: 'number',
            label: m.maxItems,
            description: m.maxItemsDescription(MAX_REPEAT_ITEMS),
            validation: { min: 1, max: MAX_REPEAT_ITEMS },
            props: { step: 1 },
          },
        ],
      },
      { id: 'columns', type: 'number', label: m.columns, description: m.repeatColumnsDescription, validation: { min: 1, max: 4 }, props: { step: 1 } },
    ],
  };
}
const REPEAT_KEYS = ['id', 'title', 'description', 'itemLabel', 'minItems', 'maxItems', 'columns'] as const;

/** The form's own settings; Columns is for the standard layout only (a wizard's steps hold the columns). */
function formPanel(m: BuilderMessages, wizard: boolean): FormDef {
  return {
    id: 'lf-builder-form',
    version: 1,
    fields: [
      { id: 'id', type: 'text', label: m.formId, required: true },
      { id: 'title', type: 'text', label: m.title },
      { id: 'description', type: 'textarea', label: m.description, props: { rows: 2 } },
      {
        id: 'layout',
        type: 'select',
        label: m.layout,
        description: m.layoutDescription,
        props: { options: [{ value: 'standard', label: m.layoutStandard }, { value: 'wizard', label: m.layoutWizard }] },
      },
      ...(wizard
        ? []
        : [{ id: 'columns', type: 'number', label: m.columns, description: m.formColumnsDescription, validation: { min: 1, max: 4 }, props: { step: 1 } }]),
    ],
  };
}
const FORM_KEYS = ['id', 'title', 'description', 'layout', 'columns'] as const;
const WIZARD_FORM_KEYS = ['id', 'title', 'description', 'layout'] as const;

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
  const messages = useBuilderMessages();
  if (issues.length === 0) return null;
  return (
    <ul className="lf-builder-issues" aria-label={messages.problemsList} data-diagnostics="">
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
  /** Tells screen readers what a change did. */
  onAnnounce(message: string): void;
  /** Value paths the selected item's last move changed, for the migration note. */
  movedValues?: readonly ValuePathChange[] | undefined;
}

/** Problems with a field's rules, or none: an array of at most `MAX_FIELD_RULES` that the schema accepts. */
function ruleProblems(value: unknown, messages: BuilderMessages): string[] {
  if (!Array.isArray(value)) return [messages.rulesMustBeArray];
  const problems = value.length > MAX_FIELD_RULES ? [`A field may have at most ${MAX_FIELD_RULES} rules`] : [];
  value.forEach((rule, index) => {
    const result = validationRuleSchema.safeParse(rule);
    if (!result.success) {
      problems.push(...result.error.issues.map((issue) => `${formatIssuePath([index, ...issue.path])}: ${issue.message}`));
    }
  });
  return problems;
}

/** Problems with the form's settings, or none: the schema's own check, so the limits stay in one place. */
function settingsProblems(value: unknown, messages: BuilderMessages): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [messages.settingsMustBeObject];
  const result = formDefSchema.shape.settings.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => `${formatIssuePath(issue.path) || '(settings)'}: ${issue.message}`);
}

/** `validation` with `rules` as given: the panel form knows the other rules, never these. */
function withFieldRules(validation: unknown, rules: unknown): unknown {
  const rest = typeof validation === 'object' && validation !== null ? { ...(validation as Record<string, unknown>) } : {};
  delete rest.rules;
  if (rules !== undefined) rest.rules = rules;
  return Object.keys(rest).length > 0 ? rest : undefined;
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
  if (isStep(location.item)) return <StepProperties key={key} {...props} step={location.item} />;
  if (isRepeat(location.item)) return <RepeatProperties key={key} {...props} repeat={location.item} />;
  return isSection(location.item) ? (
    <SectionProperties key={key} {...props} section={location.item} />
  ) : (
    <FieldProperties key={key} {...props} field={location.item} />
  );
}

/** The migration step for a stored value, formatted as code. */
const step = (value: object) => <code>{JSON.stringify(value).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/^\{/, '{ ').replace(/\}$/, ' }')}</code>;

/** Joins code snippets with commas, keeping each one a separate element. */
function codeList(parts: ReactNode[]): ReactNode {
  return parts.map((part, index) => (
    <span key={index}>
      {index > 0 && ', '}
      {part}
    </span>
  ));
}

/**
 * Notes that stored submissions need migrating: after a rename (the `rename`
 * step, with `[]` paths inside a repeating group) and after a move that
 * changed value paths (a `drop` step per old path, since a rename cannot cross
 * a group's boundary, D40).
 */
function ValuePathNotes({ definition, item, renamedFrom, movedValues }: { definition: FormDef; item: FormItem; renamedFrom: string; movedValues: PropertyPanelProps['movedValues'] }) {
  const messages = useBuilderMessages();
  const to = valuePath(definition, item.id);
  const from = to === undefined ? undefined : to.slice(0, to.length - item.id.length) + renamedFrom;
  return (
    <>
      {from !== undefined && item.id !== renamedFrom && (
        <p className="lf-builder-hint" role="note">
          {messages.renamedHint(<code>{from}</code>, step({ op: 'rename', from, to }))}
        </p>
      )}
      {movedValues && movedValues.length > 0 && (
        <p className="lf-builder-hint" role="note">
          {messages.movedValuesHint(
            codeList(movedValues.map((change) => <code key={change.id}>{`${change.from} → ${change.to}`}</code>)),
            codeList(movedValues.map((change) => step({ op: 'drop', field: change.from }))),
          )}
        </p>
      )}
    </>
  );
}

/** A starting item must be a plain object; the schema checks the rest. */
function defaultItemsProblems(value: unknown, messages: BuilderMessages): string[] {
  const ok = Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item));
  return ok ? [] : [messages.defaultItemsMustBeArray];
}

function RepeatProperties(props: PropertyPanelProps & { repeat: RepeatDef }) {
  const { definition, repeat, panelRegistry, issues, commit, onRenamed, selectionToken, movedValues } = props;
  const { rename, error } = useRename(props, repeat);
  const renamedFrom = useRef(repeat.id).current;
  const messages = useBuilderMessages();
  const panel = useMemo(() => repeatPanel(messages), [messages]);
  return (
    <div className="lf-builder-properties">
      <h3>{messages.repeatHeading(itemName(repeat))}</h3>
      <IssueList issues={issues.get(repeat.id) ?? []} />
      <PanelForm
        label={messages.repeatProperties}
        definition={panel}
        initialValues={pick(repeat, REPEAT_KEYS)}
        keys={REPEAT_KEYS}
        registry={panelRegistry}
        onChanges={(changes) => {
          const { id, ...rest } = changes;
          let next: FormDef | undefined = definition;
          let currentId = repeat.id;
          if ('id' in changes) {
            next = rename(definition, id);
            if (!next) return;
            currentId = id as string;
          }
          if (Object.keys(rest).length > 0) next = updateItem(next, currentId, rest);
          commit(next, `${selectionToken}:${Object.keys(changes).join(',')}`);
          if (currentId !== repeat.id) onRenamed(currentId);
        }}
      />
      {error && <p className="lf-builder-error" role="alert">{error}</p>}
      <ValuePathNotes definition={definition} item={repeat} renamedFrom={renamedFrom} movedValues={movedValues} />
      <Group title={messages.defaultValue}>
        <JsonBox
          label={messages.defaultItems}
          description={messages.defaultItemsDescription}
          value={repeat.defaultValue}
          validate={(value) => defaultItemsProblems(value, messages)}
          onChange={(value) =>
            commit(updateItem(definition, repeat.id, { defaultValue: value as RepeatDef['defaultValue'] }), `${selectionToken}:defaultValue`)
          }
        />
      </Group>
      <ShowIfEditor {...props} item={repeat} />
    </div>
  );
}

function FormProperties({ definition, panelRegistry, issues, commit, onAnnounce }: PropertyPanelProps) {
  const [error, setError] = useState<string>();
  /** Bumped when a layout change is refused, so the selector shows the layout that is still in force. */
  const [resets, setResets] = useState(0);
  const messages = useBuilderMessages();
  const wizard = definition.layout === 'wizard';
  const panel = useMemo(() => formPanel(messages, wizard), [messages, wizard]);
  return (
    <div className="lf-builder-properties">
      <h3>{messages.formHeading}</h3>
      <IssueList issues={issues.get('') ?? []} />
      <PanelForm
        key={resets}
        label={messages.formProperties}
        definition={panel}
        initialValues={{ ...pick(definition, FORM_KEYS), layout: definition.layout ?? 'standard' }}
        keys={wizard ? WIZARD_FORM_KEYS : FORM_KEYS}
        registry={panelRegistry}
        onChanges={({ layout, ...changes }) => {
          try {
            // A layout change is its own undo step, never merged with typing.
            let next = definition;
            let announcement: string | undefined;
            if (layout !== undefined) {
              const target = layout === 'wizard' ? 'wizard' : 'standard';
              next = setLayout(next, target, messages.wrapStepTitle);
              const wrapped = target === 'wizard' && definition.fields.some((item) => !isStep(item));
              announcement = messages.layoutChanged(target === 'wizard' ? messages.layoutWizard : messages.layoutStandard, wrapped);
            }
            if (Object.keys(changes).length > 0) next = updateForm(next, changes);
            commit(next, layout !== undefined ? undefined : `form:${Object.keys(changes).join(',')}`);
            if (announcement) onAnnounce(announcement);
            setError(undefined);
          } catch (cause) {
            setError(cause instanceof BuilderError ? messages.problem(cause.problem) : String(cause));
            if (layout !== undefined) setResets((value) => value + 1);
          }
        }}
      />
      {error && <p className="lf-builder-error" role="alert">{error}</p>}
      <JsonBox
        label={messages.settings}
        description={messages.settingsDescription}
        value={definition.settings}
        validate={(value) => settingsProblems(value, messages)}
        onChange={(settings) => commit(updateForm(definition, { settings: settings as FormDef['settings'] }), 'form:settings')}
      />
      <p className="lf-builder-hint">
        {messages.versionHint(definition.version)}
        {definition.migrations && ` ${messages.migrationsHint(definition.migrations.length)}`}
      </p>
    </div>
  );
}

/** Applies a rename through the model, reporting a refusal instead of throwing. */
function useRename(props: PropertyPanelProps, item: FormItem) {
  const [error, setError] = useState<string>();
  const messages = useBuilderMessages();
  const rename = (definition: FormDef, newId: unknown): FormDef | undefined => {
    try {
      const next = renameItem(definition, item.id, typeof newId === 'string' ? newId : '');
      setError(undefined);
      return next;
    } catch (cause) {
      setError(cause instanceof BuilderError ? messages.idNotChanged(messages.problem(cause.problem)) : String(cause));
      return undefined;
    }
  };
  return { rename, error };
}

function SectionProperties(props: PropertyPanelProps & { section: SectionDef }) {
  const { definition, section, panelRegistry, issues, commit, onRenamed, selectionToken } = props;
  const { rename, error } = useRename(props, section);
  const messages = useBuilderMessages();
  const spanHasEffect = containerColumns(definition, findItem(definition, section.id)?.parent ?? null) > 1;
  const panel = useMemo(() => sectionPanel(messages, spanHasEffect), [messages, spanHasEffect]);
  return (
    <div className="lf-builder-properties">
      <h3>{messages.sectionHeading(section.title ?? section.id)}</h3>
      <IssueList issues={issues.get(section.id) ?? []} />
      <PanelForm
        label={messages.sectionProperties}
        definition={panel}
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
      <ValuePathNotes definition={definition} item={section} renamedFrom={section.id} movedValues={props.movedValues} />
      <ShowIfEditor {...props} item={section} />
    </div>
  );
}

function StepProperties(props: PropertyPanelProps & { step: StepDef }) {
  const { definition, step, panelRegistry, issues, commit, onRenamed, selectionToken } = props;
  const { rename, error } = useRename(props, step);
  const messages = useBuilderMessages();
  const panel = useMemo(() => stepPanel(messages), [messages]);
  return (
    <div className="lf-builder-properties">
      <h3>{messages.stepHeading(step.title ?? step.id)}</h3>
      <IssueList issues={issues.get(step.id) ?? []} />
      <PanelForm
        label={messages.stepProperties}
        definition={panel}
        initialValues={pick(step, STEP_KEYS)}
        keys={STEP_KEYS}
        registry={panelRegistry}
        onChanges={(changes) => {
          const { id, ...rest } = changes;
          let next: FormDef | undefined = definition;
          let currentId = step.id;
          if ('id' in changes) {
            next = rename(definition, id);
            if (!next) return;
            currentId = id as string;
          }
          if (Object.keys(rest).length > 0) next = updateItem(next, currentId, rest);
          commit(next, `${selectionToken}:${Object.keys(changes).join(',')}`);
          if (currentId !== step.id) onRenamed(currentId);
        }}
      />
      {error && <p className="lf-builder-error" role="alert">{error}</p>}
      <ShowIfEditor {...props} item={step} />
    </div>
  );
}

function ShowIfEditor({ definition, item, commit, selectionToken }: PropertyPanelProps & { item: FormItem }) {
  const messages = useBuilderMessages();
  return (
    <Group title={messages.visibility}>
      <JsonBox
        label={messages.showIf}
        description={messages.showIfDescription}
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
  const messages = useBuilderMessages();
  const withRules = !isDateFieldType(field.type);
  const spanHasEffect = containerColumns(definition, findItem(definition, field.id)?.parent ?? null) > 1;
  const panel = useMemo(() => fieldPanel(messages, withRules, spanHasEffect), [messages, withRules, spanHasEffect]);
  const keys = fieldKeys(withRules);
  const typeLabel = fieldType ? messages.typeLabel(fieldType.type, fieldType.label) : undefined;

  return (
    <div className="lf-builder-properties">
      <h3>
        {messages.fieldHeading(field.label ?? field.id)} <span className="lf-builder-type">{typeLabel ?? messages.unknownType(field.type)}</span>
      </h3>
      <IssueList issues={issues.get(field.id) ?? []} />
      <PanelForm
        label={messages.fieldProperties}
        definition={panel}
        initialValues={pick(field, keys)}
        keys={keys}
        registry={panelRegistry}
        onChanges={(changes) => {
          const { id, ...rest } = changes;
          // The panel's copy of `validation` never saw the rules box's edits, so it must not overwrite them.
          if ('validation' in rest) rest.validation = withFieldRules(rest.validation, field.validation?.rules);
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
      <ValuePathNotes definition={definition} item={field} renamedFrom={renamedFrom} movedValues={props.movedValues} />
      <Group title={messages.fieldRules}>
        <JsonBox
          label={messages.rules}
          description={messages.rulesDescription}
          value={field.validation?.rules}
          rows={6}
          validate={(value) => ruleProblems(value, messages)}
          onChange={(rules) =>
            commit(
              updateItem(definition, field.id, { validation: withFieldRules(field.validation, rules) as FieldDef['validation'] }),
              `${selectionToken}:rules`,
            )
          }
        />
      </Group>
      <Group title={messages.defaultValue}>
        <DefaultValueEditor {...props} />
      </Group>
      <Group title={messages.typeSettings(typeLabel ?? field.type)}>
        <PropsEditor definition={definition} field={field} fieldType={fieldType} extensions={extensions} panelRegistry={panelRegistry} commit={commit} selectionToken={selectionToken} />
      </Group>
      <ShowIfEditor {...props} item={field} />
    </div>
  );
}

function DefaultValueEditor({ definition, field, registry, commit, selectionToken }: PropertyPanelProps & { field: FieldDef }) {
  const fieldType = registry.get(field.type);
  const messages = useBuilderMessages();
  const apply = (value: unknown) => commit(updateItem(definition, field.id, { defaultValue: value }), `${selectionToken}:defaultValue`);
  if (!fieldType) {
    return <JsonBox label={messages.defaultValueJson} value={field.defaultValue} onChange={apply} />;
  }
  // The field edits its own default, with its own control.
  const single: FormDef = {
    id: 'lf-builder-default',
    version: 1,
    fields: [{ id: field.id, type: field.type, label: messages.defaultValue, ...(field.props ? { props: field.props } : {}) }],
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
  const messages = useBuilderMessages();
  const form = useMemo(
    () =>
      propsFormFromSchema(fieldType?.propsSchema, {
        label: (key, fallback) => messages.settingLabel(field.type, key, fallback),
        option: (key, value) => messages.settingOption(field.type, key, value),
      }),
    [fieldType, field.type, messages],
  );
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
        label={messages.propsJson}
        value={field.props}
        validate={(value) =>
          typeof value !== 'object' || value === null || Array.isArray(value) ? [messages.propsMustBeObject] : validateWith({ ...defaults, ...(value as object) })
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
          label={messages.typeSettings(messages.typeLabel(fieldType.type, fieldType.label))}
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
          label={messages.propJson(key)}
          value={resolved[key]}
          validate={(value) => validateWith({ ...resolved, [key]: value }, key)}
          onChange={(value) => store(applyPropChange(field.props, key, value, defaults, form.required))}
        />
      ))}
      {fieldKeys.length === 0 && jsonKeys.length === 0 && <p className="lf-builder-hint">{messages.noSettings}</p>}
    </>
  );
}
