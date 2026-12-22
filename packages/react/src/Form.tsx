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
import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { defaultComponents, visuallyHidden } from './components';
import { useLoomFormsContext } from './context';
import { defaultRegistry } from './fields/builtins';
import type { MessageOverrides } from '@loom-forms/core';
import { FormMessagesProvider, useResolvedMessages, type FormMessages } from './messages';
import type {
  DisplayRepeatItemProps,
  DisplayRepeatProps,
  DisplaySectionProps,
  FormComponents,
  ReactFieldRegistry,
  ReviewEditProps,
  UploadErrorHandler,
  UploadFunction,
} from './types';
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

export type { ReviewEditProps } from './types';

/** What `<Form review>` is given to render a wizard's review state. */
export interface WizardReviewContext {
  /** The values `onSubmit` would receive: visible fields only (see `getSubmittedValues`). */
  values: FormValues;
  /** The props for the Edit button of a step, by step ID. */
  editProps(stepId: string): ReviewEditProps;
  /** True while an upload, `onStepComplete` or a submit is running, or the form is disabled: Edit does nothing then. */
  disabled: boolean;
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
  /**
   * Wizard only: adds a review state after the last visible step. The last step
   * then shows Next, and a valid Next shows what this returns, under a review
   * heading (`messages.reviewTitle`), with Back and the form's Submit. Give each
   * step an Edit button with `editProps(stepId)`: it opens the step, and a valid
   * Next there returns to the review (visiting first any step not completed yet,
   * such as one the change revealed). Ignored in a standard layout. It wins over
   * the definition's `review: true`, which without it shows a built-in review page
   * (each step through `components.ReviewStep`). With neither, a wizard ends on its
   * last step as before.
   */
  review?(context: WizardReviewContext): ReactNode;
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
  review?: never;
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
  // Hidden fields have no entry, so they are skipped, and so are sections with neither an entry nor a visible repeating group.
  // Memoised, so a re-render with the same values (the built-in review on a busy or announcement change) does no new work.
  const entries = useMemo(
    () => new Map(getTextEntries(definition, values, registry, { messages }).map((entry) => [entry.path, entry])),
    [definition, values, registry, messages],
  );
  const visibility = useMemo(() => getFormVisibility(definition, values, registry), [definition, values, registry]);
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
      // A section is shown when it has an answer to show, or (outside an item) a visible repeating group, which shows even with no items.
      const hasAnswer = formFields(item).some((field) => entries.has(pathOf(field.id, scope)));
      if (!hasAnswer && (scope || !formRepeats(item).some(({ repeat }) => visibility.repeat(repeat.id)))) continue;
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
 * `current` is `undefined` and only Submit shows. With a review (`<Form review>`
 * or the definition's `review: true`) there is also a review state after the
 * last step, where `current` is `undefined` too.
 */
function useWizard(definition: FormDef, visibility: FormVisibility, hasReview: boolean, holdReview: boolean) {
  const enabled = definition.layout === 'wizard';
  const [currentId, setCurrentId] = useState<string | undefined>(undefined);
  const [inReview, setInReview] = useState(false);
  const [completed, setCompleted] = useState<ReadonlySet<string>>(() => new Set());
  const all = useMemo(() => (enabled ? definition.fields.filter(isStep) : []), [enabled, definition]);
  // A visible step with nothing visible in it (no field, no group) has nothing to show, so it is skipped like a hidden one.
  const isShown = (step: StepDef) =>
    visibility.step(step.id) && locateFields(step).some(({ field, repeat }) => (repeat ? visibility.repeat(repeat.id) : visibility.field(field.id)));
  const steps = all.filter(isShown);
  /** Which fields (and groups) of a step are visible: its sorted visible paths. Recorded when its Next validates it. */
  const signatureOf = (step: StepDef) =>
    [...new Set(locateFields(step).flatMap(({ field, repeat }) => (repeat ? (visibility.repeat(repeat.id) ? [repeat.id] : []) : visibility.field(field.id) ? [field.id] : [])))]
      .sort()
      .join('\n');
  const latestSignatureOf = useRef(signatureOf);
  latestSignatureOf.current = signatureOf;
  const signatures = useRef(new Map<string, string>());
  // After a successful submit from the review: the steps that were not done then, by their signatures then (see `accept`).
  const [accepted, setAccepted] = useState<ReadonlyMap<string, string>>(() => new Map());
  // A submit from the review succeeded: the first render after it (no longer held) records `accepted`.
  const [acceptPending, setAcceptPending] = useState(false);
  // With a review, a completed step that becomes hidden is completed no more, so it is visited again if it shows again.
  // Without a review nothing is pruned.
  let nowCompleted = completed;
  if (enabled && hasReview && [...completed].some((id) => !steps.some((step) => step.id === id))) {
    nowCompleted = new Set([...completed].filter((id) => steps.some((step) => step.id === id)));
    // A render-time update: React renders again at once, before committing, and the next pass finds nothing to prune.
    setCompleted(nowCompleted);
  }
  // A completed step is done only while its visible fields are those its Next validated: an edit elsewhere that revealed one
  // sends the user back to it before the review. This is compared only when routing (Next and the review gate), so `completed`
  // keeps the step, which counts as done again if its fields change back (and its indicator button stays).
  const isCompletedAsValidated = (step: StepDef) =>
    nowCompleted.has(step.id) && (!hasReview || signatures.current.get(step.id) === signatureOf(step));
  // Acceptance is resolved here, at render time, so it sees every change rendered by the time the submit settled (a new
  // `definition` set just before `onSubmit` resolved, say), and an accepted step whose fields change again is accepted no more.
  // Render-time updates, as for `completed` above: the next pass finds nothing to change.
  let nowAccepted = accepted;
  if (enabled && hasReview) {
    if (acceptPending && !holdReview) {
      nowAccepted = new Map(steps.filter((step) => !isCompletedAsValidated(step)).map((step) => [step.id, signatureOf(step)]));
      setAccepted(nowAccepted);
      setAcceptPending(false);
    } else {
      const stillAccepted = ([id, signature]: [string, string]) => {
        const step = steps.find((candidate) => candidate.id === id);
        return step !== undefined && signatureOf(step) === signature;
      };
      if ([...accepted].some((entry) => !stillAccepted(entry))) {
        nowAccepted = new Map([...accepted].filter(stillAccepted));
        setAccepted(nowAccepted);
      }
    }
  }
  const isDone = (step: StepDef) => isCompletedAsValidated(step) || nowAccepted.get(step.id) === signatureOf(step);
  const latestIsDone = useRef(isDone);
  latestIsDone.current = isDone;
  // The review state shows only while every visible step is done. If one is not (a render after the review was asked for
  // found the visible fields of a step changed, for example by `onStepComplete`), that step shows instead, and `EditForm`
  // moves focus to it and announces it. With no visible step only Submit shows.
  // While `holdReview` (a submit from the review is in flight) the review stays, and this waits for the submit to settle.
  const reviewBlocked = enabled && hasReview && inReview && !holdReview ? steps.find((step) => !isDone(step)) : undefined;
  const reviewing = enabled && hasReview && inReview && steps.length > 0 && !reviewBlocked;
  let current = reviewing ? undefined : (reviewBlocked ?? steps.find((step) => step.id === currentId));
  if (!current && !reviewing && steps.length > 0) {
    const at = all.findIndex((step) => step.id === currentId);
    current = at < 0 ? steps[0] : (all.slice(at + 1).find(isShown) ?? all.slice(0, at).reverse().find(isShown));
  }
  const index = current ? steps.indexOf(current) : -1;
  return {
    enabled,
    /** The form has a review state (`<Form review>`, or the definition's `review: true`), so the last visible step shows Next. */
    hasReview: enabled && hasReview,
    /** The review state is shown: `current` is `undefined`. */
    reviewing,
    /** The review was asked for but this visible step is not completed, so it shows (as `current`) instead. */
    reviewBlocked,
    /** A step's visible paths in this render: give it to `complete`. */
    signatureOf,
    /** A step's visible paths in the latest render. */
    latestSignatureOf: (step: StepDef) => latestSignatureOf.current(step),
    /**
     * Whether a step counts as done for routing, in the latest render: completed, and with a review its visible fields are
     * still those its Next validated.
     */
    latestIsDone: (step: StepDef) => latestIsDone.current(step),
    steps,
    current,
    /** 0-based position of the current step among the visible ones, or -1. */
    index,
    isFirst: index <= 0,
    isLast: index === -1 || index === steps.length - 1,
    completed: nowCompleted,
    goTo: (step: StepDef) => {
      setInReview(false);
      setAccepted((previous) => (previous.size === 0 ? previous : new Map()));
      setAcceptPending(false);
      setCurrentId(step.id);
    },
    goToReview: () => setInReview(true),
    /**
     * A submit from the review succeeded: the steps not done in the first render after it (their fields changed, or they were
     * shown, while it was in flight) do not send the user back from the review, as long as their visible fields stay as they
     * are then. Leaving the review, or a later change to those fields, ends this. Never called after a failed submit.
     */
    accept: () => setAcceptPending(true),
    /** A submit from the review starts: nothing accepted by an earlier one carries over to its outcome. */
    clearAccepted: () => {
      setAccepted((previous) => (previous.size === 0 ? previous : new Map()));
      setAcceptPending(false);
    },
    /** Marks a step completed; with a review, `signature` is its visible paths as its Next validated them (from `signatureOf`). */
    complete: (step: StepDef, signature: string | undefined) => {
      if (signature !== undefined) signatures.current.set(step.id, signature);
      setCompleted((previous) => (previous.has(step.id) ? previous : new Set(previous).add(step.id)));
    },
    /** The step is open for an edit from the review: it counts as completed again only once its own Next passes. */
    uncomplete: (step: StepDef) =>
      setCompleted((previous) => {
        if (!previous.has(step.id)) return previous;
        const rest = new Set(previous);
        rest.delete(step.id);
        return rest;
      }),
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
  review,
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
  // A review state: the app's (`review`), else the built-in page when the definition asks for one.
  const hasReview = review !== undefined || definition.review === true;
  const wizard = useWizard(definition, visibility, hasReview, state.isSubmitting);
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
  // The user left the review for a step (Edit, the indicator, or a submit that found an error): a valid Next goes back to it.
  const returnToReview = useRef(false);
  // The step the user left the review for: focus returns to its Edit button.
  const editedStep = useRef<string | undefined>(undefined);
  const stepHeadingId = (step: StepDef) => `${idPrefix}-step-${step.id}-heading`;
  const reviewHeadingId = `${idPrefix}-review-heading`;
  const reviewEditId = (stepId: string) => `${idPrefix}-review-edit-${stepId}`;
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
  // The live region's text as last committed, to compare this render's `liveText` against.
  const committedLiveText = useRef('');
  // A blocked review shows its step in this render, so say now what the effect below is about to announce (the live region
  // never reads the review's text), alternating the trailing no-break space against the committed text, as `announce` does,
  // so the same message twice in a row is announced again.
  const blockedText = wizard.reviewBlocked
    ? messages.reviewIncompleteAnnouncement(wizard.index + 1, wizard.steps.length, wizard.reviewBlocked.title)
    : undefined;
  const liveText =
    blockedText === undefined ? announcement : committedLiveText.current === blockedText ? `${blockedText} ` : blockedText;

  /** The first visible control of an item, for focus after Add (a field is visible only inside visible sections). */
  const firstControlId = (repeat: RepeatDef, index: number, key: string): string | undefined => {
    const first = locateFields(repeat).find(({ field }) => visibility.field(field.id, index) && registry.has(field.type));
    return first ? controlId(first.field, { repeat, index, key }) : undefined;
  };

  const pendingFocus = useRef<PendingFocus | null>(null);
  // The review was asked for, but a render found a visible step not completed (its fields changed after its Next was
  // validated, before React rendered): leave the review for that step. Before the focus effect below, which then focuses it.
  useLayoutEffect(() => {
    committedLiveText.current = liveText;
    const blocked = wizard.reviewBlocked;
    if (!blocked) return;
    returnToReview.current = true;
    // Keep what this render already put in the live region, so the hop changes it only once. Only if the step showed: set
    // otherwise, the announcement would render again, find the review still blocked and set it again, without end.
    if (showStep(blocked, true)) setAnnouncement(liveText);
  });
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

  /** Shows the review state. Focus goes to the Edit button of the step just edited (`edited`), else the review heading. */
  function showReview(edited: string | undefined) {
    setStepFailed(false);
    returnToReview.current = false;
    editedStep.current = undefined;
    wizard.goToReview();
    pendingFocus.current = edited
      ? { kind: 'element', id: reviewEditId(edited), fallback: reviewHeadingId }
      : { kind: 'element', id: reviewHeadingId, fallback: '' };
    announce(messages.reviewAnnouncement);
  }

  /**
   * Shows a step and moves focus to its heading, announcing "Step N of M: Title", or with `beforeReview` (a Next on the way
   * to the review that found this step not completed) why the review did not show. Returns whether it showed the step: a step
   * no longer visible is not shown, and then nothing changes.
   */
  function showStep(step: StepDef, beforeReview = false): boolean {
    // The latest visible steps: after `onStepComplete` they may differ from those of the render where Next started.
    const steps = latestSteps.current;
    // By ID: a step object from an older render (or definition) is not in the latest list. A step no longer visible is not shown.
    const position = steps.findIndex((candidate) => candidate.id === step.id);
    if (position < 0) return false;
    setStepFailed(false);
    const latest = steps[position]!;
    wizard.goTo(latest);
    pendingFocus.current = { kind: 'element', id: stepHeadingId(latest), fallback: '' };
    const announcement = beforeReview ? messages.reviewIncompleteAnnouncement : messages.stepAnnouncement;
    announce(announcement(position + 1, steps.length, latest.title));
    return true;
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
    // With a review: the visible fields this Next validated, recorded before the callback can change them.
    const signature = wizard.hasReview ? wizard.signatureOf(step) : undefined;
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
    wizard.complete(step, signature);
    if (wizard.hasReview) {
      // The review shows only once every visible step is done: the first one that is not (in order) comes first, such as a
      // step an edit revealed, one in which an edit revealed a field, or one opened by Edit and left by Back. Coming from the
      // review, done steps are skipped; otherwise the next step follows as usual.
      // This step counts only if its visible fields are still those its Next validated (the callback may have changed them).
      // `steps[at]`, not `step`: a new `definition` brings new step objects.
      const thisDone = wizard.latestSignatureOf(steps[at]!) === signature;
      const incomplete = steps.find((candidate) => (candidate.id === step.id ? !thisDone : !wizard.latestIsDone(candidate)));
      const following = returnToReview.current ? incomplete : (steps[at + 1] ?? incomplete);
      if (following) {
        // A gap found on the way to the review (coming from it, or from the last step): once it is filled, go on to the review.
        const beforeReview = returnToReview.current || !steps[at + 1];
        returnToReview.current = beforeReview;
        showStep(following, beforeReview);
      } else showReview(editedStep.current);
      return;
    }
    // Every following step may have been hidden (or removed) while the callback ran: then stay on this step, as it is now.
    showStep(steps[at + 1] ?? steps[at]!);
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

  /** The indicator's jump back to a completed step: no validation, values kept. From the review it is an Edit. */
  function goBackTo(step: StepDef) {
    if (wizard.reviewing) {
      editStep(step.id);
      return;
    }
    if (!state.isSubmitting && !stepRunning.current && !disabled) showStep(step);
  }

  function goBack() {
    if (state.isSubmitting || stepRunning.current) return;
    // From the review, Back is the last visible step, and a valid Next there comes straight back.
    if (wizard.reviewing) showStep(wizard.steps[wizard.steps.length - 1]!);
    else if (wizard.index > 0) showStep(wizard.steps[wizard.index - 1]!);
  }

  /** True while Edit does nothing: an upload, `onStepComplete` or a submit is running, or the form is disabled. */
  const reviewBusy = disabled || state.isSubmitting || uploads.size > 0;
  // The review's values, kept while they don't change, so the built-in page doesn't redo its work on every render.
  const reviewValues = useMemo(
    () => (wizard.reviewing ? getSubmittedValues(definition, state.values, registry) : undefined),
    [wizard.reviewing, definition, state.values, registry],
  );

  /** A review's Edit: shows a visible step with its values; a valid Next there returns to the review. */
  function editStep(stepId: string) {
    if (state.isSubmitting || stepRunning.current || disabled || uploads.size > 0) return;
    const step = wizard.steps.find((candidate) => candidate.id === stepId);
    if (!step) return;
    returnToReview.current = true;
    editedStep.current = step.id;
    wizard.uncomplete(step);
    showStep(step);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.isSubmitting || stepRunning.current) return;
    // In a wizard a submit from any step but the last (Next, or Enter in a field) is Next; with a review, from the last step too.
    if (wizard.enabled && wizard.current && (!wizard.isLast || wizard.hasReview)) {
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
        // From the review, fixing the step and pressing Next comes back to it.
        if (wizard.reviewing) {
          returnToReview.current = true;
          editedStep.current = step.id;
          wizard.uncomplete(step);
        }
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
    const fromReview = wizard.reviewing;
    wizard.clearAccepted();
    state.setSubmitting(true);
    try {
      await onSubmit(getSubmittedValues(definition, values, registry));
      // The review was held while the submit was in flight. Once it succeeded, a step whose fields changed meanwhile does not
      // send the user from the review to that step; after a failed submit it does.
      if (fromReview) wizard.accept();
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
    const { current, reviewing } = wizard;
    const stepColumns = current?.columns ?? 1;
    const reviewContext: WizardReviewContext | undefined =
      reviewing && reviewValues
        ? {
            values: reviewValues,
            editProps: (stepId) => ({ id: reviewEditId(stepId), type: 'button', onClick: () => editStep(stepId), disabled: reviewBusy }),
            disabled: reviewBusy,
          }
        : undefined;
    return (
      <FormMessagesProvider messages={messages}>
        <UploadProvider upload={upload} onError={onUploadError} tracker={uploads}>
          <Root definition={definition} onSubmit={handleSubmit} isSubmitting={state.isSubmitting} columns={1}>
            {wizard.steps.length > 1 && (
              <StepIndicator
                items={wizard.steps.map((step, position) => {
                  // In the review every completed step is behind the user.
                  const isCompleted = (reviewing || position < wizard.index) && wizard.completed.has(step.id);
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
              title={reviewing ? messages.reviewTitle : current?.title}
              description={current?.description}
              headingId={reviewing ? reviewHeadingId : current ? stepHeadingId(current) : ''}
              index={wizard.index + 1}
              count={wizard.steps.length}
              announcement={liveText}
              columns={stepColumns}
              {...(reviewing && { review: true })}
            >
              {current
                ? renderItems(current.fields, stepColumns, 2, undefined)
                : reviewContext &&
                  (review ? (
                    review(reviewContext)
                  ) : (
                    <DefaultReview definition={definition} registry={registry} components={components} messages={messages} context={reviewContext} />
                  ))}
            </Steps>
            {stepFailed && (
              <div id={stepErrorId} className="lf-step-error" role="alert" tabIndex={-1}>
                {messages.stepCompleteFailed}
              </div>
            )}
            <StepNav
              isFirst={reviewing ? false : wizard.isFirst}
              isLast={reviewing || (wizard.isLast && !(wizard.hasReview && current))}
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

/** What the built-in review's display components need from the edit form. */
interface ReviewScope {
  components: FormComponents;
  messages: FormMessages;
  editProps(stepId: string): ReviewEditProps;
}

const ReviewScopeContext = createContext<ReviewScope | undefined>(undefined);

/** A section of the built-in review: a step goes through `ReviewStep`, anything else to the app's `DisplaySection`, one level deeper. */
function ReviewDisplaySection(props: DisplaySectionProps) {
  const { components, messages, editProps } = useContext(ReviewScopeContext)!;
  const { section, description, columns, span, depth, children } = props;
  if (section.kind !== 'step') return <components.DisplaySection {...props} depth={depth + 1} />;
  const title = section.title || section.id;
  return (
    <components.ReviewStep
      step={section}
      title={title}
      description={description}
      columns={columns}
      span={span}
      depth={depth + 1}
      editProps={editProps(section.id)}
      editLabel={messages.editStep(title)}
    >
      {children}
    </components.ReviewStep>
  );
}

/** A repeating group on the built-in review, one level deeper (under its step's heading). */
function ReviewDisplayRepeat(props: DisplayRepeatProps) {
  const { components } = useContext(ReviewScopeContext)!;
  return <components.DisplayRepeat {...props} depth={props.depth + 1} />;
}

/** An item of a repeating group on the built-in review, one level deeper. */
function ReviewDisplayRepeatItem(props: DisplayRepeatItemProps) {
  const { components } = useContext(ReviewScopeContext)!;
  return <components.DisplayRepeatItem {...props} depth={props.depth + 1} headingLevel={props.headingLevel + 1} />;
}

interface DefaultReviewProps {
  definition: FormDef;
  registry: ReactFieldRegistry;
  components: FormComponents;
  messages: FormMessages;
  context: WizardReviewContext;
}

/**
 * The built-in review page (the definition's `review: true`, no `<Form review>`): a read-only view of the answers in
 * the app's display components, without the form's title and description (the form already shows them, and the
 * review has its own heading), with each visible step through `ReviewStep`.
 */
function DefaultReview({ definition, registry, components, messages, context }: DefaultReviewProps) {
  const reviewDefinition = useMemo(() => {
    const { title, description, ...body } = definition;
    return body;
  }, [definition]);
  const reviewComponents: FormComponents = {
    ...components,
    DisplaySection: ReviewDisplaySection,
    DisplayRepeat: ReviewDisplayRepeat,
    DisplayRepeatItem: ReviewDisplayRepeatItem,
  };
  // `.lf-review-page` marks the built-in page, so its styles (the inherited theme) don't reach a view an app renders from `review`.
  return (
    <ReviewScopeContext.Provider value={{ components, messages, editProps: context.editProps }}>
      <div className="lf-review-page">
        <Form
          mode="display"
          definition={reviewDefinition}
          values={context.values}
          emptyText={messages.reviewEmptyValue}
          registry={registry}
          components={reviewComponents}
          messages={messages}
        />
      </div>
    </ReviewScopeContext.Provider>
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
