import type { FieldErrors, FormValues } from '@loom-forms/core';

/** A ticket as the API returns it. */
export interface Ticket {
  id: number;
  formId: string;
  /** The form version the values were collected with. */
  definitionVersion: number;
  values: FormValues;
  /** The staff triage form's values, or `null` before triage. */
  triage: FormValues | null;
  status: string;
  /** ISO 8601. */
  createdAt: string;
}

export interface NewTicket {
  formId: string;
  definitionVersion: number;
  values: FormValues;
}

/** Every API error body. `fieldErrors` (422 only) is keyed by value path, e.g. `steps[1].description`. */
export interface ErrorBody {
  error: string;
  message: string;
  fieldErrors?: FieldErrors;
}
