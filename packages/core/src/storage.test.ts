import { describe, expect, it } from 'vitest';
import type { FormDef } from './schema';
import { createLocalStorageStore, createMemoryStore, StorageError, type KeyValueStorage, type StorageAdapter } from './storage';
import { createSubmission, loadSubmissionDefinition, migrateSubmission } from './submissions';
import { describeStorageAdapter } from './test/storageConformance';

/** A minimal Web Storage stand-in; `fail` makes the next calls throw like a full or blocked storage. */
function fakeStorage() {
  const data = new Map<string, string>();
  const state = { failReads: false, failWrites: false };
  const storage: KeyValueStorage & { data: Map<string, string>; state: typeof state } = {
    data,
    state,
    getItem(key) {
      if (state.failReads) throw new DOMException('Access denied', 'SecurityError');
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      if (state.failWrites) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      data.set(key, value);
    },
  };
  return storage;
}

describeStorageAdapter('memory', () => createMemoryStore());
describeStorageAdapter('localStorage (injected Storage)', () => createLocalStorageStore({ storage: fakeStorage() }));

const base: FormDef = { id: 'event', version: 1, title: 'Event', fields: [{ id: 'name', type: 'text' }] };

async function rejection(promise: Promise<unknown>): Promise<StorageError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(StorageError);
    return error as StorageError;
  }
  throw new Error('Expected the operation to reject');
}

describe('createLocalStorageStore', () => {
  it('uses one key per version plus an index, under the prefix', async () => {
    const storage = fakeStorage();
    const store = createLocalStorageStore({ storage, prefix: 'app', now: () => new Date('2026-12-01T00:00:00Z') });
    await store.save(base, { expectedVersion: null });
    await store.save(base, { expectedVersion: 1 });
    expect([...storage.data.keys()].sort()).toEqual(['app:form:event:v1', 'app:form:event:v2', 'app:index']);
    expect(JSON.parse(storage.data.get('app:index')!)).toEqual({
      forms: {
        event: {
          title: 'Event',
          versions: [
            { version: 1, savedAt: '2026-12-01T00:00:00.000Z' },
            { version: 2, savedAt: '2026-12-01T00:00:00.000Z' },
          ],
        },
      },
    });
  });

  it('keeps stores with different prefixes apart', async () => {
    const storage = fakeStorage();
    await createLocalStorageStore({ storage, prefix: 'one' }).save(base, { expectedVersion: null });
    expect(await createLocalStorageStore({ storage, prefix: 'two' }).list()).toEqual([]);
  });

  it.each([
    ['an index that is not JSON', (s: ReturnType<typeof fakeStorage>) => s.data.set('loom-forms:index', '{nope')],
    ['an index with the wrong shape', (s: ReturnType<typeof fakeStorage>) => s.data.set('loom-forms:index', '{"forms":[]}')],
    ['a version that is not JSON', (s: ReturnType<typeof fakeStorage>) => s.data.set('loom-forms:form:event:v1', 'x')],
    ['a version that is not a definition', (s: ReturnType<typeof fakeStorage>) => s.data.set('loom-forms:form:event:v1', '{"id":"event"}')],
    ['a version holding another form', (s: ReturnType<typeof fakeStorage>) =>
      s.data.set('loom-forms:form:event:v1', JSON.stringify({ ...base, id: 'other' }))],
    ['a listed version that is missing', (s: ReturnType<typeof fakeStorage>) => s.data.delete('loom-forms:form:event:v1')],
  ])('rejects tampered data on load as corrupt: %s', async (_name, tamper) => {
    const storage = fakeStorage();
    const store = createLocalStorageStore({ storage });
    await store.save(base, { expectedVersion: null });
    tamper(storage);
    expect((await rejection(store.load('event'))).code).toBe('corrupt');
  });

  it('reports storage failures as unavailable, keeping the cause', async () => {
    const storage = fakeStorage();
    const store = createLocalStorageStore({ storage });
    await store.save(base, { expectedVersion: null });

    storage.state.failWrites = true;
    const writeError = await rejection(store.save(base, { expectedVersion: 1 }));
    expect(writeError.code).toBe('unavailable');
    expect((writeError.cause as DOMException).name).toBe('QuotaExceededError');
    storage.state.failWrites = false;
    expect((await store.listVersions('event')).length).toBe(1);

    storage.state.failReads = true;
    expect((await rejection(store.list())).code).toBe('unavailable');
    expect((await rejection(store.load('event'))).code).toBe('unavailable');
  });

  it('is unavailable when there is no localStorage at all', async () => {
    const store = createLocalStorageStore();
    expect(globalThis.localStorage).toBeUndefined();
    expect((await rejection(store.list())).code).toBe('unavailable');
  });
});

describe('submissions', () => {
  async function storeWithHistory(): Promise<StorageAdapter> {
    const store = createMemoryStore();
    await store.save(
      {
        id: 'event',
        version: 1,
        fields: [
          { id: 'name', type: 'text', label: 'Name' },
          { id: 'phone', type: 'text', label: 'Phone' },
          { id: 'fax', type: 'text', label: 'Fax' },
          { id: 'ticket', type: 'select', label: 'Ticket', props: { options: [{ value: 'gold', label: 'Gold' }] } },
        ],
      },
      { expectedVersion: null },
    );
    await store.save(
      {
        id: 'event',
        version: 2,
        fields: [
          { id: 'name', type: 'text', label: 'Name' },
          { id: 'contact.phone', type: 'text', label: 'Phone' },
          { id: 'ticket', type: 'select', label: 'Ticket', props: { options: [{ value: 'vip', label: 'VIP' }] } },
        ],
        migrations: [
          { op: 'rename', from: 'phone', to: 'contact.phone' },
          { op: 'drop', field: 'fax' },
          { op: 'mapValues', field: 'ticket', map: { gold: 'vip' } },
        ],
      },
      { expectedVersion: 1 },
    );
    await store.save(
      {
        id: 'event',
        version: 3,
        fields: [
          { id: 'name', type: 'text', label: 'Name' },
          { id: 'contact.phone', type: 'text', label: 'Phone' },
          { id: 'ticket', type: 'select', label: 'Ticket', props: { options: [{ value: 'vip', label: 'VIP' }] } },
          { id: 'guests', type: 'number', label: 'Guests' },
        ],
        migrations: [{ op: 'setDefault', field: 'guests', value: 0 }],
      },
      { expectedVersion: 2 },
    );
    return store;
  }

  const submission = { formId: 'event', definitionVersion: 1, values: { name: 'Ada', phone: '555', fax: '1', ticket: 'gold', extra: true } };

  it('records the definition version with the values', () => {
    expect(createSubmission(base, { name: 'Ada' })).toEqual({ formId: 'event', definitionVersion: 1, values: { name: 'Ada' } });
  });

  it('loads the exact version a submission was collected with', async () => {
    const store = await storeWithHistory();
    const definition = await loadSubmissionDefinition(store, submission);
    expect(definition?.version).toBe(1);
    expect(definition?.fields.map((field) => field.id)).toContain('fax');
  });

  it('migrates a version 1 submission to the latest version, step by step', async () => {
    const store = await storeWithHistory();
    const migrated = await migrateSubmission(store, submission);
    expect(migrated?.definition.version).toBe(3);
    expect(migrated?.values).toEqual({ name: 'Ada', contact: { phone: '555' }, ticket: 'vip', guests: 0, extra: true });
    expect(submission.values).toEqual({ name: 'Ada', phone: '555', fax: '1', ticket: 'gold', extra: true });
  });

  it('migrates to a given version, and leaves values alone for their own version', async () => {
    const store = await storeWithHistory();
    expect((await migrateSubmission(store, submission, 2))?.values).toEqual({
      name: 'Ada',
      contact: { phone: '555' },
      ticket: 'vip',
      extra: true,
    });
    expect((await migrateSubmission(store, { ...submission, definitionVersion: 3 }))?.values).toBe(submission.values);
  });

  it('resolves to undefined for unknown forms or versions, and refuses to migrate backwards', async () => {
    const store = await storeWithHistory();
    expect(await migrateSubmission(store, { ...submission, formId: 'nope' })).toBeUndefined();
    expect(await migrateSubmission(store, submission, 9)).toBeUndefined();
    await expect(migrateSubmission(store, { ...submission, definitionVersion: 3 }, 2)).rejects.toThrow(RangeError);
  });
});
