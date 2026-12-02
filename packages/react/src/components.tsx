import { useId, type CSSProperties } from 'react';
import type {
  DisplayFieldProps,
  DisplayListProps,
  DisplayRootProps,
  DisplaySectionProps,
  FieldWrapperProps,
  FormComponents,
  FormRootProps,
  SectionProps,
  SubmitButtonProps,
  UnknownFieldProps,
} from './types';
import { useFormMessages } from './messages';

/** Exposes a grid span to stylesheets as `--lf-span`; nothing for the default of 1. */
const spanStyle = (span: number): CSSProperties | undefined =>
  span > 1 ? ({ '--lf-span': span } as CSSProperties) : undefined;

/** `h3` for top-level sections (the form title is `h2`), deeper per level, at most `h6`. */
const headingTag = (depth: number) => `h${Math.min(depth + 2, 6)}` as 'h3' | 'h4' | 'h5' | 'h6';

/*
 * Unstyled default layout components. They render semantic HTML with stable
 * `lf-*` class names and `data-*` state attributes, and carry no styles of their
 * own; import "@loom-forms/react/styles.css" for a minimal theme, or replace
 * them through `components`.
 */

function DefaultRoot({ definition, onSubmit, isSubmitting, children }: FormRootProps) {
  return (
    <form className="lf-form" noValidate onSubmit={onSubmit} aria-busy={isSubmitting || undefined}>
      {definition.title && <h2 className="lf-title">{definition.title}</h2>}
      {definition.description && <p className="lf-form-description">{definition.description}</p>}
      {children}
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
function DefaultSection({ section, title, description, columns, children }: SectionProps) {
  const body = (
    <div className="lf-section-body" style={{ '--lf-columns': columns } as CSSProperties}>
      {children}
    </div>
  );
  const shared = { 'data-section': section.id, 'data-columns': columns };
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

function DefaultDisplayRoot({ definition, children }: DisplayRootProps) {
  return (
    <div className="lf-display">
      {definition.title && <h2 className="lf-title">{definition.title}</h2>}
      {definition.description && <p className="lf-form-description">{definition.description}</p>}
      {children}
    </div>
  );
}

function DefaultDisplayList({ children }: DisplayListProps) {
  return <dl className="lf-display-list">{children}</dl>;
}

/**
 * A titled section is a group named by its heading, like the `<fieldset>` in
 * edit mode, so screen readers announce where it starts. (An unnamed
 * `<section>` has no role, and a named one would add a landmark per section.)
 */
function DefaultDisplaySection({ section, title, description, depth, children }: DisplaySectionProps) {
  const Heading = headingTag(depth);
  const headingId = useId();
  return (
    <section
      className="lf-display-section"
      data-section={section.id}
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

function DefaultDisplayField({ field, label, empty, children }: DisplayFieldProps) {
  return (
    <div className="lf-display-field" data-field-type={field.type} data-empty={empty || undefined}>
      <dt className="lf-display-label">{label}</dt>
      <dd className="lf-display-value">{children}</dd>
    </div>
  );
}

export const defaultComponents: FormComponents = {
  Root: DefaultRoot,
  FieldWrapper: DefaultFieldWrapper,
  SubmitButton: DefaultSubmitButton,
  UnknownField: DefaultUnknownField,
  Section: DefaultSection,
  DisplayRoot: DefaultDisplayRoot,
  DisplayList: DefaultDisplayList,
  DisplayField: DefaultDisplayField,
  DisplaySection: DefaultDisplaySection,
};
