import { defineFieldType } from '@loom-forms/react';
import { z } from 'zod';

const maxOf = (props: Record<string, unknown> | undefined) => (typeof props?.max === 'number' ? props.max : 5);

/**
 * A custom field type, registered alongside the built-ins. It works with both
 * the unstyled defaults and the Base UI adapter because the wrapper (label,
 * description, error) comes from whichever `FieldWrapper` is active.
 *
 * `toText` serves text output; `Display` is the richer read-only rendering
 * used by `<Form mode="display">`.
 */
export const ratingField = defineFieldType<number | null>({
  type: 'rating',
  label: 'Rating',
  emptyValue: null,
  defaultProps: { max: 5 },
  propsSchema: z.strictObject({ max: z.number().int().min(2).max(10) }),
  toText: (value, field) => (typeof value === 'number' ? `${value} / ${maxOf(field.props)}` : ''),
  Display: ({ props, value }) => {
    const max = maxOf(props);
    const score = typeof value === 'number' ? value : 0;
    return (
      <span className="rating-display" role="img" aria-label={`${score} out of ${max}`}>
        {Array.from({ length: max }, (_, index) => (
          <span key={index} aria-hidden="true" data-filled={index < score ? '' : undefined}>
            ★
          </span>
        ))}
      </span>
    );
  },
  Edit: ({ id, field, props, value, onChange, onBlur, disabled, describedBy }) => {
    const max = maxOf(props);
    return (
      // The description and any error go on the first star, where focus lands, not on the
      // group: VoiceOver doesn't read a group's description when focus is inside it.
      // As with the address, the field is left only when focus leaves the group, not when it moves between stars.
      <div className="rating" role="group" aria-label={field.label} onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && onBlur()}>
        {Array.from({ length: max }, (_, index) => {
          const score = index + 1;
          return (
            <button
              key={score}
              id={index === 0 ? id : undefined}
              aria-describedby={index === 0 ? describedBy : undefined}
              type="button"
              className="rating-star"
              aria-label={`${score} of ${max}`}
              aria-pressed={value === score}
              data-filled={value != null && score <= value ? '' : undefined}
              disabled={disabled}
              onClick={() => onChange(value === score ? null : score)}
            >
              ★
            </button>
          );
        })}
      </div>
    );
  },
});
