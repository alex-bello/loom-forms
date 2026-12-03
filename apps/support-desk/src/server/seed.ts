import { parseFormDef, type FieldRegistry, type FormDef, type FormValues, type StorageAdapter } from '@loom-forms/core';
import accessRequest from '../shared/seed/access-request.json';
import bugReport from '../shared/seed/bug-report.json';
import refundRequest from '../shared/seed/refund-request.json';
import type { Database } from './db';
import { TRIAGE_DEFINITION } from '../shared/triage';
import { insertTicket, saveTriage } from './tickets';
import { cleanAndValidate } from './values';

/** JSON files are data like any other: parse them rather than cast them. */
function definitionFrom(json: unknown): FormDef {
  const result = parseFormDef(json);
  if (!result.success) throw new Error(`Invalid seed definition: ${JSON.stringify(result.issues)}`);
  return result.data;
}

export const SEED_FORMS: readonly FormDef[] = [bugReport, refundRequest, accessRequest].map(definitionFrom);

/** Sample tickets, oldest first. Some are already triaged, so the list shows each status. */
export const SEED_TICKETS: ReadonlyArray<{ formId: string; values: FormValues; triage?: FormValues }> = [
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
];

/**
 * Fills an empty database: the request forms (through the store, so they are
 * validated like any save) and a few tickets and their triage (through the
 * same checks as the API). Does nothing if any form exists.
 */
export async function seedIfEmpty(db: Database, store: StorageAdapter, registry: FieldRegistry): Promise<boolean> {
  if ((await store.list()).length > 0) return false;
  // Check every ticket before saving anything: once a form is saved, later
  // starts skip seeding, so a bad seed ticket must not leave half a seed behind.
  const checked = (definition: FormDef, values: FormValues) => {
    const result = cleanAndValidate(definition, values, registry);
    if (!result.ok) throw new Error(`Invalid seed values for ${definition.id}: ${JSON.stringify(result.fieldErrors)}`);
    return result.values;
  };
  const tickets = SEED_TICKETS.map(({ formId, values, triage }) => {
    const definition = SEED_FORMS.find((form) => form.id === formId);
    if (!definition) throw new Error(`Seed ticket for unknown form ${formId}`);
    return { formId, values: checked(definition, values), triage: triage && checked(TRIAGE_DEFINITION, triage) };
  });
  const saved = new Map<string, FormDef>();
  for (const form of SEED_FORMS) saved.set(form.id, await store.save(form, { expectedVersion: null }));
  for (const { formId, values, triage } of tickets) {
    const ticket = insertTicket(db, { formId, definitionVersion: saved.get(formId)!.version, values });
    if (triage) saveTriage(db, ticket.id, triage);
  }
  return true;
}
