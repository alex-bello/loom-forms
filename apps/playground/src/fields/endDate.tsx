import { defineFieldType, getPath } from '@loom-forms/react';
import { z } from 'zod';

/*
 * A custom type whose `validate` reads another field through `context.form`:
 * "end must not precede start". The recipe in docs/custom-field-types.md quotes this file.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (value: unknown): string | undefined => (typeof value === 'string' && ISO_DATE.test(value) ? value : undefined);

export const endDateField = defineFieldType<string | null>({
  type: 'end-date',
  label: 'End date',
  emptyValue: null,
  defaultProps: { startField: 'start' },
  propsSchema: z.strictObject({ startField: z.string().min(1).max(100) }),
  isEmpty: (value) => asDate(value) === undefined,

  validate: (value, field, context) => {
    const end = asDate(value);
    if (end === undefined) return undefined; // `required` covers an empty date
    const startField = typeof field.props?.startField === 'string' ? field.props.startField : 'start';
    // `form` is absent when the type is called on its own, so a type that reads it must cope.
    const start = asDate(getPath(context?.form?.values, startField));
    return start !== undefined && end < start ? `The end date must not be before ${start}` : undefined;
  },

  toText: (value) => asDate(value) ?? '',
  Edit: ({ id, value, onChange, onBlur, disabled, invalid, required, describedBy }) => (
    <input
      id={id}
      type="date"
      value={asDate(value) ?? ''}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-required={required || undefined}
      aria-describedby={describedBy}
      onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
      onBlur={onBlur}
    />
  ),
});
