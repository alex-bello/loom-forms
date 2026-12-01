import { describe, expect, it, vi } from 'vitest';
import { createContractHandler, type ContractHandler } from './contract';
import { createHttpStore, type HttpStoreOptions } from './http';
import type { FormDef } from './schema';
import { createMemoryStore, StorageError, type StorageAdapter } from './storage';
import { describeStorageAdapter } from './test/storageConformance';

const BASE = 'http://backend.test/api';

/** A `fetch` that runs the handler in-process, as a server would. */
const fetchFrom = (handler: ContractHandler): typeof fetch => (input, init) => handler(new Request(input, init));

function httpStore(options: Partial<HttpStoreOptions> = {}) {
  const handler = createContractHandler(createMemoryStore(), { basePath: '/api' });
  return createHttpStore({ baseUrl: BASE, fetch: fetchFrom(handler), ...options });
}

describeStorageAdapter('HTTP store over the reference handler', () => httpStore());

const event: FormDef = { id: 'event', version: 1, title: 'Event', fields: [{ id: 'name', type: 'text' }] };

async function rejection(promise: Promise<unknown>): Promise<StorageError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(StorageError);
    return error as StorageError;
  }
  throw new Error('Expected the operation to reject');
}

describe('contract routes (reference handler)', () => {
  async function setup() {
    const store = createMemoryStore({ now: () => new Date('2026-12-01T10:00:00Z') });
    const handler = createContractHandler(store, { basePath: '/api' });
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await handler(
        new Request(`${BASE}${path}`, {
          method,
          ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
        }),
      );
      return { status: response.status, headers: response.headers, body: await response.json() };
    };
    await store.save(event, { expectedVersion: null });
    await store.save({ ...event, title: 'Event v2' }, { expectedVersion: 1 });
    return { store, call };
  }

  it('GET /forms lists summaries', async () => {
    const { call } = await setup();
    expect(await call('GET', '/forms')).toMatchObject({
      status: 200,
      body: [{ id: 'event', title: 'Event v2', latestVersion: 2, updatedAt: '2026-12-01T10:00:00.000Z' }],
    });
  });

  it('GET /forms/{id} returns the latest definition, or 404', async () => {
    const { call } = await setup();
    expect(await call('GET', '/forms/event')).toMatchObject({ status: 200, body: { id: 'event', version: 2 } });
    expect(await call('GET', '/forms/nope')).toMatchObject({ status: 404, body: { error: 'not-found' } });
  });

  it('GET /forms/{id}/versions lists versions ascending, or 404', async () => {
    const { call } = await setup();
    expect(await call('GET', '/forms/event/versions')).toEqual({
      status: 200,
      headers: expect.anything(),
      body: [
        { version: 1, savedAt: '2026-12-01T10:00:00.000Z' },
        { version: 2, savedAt: '2026-12-01T10:00:00.000Z' },
      ],
    });
    expect((await call('GET', '/forms/nope/versions')).status).toBe(404);
  });

  it('GET /forms/{id}/versions/{version} returns that definition, or 404', async () => {
    const { call } = await setup();
    expect(await call('GET', '/forms/event/versions/1')).toMatchObject({ status: 200, body: { version: 1, title: 'Event' } });
    for (const version of ['3', '0', '01', '-1', '1.5', 'abc']) {
      expect((await call('GET', `/forms/event/versions/${version}`)).status).toBe(404);
    }
  });

  it('POST /forms/{id}/versions stores the next version: 201 with Location', async () => {
    const { call } = await setup();
    const response = await call('POST', '/forms/event/versions', { expectedVersion: 2, definition: { ...event, title: 'Event v3' } });
    expect(response).toMatchObject({ status: 201, body: { id: 'event', version: 3, title: 'Event v3' } });
    expect(response.headers.get('Location')).toBe('/api/forms/event/versions/3');
  });

  it.each([
    ['a stale expectedVersion', 'event', 1, 2],
    ['a "new" save of an existing form', 'event', null, 2],
    ['an update of a missing form', 'other', 1, null],
  ])('POST answers 409 { actualVersion } for %s', async (_name, id, expectedVersion, actualVersion) => {
    const { call } = await setup();
    expect(await call('POST', `/forms/${id}/versions`, { expectedVersion, definition: { ...event, id } })).toMatchObject({
      status: 409,
      body: { error: 'conflict', actualVersion },
    });
  });

  it('POST answers 422 { issues } for an invalid definition or an id that does not match the URL', async () => {
    const { call, store } = await setup();
    const invalid = await call('POST', '/forms/event/versions', {
      expectedVersion: 2,
      definition: { ...event, fields: [{ id: 'bad id', type: 'text' }] },
    });
    expect(invalid).toMatchObject({ status: 422, body: { error: 'invalid' } });
    expect(invalid.body.issues).toContainEqual(expect.objectContaining({ path: 'fields[0].id', severity: 'error' }));
    expect(await call('POST', '/forms/event/versions', { expectedVersion: 2, definition: { ...event, id: 'other' } })).toMatchObject({
      status: 422,
      body: { issues: [{ path: 'id' }] },
    });
    expect((await store.listVersions('event')).length).toBe(2);
  });

  it('answers 400 for a body that is not JSON or not the save shape', async () => {
    const { call } = await setup();
    expect((await call('POST', '/forms/event/versions', '{nope')).status).toBe(400);
    expect((await call('POST', '/forms/event/versions', { definition: event })).status).toBe(400);
    expect((await call('POST', '/forms/event/versions', { expectedVersion: 0, definition: event })).status).toBe(400);
    expect((await call('POST', '/forms/event/versions', { expectedVersion: 2, definition: [] })).status).toBe(400);
  });

  it('answers 404 for unknown routes and 405 with Allow for wrong methods', async () => {
    const { call } = await setup();
    for (const path of ['', '/', '/other', '/forms/event/other', '/forms/event/versions/1/x', '/forms//versions']) {
      expect((await call('GET', path)).status).toBe(404);
    }
    const wrong = await call('DELETE', '/forms/event/versions');
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get('Allow')).toBe('GET, POST');
    expect((await call('POST', '/forms')).status).toBe(405);
  });

  it('decodes URL-encoded ids, including spaces and slashes', async () => {
    const { call, store } = await setup();
    await store.save({ ...event, id: 'a/b c' }, { expectedVersion: null });
    expect(await call('GET', `/forms/${encodeURIComponent('a/b c')}`)).toMatchObject({ status: 200, body: { id: 'a/b c' } });
    expect((await call('GET', '/forms/a/b c')).status).toBe(404);
  });

  it('answers 500 without details when the store fails, and reports the error to onError', async () => {
    const failure = new StorageError('unavailable', 'disk on fire');
    const broken: StorageAdapter = { ...createMemoryStore(), list: () => Promise.reject(failure) };
    const onError = vi.fn();
    const response = await createContractHandler(broken, { onError })(new Request('http://x/forms'));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('disk on fire');
    expect(onError).toHaveBeenCalledWith(failure);
  });
});

describe('createHttpStore requests', () => {
  function recording() {
    const handler = createContractHandler(createMemoryStore(), { basePath: '/api' });
    const requests: Request[] = [];
    const fetchSpy: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      requests.push(request.clone());
      return handler(request);
    };
    return { requests, fetch: fetchSpy };
  }

  it('maps each operation to its route, URL-encoding ids', async () => {
    const { requests, fetch } = recording();
    const store = createHttpStore({ baseUrl: `${BASE}/`, fetch });
    const id = 'a:b/c d?';
    await store.save({ ...event, id }, { expectedVersion: null });
    await store.load(id);
    await store.load(id, 1);
    await store.listVersions(id);
    await store.list();
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      `POST ${BASE}/forms/a%3Ab%2Fc%20d%3F/versions`,
      `GET ${BASE}/forms/a%3Ab%2Fc%20d%3F`,
      `GET ${BASE}/forms/a%3Ab%2Fc%20d%3F/versions/1`,
      `GET ${BASE}/forms/a%3Ab%2Fc%20d%3F/versions`,
      `GET ${BASE}/forms`,
    ]);
    expect(await requests[0]!.json()).toEqual({ expectedVersion: null, definition: { ...event, id } });
    expect(requests[0]!.headers.get('Content-Type')).toBe('application/json');
    expect(requests.every((request) => request.headers.get('Accept') === 'application/json')).toBe(true);
    expect(requests[1]!.headers.has('Content-Type')).toBe(false);
  });

  it('awaits a headers callback on every request and sends its values', async () => {
    const { requests, fetch } = recording();
    let calls = 0;
    const store = createHttpStore({
      baseUrl: BASE,
      fetch,
      headers: async () => ({ Authorization: `Bearer token-${++calls}` }),
    });
    await store.list();
    await store.load('event');
    expect(requests.map((request) => request.headers.get('Authorization'))).toEqual(['Bearer token-1', 'Bearer token-2']);
  });

  it('sends static headers, but never lets them replace Accept', async () => {
    const { requests, fetch } = recording();
    await createHttpStore({ baseUrl: BASE, fetch, headers: { 'X-Tenant': 't1', Accept: 'text/html' } }).list();
    expect(requests[0]!.headers.get('X-Tenant')).toBe('t1');
    expect(requests[0]!.headers.get('Accept')).toBe('application/json');
  });

  it('rejects ids no URL can carry as invalid, without a request', async () => {
    const { requests, fetch } = recording();
    const store = createHttpStore({ baseUrl: BASE, fetch });
    for (const id of ['.', '..']) {
      expect((await rejection(store.load(id))).code).toBe('invalid');
      expect((await rejection(store.save({ ...event, id }, { expectedVersion: null }))).issues[0]?.path).toBe('id');
    }
    expect(requests).toEqual([]);
  });

  it('resolves versions that cannot exist to undefined, without a request', async () => {
    const { requests, fetch } = recording();
    const store = createHttpStore({ baseUrl: BASE, fetch });
    expect(await store.load('event', 0)).toBeUndefined();
    expect(await store.load('event', 1.5)).toBeUndefined();
    expect(requests).toEqual([]);
  });
});

describe('createHttpStore error mapping', () => {
  const respond = (status: number, body: unknown) => {
    const fetchStub = vi.fn<typeof fetch>(async () =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
    );
    return { fetch: fetchStub, store: createHttpStore({ baseUrl: BASE, fetch: fetchStub }) };
  };

  it('rejects a network failure as unavailable, keeping the cause', async () => {
    const cause = new TypeError('fetch failed');
    const store = createHttpStore({ baseUrl: BASE, fetch: () => Promise.reject(cause) });
    const error = await rejection(store.load('event'));
    expect(error).toMatchObject({ code: 'unavailable', formId: 'event', status: undefined });
    expect(error.cause).toBe(cause);
  });

  it('rejects a missing fetch as unavailable', async () => {
    const store = createHttpStore({ baseUrl: BASE, fetch: undefined as unknown as typeof fetch });
    vi.stubGlobal('fetch', undefined);
    try {
      expect((await rejection(store.list())).code).toBe('unavailable');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    [500, 'list'],
    [503, 'load'],
    [404, 'list'],
    [400, 'save'],
    [302, 'listVersions'],
  ] as const)('rejects %i on %s as unavailable with the status', async (status, operation) => {
    const { store } = respond(status, { error: 'x' });
    const run = {
      list: () => store.list(),
      load: () => store.load('event'),
      listVersions: () => store.listVersions('event'),
      save: () => store.save(event, { expectedVersion: null }),
    }[operation];
    expect(await rejection(run())).toMatchObject({ code: 'unavailable', status });
  });

  it('resolves 404 on load and listVersions to undefined and []', async () => {
    const { store } = respond(404, { error: 'not-found' });
    expect(await store.load('event')).toBeUndefined();
    expect(await store.load('event', 2)).toBeUndefined();
    expect(await store.listVersions('event')).toEqual([]);
  });

  it.each([
    ['malformed JSON', '{nope', undefined],
    ['an invalid definition', { id: 'event', version: 1, fields: [{ id: 'bad id', type: 'text' }] }, 'fields[0].id'],
    ['another form', { ...event, id: 'other' }, undefined],
    ['another version', { ...event, version: 3 }, undefined],
  ])('rejects %s from the server as corrupt', async (_name, body, issuePath) => {
    const { store } = respond(200, body);
    const error = await rejection(store.load('event', 1));
    expect(error.code).toBe('corrupt');
    if (issuePath) expect(error.issues).toContainEqual(expect.objectContaining({ path: issuePath }));
  });

  it('rejects malformed lists and a saved version other than the next one as corrupt', async () => {
    expect((await rejection(respond(200, [{ id: 'event' }]).store.list())).code).toBe('corrupt');
    expect((await rejection(respond(200, { forms: [] }).store.list())).code).toBe('corrupt');
    expect((await rejection(respond(200, [{ version: 2, savedAt: 'x' }, { version: 1, savedAt: 'x' }]).store.listVersions('event'))).code).toBe(
      'corrupt',
    );
    expect((await rejection(respond(201, { ...event, version: 5 }).store.save(event, { expectedVersion: 1 }))).code).toBe('corrupt');
  });

  it('keeps conflict and invalid codes when the error body is malformed, losing only the detail', async () => {
    expect(await rejection(respond(409, 'oops').store.save(event, { expectedVersion: null }))).toMatchObject({
      code: 'conflict',
      actualVersion: undefined,
      status: 409,
    });
    expect(await rejection(respond(409, { actualVersion: null }).store.save(event, { expectedVersion: 1 }))).toMatchObject({
      code: 'conflict',
      actualVersion: null,
    });
    expect(await rejection(respond(422, { issues: 'many' }).store.save(event, { expectedVersion: null }))).toMatchObject({
      code: 'invalid',
      issues: [],
    });
    expect(
      (await rejection(respond(422, { issues: [{ path: 'title', message: 'Too long' }] }).store.save(event, { expectedVersion: null }))).issues,
    ).toEqual([{ path: 'title', message: 'Too long', severity: 'error' }]);
  });

  it('rejects a failing headers callback as unavailable, without a request', async () => {
    const fetchStub = vi.fn<typeof fetch>();
    const cause = new Error('token expired');
    const store = createHttpStore({ baseUrl: BASE, fetch: fetchStub, headers: () => Promise.reject(cause) });
    const error = await rejection(store.list());
    expect(error).toMatchObject({ code: 'unavailable' });
    expect(error.cause).toBe(cause);
    expect(fetchStub).not.toHaveBeenCalled();
  });
});

describe('cancellation', () => {
  it('rejects with the abort reason before sending when the signal is already aborted', async () => {
    const fetchStub = vi.fn<typeof fetch>();
    const store = createHttpStore({ baseUrl: BASE, fetch: fetchStub });
    const controller = new AbortController();
    controller.abort();
    await expect(store.list({ signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await expect(store.save(event, { expectedVersion: null, signal: controller.signal })).rejects.not.toBeInstanceOf(StorageError);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('passes the signal to fetch, and an abort in flight rejects with its reason', async () => {
    let received: AbortSignal | undefined;
    const hanging: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        received = init?.signal ?? undefined;
        received?.addEventListener('abort', () => reject(received!.reason));
      });
    const store = createHttpStore({ baseUrl: BASE, fetch: hanging });
    const controller = new AbortController();
    const pending = store.load('event', 1, { signal: controller.signal });
    await vi.waitFor(() => expect(received).toBe(controller.signal));
    const reason = new Error('user navigated away');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });

  it('is honoured by the memory store before it starts', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(createMemoryStore().listVersions('event', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
