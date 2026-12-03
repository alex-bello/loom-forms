import { parseFormDef, type FormDef } from '@loom-forms/core';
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
