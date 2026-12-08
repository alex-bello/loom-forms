import type { FieldErrors, FormValues } from '@loom-forms/core';

/** A ticket as the API returns it. */
export interface Ticket {
  id: number;
  formId: string;
  /** The form version the values were collected with. */
  definitionVersion: number;
  /** The newest stored version of the form, at the time of the request; more than `definitionVersion` once the form has moved on. */
  latestVersion: number;
  values: FormValues;
  /** The staff triage form's values, or `null` before triage. */
  triage: FormValues | null;
  /**
   * The review form the saved `triage` was checked against, or `null` when it is
   * the fixed triage form (or nothing is saved yet). A review form's ID is `<formId>-review`.
   */
  reviewForm: { id: string; version: number } | null;
  status: string;
  /** ISO 8601. */
  createdAt: string;
}

/** One row of the staff ticket list (`GET /api/tickets`). */
export interface TicketSummary {
  id: number;
  formId: string;
  /** The title of the form version the ticket was filed with. */
  formTitle: string;
  definitionVersion: number;
  /** The newest stored version of the form, at the time of the request. */
  latestVersion: number;
  createdAt: string;
  status: string;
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
