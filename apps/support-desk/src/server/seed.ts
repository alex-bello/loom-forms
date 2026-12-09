import { parseFormDef, type FieldRegistry, type FormDef, type FormValues, type StorageAdapter } from '@loom-forms/core';
import accessRequest from '../shared/seed/access-request.json';
import accessRequestReview from '../shared/seed/access-request-review.json';
import bugReport from '../shared/seed/bug-report.json';
import refundRequest from '../shared/seed/refund-request.json';
import refundRequestWizard from '../shared/seed/refund-request-wizard.json';
import refundRequestV2 from '../shared/seed/refund-request.v2.json';
import scanRequest from '../shared/seed/scan-request.json';
import scanRequestReview from '../shared/seed/scan-request-review.json';
import scanRequestReviewV2 from '../shared/seed/scan-request-review.v2.json';
import scanRequestReviewV3 from '../shared/seed/scan-request-review.v3.json';
import type { Database } from './db';
import { reviewFormIdFor, TRIAGE_DEFINITION } from '../shared/triage';
import { insertTicket, references, saveTriage } from './tickets';
import { seedUsers } from './users';
import { cleanAndValidate } from './values';

/** JSON files are data like any other: parse them rather than cast them. */
function definitionFrom(json: unknown): FormDef {
  const result = parseFormDef(json);
  if (!result.success) throw new Error(`Invalid seed definition: ${JSON.stringify(result.issues)}`);
  return result.data;
}

/**
 * Every seeded form version, in the order they are saved. Refund request has
 * two: version 2 renames a field and a reason value, and its `migrations` say
 * how to carry version 1 answers forward. Access request also has a review
 * form, `access-request-review`, which replaces the fixed triage form for its tickets.
 * Scan request and its review form carry the cross-field rules, the slider and the gated option;
 * the review form's version 2 adds the searchable scan model and version 3 adds the user who approved a pass
 * (the sample ticket stays reviewed on version 1).
 * Refund request (guided) is the same request as a wizard with a conditional step; it is appended last so the other forms and versions are unchanged.
 */
export const SEED_FORMS: readonly FormDef[] = [bugReport, refundRequest, accessRequest, refundRequestV2, accessRequestReview, scanRequest, scanRequestReview, scanRequestReviewV2, scanRequestReviewV3, refundRequestWizard].map(definitionFrom);

/**
 * Sample tickets, oldest first. Some are already triaged, so the list shows each status.
 * `version` is the form version the values were collected with (1 if left out); the
 * values use that version's keys, so the Refund request on version 1 uses `orderNumber`
 * and the reason `damaged`, which version 2 calls `order.number` and `damaged-in-transit`.
 * `reviewVersion` is the review form version the triage was saved on (the latest if left out), so
 * a ticket can be left on an older review form, as one reviewed before an admin changed it would be.
 */
export const SEED_TICKETS: ReadonlyArray<{ formId: string; version?: number; values: FormValues; triage?: FormValues; reviewVersion?: number }> = [
  {
    formId: 'bug-report',
    values: {
      summary: 'Export button does nothing',
      severity: 'high',
      product: 'web',
      appVersion: '4.2.1',
      steps: [{ description: 'Open a report' }, { description: 'Choose Export, then CSV' }],
      expected: 'A CSV file downloads.',
      actual: 'Nothing happens, and no error is shown.',
    },
    triage: { status: 'in-progress', assignee: 'Priya', confirmedSeverity: 'medium', notes: 'Reproduced in Firefox only.' },
  },
  {
    formId: 'refund-request',
    values: { orderNumber: 'AB-123456', reason: 'damaged', photosAvailable: true, resolution: 'refund', amount: 49.99 },
    triage: { status: 'closed', assignee: 'Sam', notes: 'Refunded in full.' },
  },
  {
    formId: 'access-request',
    values: {
      system: 'analytics',
      workEmail: 'sam@example.com',
      justification: 'I build the weekly support metrics report.',
    },
  },
  {
    formId: 'refund-request',
    version: 2,
    values: { order: { number: 'CD-654321' }, reason: 'late', resolution: 'replacement' },
  },
  {
    formId: 'scan-request',
    values: { applicationName: 'Billing portal', url: 'https://billing.example.com', authType: 'oauth', scanType: 'full' },
    triage: {
      status: 'closed',
      assignee: 'Priya',
      scanStarted: '2026-12-02T09:00',
      scanEnded: '2026-12-02T11:30',
      score: 82,
      outcome: 'pass',
    },
    reviewVersion: 1,
  },
  {
    formId: 'scan-request',
    values: { applicationName: 'Partner API', url: 'https://api.example.com/v2', authType: 'api-key', scanType: 'quick' },
  },
];

/**
 * Fills an empty database: the request forms (through the store, so they are
 * validated like any save) and a few tickets and their triage (through the
 * same checks as the API). Does nothing if any form exists.
 */
export async function seedIfEmpty(db: Database, store: StorageAdapter, registry: FieldRegistry): Promise<boolean> {
  // The user directory is filled on its own (only when it is empty), so a database made before it existed gets its users too.
  seedUsers(db);
  if ((await store.list()).length > 0) return false;
  // Check every ticket before saving anything: once a form is saved, later
  // starts skip seeding, so a bad seed ticket must not leave half a seed behind.
  const checked = (definition: FormDef, values: FormValues) => {
    const result = cleanAndValidate(definition, values, registry, references(db));
    if (!result.ok) throw new Error(`Invalid seed values for ${definition.id}: ${JSON.stringify(result.fieldErrors)}`);
    return result.values;
  };
  const tickets = SEED_TICKETS.map(({ formId, version = 1, values, triage, reviewVersion }) => {
    const definition = SEED_FORMS.find((form) => form.id === formId && form.version === version);
    if (!definition) throw new Error(`Seed ticket for unknown form ${formId} version ${version}`);
    // Triage is checked against the form's review form if it has one, as the API does.
    const reviews = SEED_FORMS.filter((form) => form.id === reviewFormIdFor(formId));
    const review = reviewVersion === undefined ? reviews.at(-1) : reviews.find((form) => form.version === reviewVersion);
    if (triage && reviewVersion !== undefined && !review) throw new Error(`Seed ticket for ${formId} names review form version ${reviewVersion}, which is not seeded`);
    return { definition, values: checked(definition, values), review, triage: triage && checked(review ?? TRIAGE_DEFINITION, triage) };
  });
  // Versions are appended through the store like an admin's saves: the first
  // with `expectedVersion: null`, each later one naming the version before it.
  for (const form of SEED_FORMS) {
    const saved = await store.save(form, { expectedVersion: form.version === 1 ? null : form.version - 1 });
    if (saved.version !== form.version) throw new Error(`Seed form ${form.id} version ${form.version} was saved as version ${saved.version}`);
  }
  for (const { definition, values, review, triage } of tickets) {
    const ticket = insertTicket(db, { formId: definition.id, definitionVersion: definition.version, values });
    if (triage) saveTriage(db, ticket.id, triage, review && { id: review.id, version: review.version });
  }
  return true;
}
