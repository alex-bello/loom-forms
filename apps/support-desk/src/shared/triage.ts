import { parseFormDef, type DefinitionIssue, type FormDef } from '@loom-forms/core';
import triageJson from './triage.json';

/**
 * The staff triage form: a fixed definition that ships with the app, unlike
 * the request forms, which live in the database and admins edit. It is a
 * loom form like any other, so the browser renders it with `<Form>` and the
 * server checks it with the same pipeline as tickets. Its `status` answer is
 * what the ticket list filters on.
 */
export const TRIAGE_DEFINITION: FormDef = (() => {
  const result = parseFormDef(triageJson);
  if (!result.success) throw new Error(`Invalid triage definition: ${JSON.stringify(result.issues)}`);
  return result.data;
})();

/** The ticket statuses, matching the triage form's Status options. A ticket nobody has triaged is `open`. */
export const TICKET_STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'closed', label: 'Closed' },
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number]['value'];

export const isTicketStatus = (value: unknown): value is TicketStatus =>
  TICKET_STATUSES.some((status) => status.value === value);

export const statusLabel = (value: string): string =>
  TICKET_STATUSES.find((status) => status.value === value)?.label ?? value;

/**
 * A form `X` may have a review form, stored like any other form under the ID
 * `X-review`. It replaces the fixed triage form for tickets filed with `X`.
 * IDs ending in `-review` are reserved for this: they are not request types.
 */
export const REVIEW_SUFFIX = '-review';

export const isReviewFormId = (id: string): boolean => id.endsWith(REVIEW_SUFFIX);

export const reviewFormIdFor = (formId: string): string => `${formId}${REVIEW_SUFFIX}`;

/**
 * The ticket list filters on the `status` answer, so every review form must
 * carry a `status` select with exactly the triage form's three values. Returns
 * the problems with `definition` as a review form (none for other forms), in
 * the shape of `checkDefinition`'s issues so the form editor can list them.
 */
export function reviewFormIssues(definition: FormDef): DefinitionIssue[] {
  if (!isReviewFormId(definition.id)) return [];
  const wanted = TICKET_STATUSES.map((status) => status.value);
  const problem = (path: string, message: string): DefinitionIssue[] => [
    {
      path,
      severity: 'error',
      message: `${message} A review form needs a Status select with the values ${wanted.join(', ')}, because the ticket list filters on it.`,
    },
  ];
  const index = definition.fields.findIndex((field) => field.id === 'status');
  const field = definition.fields[index];
  if (field && !('type' in field)) return problem(`fields[${index}]`, 'The "status" item is a repeating group, not a select.');
  if (!field) return problem('fields', 'This review form has no field with the ID "status".');
  if (field.type !== 'select') return problem(`fields[${index}].type`, 'The "status" field is not a select.');
  const options = (field.props as { options?: Array<{ value?: unknown }> } | undefined)?.options ?? [];
  const values = options.map((option) => option.value);
  if (values.length !== wanted.length || !wanted.every((value) => values.includes(value))) {
    return problem(`fields[${index}].props.options`, 'The "status" options are not the three ticket statuses.');
  }
  return [];
}
