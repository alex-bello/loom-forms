import type { FieldRegistry, FormValues, StorageAdapter } from '@loom-forms/core';
import { Hono } from 'hono';
import type { Ticket } from '../shared/tickets';
import type { Database } from './db';
import { cleanAndValidate, isPlainObject } from './values';

interface TicketRow {
  id: number;
  form_id: string;
  definition_version: number;
  answers: string;
  triage: string | null;
  status: string;
  created_at: string;
}

/** Status lives in the triage form's values; a ticket nobody has triaged yet is open. */
const TICKET_COLUMNS = `id, form_id, definition_version, answers, triage, created_at,
  COALESCE(json_extract(triage, '$.status'), 'open') AS status`;

function toTicket(row: TicketRow): Ticket {
  return {
    id: row.id,
    formId: row.form_id,
    definitionVersion: row.definition_version,
    values: JSON.parse(row.answers) as FormValues,
    triage: row.triage === null ? null : (JSON.parse(row.triage) as FormValues),
    status: row.status,
    createdAt: row.created_at,
  };
}

/** Stores values that have already been cleaned and validated (see values.ts). */
export function insertTicket(
  db: Database,
  ticket: { formId: string; definitionVersion: number; values: FormValues; createdAt?: string },
): Ticket {
  const { lastInsertRowid } = db
    .prepare('INSERT INTO tickets (form_id, definition_version, answers, created_at) VALUES (?, ?, ?, ?)')
    .run(ticket.formId, ticket.definitionVersion, JSON.stringify(ticket.values), ticket.createdAt ?? new Date().toISOString());
  return toTicket(db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = ?`).get(lastInsertRowid) as unknown as TicketRow);
}

const isPositiveInteger = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

export function ticketRoutes({ db, store, registry }: { db: Database; store: StorageAdapter; registry: FieldRegistry }) {
  const routes = new Hono();

  // Anyone may file a ticket. The values are checked against the exact form
  // version the browser rendered, which may be older than the latest one if
  // an admin saved while the requester was typing.
  routes.post('/', async (c) => {
    // Requiring JSON makes a cross-site POST need a CORS preflight, which this
    // server never grants, so other sites can't file tickets through a visitor's browser.
    if (!/^application\/json\b/i.test(c.req.header('Content-Type') ?? '')) {
      return c.json({ error: 'unsupported-media-type', message: 'Send the ticket as application/json' }, 415);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'bad-request', message: 'The body must be JSON' }, 400);
    }
    if (
      !isPlainObject(body) ||
      typeof body.formId !== 'string' ||
      !isPositiveInteger(body.definitionVersion) ||
      !isPlainObject(body.values)
    ) {
      return c.json({ error: 'bad-request', message: 'Send { formId, definitionVersion, values }' }, 400);
    }
    const definition = await store.load(body.formId, body.definitionVersion);
    if (!definition) {
      return c.json({ error: 'not-found', message: `Form "${body.formId}" has no version ${body.definitionVersion}` }, 404);
    }
    const result = cleanAndValidate(definition, body.values, registry);
    if (!result.ok) {
      return c.json({ error: 'invalid', message: 'Some answers need fixing', fieldErrors: result.fieldErrors }, 422);
    }
    const ticket = insertTicket(db, { formId: definition.id, definitionVersion: definition.version, values: result.values });
    return c.json(ticket, 201);
  });

  return routes;
}
