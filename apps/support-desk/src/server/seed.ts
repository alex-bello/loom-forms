import { parseFormDef, type FieldRegistry, type FormDef, type FormValues, type StorageAdapter } from '@loom-forms/core';
import accessRequest from '../shared/seed/access-request.json';
import bugReport from '../shared/seed/bug-report.json';
import refundRequest from '../shared/seed/refund-request.json';
import type { Database } from './db';
import { insertTicket } from './tickets';
import { cleanAndValidate } from './values';

/** JSON files are data like any other: parse them rather than cast them. */
function definitionFrom(json: unknown): FormDef {
  const result = parseFormDef(json);
  if (!result.success) throw new Error(`Invalid seed definition: ${JSON.stringify(result.issues)}`);
  return result.data;
}

export const SEED_FORMS: readonly FormDef[] = [bugReport, refundRequest, accessRequest].map(definitionFrom);

export const SEED_TICKETS: ReadonlyArray<{ formId: string; values: FormValues }> = [
  {
    formId: 'bug-report',
    values: {
      summary: 'Export button does nothing',
      product: 'web',
      appVersion: '4.2.1',
      steps: [{ description: 'Open a report' }, { description: 'Choose Export, then CSV' }],
      expected: 'A CSV file downloads.',
      actual: 'Nothing happens, and no error is shown.',
    },
  },
  {
    formId: 'refund-request',
    values: { orderNumber: 'AB-123456', reason: 'damaged', photosAvailable: true, resolution: 'refund', amount: 49.99 },
  },
  {
    formId: 'access-request',
    values: {
      system: 'analytics',
      workEmail: 'sam@example.com',
      justification: 'I build the weekly support metrics report.',
    },
  },
];

/**
 * Fills an empty database: the request forms (through the store, so they are
 * validated like any save) and a few tickets (through the same checks as
 * `POST /api/tickets`). Does nothing if any form exists.
 */
export async function seedIfEmpty(db: Database, store: StorageAdapter, registry: FieldRegistry): Promise<boolean> {
  if ((await store.list()).length > 0) return false;
  // Check every ticket before saving anything: once a form is saved, later
  // starts skip seeding, so a bad seed ticket must not leave half a seed behind.
  const tickets = SEED_TICKETS.map(({ formId, values }) => {
    const definition = SEED_FORMS.find((form) => form.id === formId);
    if (!definition) throw new Error(`Seed ticket for unknown form ${formId}`);
    const result = cleanAndValidate(definition, values, registry);
    if (!result.ok) throw new Error(`Invalid seed ticket for ${formId}: ${JSON.stringify(result.fieldErrors)}`);
    return { formId, values: result.values };
  });
  const saved = new Map<string, FormDef>();
  for (const form of SEED_FORMS) saved.set(form.id, await store.save(form, { expectedVersion: null }));
  for (const { formId, values } of tickets) {
    insertTicket(db, { formId, definitionVersion: saved.get(formId)!.version, values });
  }
  return true;
}
