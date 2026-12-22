import type { FieldDef, FieldFormContext, FileRef, FieldRegistry, FieldTypeCore, FormDef, RepeatDef, SectionDef, StepDef } from '@loom-forms/core';
import type { ComponentType, FormEvent, ReactNode } from 'react';

/**
 * Props every field `Edit` component receives.
 *
 * Accessibility wiring is passed in rather than rendered for you, so design
 * system components can apply it their own way: put `id` on the focusable
 * element (the form focuses it when submit fails), and use `describedBy`,
 * `invalid` and `required` for the matching aria attributes.
 */
export interface FieldEditProps<V = unknown> {
  field: FieldDef;
  /** The type's `defaultProps` overlaid with the field's `props`. */
  props: Record<string, unknown>;
  value: V;
  onChange(value: V): void;
  onBlur(): void;
  /** DOM id for the focusable control; the label's `htmlFor` points here. */
  id: string;
  /**
   * The value path, for the `name` attribute: the field ID, or e.g.
   * `children[0].name` for a field inside a repeating group.
   */
  name: string;
  /** Space-separated ids of the description and error elements, if shown. */
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
  disabled: boolean;
  /** The visible error message, if any. */
  error: string | undefined;
  /**
   * What this field can read of the form around it: every value, `evaluate` for a
   * condition (scoped to the item for a field in a repeating group, exactly as
   * `showIf` reads) and `setting`. Always set inside `<Form>`; absent if you
   * render an `Edit` yourself, so a control that reads it must work without it.
   */
  form?: FieldFormContext;
}

export interface FieldDisplayProps<V = unknown> {
  field: FieldDef;
  props: Record<string, unknown>;
  value: V;
  /**
   * What this field can read of the form around it, as `Edit` gets it and scoped the same way
   * (to the item, inside a repeating group). Set by `<Form mode="display">`; absent if you render a
   * `Display` yourself, so a component that reads it must work without it.
   */
  form?: FieldFormContext;
}

/** A field type with React components. Extends the UI-free core contract. */
export interface FieldType<V = unknown> extends FieldTypeCore<V> {
  Edit: ComponentType<FieldEditProps<V>>;
  /** Rich read-only rendering; `toText` is used when absent. */
  Display?: ComponentType<FieldDisplayProps<V>>;
  /**
   * Where the label goes relative to the control. Checkboxes and switches put
   * it after. Defaults to "before".
   */
  labelPlacement?: 'before' | 'after';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyFieldType = FieldType<any>;

export type ReactFieldRegistry = FieldRegistry<AnyFieldType>;

/** Identity helper that infers `V` once for `emptyValue`, `toText` and `Edit`. */
export function defineFieldType<V>(fieldType: FieldType<V>): FieldType<V> {
  return fieldType;
}

export interface FormRootProps {
  definition: FormDef;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  isSubmitting: boolean;
  /** The definition's `columns`, 1–4 (default 1; always 1 in a wizard). Top-level fields carry their own `span`. */
  columns: number;
  children: ReactNode;
}

/** Renders the label, description and error around one field's control. */
export interface FieldWrapperProps {
  field: FieldDef;
  fieldType: AnyFieldType;
  label: string | undefined;
  description: string | undefined;
  error: string | undefined;
  /** The control's DOM id (for `<label htmlFor>`). */
  controlId: string;
  /** As `FieldEditProps.name`: the value path, for wrappers that name the control themselves. */
  name: string;
  /** Put this id on the description element, if one is rendered. */
  descriptionId: string;
  /** Put this id on the error element, if one is rendered. */
  errorId: string;
  labelPlacement: 'before' | 'after';
  invalid: boolean;
  required: boolean;
  disabled: boolean;
  /**
   * Grid columns to span in the enclosing container: the field's `span`, clamped
   * to the container's `columns` (the form's at the top level, a section's or
   * group's inside one).
   */
  span: number;
  /** The field's `Edit` component. */
  children: ReactNode;
}

export interface SubmitButtonProps {
  isSubmitting: boolean;
  disabled: boolean;
  children: ReactNode;
}

export interface UnknownFieldProps {
  field: FieldDef;
  /** As in `FieldWrapperProps`. */
  span: number;
}

/** Edit mode: a section of the form, laying its children out in `columns`. */
export interface SectionProps {
  /** The section, or the step when a standard (non-wizard) form shows a step as a titled section. */
  section: SectionDef | StepDef;
  title: string | undefined;
  description: string | undefined;
  /** The section's (or step's) `columns`, 1–4 (default 1). Children carry their own `span`. */
  columns: number;
  /**
   * Grid columns to span in the enclosing container: the section's `span` (a
   * step has none), or the container's full width without one, clamped to the
   * container's `columns`. The default component sets `--lf-span` from it.
   */
  span: number;
  /** Nesting level: 1 for a top-level section. */
  depth: number;
  /** Its visible fields and nested sections. */
  children: ReactNode;
}

/** Edit mode, wizard layout: the current step, with the live region that announces step changes. */
export interface StepsProps {
  /** The current step, or `undefined` when no step is visible (then render only the live region) or in the review state (see `review`). */
  step: StepDef | undefined;
  /** The step's title, or in the review state the `reviewTitle` message. */
  title: string | undefined;
  description: string | undefined;
  /** Put this id on the step heading (or, in the review state, the review heading); it takes focus (`tabIndex={-1}`) after a step change. */
  headingId: string;
  /** 1-based position of the step among the visible steps; 0 when `step` is `undefined` (no visible step, or `review` is true). */
  index: number;
  /** How many steps are visible. */
  count: number;
  /** The text for a polite live region (`role="status"`); keep that element mounted. */
  announcement: string;
  /** The step's `columns`, 1–4 (default 1). Children carry their own `span`. */
  columns: number;
  /** The step's visible fields, sections and groups, or in the review state what `<Form review>` returned. */
  children: ReactNode;
  /**
   * True in the review state (`<Form review>`, after the last visible step): `step` is `undefined`, and the
   * heading (`title`, with `headingId`) and `children` are the review. A component that ignores it renders no
   * review heading. Absent outside the review state.
   */
  review?: boolean;
}

/** One visible step in the wizard's step indicator. */
export interface StepIndicatorItem {
  step: StepDef;
  /** `completed`: Next passed and it comes before the current step. `current`: the step shown. `upcoming`: any other visible step. */
  state: 'completed' | 'current' | 'upcoming';
  /** Present only for a completed step: jumps back to it, keeping all values and running no validation. Never offered for the current or an upcoming step. */
  onSelect: (() => void) | undefined;
}

/** Edit mode, wizard layout: the ordered list of visible steps. Not rendered when only one step is visible. */
export interface StepIndicatorProps {
  /** The visible steps in order. */
  items: readonly StepIndicatorItem[];
  /** The accessible name of the list (a catalog message). */
  label: string;
  /** True while the form is submitting or disabled: jumping back is not offered then. */
  disabled: boolean;
}

/** Edit mode, wizard layout: Back, Next and Submit. */
export interface StepNavProps {
  /** True on the first visible step (or when none is visible): no Back. */
  isFirst: boolean;
  /** True on the last visible step (or when none is visible): Submit instead of Next. */
  isLast: boolean;
  /** Goes to the previous visible step without validating. */
  onBack(): void;
  backLabel: string;
  /** Next is a submit button: the form's submit handler validates the step and advances (so Enter in a field works too). */
  nextLabel: string;
  isSubmitting: boolean;
  disabled: boolean;
  /** The form's `SubmitButton`, to render when `isLast`. */
  submit: ReactNode;
}

/** Display mode: a section of the read-only view. */
export interface DisplaySectionProps {
  /** The section, or the step when a standard (non-wizard) form shows a step as a titled section. */
  section: SectionDef | StepDef;
  title: string | undefined;
  description: string | undefined;
  /** The section's `columns`, 1–4 (default 1). */
  columns: number;
  /** As `SectionProps.span`: columns to span in the enclosing container. */
  span: number;
  /** Nesting level: 1 for a top-level section. */
  depth: number;
  /** `DisplayList`s and nested `DisplaySection`s. */
  children: ReactNode;
}

/** The props for a review's Edit button for one step: spread them on a `<button>`. */
export interface ReviewEditProps {
  /** A stable ID: focus returns to this button when the user comes back to the review from that step. */
  id: string;
  type: 'button';
  /** Shows the step with its values, focuses its heading and announces it. Does nothing for a hidden step or while `disabled`. */
  onClick(): void;
  /** True while an upload, `onStepComplete` or a submit is running, or the form is disabled. */
  disabled: boolean;
}

/**
 * Edit mode, wizard layout: one visible step on the built-in review page (a
 * definition with `review: true` and no `<Form review>`). The page is a read-only
 * view of the answers; each step goes through this component, and the sections and
 * groups inside it through the display components, one heading level lower.
 */
export interface ReviewStepProps {
  step: StepDef;
  /** The step's title, or its ID when the title is empty. */
  title: string;
  /** The step's description, if it has one. */
  description?: string;
  /** The step's `columns`, 1–4 (default 1), for its children. */
  columns: number;
  /** As `DisplaySectionProps.span`: columns to span in the review (always the full width). */
  span: number;
  /** Nesting level: 2 for a step, under the review heading (an `h3`), so the default heading is an `h4`. */
  depth: number;
  /** Spread on the step's Edit button: its `id` is where focus returns after an edit. */
  editProps: ReviewEditProps;
  /** The Edit button's accessible name (`messages.editStep(title)`, "Edit Your details"). Its visible text is `messages.reviewEdit`. */
  editLabel: string;
  /** The step's answers: `DisplayList`s, `DisplaySection`s and `DisplayRepeat`s. */
  children: ReactNode;
}

/**
 * Edit mode: a repeating group, with its items, its own error and the Add
 * button. The default is a `<fieldset>` whose `<legend>` is the title.
 */
export interface RepeatProps {
  repeat: RepeatDef;
  title: string | undefined;
  description: string | undefined;
  /** The group's own error (too few or too many items), once it is shown. */
  error: string | undefined;
  invalid: boolean;
  /**
   * Element IDs: put `description` and `error` on those elements and in the
   * group's `aria-describedby`, and `add` on the Add button, which receives
   * focus when the last item is removed.
   */
  ids: { description: string; error: string; add: string };
  /** How many items the group holds. */
  count: number;
  /** False at `maxItems` or while the form or group is disabled. */
  canAdd: boolean;
  onAdd(): void;
  /** The Add button's text (`messages.addItem`). */
  addLabel: string;
  /** Nesting level: 1 for a top-level group. Its items are one deeper. */
  depth: number;
  disabled: boolean;
  /** One `RepeatItem` per item. */
  children: ReactNode;
}

/** Edit mode: one item of a repeating group, with its heading and its Remove and Move buttons. */
export interface RepeatItemProps {
  repeat: RepeatDef;
  /** The item's position, counting from 0. */
  index: number;
  /** How many items the group holds. */
  count: number;
  /** The item's heading (`messages.itemHeading`), e.g. "Child 2". */
  heading: string;
  /**
   * Element IDs the form moves focus to after an action: put `heading` on the
   * heading (with `tabIndex={-1}`) and the others on their buttons. Name the
   * item's group by the heading (`aria-labelledby`).
   */
  ids: { heading: string; remove: string; moveUp: string; moveDown: string };
  /** The buttons' text, which names the item, e.g. "Remove Child 2". */
  labels: { remove: string; moveUp: string; moveDown: string };
  /** False at `minItems` or while the form is disabled. */
  canRemove: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onRemove(): void;
  onMoveUp(): void;
  onMoveDown(): void;
  /** The group's `columns`, 1–4 (default 1), for the item's fields. */
  columns: number;
  /** Nesting level: one more than its group's. */
  depth: number;
  /**
   * The level of the item's heading, 3–6: one below the closest heading above
   * it. In edit mode titles are `<legend>`s, not headings, so this is 3 (under
   * the form's `h2` title).
   */
  headingLevel: number;
  disabled: boolean;
  /** The item's visible fields and sections. */
  children: ReactNode;
}

/** Display mode: a repeating group in the read-only view. */
export interface DisplayRepeatProps {
  repeat: RepeatDef;
  title: string | undefined;
  description: string | undefined;
  /** Nesting level: 1 for a top-level group. Its items are one deeper. */
  depth: number;
  /** How many items the values hold. */
  count: number;
  /**
   * Set when the group holds more than `MAX_REPEAT_ITEMS` items: those are not
   * shown, and this text (`messages.moreItems`) says how many.
   */
  more: string | undefined;
  /** `DisplayRepeatItem`s, or the `emptyText` when there are no items. */
  children: ReactNode;
}

/** Display mode: one item of a repeating group in the read-only view. */
export interface DisplayRepeatItemProps {
  repeat: RepeatDef;
  /** The item's position, counting from 0. */
  index: number;
  /** The item's heading (`messages.itemHeading`), e.g. "Child 2". */
  heading: string;
  /** The group's `columns`, 1–4 (default 1), for the item's fields. */
  columns: number;
  /** Nesting level: one more than its group's. */
  depth: number;
  /**
   * The level of the item's heading, 3–6: one below the group's title heading,
   * or the level that title would have when the group has none.
   */
  headingLevel: number;
  /** `DisplayList`s and `DisplaySection`s. */
  children: ReactNode;
}

/** Display mode: wraps each run of consecutive `DisplayField`s (a `<dl>` by default). */
export interface DisplayListProps {
  /** The enclosing container's `columns`, 1–4 (the form's at the top level). */
  columns: number;
  children: ReactNode;
}

/** Wraps the read-only view (`<Form mode="display">`). */
export interface DisplayRootProps {
  definition: FormDef;
  /** The definition's `columns`, 1–4 (default 1). */
  columns: number;
  /** `DisplayList`s of fields and `DisplaySection`s, in definition order. */
  children: ReactNode;
}

/** One field in the read-only view: its label and rendered value. */
export interface DisplayFieldProps {
  field: FieldDef;
  /** `undefined` when the field's type is not registered. */
  fieldType: AnyFieldType | undefined;
  /** The field's label, or its ID when it has none. */
  label: string;
  /** The value as text (`toText`), as `renderText` would write it. */
  text: string;
  /** True when the field is unanswered; `children` is then the `emptyText`. */
  empty: boolean;
  /** Grid columns to span: the field's `span`, clamped to the enclosing container's `columns`. */
  span: number;
  /** The rendered value: the type's `Display`, else `text`, else `emptyText`. */
  children: ReactNode;
}

/**
 * The layout pieces around fields. Override any subset through
 * `<LoomFormsProvider components>` or `<Form components>` to render forms with
 * your design system.
 */
export interface FormComponents {
  /** Edit mode: the `<form>` element. */
  Root: ComponentType<FormRootProps>;
  /** Edit mode: label, description and error around a control. */
  FieldWrapper: ComponentType<FieldWrapperProps>;
  SubmitButton: ComponentType<SubmitButtonProps>;
  /** Edit mode: placeholder for a field whose type is not registered. */
  UnknownField: ComponentType<UnknownFieldProps>;
  /** Edit mode: a section (`<fieldset>` with a column grid by default). */
  Section: ComponentType<SectionProps>;
  /** Edit mode, wizard layout: the current step and the live region. */
  Steps: ComponentType<StepsProps>;
  /** Edit mode, wizard layout: the step indicator, an ordered list of visible steps with jump-back to completed ones. */
  StepIndicator: ComponentType<StepIndicatorProps>;
  /** Edit mode, wizard layout: Back, Next and Submit. */
  StepNav: ComponentType<StepNavProps>;
  /** Display mode: the container of the read-only view. */
  DisplayRoot: ComponentType<DisplayRootProps>;
  /** Display mode: a run of consecutive fields (`<dl>` by default). */
  DisplayList: ComponentType<DisplayListProps>;
  /** Display mode: one label and value pair (`<dt>` and `<dd>` by default). */
  DisplayField: ComponentType<DisplayFieldProps>;
  /** Display mode: a section with its heading. */
  DisplaySection: ComponentType<DisplaySectionProps>;
  /** Edit mode: a repeating group with its Add button. */
  Repeat: ComponentType<RepeatProps>;
  /** Edit mode: one item of a repeating group, with Remove and Move buttons. */
  RepeatItem: ComponentType<RepeatItemProps>;
  /** Display mode: a repeating group with its heading. */
  DisplayRepeat: ComponentType<DisplayRepeatProps>;
  /** Display mode: one item of a repeating group with its heading. */
  DisplayRepeatItem: ComponentType<DisplayRepeatItemProps>;
  /** Edit mode, wizard layout: one step on the built-in review page, with its Edit button. */
  ReviewStep: ComponentType<ReviewStepProps>;
}

/**
 * What a `file` field calls to store a file: send the bytes wherever the app
 * keeps them and resolve with a reference to the stored file. The library never
 * holds the bytes. Reject to report a failure (the user sees a fixed message; the
 * error goes to `onUploadError`, so log it there); stop work when `signal` aborts (the user pressed Cancel, or the field went away).
 * `onProgress` takes a fraction from 0 to 1.
 */
export type UploadFunction = (file: File, options: { signal: AbortSignal; onProgress?: (fraction: number) => void }) => Promise<FileRef>;

/**
 * Told when an upload fails: the error the uploader rejected or threw with (or a
 * `TypeError` when it resolved with a malformed reference) and the file. For a
 * malformed reference the file is already stored but nothing refers to it (an orphan),
 * and the `TypeError`'s `cause` is that reference as the uploader returned it. It is
 * untrusted: check it before use, and redact it before logging or forwarding, since it
 * may hold personal data (the file name), a storage key or URL (the `id`) or other
 * fields the uploader added, or be a non-plain object that does not serialize safely
 * (never `JSON.stringify` it blindly; log only what you have checked, such as a
 * validated `id`). A handler can use it to delete the orphaned file, which the library
 * cannot do. The error's own message is fixed text naming the broken rule and never
 * contains the reference, so it is safe to log. The handler is for logging and
 * metrics: the user is never shown the error's text, and neither should you forward it
 * to the browser or a UI. Not called when the user cancels. Anything it throws, and the
 * rejection of a promise it returns, is ignored.
 */
export type UploadErrorHandler = (error: unknown, file: File) => void;
