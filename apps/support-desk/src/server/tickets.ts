import type { FieldRegistry, FormValues, StorageAdapter } from '@loom-forms/core';
import { Hono, type Context } from 'hono';
import type { Ticket, TicketSummary } from '../shared/tickets';
import { isReviewFormId, isTicketStatus, reviewFormIdFor, reviewFormIssues, TICKET_STATUSES, TRIAGE_DEFINITION } from '../shared/triage';
import type { Database } from './db';
import { findFileMeta } from './files';
import { requireRole } from './roles';
import { userExists } from './users';
import { cleanAndValidate, isPlainObject } from './values';

interface TicketRow {
  id: number;
  form_id: string;
  definition_version: number;
  latest_version: number;
  answers: string;
  triage: string | null;
  review_form_id: string | null;
  review_version: number | null;
  status: string;
  created_at: string;
}

/** Status lives in the triage form's values; a ticket nobody has triaged yet is open (D21). */
const STATUS = `COALESCE(json_extract(triage, '$.status'), 'open')`;
/**
 * The newest stored version of a ticket's form, so a screen can say the form
 * has moved on. A ticket whose form has no stored versions at all counts as
 * being on the latest one.
 */
const latestVersionOf = (ticket: string) =>
  `COALESCE((SELECT MAX(version) FROM form_versions WHERE form_id = ${ticket}.form_id), ${ticket}.definition_version)`;
const TICKET_COLUMNS = `id, form_id, definition_version, ${latestVersionOf('tickets')} AS latest_version, answers, triage, review_form_id, review_version, created_at, ${STATUS} AS status`;

function toTicket(row: TicketRow): Ticket {
  return {
    id: row.id,
    formId: row.form_id,
    definitionVersion: row.definition_version,
    latestVersion: row.latest_version,
    values: JSON.parse(row.answers) as FormValues,
    triage: row.triage === null ? null : (JSON.parse(row.triage) as FormValues),
    reviewForm: row.review_form_id === null || row.review_version === null ? null : { id: row.review_form_id, version: row.review_version },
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

/**
 * Replaces a ticket's triage with values that have already been cleaned and
 * validated, and records the review form version they were checked against
 * (`undefined` for the fixed triage form).
 */
export function saveTriage(
  db: Database,
  id: number,
  triage: FormValues,
  reviewForm?: { id: string; version: number },
): Ticket | undefined {
  db.prepare('UPDATE tickets SET triage = ?, review_form_id = ?, review_version = ? WHERE id = ?').run(
    JSON.stringify(triage),
    reviewForm?.id ?? null,
    reviewForm?.version ?? null,
    id,
  );
  return findTicket(db, id);
}

export function findTicket(db: Database, id: number): Ticket | undefined {
  const row = db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = ?`).get(id) as unknown as TicketRow | undefined;
  return row && toTicket(row);
}

/**
 * Every ticket, newest first, with the title of the form version it was filed
 * with (or its form ID, if that version or its title is missing).
 */
export function listTickets(db: Database, status?: string): TicketSummary[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.form_id, t.definition_version, ${latestVersionOf('t')} AS latest_version, t.created_at, ${STATUS} AS status, f.title
       FROM tickets t LEFT JOIN form_versions f ON f.form_id = t.form_id AND f.version = t.definition_version
       WHERE ? IS NULL OR ${STATUS} = ?
       ORDER BY t.created_at DESC, t.id DESC`,
    )
    .all(status ?? null, status ?? null) as unknown as Array<{
    id: number;
    form_id: string;
    definition_version: number;
    latest_version: number;
    created_at: string;
    status: string;
    title: string | null;
  }>;
  return rows.map((row) => ({
    id: row.id,
    formId: row.form_id,
    formTitle: row.title ?? row.form_id,
    definitionVersion: row.definition_version,
    latestVersion: row.latest_version,
    createdAt: row.created_at,
    status: row.status,
  }));
}

/** What answers may point at: the users and files in the database. */
export const references = (db: Database) => ({ userExists: (id: number) => userExists(db, id), file: (id: string) => findFileMeta(db, id) });

const isPositiveInteger = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

/** The `:id` route parameter as a ticket ID, or `undefined` if it can't be one. */
const ticketId = (c: Context) => {
  const id = Number(c.req.param('id'));
  return /^[1-9][0-9]*$/.test(c.req.param('id') ?? '') && Number.isSafeInteger(id) ? id : undefined;
};

/**
 * The JSON body of a write, or the response to send instead. Requiring JSON
 * makes a cross-site request need a CORS preflight, which this server never
 * grants, so other sites can't write through a visitor's browser.
 */
async function readJson(c: Context): Promise<{ body: unknown } | { response: Response }> {
  if (!/^application\/json\s*(;|$)/i.test(c.req.header('Content-Type') ?? '')) {
    return { response: c.json({ error: 'unsupported-media-type', message: 'Send the body as application/json' }, 415) };
  }
  try {
    return { body: await c.req.json() };
  } catch {
    return { response: c.json({ error: 'bad-request', message: 'The body must be JSON' }, 400) };
  }
}

export function ticketRoutes({ db, store, registry }: { db: Database; store: StorageAdapter; registry: FieldRegistry }) {
  const routes = new Hono();

  // Anyone may file a ticket. The values are checked against the exact form
  // version the browser rendered, which may be older than the latest one if
  // an admin saved while the requester was typing.
  routes.post('/', async (c) => {
    const read = await readJson(c);
    if ('response' in read) return read.response;
    const { body } = read;
    if (
      !isPlainObject(body) ||
      typeof body.formId !== 'string' ||
      !isPositiveInteger(body.definitionVersion) ||
      !isPlainObject(body.values)
    ) {
      return c.json({ error: 'bad-request', message: 'Send { formId, definitionVersion, values }' }, 400);
    }
    if (isReviewFormId(body.formId)) {
      return c.json({ error: 'bad-request', message: `"${body.formId}" is a review form, not a request type` }, 400);
    }
    const definition = await store.load(body.formId, body.definitionVersion);
    if (!definition) {
      return c.json({ error: 'not-found', message: `Form "${body.formId}" has no version ${body.definitionVersion}` }, 404);
    }
    const result = cleanAndValidate(definition, body.values, registry, references(db));
    if (!result.ok) {
      return c.json({ error: 'invalid', message: 'Some answers need fixing', fieldErrors: result.fieldErrors }, 422);
    }
    const ticket = insertTicket(db, { formId: definition.id, definitionVersion: definition.version, values: result.values });
    return c.json(ticket, 201);
  });

  // Staff (and admins) see every ticket. The role check runs before anything is read.
  routes.get('/', requireRole('staff'), (c) => {
    const status = c.req.query('status');
    if (status !== undefined && !isTicketStatus(status)) {
      const known = TICKET_STATUSES.map((option) => option.value).join(', ');
      return c.json({ error: 'bad-request', message: `Unknown status "${status}"; use one of ${known}` }, 400);
    }
    return c.json({ tickets: listTickets(db, status) });
  });

  routes.get('/:id', requireRole('staff'), (c) => {
    const id = ticketId(c);
    const ticket = id === undefined ? undefined : findTicket(db, id);
    return ticket ? c.json(ticket) : c.json({ error: 'not-found', message: 'No such ticket' }, 404);
  });

  // Triage is a loom form too, checked with the same pipeline as a ticket. It
  // is checked against the latest version of the ticket's review form
  // (`<formId>-review`) if its form has one, else the fixed triage definition,
  // and the ticket records which. The last save wins.
  routes.put('/:id/triage', requireRole('staff'), async (c) => {
    const id = ticketId(c);
    const existing = id === undefined ? undefined : findTicket(db, id);
    if (id === undefined || !existing) return c.json({ error: 'not-found', message: 'No such ticket' }, 404);
    const read = await readJson(c);
    if ('response' in read) return read.response;
    const { body } = read;
    if (!isPlainObject(body) || !isPlainObject(body.values)) {
      return c.json({ error: 'bad-request', message: 'Send { values }' }, 400);
    }
    const review = await store.load(reviewFormIdFor(existing.formId));
    // Guards a review form saved before the store enforced this: without a valid
    // Status select the ticket list's status filter would silently stop matching.
    if (review && reviewFormIssues(review).length > 0) {
      return c.json({ error: 'review-form-invalid', message: `The review form "${review.id}" has no valid Status select, so triage is paused for this form. An admin must save a fixed version in the form editor` }, 409);
    }
    const result = cleanAndValidate(review ?? TRIAGE_DEFINITION, body.values, registry, references(db));
    if (!result.ok) {
      return c.json({ error: 'invalid', message: 'Some answers need fixing', fieldErrors: result.fieldErrors }, 422);
    }
    return c.json(saveTriage(db, id, result.values, review && { id: review.id, version: review.version }));
  });

  return routes;
}
