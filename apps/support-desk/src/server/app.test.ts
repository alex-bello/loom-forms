// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { SupportDesk } from './app';
import { MAX_BODY_BYTES } from './app';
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
    product: 'ios',
    steps: [{ description: 'Open the editor' }, { description: 'Tap Save' }],
    expected: 'It saves',
    actual: 'It crashes',
    ...values,
  },
});

describe('seeding', () => {
  it('stores the three request forms at version 1 and some valid tickets', async () => {
    const forms = await desk.store.list();
    expect(forms.map(({ id, latestVersion }) => [id, latestVersion])).toEqual([
      ['access-request', 1],
      ['bug-report', 1],
      ['refund-request', 1],
    ]);
    expect(ticketCount()).toBeGreaterThanOrEqual(3);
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
    expect(desk.db.prepare('SELECT COUNT(*) AS n FROM tickets').get()).toEqual({ n: 3 });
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

describe('unknown routes', () => {
  it('are JSON 404s', async () => {
    const response = await send(desk, 'GET', '/api/nothing-here');
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: 'not-found' });
  });
});
