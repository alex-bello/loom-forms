// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SupportDesk } from './app';
import { createApp, MAX_BODY_BYTES } from './app';
import { openDatabase } from './db';
import { findTicket } from './tickets';
import { escapeLike } from './users';
import { allowedHostsFor } from './hosts';
import { createTestDesk, send, storedAnswers } from '../test/desk';

let desk: SupportDesk;
beforeEach(async () => {
  desk = await createTestDesk();
});

const ticketCount = () => (desk.db.prepare('SELECT COUNT(*) AS count FROM tickets').get() as { count: number }).count;

const bugReport = (values: Record<string, unknown> = {}) => ({
  formId: 'bug-report',
  definitionVersion: 1,
  values: {
    summary: 'Crash on save',
    severity: 'critical',
    product: 'ios',
    steps: [{ description: 'Open the editor' }, { description: 'Tap Save' }],
    expected: 'It saves',
    actual: 'It crashes',
    ...values,
  },
});

describe('seeding', () => {
  it('stores the five request forms, Refund request at version 2, the Access and Scan request review forms (the latter at version 3), and some valid tickets', async () => {
    const forms = await desk.store.list();
    expect(forms.map(({ id, latestVersion }) => [id, latestVersion])).toEqual([
      ['access-request', 1],
      ['access-request-review', 1],
      ['bug-report', 1],
      ['refund-request', 2],
      ['refund-request-wizard', 1],
      ['scan-request', 1],
      ['scan-request-review', 3],
    ]);
    expect(ticketCount()).toBeGreaterThanOrEqual(6);
  });
});

describe('form definitions', () => {
  it('serves the storage contract to anyone', async () => {
    const response = await send(desk, 'GET', '/api/forms/bug-report');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: 'bug-report', version: 1, title: 'Bug report' });
  });

  it('lets only admins save', async () => {
    const save = { expectedVersion: null, definition: { id: 'new-form', version: 1, fields: [] } };
    expect((await send(desk, 'POST', '/api/forms/new-form/versions', save, 'requester')).status).toBe(403);
    expect((await send(desk, 'POST', '/api/forms/new-form/versions', save, 'staff')).status).toBe(403);
    expect((await send(desk, 'POST', '/api/forms/new-form/versions', save, 'admin')).status).toBe(201);
  });

  it('refuses every write to /api/forms* below admin, whatever the method, and changes nothing', async () => {
    const definition = { id: 'bug-report', version: 1, fields: [] };
    for (const role of ['requester', 'staff'] as const) {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        for (const path of ['/api/forms', '/api/forms/bug-report', '/api/forms/bug-report/versions']) {
          const response = await send(desk, method, path, { expectedVersion: 1, definition }, role);
          expect(response.status, `${role} ${method} ${path}`).toBe(403);
          expect(await response.json()).toMatchObject({ error: 'forbidden' });
        }
      }
    }
    expect((await desk.store.listVersions('bug-report')).map((version) => version.version)).toEqual([1]);
  });

  it('answers a stale save with 409, through the SQLite store', async () => {
    const definition = (await (await send(desk, 'GET', '/api/forms/access-request')).json()) as object;
    const save = { expectedVersion: 1, definition };
    expect((await send(desk, 'POST', '/api/forms/access-request/versions', save, 'admin')).status).toBe(201);
    const stale = await send(desk, 'POST', '/api/forms/access-request/versions', save, 'admin');
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: 'conflict', actualVersion: 2 });
  });
});

describe('POST /api/tickets', () => {
  it('stores a valid ticket against the exact version and returns it', async () => {
    const response = await send(desk, 'POST', '/api/tickets', bugReport());
    expect(response.status).toBe(201);
    const ticket = await response.json();
    expect(ticket).toMatchObject({ formId: 'bug-report', definitionVersion: 1, status: 'open', triage: null });
    expect(storedAnswers(desk, ticket.id)).toEqual(bugReport().values);
  });

  it('rejects invalid answers with errors keyed by value path, and stores nothing', async () => {
    const before = ticketCount();
    const response = await send(desk, 'POST', '/api/tickets', bugReport({ summary: '', steps: [{ description: 'One' }, { description: '' }] }));
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error).toBe('invalid');
    expect(Object.keys(body.fieldErrors)).toEqual(['summary', 'steps[1].description']);
    expect(ticketCount()).toBe(before);
  });

  it('enforces a repeating group’s item count', async () => {
    const response = await send(desk, 'POST', '/api/tickets', bugReport({ steps: [] }));
    expect(response.status).toBe(422);
    expect(Object.keys((await response.json()).fieldErrors)).toEqual(['steps']);
  });

  it('rejects values of the wrong type, which the built-in rules alone would accept', async () => {
    const response = await send(desk, 'POST', '/api/tickets', bugReport({ summary: 42, steps: [{ description: true }] }));
    expect(response.status).toBe(422);
    expect(Object.keys((await response.json()).fieldErrors)).toEqual(['summary', 'steps[0].description']);
  });

  it('drops hidden fields and keys that are not fields, including inside repeat items', async () => {
    const response = await send(
      desk,
      'POST',
      '/api/tickets',
      bugReport({ isAdmin: true, steps: [{ description: 'Open the editor', note: 'extra' }] }),
    );
    expect(response.status).toBe(201);
    const stored = storedAnswers(desk, (await response.json()).id) as Record<string, unknown>;
    expect(stored).not.toHaveProperty('isAdmin');
    expect(stored.steps).toEqual([{ description: 'Open the editor' }]);

    const refund = await send(desk, 'POST', '/api/tickets', {
      formId: 'refund-request',
      definitionVersion: 1,
      // amount is hidden (a replacement was asked for), and so are the damage and "other" fields.
      values: { orderNumber: 'CD-654321', reason: 'late', resolution: 'replacement', amount: 10, reasonDetails: 'hidden', photosAvailable: true },
    });
    expect(refund.status).toBe(201);
    expect(storedAnswers(desk, (await refund.json()).id)).toEqual({ orderNumber: 'CD-654321', reason: 'late', resolution: 'replacement' });
  });

  it('never fails on a hidden required field', async () => {
    const response = await send(desk, 'POST', '/api/tickets', {
      formId: 'refund-request',
      definitionVersion: 1,
      values: { orderNumber: 'AB-000001', reason: 'unwanted', resolution: 'replacement' },
    });
    expect(response.status).toBe(201);
  });

  it('answers unknown forms and versions with 404', async () => {
    expect((await send(desk, 'POST', '/api/tickets', { ...bugReport(), formId: 'nope' })).status).toBe(404);
    expect((await send(desk, 'POST', '/api/tickets', { ...bugReport(), definitionVersion: 2 })).status).toBe(404);
  });

  it('answers malformed requests with 400', async () => {
    expect((await send(desk, 'POST', '/api/tickets', '{not json')).status).toBe(400);
    expect((await send(desk, 'POST', '/api/tickets', { formId: 'bug-report', values: {} })).status).toBe(400);
    expect((await send(desk, 'POST', '/api/tickets', { ...bugReport(), values: [] })).status).toBe(400);
  });

  it('accepts only JSON, so other sites can’t post tickets without a CORS preflight', async () => {
    const response = await desk.app.request('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Origin: 'https://elsewhere.example' },
      body: JSON.stringify(bugReport()),
    });
    expect(response.status).toBe(415);
    expect(desk.db.prepare('SELECT COUNT(*) AS n FROM tickets').get()).toEqual({ n: 6 });
  });

  it('accepts application/json with parameters, but not other JSON-based media types', async () => {
    const post = (contentType: string) =>
      desk.app.request('/api/tickets', { method: 'POST', headers: { 'Content-Type': contentType }, body: JSON.stringify(bugReport()) });
    expect((await post('application/json-patch+json')).status).toBe(415);
    expect((await post('application/jsonx')).status).toBe(415);
    expect((await post('application/json; charset=utf-8')).status).toBe(201);
    expect((await post('Application/JSON')).status).toBe(201);
  });

  it('refuses answers for a field type the server has no value check for', async () => {
    const form = { id: 'odd', version: 1, title: 'Odd', fields: [{ id: 'm', type: 'mystery', label: 'Mystery' }] };
    expect((await send(desk, 'POST', '/api/forms/odd/versions', { expectedVersion: null, definition: form }, 'admin')).status).toBe(201);
    const response = await send(desk, 'POST', '/api/tickets', { formId: 'odd', definitionVersion: 1, values: { m: { any: 'json' } } });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ fieldErrors: { m: expect.any(String) } });
  });

  it('refuses bodies over the size limit with 413', async () => {
    const response = await send(desk, 'POST', '/api/tickets', bugReport({ actual: 'x'.repeat(MAX_BODY_BYTES) }));
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: 'too-large' });
  });
});

describe('date answers', () => {
  const trip = {
    id: 'trip',
    version: 1,
    title: 'Trip request',
    fields: [
      { id: 'arrival', type: 'date', label: 'Arrival', props: { min: '2026-12-01', max: '2026-12-31' } },
      { id: 'slot', type: 'datetime', label: 'Slot' },
      { id: 'stay', type: 'date-range', label: 'Stay', required: true, props: { min: '2026-12-01', max: '2026-12-31' } },
      { kind: 'repeat', id: 'legs', itemLabel: 'Leg', fields: [{ id: 'dates', type: 'date-range', label: 'Dates' }] },
    ],
  };
  const answers = { arrival: '2026-12-03', slot: '2026-12-03T14:30', stay: { start: '2026-12-03', end: '2026-12-10' }, legs: [] };
  const file = (values: unknown) => send(desk, 'POST', '/api/tickets', { formId: 'trip', definitionVersion: 1, values });

  // An admin builds the form in the editor; the new types are in its palette because the browser registry has them.
  beforeEach(async () => {
    const saved = await send(desk, 'POST', '/api/forms/trip/versions', { expectedVersion: null, definition: trip }, 'admin');
    expect(saved.status).toBe(201);
  });

  it('stores a ticket with valid dates, a datetime and a range, as they were sent, and shows it to staff', async () => {
    const values = { ...answers, legs: [{ dates: { start: '2026-01-01', end: '2026-01-05' } }, { dates: { start: null, end: null } }] };
    const response = await file(values);
    expect(response.status).toBe(201);
    const { id } = await response.json();
    expect(storedAnswers(desk, id)).toEqual(values);
    const shown = await send(desk, 'GET', `/api/tickets/${id}`, undefined, 'staff');
    expect(shown.status).toBe(200);
    expect((await shown.json()).values).toEqual(values);
  });

  it('stores empty optional dates as null, and an empty range inside an item', async () => {
    const values = { arrival: null, slot: null, stay: { start: '2026-12-03', end: '2026-12-03' }, legs: [{ dates: { start: null, end: null } }] };
    const response = await file(values);
    expect(response.status).toBe(201);
    expect(storedAnswers(desk, (await response.json()).id)).toEqual(values);
  });

  it.each([
    ['a date that does not exist', { arrival: '2023-02-29' }, { arrival: 'Enter a valid date' }],
    ['a date before its bound', { arrival: '2026-11-30' }, { arrival: 'Must be on or after 2026-12-01' }],
    ['a datetime with seconds', { slot: '2026-12-03T14:30:00' }, { slot: 'Enter a valid date and time' }],
    ['a range with one end', { stay: { start: '2026-12-03', end: null } }, { stay: 'Enter both a start date and an end date' }],
    ['a range ending before it starts', { stay: { start: '2026-12-10', end: '2026-12-03' } }, { stay: 'The end date must not be before the start date' }],
    ['a range past its bound', { stay: { start: '2026-12-30', end: '2027-01-02' } }, { stay: 'Must be on or before 2026-12-31' }],
    ['a missing required range', { stay: { start: null, end: null } }, { stay: 'This field is required' }],
    ['a bad range inside an item', { legs: [{ dates: { start: '2026-02-02', end: '2026-02-01' } }] }, { 'legs[0].dates': 'The end date must not be before the start date' }],
  ])('refuses %s with the library’s message at its path, and stores nothing', async (_name, patch, fieldErrors) => {
    const before = ticketCount();
    const response = await file({ ...answers, ...patch });
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error).toBe('invalid');
    expect(body.fieldErrors).toEqual(fieldErrors);
    expect(ticketCount()).toBe(before);
  });

  it.each([
    ['a number for a date', { arrival: 20261203 }, 'arrival'],
    ['an object for a datetime', { slot: { at: '2026-12-03T14:30' } }, 'slot'],
    ['a string for a range', { stay: '2026-12-03/2026-12-10' }, 'stay'],
    ['a range with an extra key', { stay: { start: '2026-12-03', end: '2026-12-10', note: 'x' } }, 'stay'],
    ['a range with a __proto__ key', { stay: JSON.parse('{"start":"2026-12-03","end":"2026-12-10","__proto__":{"polluted":true}}') }, 'stay'],
    ['a range with a numeric end inside an item', { legs: [{ dates: { start: '2026-01-01', end: 5 } }] }, 'legs[0].dates'],
  ])('refuses %s as the wrong type of value, before any rule runs', async (_name, patch, path) => {
    const before = ticketCount();
    const response = await file({ ...answers, ...patch });
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error).toBe('invalid');
    expect(body.fieldErrors).toEqual({ [path]: 'This answer has the wrong type of value' });
    expect(ticketCount()).toBe(before);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  // "" counts as empty to the library, so its own checks never see it: only the shape step can refuse it. null is the empty answer.
  it.each([
    ['an empty date', { arrival: '' }, 'arrival'],
    ['an empty datetime', { slot: '' }, 'slot'],
    ['an empty range start', { stay: { start: '', end: null } }, 'stay'],
    ['an empty range end', { stay: { start: null, end: '' } }, 'stay'],
    ['an empty range start and end', { stay: { start: '', end: '' } }, 'stay'],
    ['an empty end next to a real start', { stay: { start: '2026-12-03', end: '' } }, 'stay'],
    ['an empty range end inside an item', { legs: [{ dates: { start: '2026-01-01', end: '' } }] }, 'legs[0].dates'],
  ])('refuses %s instead of storing it, and stores nothing', async (_name, patch, path) => {
    const before = ticketCount();
    const response = await file({ ...answers, ...patch });
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.error).toBe('invalid');
    expect(body.fieldErrors).toEqual({ [path]: 'This answer has the wrong type of value' });
    expect(ticketCount()).toBe(before);
  });

  it('refuses "" for a required date with the wrong-type message, not "This field is required"', async () => {
    const response = await file({ ...answers, stay: { start: '', end: '' } });
    expect(response.status).toBe(422);
    expect((await response.json()).fieldErrors).toEqual({ stay: 'This answer has the wrong type of value' });
  });
});

describe('select answers', () => {
  it('refuses "" with the wrong-type message and stores nothing, while null stays "required"', async () => {
    const before = ticketCount();
    const blank = await send(desk, 'POST', '/api/tickets', bugReport({ product: '' }));
    expect(blank.status).toBe(422);
    expect((await blank.json()).fieldErrors).toEqual({ product: 'This answer has the wrong type of value' });

    // The empty answer is null; for this required select the library then says so.
    const unset = await send(desk, 'POST', '/api/tickets', bugReport({ product: null }));
    expect(unset.status).toBe(422);
    expect((await unset.json()).fieldErrors).toEqual({ product: 'This field is required' });
    expect(ticketCount()).toBe(before);
  });
});

describe('severity, the app’s own field type', () => {
  it('is required on the bug report, and must be one of the four levels', async () => {
    const missing = await send(desk, 'POST', '/api/tickets', bugReport({ severity: null }));
    expect(missing.status).toBe(422);
    expect((await missing.json()).fieldErrors).toEqual({ severity: expect.any(String) });

    const unknown = await send(desk, 'POST', '/api/tickets', bugReport({ severity: 'urgent' }));
    expect(unknown.status).toBe(422);
    expect((await unknown.json()).fieldErrors).toEqual({ severity: 'Choose Low, Medium, High or Critical' });

    // "" counts as empty to the library, so its own check never sees it: the shape check refuses it.
    const blank = await send(desk, 'POST', '/api/tickets', bugReport({ severity: '' }));
    expect(blank.status).toBe(422);
    expect((await blank.json()).fieldErrors).toEqual({ severity: expect.any(String) });

    const wrongType = await send(desk, 'POST', '/api/tickets', bugReport({ severity: 3 }));
    expect((await wrongType.json()).fieldErrors).toEqual({ severity: 'This answer has the wrong type of value' });
    expect(ticketCount()).toBe(6);
  });
});

/** The staff ticket list as `role` sees it, or the response if it isn't 200. */
async function listAs(role: 'staff' | 'admin', query = '') {
  const response = await send(desk, 'GET', `/api/tickets${query}`, undefined, role);
  expect(response.status).toBe(200);
  return ((await response.json()) as { tickets: Array<{ id: number; status: string; formTitle: string }> }).tickets;
}

const triage = (id: number, values: unknown, role: 'requester' | 'staff' | 'admin' = 'staff') =>
  send(desk, 'PUT', `/api/tickets/${id}/triage`, { values }, role);

describe('staff ticket API', () => {
  it('lists every ticket newest first with its form title and status; untriaged tickets are open', async () => {
    const tickets = await listAs('staff');
    expect(tickets.map(({ id, formTitle, status }) => ({ id, formTitle, status }))).toEqual([
      { id: 6, formTitle: 'Application security scan request', status: 'open' },
      { id: 5, formTitle: 'Application security scan request', status: 'closed' },
      { id: 4, formTitle: 'Refund request', status: 'open' },
      { id: 3, formTitle: 'Access request', status: 'open' },
      { id: 2, formTitle: 'Refund request', status: 'closed' },
      { id: 1, formTitle: 'Bug report', status: 'in-progress' },
    ]);
    expect(tickets[3]).toEqual({
      id: 3,
      formId: 'access-request',
      formTitle: 'Access request',
      definitionVersion: 1,
      latestVersion: 1,
      createdAt: expect.any(String),
      status: 'open',
    });
  });

  it('filters by status, and refuses statuses that don’t exist', async () => {
    expect((await listAs('staff', '?status=open')).map((ticket) => ticket.id)).toEqual([6, 4, 3]);
    expect((await listAs('staff', '?status=closed')).map((ticket) => ticket.id)).toEqual([5, 2]);
    const unknown = await send(desk, 'GET', '/api/tickets?status=done', undefined, 'staff');
    expect(unknown.status).toBe(400);
  });

  it('returns one ticket with its answers and triage, or 404', async () => {
    const response = await send(desk, 'GET', '/api/tickets/1', undefined, 'staff');
    expect(await response.json()).toMatchObject({
      id: 1,
      formId: 'bug-report',
      definitionVersion: 1,
      values: { summary: 'Export button does nothing', severity: 'high' },
      triage: { status: 'in-progress', assignee: 'Priya' },
      status: 'in-progress',
    });
    for (const id of ['99', 'abc', '0', '1.5']) {
      expect((await send(desk, 'GET', `/api/tickets/${id}`, undefined, 'staff')).status).toBe(404);
    }
  });

  it('saves triage through the same clean-and-validate pipeline, and the status follows it', async () => {
    const response = await triage(4, { status: 'closed', assignee: 'Lee', confirmedSeverity: 'low', secret: 'x' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: 4, status: 'closed', triage: { status: 'closed', assignee: 'Lee', confirmedSeverity: 'low' } });
    expect((await (await send(desk, 'GET', '/api/tickets/4', undefined, 'staff')).json()).triage).not.toHaveProperty('secret');
    expect((await listAs('staff', '?status=closed')).map((ticket) => ticket.id)).toEqual([5, 4, 2]);
  });

  it('rejects invalid triage with 422 and keeps the previous one', async () => {
    const unknownStatus = await triage(1, { status: 'done' });
    expect(unknownStatus.status).toBe(422);
    expect((await unknownStatus.json()).fieldErrors).toEqual({ status: expect.any(String) });
    expect((await (await triage(1, { status: 'open', notes: 42 })).json()).fieldErrors).toEqual({ notes: expect.any(String) });
    expect((await (await triage(1, { status: 'open', confirmedSeverity: 'urgent' })).json()).fieldErrors).toEqual({
      confirmedSeverity: expect.any(String),
    });
    expect((await triage(1, {})).status).toBe(422); // status is required
    expect((await listAs('staff', '?status=in-progress')).map((ticket) => ticket.id)).toEqual([1]);
  });

  it('stores an optional severity left unset as null, and refuses "" instead of storing it', async () => {
    const blank = await triage(4, { status: 'open', confirmedSeverity: '' });
    expect(blank.status).toBe(422);
    expect((await blank.json()).fieldErrors).toEqual({ confirmedSeverity: 'This answer has the wrong type of value' });
    expect((await (await triage(4, { status: 'open', confirmedSeverity: null })).json()).triage).toMatchObject({ confirmedSeverity: null });
  });

  it('refuses "" for the triage status, a select, and stores nothing', async () => {
    const blank = await triage(3, { status: '' });
    expect(blank.status).toBe(422);
    expect((await blank.json()).fieldErrors).toEqual({ status: 'This answer has the wrong type of value' });
    expect((await (await send(desk, 'GET', '/api/tickets/3', undefined, 'staff')).json()).triage).toBeNull();
  });

  it('still lists a ticket whose form version is missing, under its form ID', async () => {
    desk.db.exec('PRAGMA foreign_keys = OFF');
    desk.db.prepare("DELETE FROM form_versions WHERE form_id = 'access-request'").run();
    const tickets = await listAs('staff');
    expect(tickets.map(({ id, formTitle }) => ({ id, formTitle }))).toEqual([
      { id: 6, formTitle: 'Application security scan request' },
      { id: 5, formTitle: 'Application security scan request' },
      { id: 4, formTitle: 'Refund request' },
      { id: 3, formTitle: 'access-request' },
      { id: 2, formTitle: 'Refund request' },
      { id: 1, formTitle: 'Bug report' },
    ]);
  });

  it('answers malformed triage requests with 400, 404 or 415', async () => {
    expect((await send(desk, 'PUT', '/api/tickets/1/triage', { status: 'open' }, 'staff')).status).toBe(400);
    expect((await triage(99, { status: 'open' })).status).toBe(404);
    const text = await desk.app.request('/api/tickets/1/triage', {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain', 'X-Demo-Role': 'staff' },
      body: JSON.stringify({ values: { status: 'closed' } }),
    });
    expect(text.status).toBe(415);
  });

  it('is for staff and admins only: requesters get 403 before anything is read or written', async () => {
    for (const path of ['/api/tickets', '/api/tickets?status=open', '/api/tickets/1', '/api/tickets/99']) {
      const response = await send(desk, 'GET', path, undefined, 'requester');
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: 'forbidden' });
    }
    expect((await triage(3, { status: 'closed' }, 'requester')).status).toBe(403);
    expect((await listAs('admin', '?status=open')).map((ticket) => ticket.id)).toEqual([6, 4, 3]);
    expect((await triage(3, { status: 'closed' }, 'admin')).status).toBe(200);
  });
});

const ticketAs = async (id: number, role: 'requester' | 'staff' | 'admin' = 'staff') =>
  (await send(desk, 'GET', `/api/tickets/${id}`, undefined, role)).json();

describe('a review form per form', () => {
  const review = { status: 'in-progress', assignee: 'Priya', decision: 'granted', notes: 'Checked with the CRM admin.' };

  it('falls back to the fixed triage form for a form with no review form, recording none', async () => {
    expect((await ticketAs(4)).reviewForm).toBeNull();
    const saved = await (await triage(4, { status: 'in-progress', confirmedSeverity: 'low', decision: 'granted' })).json();
    expect(saved).toMatchObject({ reviewForm: null, triage: { status: 'in-progress', confirmedSeverity: 'low' } });
    expect(saved.triage).not.toHaveProperty('decision'); // not a triage field
    expect((await ticketAs(1)).reviewForm).toBeNull(); // the seeded Severity triage reads as before
  });

  it('checks a ticket against its form’s review form and records the version it was saved with', async () => {
    expect((await ticketAs(3)).reviewForm).toBeNull(); // not reviewed yet
    const saved = await (await triage(3, { ...review, confirmedSeverity: 'low', secret: 'x' })).json();
    expect(saved).toMatchObject({ id: 3, status: 'in-progress', reviewForm: { id: 'access-request-review', version: 1 }, triage: review });
    expect(saved.triage).not.toHaveProperty('confirmedSeverity'); // the triage form's field, not the review form's
    expect((await ticketAs(3)).reviewForm).toEqual({ id: 'access-request-review', version: 1 });

    const refused = await triage(3, { status: 'open', decision: 'maybe' });
    expect(refused.status).toBe(422);
    expect((await refused.json()).fieldErrors).toEqual({ decision: expect.any(String) });
    expect((await ticketAs(3)).triage).toEqual(review); // the failed save changed nothing
  });

  it('uses the latest version of the review form for the next save', async () => {
    await triage(3, review);
    const latest = await desk.store.load('access-request-review');
    await desk.store.save(
      { ...latest!, fields: [...latest!.fields, { id: 'ticketRef', type: 'text', label: 'Reference' }] },
      { expectedVersion: 1 },
    );
    expect((await ticketAs(3)).reviewForm).toEqual({ id: 'access-request-review', version: 1 }); // reads show what was saved
    const saved = await (await triage(3, { ...review, ticketRef: 'REQ-9' })).json();
    expect(saved).toMatchObject({ reviewForm: { id: 'access-request-review', version: 2 }, triage: { ticketRef: 'REQ-9' } });
  });

  it('keeps the status filter working across review forms and the triage form', async () => {
    await triage(3, review);
    await triage(4, { status: 'in-progress' });
    expect((await listAs('staff', '?status=in-progress')).map((ticket) => ticket.id)).toEqual([4, 3, 1]);
    await triage(3, { ...review, status: 'closed' });
    expect((await listAs('staff', '?status=closed')).map((ticket) => ticket.id)).toEqual([5, 3, 2]);
    expect((await listAs('staff', '?status=open')).map((ticket) => ticket.id)).toEqual([6]);
  });

  it('is for staff and admins only: a requester gets 403 and nothing changes', async () => {
    expect((await triage(3, review, 'requester')).status).toBe(403);
    expect((await send(desk, 'GET', '/api/tickets/3', undefined, 'requester')).status).toBe(403);
    expect((await ticketAs(3)).triage).toBeNull();
    expect((await triage(3, review, 'admin')).status).toBe(200);
  });

  it('does not let a requester file a ticket against a review form', async () => {
    const response = await send(desk, 'POST', '/api/tickets', { formId: 'access-request-review', definitionVersion: 1, values: { status: 'open' } });
    expect(response.status).toBe(400);
    expect(ticketCount()).toBe(6);
  });

  it('refuses to store a review form without the Status select, through the API as well as the editor', async () => {
    const latest = (await desk.store.load('access-request-review'))!;
    const withoutStatus = { ...latest, fields: latest.fields.filter((field) => field.id !== 'status') };
    await expect(desk.store.save(withoutStatus, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'invalid' });
    const response = await send(desk, 'PUT', '/api/forms/access-request-review', { definition: withoutStatus, expectedVersion: 1 }, 'admin');
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect((await desk.store.load('access-request-review'))!.version).toBe(1); // nothing was stored
  });

  it('answers 409, and saves nothing, when the latest review form has no valid Status select', async () => {
    const latest = (await desk.store.load('access-request-review'))!;
    const broken = { ...latest, version: 2, fields: latest.fields.filter((field) => field.id !== 'status') };
    // A version saved before the store enforced the rule: written straight to the table.
    desk.db
      .prepare('INSERT INTO form_versions (form_id, version, title, definition, saved_at) VALUES (?, ?, ?, ?, ?)')
      .run(broken.id, 2, broken.title ?? null, JSON.stringify(broken), '2026-01-01T00:00:00Z');
    const response = await triage(3, { decision: 'granted' });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'review-form-invalid' });
    expect((await ticketAs(3)).triage).toBeNull();
  });

  it('opens a database made before the review columns, reads its tickets as triage, and migrates once', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'support-desk-')), 'old.db');
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE form_versions (form_id TEXT NOT NULL, version INTEGER NOT NULL, title TEXT, definition TEXT NOT NULL, saved_at TEXT NOT NULL, PRIMARY KEY (form_id, version));
      CREATE TABLE tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, form_id TEXT NOT NULL, definition_version INTEGER NOT NULL, answers TEXT NOT NULL, triage TEXT, created_at TEXT NOT NULL,
        FOREIGN KEY (form_id, definition_version) REFERENCES form_versions (form_id, version));
      INSERT INTO form_versions VALUES ('access-request', 1, 'Access request', '{}', '2026-01-01T00:00:00Z');
      INSERT INTO tickets (form_id, definition_version, answers, triage, created_at) VALUES ('access-request', 1, '{}', '{"status":"closed"}', '2026-01-02T00:00:00Z');
    `);
    old.close();
    for (let opens = 0; opens < 2; opens++) {
      const db = openDatabase(path);
      expect(findTicket(db, 1)).toMatchObject({ reviewForm: null, status: 'closed', triage: { status: 'closed' } });
      db.close();
    }
  });
});

describe('Host header check (DNS rebinding)', () => {
  const get = (app: SupportDesk['app'], host: string) =>
    app.request(`http://${host}/api/tickets/1`, { headers: { 'X-Demo-Role': 'staff' } });

  it('answers this machine’s own names, and refuses any other with 403 by default', async () => {
    for (const host of ['localhost', 'localhost:5174', '127.0.0.1:3000', '[::1]:3000']) expect((await get(desk.app, host)).status).toBe(200);
    const foreign = await get(desk.app, 'attacker.example:3000');
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toMatchObject({ error: 'forbidden' });
    expect((await get(desk.app, 'attacker.example')).status).toBe(403);
  });

  it('checks the port, the configured HOST and ALLOWED_HOSTS when start passes them', async () => {
    const allowedHosts = allowedHostsFor({ port: 3000, host: '10.0.0.5', extra: 'desk.lan, ::2' });
    const { app } = createApp({ db: openDatabase(':memory:'), logError: () => {}, allowedHosts });
    const status = async (host: string) => (await app.request(`http://${host}/api/forms`)).status;
    for (const host of ['localhost:3000', 'localhost', '127.0.0.1:3000', '[::1]:3000', '10.0.0.5:3000', 'desk.lan:3000', '[::2]:3000']) {
      expect(await status(host)).toBe(200);
    }
    for (const host of ['localhost:4000', 'attacker.example:3000', 'attacker.example']) expect(await status(host)).toBe(403);
    expect(allowedHostsFor({ port: 3000, host: '0.0.0.0' }).hostnames).toEqual(['localhost', '127.0.0.1', '[::1]']);
  });
});

describe('unknown routes', () => {
  it('are JSON 404s', async () => {
    const response = await send(desk, 'GET', '/api/nothing-here');
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: 'not-found' });
  });
});

describe('refund request wizard', () => {
  const wizard = (values: Record<string, unknown> = {}) => ({
    formId: 'refund-request-wizard',
    definitionVersion: 1,
    values: { orderNumber: 'AB-123456', reason: 'late', resolution: 'refund', ...values },
  });

  it('is stored as a wizard with a conditional step, and served like any form', async () => {
    const response = await send(desk, 'GET', '/api/forms/refund-request-wizard');
    expect(response.status).toBe(200);
    const definition = await response.json();
    expect(definition).toMatchObject({ id: 'refund-request-wizard', version: 1, layout: 'wizard' });
    const steps = definition.fields.filter((field: { kind?: string }) => field.kind === 'step');
    expect(steps.map((step: { id: string }) => step.id)).toEqual(['order', 'damage', 'outcome']);
    expect(steps[1]).toMatchObject({ showIf: { field: 'reason', equals: 'damaged' } });
  });

  it('never requires or stores the fields of a hidden step', async () => {
    // The damage step is hidden unless the reason is "damaged": its required field is not asked for, and anything sent for it is dropped.
    const without = await send(desk, 'POST', '/api/tickets', wizard());
    expect(without.status).toBe(201);
    expect(storedAnswers(desk, (await without.json()).id)).toEqual({ orderNumber: 'AB-123456', reason: 'late', resolution: 'refund' });

    const smuggled = await send(desk, 'POST', '/api/tickets', wizard({ damageDescription: 'hidden', photosAvailable: true }));
    expect(smuggled.status).toBe(201);
    expect(storedAnswers(desk, (await smuggled.json()).id)).toEqual({ orderNumber: 'AB-123456', reason: 'late', resolution: 'refund' });
  });

  it('requires the fields of the step once its condition holds', async () => {
    const before = ticketCount();
    const response = await send(desk, 'POST', '/api/tickets', wizard({ reason: 'damaged' }));
    expect(response.status).toBe(422);
    expect((await response.json()).fieldErrors).toHaveProperty('damageDescription');
    expect(ticketCount()).toBe(before);

    const filed = await send(desk, 'POST', '/api/tickets', wizard({ reason: 'damaged', damageDescription: 'The box was crushed', photosAvailable: true }));
    expect(filed.status).toBe(201);
    expect(storedAnswers(desk, (await filed.json()).id)).toEqual({
      orderNumber: 'AB-123456',
      reason: 'damaged',
      damageDescription: 'The box was crushed',
      photosAvailable: true,
      resolution: 'refund',
    });
  });

  it('still checks the fields of the visible steps', async () => {
    const response = await send(desk, 'POST', '/api/tickets', wizard({ orderNumber: 'nope', resolution: undefined }));
    expect(response.status).toBe(422);
    expect(Object.keys((await response.json()).fieldErrors).sort()).toEqual(['orderNumber', 'resolution']);
  });
});

describe('scan request and its review form', () => {
  const request = (values: Record<string, unknown> = {}) => ({
    formId: 'scan-request',
    definitionVersion: 1,
    values: { applicationName: 'Intranet', url: 'https://intranet.example.com', authType: 'basic', scanType: 'quick', ...values },
  });
  const review = (values: Record<string, unknown> = {}) => ({
    status: 'in-progress',
    assignee: 'Priya',
    scanStarted: '2026-12-02T09:00',
    scanEnded: '2026-12-02T11:30',
    score: 70,
    outcome: 'pass',
    approvedBy: 1,
    ...values,
  });
  const fieldErrors = async (response: Response) => (await response.json()).fieldErrors;

  it('lets a requester file a request, and refuses a missing name, a bad URL and an unknown scan type', async () => {
    const filed = await send(desk, 'POST', '/api/tickets', request());
    expect(filed.status).toBe(201);
    expect(await send(desk, 'POST', '/api/tickets', request({ applicationName: '' }))).toHaveProperty('status', 422);
    for (const url of ['ftp://x.example.com', 'intranet.example.com', 'javascript:alert(1)']) {
      expect(await fieldErrors(await send(desk, 'POST', '/api/tickets', request({ url })))).toEqual({ url: 'Use a full http:// or https:// address' });
    }
    expect(await fieldErrors(await send(desk, 'POST', '/api/tickets', request({ scanType: 'deep' })))).toHaveProperty('scanType');
    expect(await fieldErrors(await send(desk, 'POST', '/api/tickets', request({ scanType: null })))).toHaveProperty('scanType');
  });

  it('lets staff review it: assign, set status and fill every review field', async () => {
    const filed = await (await send(desk, 'POST', '/api/tickets', request())).json();
    const saved = await (await triage(filed.id, review())).json();
    expect(saved).toMatchObject({
      id: filed.id,
      status: 'in-progress',
      reviewForm: { id: 'scan-request-review', version: 3 },
      triage: review(),
    });
  });

  it('serves the seeded reviewed ticket with its review, and the other one untriaged', async () => {
    expect(await ticketAs(5)).toMatchObject({ status: 'closed', reviewForm: { id: 'scan-request-review', version: 1 }, triage: { score: 82, outcome: 'pass' } });
    expect(await ticketAs(6)).toMatchObject({ status: 'open', reviewForm: null, triage: null });
  });

  it('refuses a requester the review: 403, and nothing is read or written', async () => {
    expect((await triage(6, review(), 'requester')).status).toBe(403);
    expect((await send(desk, 'GET', '/api/tickets/6', undefined, 'requester')).status).toBe(403);
    expect((await send(desk, 'GET', '/api/tickets', undefined, 'requester')).status).toBe(403);
    expect((await ticketAs(6)).triage).toBeNull();
  });

  it('refuses a score the slider cannot reach, and a fraction', async () => {
    expect(await fieldErrors(await triage(6, review({ score: 0, outcome: 'failed' })))).toHaveProperty('score');
    expect(await fieldErrors(await triage(6, review({ score: 101, outcome: 'failed' })))).toHaveProperty('score');
    expect(await fieldErrors(await triage(6, review({ score: 70.5 })))).toHaveProperty('score');
    expect(await fieldErrors(await triage(6, review({ score: '70' })))).toEqual({ score: 'This answer has the wrong type of value' });
  });

  it('refuses Pass at 69 with the gate message, and accepts it at 70', async () => {
    const refused = await triage(6, review({ score: 69 }));
    expect(refused.status).toBe(422);
    expect(await fieldErrors(refused)).toEqual({ outcome: 'Pass needs a score of at least 70' });
    expect((await ticketAs(6)).triage).toBeNull(); // nothing was stored
    expect((await triage(6, review({ score: 70 }))).status).toBe(200);
    // The other outcomes are never gated, and Pass without a score fails closed.
    expect((await triage(6, review({ score: 12, outcome: 'failed' }))).status).toBe(200);
    expect((await triage(6, review({ score: 12, outcome: 'exempted' }))).status).toBe(200);
    expect(await fieldErrors(await triage(6, review({ score: null })))).toEqual({ outcome: 'Pass needs a score of at least 70' });
  });

  it('stores the scan model by its value, and refuses an unknown model, "" and a wrong type', async () => {
    expect((await triage(6, review({ scanModel: 'sast-deep' }))).status).toBe(200);
    expect((await ticketAs(6)).triage).toMatchObject({ scanModel: 'sast-deep' });
    expect(await fieldErrors(await triage(6, review({ scanModel: 'Static analysis (deep)' })))).toEqual({ scanModel: 'Choose one of the listed options' });
    expect(await fieldErrors(await triage(6, review({ scanModel: 'gpt-9' })))).toEqual({ scanModel: 'Choose one of the listed options' });
    expect(await fieldErrors(await triage(6, review({ scanModel: '' })))).toEqual({ scanModel: 'This answer has the wrong type of value' });
    expect(await fieldErrors(await triage(6, review({ scanModel: 7 })))).toEqual({ scanModel: 'This answer has the wrong type of value' });
    expect((await ticketAs(6)).triage).toMatchObject({ scanModel: 'sast-deep' }); // the refusals stored nothing
    // The model is optional: left out, or null, is fine.
    expect((await triage(6, review({ scanModel: null }))).status).toBe(200);
    expect((await triage(6, review())).status).toBe(200);
  });

  it('leaves the sample ticket on review version 1 while a new review uses version 3', async () => {
    expect((await ticketAs(5)).reviewForm).toEqual({ id: 'scan-request-review', version: 1 });
    await triage(6, review({ scanModel: 'dependency-audit' }));
    expect((await ticketAs(6)).reviewForm).toEqual({ id: 'scan-request-review', version: 3 });
    expect((await desk.store.listVersions('scan-request-review')).map((version) => version.version)).toEqual([1, 2, 3]);
  });

  it('revalidates the cross-field rule: a scan cannot end before it started', async () => {
    const refused = await triage(6, review({ scanEnded: '2026-12-02T08:59' }));
    expect(refused.status).toBe(422);
    expect(await fieldErrors(refused)).toEqual({ scanEnded: 'The scan cannot end before it started' });
    expect((await triage(6, review({ scanEnded: '2026-12-02T09:00' }))).status).toBe(200); // equal is fine
    // The rule runs only when a start is given.
    expect((await triage(6, review({ scanStarted: null, scanEnded: '2020-01-01T00:00' }))).status).toBe(200);
  });

  it('refuses malformed datetimes and empty strings instead of storing them', async () => {
    expect(await fieldErrors(await triage(6, review({ scanStarted: 'yesterday' })))).toHaveProperty('scanStarted');
    expect(await fieldErrors(await triage(6, review({ scanStarted: '' })))).toEqual({ scanStarted: 'This answer has the wrong type of value' });
    expect(await fieldErrors(await triage(6, review({ outcome: '' })))).toEqual({ outcome: 'This answer has the wrong type of value' });
  });

  it('drops hidden and unknown values: only the review form’s own fields are stored', async () => {
    const saved = await (await triage(6, review({ secret: 'x', confirmedSeverity: 'low' }))).json();
    expect(saved.triage).toEqual(review());
  });
});

describe('users', () => {
  const search = async (q: string | undefined, role: 'requester' | 'staff' | 'admin' = 'staff') =>
    send(desk, 'GET', q === undefined ? '/api/users' : `/api/users?q=${encodeURIComponent(q)}`, undefined, role);
  const names = async (q: string | undefined) => ((await (await search(q)).json()) as { users: Array<{ name: string }> }).users.map((user) => user.name);
  const addUser = (name: string) => Number(desk.db.prepare('INSERT INTO users (name) VALUES (?)').run(name).lastInsertRowid);

  it('is seeded with users, and re-seeds nothing on a second start', async () => {
    const count = () => (desk.db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }).count;
    expect(count()).toBeGreaterThan(10);
    const before = count();
    await (await import('./seed')).seedIfEmpty(desk.db, desk.store, (await import('./registry')).serverRegistry);
    expect(count()).toBe(before);
  });

  it('lets staff and admins search by part of a name, ignoring case', async () => {
    for (const role of ['staff', 'admin'] as const) {
      const response = await search('PRIYA', role);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ users: [{ id: 1, name: 'Priya Raman' }] });
    }
    expect(await names('moreau')).toEqual(['Alex Moreau']);
    expect(await names('no-such-person')).toEqual([]);
  });

  it('refuses a requester, and anyone without a role, before reading anything', async () => {
    expect((await search('priya', 'requester')).status).toBe(403);
    expect((await send(desk, 'GET', '/api/users/1', undefined, 'requester')).status).toBe(403);
    expect((await desk.app.request('/api/users?q=priya')).status).toBe(403);
  });

  it('returns at most 10 users, and only id and name', async () => {
    const response = await search('');
    const { users } = (await response.json()) as { users: Array<Record<string, unknown>> };
    expect(users).toHaveLength(10);
    expect(await names('a')).toHaveLength(10);
    for (const user of users) expect(Object.keys(user).sort()).toEqual(['id', 'name']);
    expect((await (await search(undefined)).json()) as { users: unknown[] }).toHaveProperty('users.length', 10);
  });

  it('treats LIKE wildcards in the query as plain text', async () => {
    addUser('100% Sure');
    addUser('under_score');
    addUser('back\\slash');
    expect(await names('%')).toEqual(['100% Sure']);
    expect(await names('_')).toEqual(['under_score']);
    expect(await names('\\')).toEqual(['back\\slash']);
    expect(await names('0% S')).toEqual(['100% Sure']);
    expect(await names('d_r')).toEqual([]); // `_` is not "any one character"
    expect(await names("x' OR '1'='1")).toEqual([]);
    expect(escapeLike('a%b_c\\d')).toBe('a\\%b\\_c\\\\d');
  });

  it('serves one user by id, and 404s for an unknown or malformed id', async () => {
    const response = await send(desk, 'GET', '/api/users/2', undefined, 'staff');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: 2, name: 'Sam Okafor' });
    for (const id of ['9999', '0', '-1', '1.5', 'abc', '01', '1e2']) {
      expect((await send(desk, 'GET', `/api/users/${id}`, undefined, 'staff')).status).toBe(404);
    }
  });
});

describe('the user picker on the scan request review', () => {
  const triage = (id: number, values: Record<string, unknown>) => send(desk, 'PUT', `/api/tickets/${id}/triage`, { values }, 'staff');
  const review = (values: Record<string, unknown> = {}) => ({ status: 'closed', score: 80, outcome: 'pass', ...values });
  const fieldErrors = async (response: Response) => (await response.json()).fieldErrors;
  const stored = async (id: number) => ((await (await send(desk, 'GET', `/api/tickets/${id}`, undefined, 'staff')).json()) as { triage: Record<string, unknown> | null }).triage;

  it('stores the chosen user’s id', async () => {
    expect((await triage(6, review({ approvedBy: 2 }))).status).toBe(200);
    expect(await stored(6)).toMatchObject({ outcome: 'pass', approvedBy: 2 });
  });

  it('requires an approver when the outcome is pass', async () => {
    expect(await fieldErrors(await triage(6, review()))).toEqual({ approvedBy: 'This field is required' });
    expect(await fieldErrors(await triage(6, review({ approvedBy: null })))).toEqual({ approvedBy: 'This field is required' });
    expect(await stored(6)).toBeNull();
  });

  it('refuses ids that are the wrong type, and ids of users that do not exist', async () => {
    for (const approvedBy of ['2', '', 0, -3, 1.5, true]) {
      expect(await fieldErrors(await triage(6, review({ approvedBy })))).toEqual({ approvedBy: 'This answer has the wrong type of value' });
    }
    const refused = await triage(6, review({ approvedBy: 9999 }));
    expect(refused.status).toBe(422);
    expect(await fieldErrors(refused)).toEqual({ approvedBy: 'This user no longer exists. Choose another' });
    expect(await stored(6)).toBeNull();
  });

  it('refuses a user who was deleted after they were chosen elsewhere', async () => {
    const id = Number(desk.db.prepare("INSERT INTO users (name) VALUES ('Temp Person')").run().lastInsertRowid);
    expect((await triage(6, review({ approvedBy: id }))).status).toBe(200);
    desk.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    expect((await send(desk, 'GET', `/api/users/${id}`, undefined, 'staff')).status).toBe(404);
    expect(await fieldErrors(await triage(6, review({ approvedBy: id })))).toEqual({ approvedBy: 'This user no longer exists. Choose another' });
    // The stored review still holds the id: nothing rewrites history when a user goes away.
    expect(await stored(6)).toMatchObject({ approvedBy: id });
  });

  it('does not store an approver when the outcome is not pass, even one sent by hand', async () => {
    for (const outcome of ['failed', 'exempted']) {
      const saved = await (await triage(6, review({ outcome, score: 20, approvedBy: 2 }))).json();
      expect(saved.triage).not.toHaveProperty('approvedBy');
    }
    // A hidden value is dropped before it is checked, so even a deleted user's id is no error.
    expect((await triage(6, review({ outcome: 'failed', score: 20, approvedBy: 9999 }))).status).toBe(200);
    expect(await stored(6)).not.toHaveProperty('approvedBy');
  });

  it('leaves the sample ticket reviewed on version 1 working: no approver, still readable', async () => {
    const ticket = await (await send(desk, 'GET', '/api/tickets/5', undefined, 'staff')).json();
    expect(ticket).toMatchObject({ reviewForm: { id: 'scan-request-review', version: 1 }, triage: { outcome: 'pass' } });
    expect(ticket.triage).not.toHaveProperty('approvedBy');
  });
});
