import { formRepeats, locateValues, type FieldErrors, type FormDef, type FormValues } from '@loom-forms/react';
import { useEffect, useRef } from 'react';

/**
 * A readable name for a value path: the field's label, with the item number
 * for fields inside a repeating group ("Step 2: Description").
 */
export function describePath(definition: FormDef, values: FormValues, path: string): string {
  const location = locateValues(definition, values).find((candidate) => candidate.path === path);
  if (location) {
    const label = location.field.label ?? location.field.id;
    if (!location.repeat) return label;
    const { repeat, index } = location.repeat;
    return `${repeat.itemLabel ?? repeat.title ?? 'Item'} ${index + 1}: ${label}`;
  }
  // A group's own error (too few or too many items) is keyed by the group's ID.
  const repeat = formRepeats(definition).find((candidate) => candidate.repeat.id === path)?.repeat;
  return repeat?.title ?? repeat?.itemLabel ?? (path || 'Form');
}

/**
 * Errors the server found after the browser's own checks passed: possible when
 * the server knows more (or the form changed). `<Form>` shows its own errors
 * next to each field; these are listed above it, and focus moves here so
 * screen reader users hear them.
 */
export function ErrorSummary({ definition, values, errors }: { definition: FormDef; values: FormValues; errors: FieldErrors }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), [errors]);

  return (
    <div ref={ref} tabIndex={-1} role="alert" aria-labelledby="error-summary-title" className="notice notice-error">
      <h2 id="error-summary-title">The server couldn’t accept this request</h2>
      <ul>
        {Object.entries(errors).map(([path, message]) => (
          <li key={path}>
            {describePath(definition, values, path)}: {message}
          </li>
        ))}
      </ul>
    </div>
  );
}
