import { defineFieldType, resolveFieldProps, type FieldDef, type FieldFormContext } from '@loom-forms/react';
import { z } from 'zod';

/*
 * A custom type that shows the sum of other fields, read through `form.read`. Nothing is ever
 * stored: the field's value stays `null`, and the number is worked out each time it is shown.
 */

const sourcesOf = (props: Record<string, unknown> | undefined): string[] =>
  Array.isArray(props?.sourceFields) ? props.sourceFields.filter((source): source is string => typeof source === 'string' && source !== '') : [];

/** The sum of the sources: anything that is not a finite number (a hidden, empty, unknown or `total` source) counts as 0. */
function sum(sources: readonly string[], form: FieldFormContext | undefined): number {
  let total = 0;
  for (const source of sources) {
    const value = form?.read(source);
    if (typeof value === 'number' && Number.isFinite(value)) total += value;
  }
  // Two huge finite sources can still overflow to Infinity: show 0, like any other value that is not a number.
  if (!Number.isFinite(total)) return 0;
  // Rounded so that 0.1 + 0.2 shows 0.3 and not 0.30000000000000004.
  return Number(total.toFixed(10));
}

const show = (props: Record<string, unknown> | undefined, form: FieldFormContext | undefined): string => String(sum(sourcesOf(props), form));

export const totalField = defineFieldType<null>({
  type: 'total',
  label: 'Total',
  emptyValue: null,
  // Its value is always null and nothing can fill it in, so `required` must never fail it and block the submit.
  isEmpty: () => false,
  defaultProps: { sourceFields: [] },
  propsSchema: z.strictObject({ sourceFields: z.array(z.string().min(1).max(100)).max(50) }),

  checkField: (field: FieldDef) => {
    const issues = [];
    if (sourcesOf(resolveFieldProps(totalField, field)).length === 0) {
      issues.push({ path: ['props', 'sourceFields'], message: 'A total with no source fields always shows 0', severity: 'warning' as const });
    }
    if (field.required) issues.push({ path: ['required'], message: 'A total is never filled in, so required has no effect', severity: 'warning' as const });
    if (field.validation) issues.push({ path: ['validation'], message: 'A total is never validated, so validation has no meaning', severity: 'warning' as const });
    return issues;
  },

  // `context.form` is supplied by renderText, renderMarkdown, every formatter and display mode; without it the total is 0.
  toText: (_value, field, context) => show(field.props, context?.form),

  Display: ({ props, form }) => <span className="total">{show(props, form)}</span>,

  Edit: ({ id, field, props, form }) => {
    // The sources' controls: the field's own id with its field id swapped for each source's (same group, same form).
    const prefix = id.endsWith(field.id) ? id.slice(0, id.length - field.id.length) : undefined;
    const sources = sourcesOf(props);
    const htmlFor = prefix === undefined || sources.length === 0 ? undefined : sources.map((source) => prefix + source).join(' ');
    return (
      // The name is set here as well as by the wrapper's label: an adapter whose label is not a native <label> still names it.
      <output id={id} className="total" htmlFor={htmlFor} aria-label={field.label} aria-live="polite">
        {show(props, form)}
      </output>
    );
  },
});
