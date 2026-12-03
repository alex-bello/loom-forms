import { defineFieldType, type FieldEditProps } from '@loom-forms/react';
import { useRef } from 'react';
import { SEVERITIES, severityCore, severityLabel } from '../../shared/severity';

/**
 * The severity field type for the browser: the shared core rules plus the
 * two React components. Registered in client/registry.ts, so every `<Form>`
 * in the app can use `"type": "severity"`.
 */
export const severityField = defineFieldType<string | null>({
  ...severityCore,
  Edit: SeverityEdit,
  // The level is in the text, so it never depends on colour alone.
  Display: ({ value }) => (
    <span className="severity-badge" data-severity={typeof value === 'string' ? value : undefined}>
      {severityLabel(value) ?? String(value)}
    </span>
  ),
});

/**
 * Four native radio buttons styled as one segmented control. Native radios
 * give the keyboard behaviour for free: Tab reaches the group once, and the
 * arrow keys move between levels and select them.
 *
 * `id` (where the wrapper's label points, and where a failed submit puts
 * focus) is on the group rather than on the first radio. A label pointing at
 * a radio selects that radio when clicked, so clicking "Severity" would pick
 * Low by itself. The group takes focus (tabIndex -1) and names itself after
 * the field.
 */
function SeverityEdit({ id, name, field, value, onChange, onBlur, describedBy, invalid, required, disabled }: FieldEditProps<string | null>) {
  const group = useRef<HTMLDivElement>(null);
  // "" and a missing value count as not set, as the library treats them.
  const isSet = typeof value === 'string' && value !== '';
  return (
    <div className="severity">
      <div
        ref={group}
        id={id}
        tabIndex={-1}
        role="radiogroup"
        aria-label={field.label}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        className="severity-options"
        // The field counts as left only when focus leaves the group, not when it moves between levels.
        onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && onBlur()}
      >
        {SEVERITIES.map((option) => (
          <label key={option.value} className="severity-option" data-severity={option.value}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={disabled}
              // Also on each radio: VoiceOver doesn't read a group's description when focus is inside it.
              aria-describedby={describedBy}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {/* Radios can't be unselected, so an optional severity gets a way back to "not set". */}
      {!required && isSet && (
        // The name starts with the visible word, so speech input ("click Clear") still works.
        <button
          type="button"
          className="link-button"
          aria-label={`Clear ${field.label}`}
          disabled={disabled}
          onClick={() => {
            onChange(null);
            // The button goes away with the value; keep focus in the field rather than drop it on <body>.
            group.current?.focus();
          }}
        >
          Clear
        </button>
      )}
    </div>
  );
}
