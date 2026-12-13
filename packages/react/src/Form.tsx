import {
  formFields,
  formRepeats,
  getFormVisibility,
  type FormVisibility,
  getPath,
  getSubmittedValues,
  getTextEntries,
  isRepeat,
  isSection,
  isStep,
  itemFieldPath,
  locateFields,
  locateValues,
  MAX_REPEAT_ITEMS,
  repeatItems,
  type FormItem,
  type RepeatDef,
  type SectionDef,
  type StepDef,
  type TextEntry,
  resolveFieldProps,
  type FieldDef,
  type FieldFormContext,
  type FormDef,
  type FormValues,
} from '@loom-forms/core';
import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { defaultComponents, visuallyHidden } from './components';
import { useLoomFormsContext } from './context';
import { defaultRegistry } from './fields/builtins';
import type { MessageOverrides } from '@loom-forms/core';
import { FormMessagesProvider, useResolvedMessages, type FormMessages } from './messages';
import type { FormComponents, ReactFieldRegistry, UploadErrorHandler, UploadFunction } from './types';
import { UploadProvider, type UploadTracker } from './upload';
import { useFormState, type FormState } from './useFormState';

interface CommonFormProps {
  /** A validated definition (see `parseFormDef`). Change the `key` to reset the form for a new definition. */
  definition: FormDef;
  /** Overrides the provider's registry (or the built-ins). */
  registry?: ReactFieldRegistry;
  /** Layout overrides, merged over the provider's and the defaults. */
  components?: Partial<FormComponents>;
  /**
   * Message overrides for this form, merged over the provider's and the
   * English defaults (see `FormMessages`). Keep the object stable (a constant
   * or `useMemo`) so validation isn't recomputed on every render.
   */
  messages?: MessageOverrides<FormMessages>;
}

/** An editable form. `mode` defaults to `"edit"`. */
export interface EditFormProps extends CommonFormProps {
  mode?: 'edit';
  /** Starting values; they take precedence over each field's `defaultValue`. Read once on mount. */
  initialValues?: FormValues;
  /**
   * Called with the full live values after every edit, including the values of
   * fields currently hidden by `showIf` (so they can be restored).
   */
  onChange?(values: FormValues): void;
  /**
   * Called when the form is submitted and valid, with the values of visible
   * fields only (see `getSubmittedValues`). May return a promise.
   */
  onSubmit?(values: FormValues): void | Promise<void>;
  /**
   * Wizard only: called after a valid Next with the step's ID and the answers so
   * far (hidden fields removed, as in `onSubmit`). It may return a promise. While
   * it runs, navigation is disabled so Next cannot fire twice. If it throws or
   * rejects, the user stays on the step and sees `messages.stepCompleteFailed`
   * (the error itself is never shown). Not called by Back, the indicator or Submit.
   *
   * It ignores a form whose `layout` is not `"wizard"`. `values` holds every
   * visible field, including steps not visited yet (with their defaults), and it
   * is called again on every valid Next after going Back, so it must be
   * idempotent. Fields are read-only while it runs. Errors are not reported: log
   * them inside the callback.
   */
  onStepComplete?(stepId: string, values: FormValues): void | Promise<void>;
  /** The submit button's label; defaults to `messages.submit` ("Submit"). */
  submitLabel?: string;
  /** Disables every field and the submit button. */
  disabled?: boolean;
  /**
   * How `file` fields store a file (see `UploadFunction`); wins over the provider's.
   * A submit while an upload is running is refused: the field says to wait or
   * cancel, and focus moves to its Cancel button.
   */
  upload?: UploadFunction;
  /** Told when an upload fails, for logging; the user sees a fixed message (see `UploadErrorHandler`). Wins over the provider's. */
  onUploadError?: UploadErrorHandler;
  values?: never;
  emptyText?: never;
}

/** A read-only view of stored values. */
export interface DisplayFormProps extends CommonFormProps {
  mode: 'display';
  /** The values to show, exactly as given: defaults are not filled in, and a missing value is empty. */
  values: FormValues;
  /** Shown for unanswered fields. Defaults to `messages.emptyValue` ("—"). */
  emptyText?: ReactNode;
  initialValues?: never;
  onChange?: never;
  onSubmit?: never;
  onStepComplete?: never;
  submitLabel?: never;
  disabled?: never;
  upload?: never;
  onUploadError?: never;
}

/**
 * Props for `<Form>`, discriminated by `mode`: edit-only props are rejected
 * in display mode, and `values` is rejected in edit mode.
 */
export type FormProps = EditFormProps | DisplayFormProps;

/**
 * Renders a form definition as an editable form (`mode="edit"`, the default)
 * or as a read-only view of stored values (`mode="display"`).
 *
 * Changing `mode` on the same element swaps the component underneath, which
 * resets edit state; keep values in your own state to carry them across.
 */
export function Form(props: FormProps) {
  return props.mode === 'display' ? <DisplayForm {...props} /> : <EditForm {...props} />;
}

/** The registry and components in effect: props, then provider, then defaults. */
function useFormConfig(registryProp: ReactFieldRegistry | undefined, componentsProp: Partial<FormComponents> | undefined) {
  const context = useLoomFormsContext();
  const registry = registryProp ?? context.registry ?? defaultRegistry;
  const components: FormComponents = { ...defaultComponents, ...context.components, ...componentsProp };
  return { registry, components };
}

/** The form's `columns` as a whole number from 1 to 4, so a definition that skipped `parseFormDef` cannot ask for a huge grid. */
function clampColumns(columns: number | undefined): number {
  return Number.isInteger(columns) ? Math.min(Math.max(columns!, 1), 4) : 1;
}

/**
 * The columns a section (or step) takes in its parent's grid: its `span`, or
 * the parent's full width without one, clamped to the parent's `columns`.
 */
function containerSpan(item: SectionDef | StepDef, parentColumns: number): number {
  const span = item.kind === 'section' && Number.isInteger(item.span) ? item.span! : parentColumns;
  return Math.min(Math.max(span, 1), parentColumns);
}

/** The item a part of the form is rendered for, inside a repeating group. */
interface ItemScope {
  repeat: RepeatDef;
  index: number;
  /** The item's stable key (edit mode), used in DOM IDs. */
  key: string;
}

function DisplayForm({ definition, values, emptyText, registry: registryProp, components: componentsProp, messages: ownMessages }: DisplayFormProps) {
  const { registry, components } = useFormConfig(registryProp, componentsProp);
  const messages = useResolvedMessages(ownMessages);
  const { DisplayRoot, DisplayList, DisplayField, DisplaySection, DisplayRepeat, DisplayRepeatItem } = components;
  // Hidden fields have no entry, so they and sections without entries are skipped.
  const entries = new Map(getTextEntries(definition, values, registry, { messages }).map((entry) => [entry.path, entry]));
  const visibility = getFormVisibility(definition, values, registry);
  // A wizard has no form-level columns (`checkDefinition` reports it); each step lays out by its own `columns`.
  const formColumns = definition.layout === 'wizard' ? 1 : clampColumns(definition.columns);

  const renderField = ({ field, label, text, empty, path, repeat }: TextEntry, columns: number) => {
    const fieldType = registry.get(field.type);
    let content: ReactNode = text;
    if (empty) {
      content = emptyText ?? messages.emptyValue;
    } else if (fieldType?.Display) {
      const scope = repeat && { repeat: repeat.repeat, index: repeat.index };
      const form: FieldFormContext = {
        values,
        evaluate: (condition) => visibility.evaluate(condition, scope),
        read: (id) => visibility.read(id, scope),
        setting: (name) => visibility.setting(name),
      };
      content = <fieldType.Display field={field} props={resolveFieldProps(fieldType, field)} value={getPath(values, path)} form={form} />;
    }
    return (
      <DisplayField
        key={path}
        field={field}
        fieldType={fieldType}
        label={label}
        text={text}
        empty={empty}
        span={Math.min(Math.max(field.span ?? 1, 1), columns)}
      >
        {content}
      </DisplayField>
    );
  };

  const pathOf = (fieldId: string, scope: Omit<ItemScope, 'key'> | undefined) =>
    scope ? itemFieldPath(scope.repeat, scope.index, fieldId) : fieldId;

  /** Runs of consecutive fields go in one `DisplayList`, so `dt`/`dd` always sit inside a `dl`. */
  const renderItems = (items: readonly FormItem[], columns: number, depth: number, scope: Omit<ItemScope, 'key'> | undefined): ReactNode[] => {
    const out: ReactNode[] = [];
    let run: TextEntry[] = [];
    const flush = () => {
      if (run.length > 0) out.push(
          <DisplayList key={`list-${run[0]!.path}`} columns={columns}>
            {run.map((entry) => renderField(entry, columns))}
          </DisplayList>,
        );
      run = [];
    };
    for (const item of items) {
      if (isRepeat(item)) {
        if (scope || !visibility.repeat(item.id)) continue;
        flush();
        const all = repeatItems(values, item);
        const shown = Math.min(all.length, MAX_REPEAT_ITEMS);
        const itemsDepth = depth + 1;
        // Sections' headings follow their depth (h3 at the top); an item's sits under its group's title, or in its place.
        const itemHeadingLevel = depth + 2 + (item.title ? 1 : 0);
        out.push(
          <DisplayRepeat
            key={`repeat-${item.id}`}
            repeat={item}
            title={item.title}
            description={item.description}
            depth={depth}
            count={all.length}
            more={all.length > shown ? messages.moreItems(all.length - shown, item) : undefined}
          >
            {shown === 0
              ? (emptyText ?? messages.emptyValue)
              : Array.from({ length: shown }, (_value, index) => (
                  <DisplayRepeatItem key={index} repeat={item} index={index} heading={messages.itemHeading(item, index + 1)} depth={itemsDepth} headingLevel={itemHeadingLevel} columns={item.columns ?? 1}>
                    {renderItems(item.fields, item.columns ?? 1, itemsDepth + 1, { repeat: item, index })}
                  </DisplayRepeatItem>
                ))}
          </DisplayRepeat>,
        );
        continue;
      }
      if (!isSection(item) && !isStep(item)) {
        const entry = entries.get(pathOf(item.id, scope));
        if (entry) run.push(entry);
        continue;
      }
      if (!formFields(item).some((field) => entries.has(pathOf(field.id, scope)))) continue;
      flush();
      const sectionColumns = item.columns ?? 1;
      out.push(
        <DisplaySection
          key={`${item.kind}-${item.id}`}
          section={item}
          title={item.title}
          description={item.description}
          columns={sectionColumns}
          span={containerSpan(item, columns)}
          depth={depth}
        >
          {renderItems(item.fields, sectionColumns, depth + 1, scope)}
        </DisplaySection>,
      );
    }
    flush();
    return out;
  };

  return (
    <FormMessagesProvider messages={messages}>
      <DisplayRoot definition={definition} columns={formColumns}>
        {renderItems(definition.fields, formColumns, 1, undefined)}
      </DisplayRoot>
    </FormMessagesProvider>
  );
}

/** Where focus goes after the next render: resolved then, when the new DOM exists. */
type PendingFocus =
  | { kind: 'first-control'; repeat: RepeatDef; key: string }
  | { kind: 'after-remove'; repeat: RepeatDef; index: number }
  | { kind: 'element'; id: string; fallback: string }
  | { kind: 'path'; path: string };

/**
 * Wizard state: the visible top-level steps in order, the current one and the
 * ones completed (Next passed). The current step is kept by ID and resolved on
 * every render, so one that becomes hidden gives way to the nearest visible
 * step (the next, else the previous) without any effect. With no visible step
 * `current` is `undefined` and only Submit shows.
 */
function useWizard(definition: FormDef, visibility: FormVisibility) {
  const enabled = definition.layout === 'wizard';
  const [currentId, setCurrentId] = useState<string | undefined>(undefined);
  const [completed, setCompleted] = useState<ReadonlySet<string>>(() => new Set());
  const all = useMemo(() => (enabled ? definition.fields.filter(isStep) : []), [enabled, definition]);
  // A visible step with nothing visible in it (no field, no group) has nothing to show, so it is skipped like a hidden one.
  const isShown = (step: StepDef) =>
    visibility.step(step.id) && locateFields(step).some(({ field, repeat }) => (repeat ? visibility.repeat(repeat.id) : visibility.field(field.id)));
  const steps = all.filter(isShown);
  let current = steps.find((step) => step.id === currentId);
  if (!current && steps.length > 0) {
    const at = all.findIndex((step) => step.id === currentId);
    current = at < 0 ? steps[0] : (all.slice(at + 1).find(isShown) ?? all.slice(0, at).reverse().find(isShown));
  }
  const index = current ? steps.indexOf(current) : -1;
  return {
    enabled,
    steps,
    current,
    /** 0-based position of the current step among the visible ones, or -1. */
    index,
    isFirst: index <= 0,
    isLast: index === -1 || index === steps.length - 1,
    completed,
    goTo: (step: StepDef) => setCurrentId(step.id),
    complete: (step: StepDef) => setCompleted((previous) => (previous.has(step.id) ? previous : new Set(previous).add(step.id))),
  };
}

function EditForm({
  definition,
  initialValues,
  registry: registryProp,
  components: componentsProp,
  onChange,
  onSubmit,
  onStepComplete,
  submitLabel,
  disabled: formDisabled = false,
  upload,
  onUploadError,
  messages: ownMessages,
}: EditFormProps) {
  const { registry, components } = useFormConfig(registryProp, componentsProp);
  const messages = useResolvedMessages(ownMessages);
  const [uploads] = useState<UploadTracker>(() => new Map());
  const state = useFormState(definition, registry, initialValues, onChange, messages);
  // Hidden fields and sections are not rendered; field values stay in state (D15).
  const visibility = useMemo(() => getFormVisibility(definition, state.values, registry), [definition, state.values, registry]);
  const wizard = useWizard(definition, visibility);
  // `onStepComplete` is running (`stepBusy` disables the buttons; the ref stops a second Next before that render), or it failed on this step.
  const [stepBusy, setStepBusy] = useState(false);
  const stepRunning = useRef(false);
  const [stepFailed, setStepFailed] = useState(false);
  const idPrefix = useId();
  const stepErrorId = `${idPrefix}-step-error`;
  // While `onStepComplete` runs the fields are read-only too, so what it was given stays what the user sees and no upload can start.
  const disabled = formDisabled || stepBusy;
  const latestSteps = useRef(wizard.steps);
  latestSteps.current = wizard.steps;
  const stepHeadingId = (step: StepDef) => `${idPrefix}-step-${step.id}-heading`;
  const controlId = (field: FieldDef, scope: ItemScope | undefined) =>
    scope ? `${idPrefix}-${scope.repeat.id}-${scope.key}-${field.id}` : `${idPrefix}-${field.id}`;
  const itemIds = (repeat: RepeatDef, key: string) => {
    const base = `${idPrefix}-${repeat.id}-${key}`;
    return { heading: `${base}-heading`, remove: `${base}-remove`, moveUp: `${base}-up`, moveDown: `${base}-down` };
  };
  const repeatIds = (repeat: RepeatDef) => {
    const base = `${idPrefix}-${repeat.id}`;
    return { description: `${base}-description`, error: `${base}-error`, add: `${base}-add` };
  };

  // Announcements for item actions. A trailing no-break space alternates so
  // the same words twice in a row are still announced.
  const [announcement, setAnnouncement] = useState('');
  const announce = (text: string) => setAnnouncement((previous) => (previous === text ? `${text} ` : text));

  /** The first visible control of an item, for focus after Add (a field is visible only inside visible sections). */
  const firstControlId = (repeat: RepeatDef, index: number, key: string): string | undefined => {
    const first = locateFields(repeat).find(({ field }) => visibility.field(field.id, index) && registry.has(field.type));
    return first ? controlId(first.field, { repeat, index, key }) : undefined;
  };

  const pendingFocus = useRef<PendingFocus | null>(null);
  useLayoutEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    pendingFocus.current = null;
    const byId = (id: string | undefined) => (id ? document.getElementById(id) : null);
    let target: HTMLElement | null = null;
    if (pending.kind === 'first-control') {
      const keys = state.itemKeys(pending.repeat.id);
      const index = keys.indexOf(pending.key);
      const control = firstControlId(pending.repeat, index, pending.key);
      const heading = itemIds(pending.repeat, pending.key).heading;
      if (control && !byId(control)) {
        // Some design systems (Base UI's Field) apply the `id` they are given in
        // a layout effect of their own, re-rendering once more before it is in
        // the DOM; try again once that render is done.
        queueMicrotask(() => (byId(control) ?? byId(heading))?.focus());
        return;
      }
      target = byId(control) ?? byId(heading);
    } else if (pending.kind === 'after-remove') {
      // The next item (now at the removed index), else the previous one, else Add.
      const keys = state.itemKeys(pending.repeat.id);
      const key = keys[pending.index] ?? keys[pending.index - 1];
      target = byId(key ? itemIds(pending.repeat, key).heading : undefined) ?? byId(repeatIds(pending.repeat).add);
    } else if (pending.kind === 'path') {
      focusPath(pending.path);
      return;
    } else {
      const element = byId(pending.id);
      target = element && !(element as HTMLButtonElement).disabled ? element : byId(pending.fallback);
    }
    target?.focus();
  });

  /** Shows a step and moves focus to its heading, announcing "Step N of M: Title". */
  function showStep(step: StepDef) {
    setStepFailed(false);
    const position = wizard.steps.indexOf(step);
    wizard.goTo(step);
    pendingFocus.current = { kind: 'element', id: stepHeadingId(step), fallback: '' };
    announce(messages.stepAnnouncement(position + 1, wizard.steps.length, step.title));
  }

  /** Next: validates the current step's values (and its groups), then advances, or stays and focuses the first error. */
  async function goNext(step: StepDef) {
    if (stepRunning.current) return;
    if (refuseWhileUploading()) return;
    const paths = new Set([
      ...locateValues(definition, state.values).filter((location) => location.steps.some((s) => s.id === step.id)).map((location) => location.path),
      ...formRepeats(step).map(({ repeat }) => repeat.id),
    ]);
    state.touch([...paths]);
    // Errors come in page order (see `validateForm`).
    const firstInvalid = Object.keys(state.errors).find((path) => paths.has(path));
    if (firstInvalid !== undefined) {
      focusPath(firstInvalid);
      return;
    }
    let next = wizard.steps[wizard.index + 1]!;
    if (onStepComplete) {
      stepRunning.current = true;
      setStepBusy(true);
      setStepFailed(false);
      try {
        await onStepComplete(step.id, getSubmittedValues(definition, state.values, registry));
      } catch {
        // The error may name servers or tokens, so only the fixed message is shown.
        setStepFailed(true);
        pendingFocus.current = { kind: 'element', id: stepErrorId, fallback: '' };
        return;
      } finally {
        stepRunning.current = false;
        setStepBusy(false);
      }
    }
    // Look the next step up again: the visible steps may have changed (for example by the app) while the callback ran.
    const steps = latestSteps.current;
    const at = steps.findIndex((candidate) => candidate.id === step.id);
    if (at < 0) return;
    next = steps[at + 1] ?? next;
    wizard.complete(step);
    showStep(next);
  }

  /** A file still uploading is not part of the values yet: tells the user to wait, focuses the topmost uploading field and returns true. */
  function refuseWhileUploading(): boolean {
    if (uploads.size === 0) return false;
    for (const refuse of [...uploads.values()]) refuse();
    // Focus the topmost of the uploading fields, not the one whose upload started first.
    const controls = [...uploads.keys()].map((id) => document.getElementById(id)).filter((element) => element !== null);
    controls.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    controls[0]?.focus();
    return true;
  }

  /** The visible step a value path belongs to, if any. */
  function stepOfPath(path: string): StepDef | undefined {
    const stepId =
      formRepeats(definition).find(({ repeat }) => repeat.id === path)?.steps[0]?.id ??
      locateValues(definition, state.values).find((location) => location.path === path)?.steps[0]?.id;
    return wizard.steps.find((step) => step.id === stepId);
  }

  /** The indicator's jump back to a completed step: no validation, values kept. */
  function goBackTo(step: StepDef) {
    if (!state.isSubmitting && !stepRunning.current && !disabled) showStep(step);
  }

  function goBack() {
    if (!state.isSubmitting && !stepRunning.current && wizard.index > 0) showStep(wizard.steps[wizard.index - 1]!);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.isSubmitting || stepRunning.current) return;
    // In a wizard a submit from any step but the last (Next, or Enter in a field) is Next.
    if (wizard.enabled && wizard.current && !wizard.isLast) {
      await goNext(wizard.current);
      return;
    }
    // A file still uploading is not part of the values yet, so submitting now would silently drop it.
    if (refuseWhileUploading()) return;
    const { values, errors } = state.attemptSubmit();
    // Errors come in page order (see `validateForm`).
    const firstInvalid = Object.keys(errors)[0];
    if (firstInvalid !== undefined) {
      const step = wizard.enabled ? stepOfPath(firstInvalid) : undefined;
      if (step && step !== wizard.current) {
        // The control is not in the DOM yet: show its step, then focus it after that render.
        const position = wizard.steps.indexOf(step);
        wizard.goTo(step);
        pendingFocus.current = { kind: 'path', path: firstInvalid };
        announce(messages.stepAnnouncement(position + 1, wizard.steps.length, step.title));
      } else {
        focusPath(firstInvalid);
      }
      return;
    }
    if (!onSubmit) return;
    state.setSubmitting(true);
    try {
      await onSubmit(getSubmittedValues(definition, values, registry));
    } finally {
      state.setSubmitting(false);
    }
  }

  /** Focuses the control for a value path; a group's own error focuses its Add button. */
  function focusPath(path: string) {
    const repeat = formRepeats(definition).find((location) => location.repeat.id === path)?.repeat;
    if (repeat) {
      document.getElementById(repeatIds(repeat).add)?.focus();
      return;
    }
    const location = locateValues(definition, state.values).find((candidate) => candidate.path === path);
    if (!location) return;
    const scope = location.repeat && {
      ...location.repeat,
      key: state.itemKeys(location.repeat.repeat.id)[location.repeat.index] ?? '',
    };
    document.getElementById(controlId(location.field, scope))?.focus();
  }

  const renderRepeat = (repeat: RepeatDef, columns: number, depth: number): ReactNode => {
    const keys = state.itemKeys(repeat.id);
    const count = keys.length;
    const min = repeat.minItems ?? 0;
    const max = Math.min(repeat.maxItems ?? MAX_REPEAT_ITEMS, MAX_REPEAT_ITEMS);
    const error = state.visibleError(repeat.id);
    const heading = (index: number) => messages.itemHeading(repeat, index + 1);
    const ids = repeatIds(repeat);
    const itemDepth = depth + 1;
    return (
      <components.Repeat
        key={`repeat-${repeat.id}`}
        repeat={repeat}
        title={repeat.title}
        description={repeat.description}
        error={error}
        invalid={error !== undefined}
        ids={ids}
        count={count}
        canAdd={!disabled && count < max}
        onAdd={() => {
          const key = state.addItem(repeat);
          pendingFocus.current = { kind: 'first-control', repeat, key };
          announce(messages.itemAdded(heading(count), repeat));
        }}
        addLabel={messages.addItem(repeat)}
        depth={depth}
        disabled={disabled}
      >
        {keys.slice(0, MAX_REPEAT_ITEMS).map((key, index) => {
          const scope: ItemScope = { repeat, index, key };
          const itemIdsForKey = itemIds(repeat, key);
          const move = (to: number, button: 'moveUp' | 'moveDown') => {
            state.moveItem(repeat, index, to);
            pendingFocus.current = { kind: 'element', id: itemIdsForKey[button], fallback: itemIdsForKey.heading };
            announce(messages.itemMoved(heading(index), heading(to), repeat));
          };
          return (
            <components.RepeatItem
              key={key}
              repeat={repeat}
              index={index}
              count={count}
              heading={heading(index)}
              ids={itemIdsForKey}
              labels={{
                remove: messages.removeItem(heading(index), repeat),
                moveUp: messages.moveItemUp(heading(index), repeat),
                moveDown: messages.moveItemDown(heading(index), repeat),
              }}
              canRemove={!disabled && count > min}
              canMoveUp={!disabled && index > 0}
              canMoveDown={!disabled && index < count - 1}
              onRemove={() => {
                state.removeItem(repeat, index);
                pendingFocus.current = { kind: 'after-remove', repeat, index };
                announce(messages.itemRemoved(heading(index), repeat));
              }}
              onMoveUp={() => move(index - 1, 'moveUp')}
              onMoveDown={() => move(index + 1, 'moveDown')}
              columns={repeat.columns ?? 1}
              depth={itemDepth}
              // Edit-mode titles are legends, so the closest heading above is the form title (h2).
              headingLevel={3}
              disabled={disabled}
            >
              {renderItems(repeat.fields, repeat.columns ?? 1, itemDepth + 1, scope)}
            </components.RepeatItem>
          );
        })}
      </components.Repeat>
    );
  };

  /** Fields, sections and groups at one level; `columns` is the enclosing container's (1 at the top). */
  const renderItems = (items: readonly FormItem[], columns: number, depth: number, scope: ItemScope | undefined): ReactNode[] =>
    items.map((item) => {
      if (isRepeat(item)) {
        // Repeats cannot nest (the schema rejects it); a hidden group hides all its items.
        if (scope || !visibility.repeat(item.id)) return null;
        return renderRepeat(item, columns, depth);
      }
      if (isStep(item)) {
        const hasContent = locateFields(item).some(({ field }) => visibility.field(field.id, scope?.index));
        if (!visibility.step(item.id, scope?.index) || !hasContent) return null;
        const stepColumns = item.columns ?? 1;
        return (
          <components.Section
            key={`step-${item.id}`}
            section={item}
            title={item.title}
            description={item.description}
            columns={stepColumns}
            span={containerSpan(item, columns)}
            depth={depth}
          >
            {renderItems(item.fields, stepColumns, depth + 1, scope)}
          </components.Section>
        );
      }
      if (isSection(item)) {
        const hasContent = locateFields(item).some(({ field }) => visibility.field(field.id, scope?.index));
        if (!visibility.section(item.id, scope?.index) || !hasContent) return null;
        const sectionColumns = item.columns ?? 1;
        return (
          <components.Section
            key={`section-${item.id}`}
            section={item}
            title={item.title}
            description={item.description}
            columns={sectionColumns}
            span={containerSpan(item, columns)}
            depth={depth}
          >
            {renderItems(item.fields, sectionColumns, depth + 1, scope)}
          </components.Section>
        );
      }
      if (!visibility.field(item.id, scope?.index)) return null;
      return (
        <FieldSlot
          key={item.id}
          field={item}
          path={scope ? itemFieldPath(scope.repeat, scope.index, item.id) : item.id}
          registry={registry}
          components={components}
          state={state}
          visibility={visibility}
          scope={scope}
          controlId={controlId(item, scope)}
          formDisabled={disabled}
          span={Math.min(Math.max(item.span ?? 1, 1), columns)}
        />
      );
    });

  const { Root, SubmitButton } = components;
  // A wizard shows one step at a time, laid out by the step's `columns`; it has no form-level columns.
  const formColumns = wizard.enabled ? 1 : clampColumns(definition.columns);
  const hasRepeats = formRepeats(definition).length > 0;
  const { Steps, StepNav, StepIndicator } = components;
  const submitButton = (
    <SubmitButton isSubmitting={state.isSubmitting} disabled={disabled}>
      {submitLabel ?? messages.submit}
    </SubmitButton>
  );
  if (wizard.enabled) {
    const { current } = wizard;
    const stepColumns = current?.columns ?? 1;
    return (
      <FormMessagesProvider messages={messages}>
        <UploadProvider upload={upload} onError={onUploadError} tracker={uploads}>
          <Root definition={definition} onSubmit={handleSubmit} isSubmitting={state.isSubmitting} columns={1}>
            {wizard.steps.length > 1 && (
              <StepIndicator
                items={wizard.steps.map((step, position) => {
                  const isCompleted = position < wizard.index && wizard.completed.has(step.id);
                  return {
                    step,
                    state: position === wizard.index ? 'current' : isCompleted ? 'completed' : 'upcoming',
                    onSelect: isCompleted ? () => goBackTo(step) : undefined,
                  };
                })}
                label={messages.stepsLabel}
                disabled={disabled || state.isSubmitting || stepBusy}
              />
            )}
            <Steps
              step={current}
              title={current?.title}
              description={current?.description}
              headingId={current ? stepHeadingId(current) : ''}
              index={wizard.index + 1}
              count={wizard.steps.length}
              announcement={announcement}
              columns={stepColumns}
            >
              {current && renderItems(current.fields, stepColumns, 2, undefined)}
            </Steps>
            {stepFailed && (
              <div id={stepErrorId} className="lf-step-error" role="alert" tabIndex={-1}>
                {messages.stepCompleteFailed}
              </div>
            )}
            <StepNav
              isFirst={wizard.isFirst}
              isLast={wizard.isLast}
              onBack={goBack}
              backLabel={messages.back}
              nextLabel={messages.next}
              isSubmitting={state.isSubmitting || stepBusy}
              disabled={disabled}
              submit={submitButton}
            />
          </Root>
        </UploadProvider>
      </FormMessagesProvider>
    );
  }
  return (
    <FormMessagesProvider messages={messages}>
      <UploadProvider upload={upload} onError={onUploadError} tracker={uploads}>
      <Root definition={definition} onSubmit={handleSubmit} isSubmitting={state.isSubmitting} columns={formColumns}>
        {renderItems(definition.fields, formColumns, 1, undefined)}
        {hasRepeats && (
          <div role="status" className="lf-announcer" style={visuallyHidden}>
            {announcement}
          </div>
        )}
        {submitButton}
      </Root>
      </UploadProvider>
    </FormMessagesProvider>
  );
}

interface FieldSlotProps {
  field: FieldDef;
  /** Where the value is stored: the field ID, or e.g. `children[1].name` in an item. */
  path: string;
  registry: ReactFieldRegistry;
  components: FormComponents;
  state: FormState;
  /** What is visible now; also how a field's `form.evaluate` reads conditions. */
  visibility: FormVisibility;
  /** The repeating-group item the field is in, if any. */
  scope: ItemScope | undefined;
  controlId: string;
  formDisabled: boolean;
  span: number;
}

/** Looks up the field's type and renders its `Edit` inside the wrapper. */
function FieldSlot({ field, path, registry, components, state, visibility, scope, controlId, formDisabled, span }: FieldSlotProps) {
  const fieldType = registry.get(field.type);
  if (!fieldType) return <components.UnknownField field={field} span={span} />;

  const error = state.visibleError(path);
  const descriptionId = `${controlId}-description`;
  const errorId = `${controlId}-error`;
  const describedBy = [field.description ? descriptionId : undefined, error ? errorId : undefined]
    .filter(Boolean)
    .join(' ');
  const invalid = error !== undefined;
  const required = field.required === true;
  const disabled = formDisabled || field.disabled === true;
  const { Edit } = fieldType;

  return (
    <components.FieldWrapper
      field={field}
      fieldType={fieldType}
      label={field.label}
      description={field.description}
      error={error}
      controlId={controlId}
      name={path}
      descriptionId={descriptionId}
      errorId={errorId}
      labelPlacement={fieldType.labelPlacement ?? 'before'}
      invalid={invalid}
      required={required}
      disabled={disabled}
      span={span}
    >
      <Edit
        field={field}
        props={resolveFieldProps(fieldType, field)}
        value={getPath(state.values, path)}
        onChange={(value: unknown) => state.setValue(path, value)}
        onBlur={() => state.blur(path)}
        id={controlId}
        name={path}
        describedBy={describedBy || undefined}
        invalid={invalid}
        required={required}
        disabled={disabled}
        error={error}
        form={{
          values: state.values,
          evaluate: (condition) => visibility.evaluate(condition, scope && { repeat: scope.repeat, index: scope.index }),
          read: (id) => visibility.read(id, scope && { repeat: scope.repeat, index: scope.index }),
          setting: (name) => visibility.setting(name),
        }}
      />
    </components.FieldWrapper>
  );
}
