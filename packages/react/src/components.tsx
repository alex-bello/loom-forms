import type {
  DisplayFieldProps,
  DisplayRootProps,
  FieldWrapperProps,
  FormComponents,
  FormRootProps,
  SubmitButtonProps,
  UnknownFieldProps,
} from './types';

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

function DefaultUnknownField({ field }: UnknownFieldProps) {
  return (
    <div className="lf-field lf-unknown" data-field-type={field.type}>
      Unknown field type “{field.type}” for field “{field.id}”
    </div>
  );
}

function DefaultDisplayRoot({ definition, children }: DisplayRootProps) {
  return (
    <div className="lf-display">
      {definition.title && <h2 className="lf-title">{definition.title}</h2>}
      {definition.description && <p className="lf-form-description">{definition.description}</p>}
      <dl className="lf-display-list">{children}</dl>
    </div>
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
  DisplayRoot: DefaultDisplayRoot,
  DisplayField: DefaultDisplayField,
};
