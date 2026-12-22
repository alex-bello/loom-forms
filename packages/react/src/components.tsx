import { useId, type CSSProperties } from 'react';
import type {
  DisplayFieldProps,
  DisplayListProps,
  DisplayRepeatItemProps,
  DisplayRepeatProps,
  DisplayRootProps,
  DisplaySectionProps,
  FieldWrapperProps,
  FormComponents,
  FormRootProps,
  RepeatItemProps,
  RepeatProps,
  ReviewStepProps,
  SectionProps,
  StepIndicatorProps,
  StepNavProps,
  StepsProps,
  SubmitButtonProps,
  UnknownFieldProps,
} from './types';
import { useFormMessages } from './messages';

/** Visually hidden but read by screen readers; inline so it works without the stylesheet. */
export const visuallyHidden: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

/** Exposes a grid span to stylesheets as `--lf-span`; nothing for the default of 1. */
const spanStyle = (span: number): CSSProperties | undefined =>
  span > 1 ? ({ '--lf-span': span } as CSSProperties) : undefined;

/** As `spanStyle`, plus `--lf-columns` for a container that lays its children out in more than one column (read-only view). */
const gridStyle = (columns: number, span = 1): CSSProperties | undefined =>
  columns > 1 || span > 1 ? ({ ...(columns > 1 && { '--lf-columns': columns }), ...(span > 1 && { '--lf-span': span }) } as CSSProperties) : undefined;

/** `h3` for top-level sections (the form title is `h2`), deeper per level, at most `h6`. */
const headingTag = (depth: number) => `h${Math.min(depth + 2, 6)}` as 'h3' | 'h4' | 'h5' | 'h6';

/** The tag for a heading `level`, kept between `h3` and `h6`. */
const levelTag = (level: number) => `h${Math.max(3, Math.min(level, 6))}` as 'h3' | 'h4' | 'h5' | 'h6';

/*
 * Unstyled default layout components. They render semantic HTML with stable
 * `lf-*` class names and `data-*` state attributes, and carry no styles of their
 * own; import "@loom-forms/react/styles.css" for a minimal theme, or replace
 * them through `components`.
 */

function DefaultRoot({ definition, onSubmit, isSubmitting, columns, children }: FormRootProps) {
  // With one column the DOM is the same as ever; with more, the children go in a grid (see styles.css).
  const multi = columns > 1;
  return (
    <form className="lf-form" noValidate onSubmit={onSubmit} aria-busy={isSubmitting || undefined} data-columns={multi ? columns : undefined}>
      {definition.title && <h2 className="lf-title">{definition.title}</h2>}
      {definition.description && <p className="lf-form-description">{definition.description}</p>}
      {multi ? (
        <div className="lf-form-body" style={{ '--lf-columns': columns } as CSSProperties}>
          {children}
        </div>
      ) : (
        children
      )}
    </form>
  );
}

function DefaultFieldWrapper({
  field,
  label,
  description,
  error,
  controlId,
  descriptionId,
  errorId,
  labelPlacement,
  invalid,
  required,
  disabled,
  span,
  children,
}: FieldWrapperProps) {
  const labelElement = label && (
    <label className="lf-label" htmlFor={controlId}>
      {label}
      {required && (
        <span className="lf-required" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );
  return (
    <div
      className="lf-field"
      data-field-type={field.type}
      data-invalid={invalid || undefined}
      data-required={required || undefined}
      data-disabled={disabled || undefined}
      style={spanStyle(span)}
    >
      {labelPlacement === 'after' ? (
        <div className="lf-inline">
          {children}
          {labelElement}
        </div>
      ) : (
        <>
          {labelElement}
          {children}
        </>
      )}
      {description && (
        <p id={descriptionId} className="lf-description">
          {description}
        </p>
      )}
      {error && (
        <p id={errorId} className="lf-error">
          {error}
        </p>
      )}
    </div>
  );
}

function DefaultSubmitButton({ isSubmitting, disabled, children }: SubmitButtonProps) {
  return (
    <button type="submit" className="lf-submit" disabled={disabled || isSubmitting}>
      {children}
    </button>
  );
}

function DefaultUnknownField({ field, span }: UnknownFieldProps) {
  const messages = useFormMessages();
  return (
    <div className="lf-field lf-unknown" data-field-type={field.type} style={spanStyle(span)}>
      {messages.unknownField(field.type, field.id)}
    </div>
  );
}

/**
 * A titled section is a `<fieldset>` with a `<legend>`; an untitled one only
 * groups fields for layout. Either way the body is a grid whose column count
 * is exposed as `--lf-columns` (see styles.css).
 */
function DefaultSection({ section, title, description, columns, span, children }: SectionProps) {
  const body = (
    <div className="lf-section-body" style={{ '--lf-columns': columns } as CSSProperties}>
      {children}
    </div>
  );
  const shared = { 'data-section': section.id, 'data-columns': columns, style: spanStyle(span) };
  if (!title) {
    return (
      <div className="lf-section" {...shared}>
        {description && <p className="lf-section-description">{description}</p>}
        {body}
      </div>
    );
  }
  return (
    <fieldset className="lf-section" {...shared}>
      <legend className="lf-section-title">{title}</legend>
      {description && <p className="lf-section-description">{description}</p>}
      {body}
    </fieldset>
  );
}

/**
 * The wizard's current step: a region named by its heading (an `h3`, under the
 * form title's `h2`), which takes focus after a step change, and the polite
 * live region that announces "Step N of M: Title". The live region stays
 * mounted so changes to it are announced. In the review state (`review`, no
 * `step`) the same kind of region holds the review heading and the app's review.
 */
function DefaultSteps({ step, title, description, headingId, announcement, columns, children, review }: StepsProps) {
  return (
    <div className="lf-steps">
      <div role="status" className="lf-announcer" style={visuallyHidden}>
        {announcement}
      </div>
      {!step && review && (
        <section className="lf-step lf-review" data-review="" aria-labelledby={headingId}>
          <h3 id={headingId} className="lf-step-title" tabIndex={-1}>
            {title}
          </h3>
          <div className="lf-review-body">{children}</div>
        </section>
      )}
      {step && (
        <section className="lf-step" data-step={step.id} data-columns={columns > 1 ? columns : undefined} aria-labelledby={headingId}>
          <h3 id={headingId} className="lf-step-title" tabIndex={-1}>
            {title}
          </h3>
          {description && <p className="lf-section-description">{description}</p>}
          <div className="lf-section-body" style={{ '--lf-columns': columns } as CSSProperties}>
            {children}
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * The step indicator: an ordered list named by `label`, one item per visible
 * step. The current step carries `aria-current="step"`; completed steps are
 * buttons that jump back; upcoming ones are plain text, never clickable.
 */
function DefaultStepIndicator({ items, label, disabled }: StepIndicatorProps) {
  if (items.length < 2) return null;
  return (
    <ol className="lf-step-indicator" aria-label={label}>
      {items.map(({ step, state, onSelect }) => (
        <li key={step.id} className="lf-step-indicator-item" data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
          {onSelect ? (
            <button type="button" className="lf-step-indicator-button" onClick={onSelect} disabled={disabled}>
              {step.title}
            </button>
          ) : (
            <span className="lf-step-indicator-label">{step.title}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Back (not a submit), then Next (a submit, so Enter in a field acts as Next) or, on the last step, the form's submit button. */
function DefaultStepNav({ isFirst, isLast, onBack, backLabel, nextLabel, isSubmitting, disabled, submit }: StepNavProps) {
  return (
    <div className="lf-step-nav">
      {!isFirst && (
        <button type="button" className="lf-step-back" onClick={onBack} disabled={disabled || isSubmitting}>
          {backLabel}
        </button>
      )}
      {isLast ? (
        submit
      ) : (
        <button type="submit" className="lf-submit lf-step-next" disabled={disabled || isSubmitting}>
          {nextLabel}
        </button>
      )}
    </div>
  );
}

/**
 * A repeating group is a `<fieldset>` (its `<legend>` the title, when it has
 * one), described by its description and error, with its items and then the
 * Add button.
 */
function DefaultRepeat({ repeat, title, description, error, invalid, ids, count, canAdd, onAdd, addLabel, children }: RepeatProps) {
  const describedBy = [description ? ids.description : undefined, error ? ids.error : undefined].filter(Boolean).join(' ');
  return (
    <fieldset
      className="lf-repeat"
      data-repeat={repeat.id}
      data-count={count}
      data-invalid={invalid || undefined}
      aria-describedby={describedBy || undefined}
    >
      {title && <legend className="lf-section-title">{title}</legend>}
      {description && (
        <p id={ids.description} className="lf-section-description">
          {description}
        </p>
      )}
      {count > 0 && <div className="lf-repeat-items">{children}</div>}
      {error && (
        <p id={ids.error} className="lf-error">
          {error}
        </p>
      )}
      <button type="button" id={ids.add} className="lf-repeat-add" onClick={onAdd} disabled={!canAdd}>
        {addLabel}
      </button>
    </fieldset>
  );
}

/**
 * One item: a group named by its heading, which can take focus, with the
 * item's buttons beside the heading and its fields in a column grid below.
 */
function DefaultRepeatItem({
  index,
  heading,
  ids,
  labels,
  canRemove,
  canMoveUp,
  canMoveDown,
  onRemove,
  onMoveUp,
  onMoveDown,
  columns,
  headingLevel,
  children,
}: RepeatItemProps) {
  const Heading = levelTag(headingLevel);
  return (
    <div className="lf-repeat-item" role="group" aria-labelledby={ids.heading} data-index={index}>
      <div className="lf-repeat-item-header">
        <Heading id={ids.heading} className="lf-repeat-item-title" tabIndex={-1}>
          {heading}
        </Heading>
        <div className="lf-repeat-item-actions">
          <button type="button" id={ids.moveUp} className="lf-repeat-button" onClick={onMoveUp} disabled={!canMoveUp}>
            {labels.moveUp}
          </button>
          <button type="button" id={ids.moveDown} className="lf-repeat-button" onClick={onMoveDown} disabled={!canMoveDown}>
            {labels.moveDown}
          </button>
          <button type="button" id={ids.remove} className="lf-repeat-button" onClick={onRemove} disabled={!canRemove}>
            {labels.remove}
          </button>
        </div>
      </div>
      <div className="lf-section-body" style={{ '--lf-columns': columns } as CSSProperties}>
        {children}
      </div>
    </div>
  );
}

function DefaultDisplayRoot({ definition, columns, children }: DisplayRootProps) {
  return (
    <div className="lf-display" data-columns={columns > 1 ? columns : undefined} style={gridStyle(columns)}>
      {definition.title && <h2 className="lf-title">{definition.title}</h2>}
      {definition.description && <p className="lf-form-description">{definition.description}</p>}
      {children}
    </div>
  );
}

function DefaultDisplayList({ columns, children }: DisplayListProps) {
  return (
    <dl className="lf-display-list" data-columns={columns > 1 ? columns : undefined} style={columns > 1 ? ({ '--lf-columns': columns } as CSSProperties) : undefined}>
      {children}
    </dl>
  );
}

/**
 * A titled section is a group named by its heading, like the `<fieldset>` in
 * edit mode, so screen readers announce where it starts. (An unnamed
 * `<section>` has no role, and a named one would add a landmark per section.)
 */
function DefaultDisplaySection({ section, title, description, columns, span, depth, children }: DisplaySectionProps) {
  const Heading = headingTag(depth);
  const headingId = useId();
  return (
    <section
      className="lf-display-section"
      data-section={section.id}
      data-columns={columns > 1 ? columns : undefined}
      style={gridStyle(columns, span)}
      role={title ? 'group' : undefined}
      aria-labelledby={title ? headingId : undefined}
    >
      {title && (
        <Heading id={headingId} className="lf-section-title">
          {title}
        </Heading>
      )}
      {description && <p className="lf-section-description">{description}</p>}
      {children}
    </section>
  );
}

/** A repeating group in the read-only view: a group named by its heading, like a titled section. */
function DefaultDisplayRepeat({ repeat, title, description, depth, more, children }: DisplayRepeatProps) {
  const Heading = headingTag(depth);
  const headingId = useId();
  return (
    <section
      className="lf-display-section lf-display-repeat"
      data-repeat={repeat.id}
      role={title ? 'group' : undefined}
      aria-labelledby={title ? headingId : undefined}
    >
      {title && (
        <Heading id={headingId} className="lf-section-title">
          {title}
        </Heading>
      )}
      {description && <p className="lf-section-description">{description}</p>}
      {children}
      {more && <p className="lf-repeat-more">{more}</p>}
    </section>
  );
}

/** One item in the read-only view, named by its heading ("Child 2"). */
function DefaultDisplayRepeatItem({ index, heading, headingLevel, columns, children }: DisplayRepeatItemProps) {
  const Heading = levelTag(headingLevel);
  const headingId = useId();
  return (
    <div className="lf-display-repeat-item" role="group" aria-labelledby={headingId} data-index={index} data-columns={columns > 1 ? columns : undefined} style={gridStyle(columns)}>
      <Heading id={headingId} className="lf-repeat-item-title">
        {heading}
      </Heading>
      {children}
    </div>
  );
}

function DefaultDisplayField({ field, label, empty, span, children }: DisplayFieldProps) {
  return (
    <div className="lf-display-field" data-field-type={field.type} data-empty={empty || undefined} style={spanStyle(span)}>
      <dt className="lf-display-label">{label}</dt>
      <dd className="lf-display-value">{children}</dd>
    </div>
  );
}

/**
 * A step on the built-in review page: a group named by its heading (an `h4`, under the review's `h3`), with the step's
 * Edit button beside it. The button shows `messages.reviewEdit` ("Edit") and is named by `editLabel` ("Edit Your
 * details"), so each Edit button has its own name. Then the step's description and its answers in a column grid.
 */
function DefaultReviewStep({ step, title, description, columns, span, depth, editProps, editLabel, children }: ReviewStepProps) {
  const messages = useFormMessages();
  const Heading = headingTag(depth);
  const headingId = useId();
  return (
    <section
      className="lf-display-section lf-review-step"
      data-step={step.id}
      style={spanStyle(span)}
      role="group"
      aria-labelledby={headingId}
    >
      <div className="lf-review-step-header">
        <Heading id={headingId} className="lf-section-title lf-review-step-title">
          {title}
        </Heading>
        <button {...editProps} className="lf-review-edit">
          <span aria-hidden="true">{messages.reviewEdit}</span>
          <span style={visuallyHidden}>{editLabel}</span>
        </button>
      </div>
      {description && <p className="lf-section-description">{description}</p>}
      <div className="lf-review-step-body" data-columns={columns > 1 ? columns : undefined} style={gridStyle(columns)}>
        {children}
      </div>
    </section>
  );
}

export const defaultComponents: FormComponents = {
  Root: DefaultRoot,
  FieldWrapper: DefaultFieldWrapper,
  SubmitButton: DefaultSubmitButton,
  UnknownField: DefaultUnknownField,
  Section: DefaultSection,
  Steps: DefaultSteps,
  StepIndicator: DefaultStepIndicator,
  StepNav: DefaultStepNav,
  DisplayRoot: DefaultDisplayRoot,
  DisplayList: DefaultDisplayList,
  DisplayField: DefaultDisplayField,
  DisplaySection: DefaultDisplaySection,
  Repeat: DefaultRepeat,
  RepeatItem: DefaultRepeatItem,
  DisplayRepeat: DefaultDisplayRepeat,
  DisplayRepeatItem: DefaultDisplayRepeatItem,
  ReviewStep: DefaultReviewStep,
};
