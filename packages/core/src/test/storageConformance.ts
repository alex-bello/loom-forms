import { describe, expect, it } from 'vitest';
import type { FormDef } from '../schema';
import { StorageError, type StorageAdapter } from '../storage';

/**
 * The behavior every `StorageAdapter` must share. Run it against each store:
 * `describeStorageAdapter('memory', () => createMemoryStore())`. Each test gets
 * a fresh, empty store from `create`.
 */
export function describeStorageAdapter(name: string, create: () => StorageAdapter | Promise<StorageAdapter>): void {
  const definition = (overrides: Partial<FormDef> = {}): FormDef => ({
    id: 'event',
    version: 1,
    title: 'Event',
    fields: [{ id: 'name', type: 'text', label: 'Name' }],
    ...overrides,
  });

  const rejection = async (promise: Promise<unknown>): Promise<StorageError> => {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(StorageError);
      return error as StorageError;
    }
    throw new Error('Expected the operation to reject');
  };

  describe(`StorageAdapter conformance: ${name}`, () => {
    it('starts empty and resolves missing forms and versions to undefined', async () => {
      const store = await create();
      expect(await store.list()).toEqual([]);
      expect(await store.load('event')).toBeUndefined();
      expect(await store.load('event', 1)).toBeUndefined();
      expect(await store.listVersions('event')).toEqual([]);
    });

    it('stores a new form as version 1, whatever its own version says', async () => {
      const store = await create();
      const saved = await store.save(definition({ version: 42 }), { expectedVersion: null });
      expect(saved.version).toBe(1);
      expect(await store.load('event')).toEqual(saved);
      expect(await store.load('event', 1)).toEqual(saved);
    });

    it('appends versions and keeps every earlier one loadable', async () => {
      const store = await create();
      await store.save(definition(), { expectedVersion: null });
      await store.save(definition({ title: 'Event v2' }), { expectedVersion: 1 });
      const v3 = await store.save(definition({ title: 'Event v3', fields: [] }), { expectedVersion: 2 });
      expect(v3.version).toBe(3);
      expect((await store.load('event'))?.title).toBe('Event v3');
      expect((await store.load('event', 1))?.title).toBe('Event');
      expect((await store.load('event', 2))?.title).toBe('Event v2');
      expect(await store.load('event', 4)).toBeUndefined();
      expect((await store.listVersions('event')).map((item) => item.version)).toEqual([1, 2, 3]);
    });

    it('lists forms by id with their latest version and title', async () => {
      const store = await create();
      await store.save(definition({ id: 'zeta', title: 'Zeta' }), { expectedVersion: null });
      await store.save(definition({ id: 'alpha', title: undefined }), { expectedVersion: null });
      await store.save(definition({ id: 'zeta', title: 'Zeta 2' }), { expectedVersion: 1 });
      const forms = await store.list();
      expect(forms.map(({ id, title, latestVersion }) => ({ id, title, latestVersion }))).toEqual([
        { id: 'alpha', title: undefined, latestVersion: 1 },
        { id: 'zeta', title: 'Zeta 2', latestVersion: 2 },
      ]);
      for (const form of forms) expect(Number.isNaN(Date.parse(form.updatedAt))).toBe(false);
      for (const version of await store.listVersions('zeta')) expect(Number.isNaN(Date.parse(version.savedAt))).toBe(false);
    });

    it('rejects a save based on an outdated version with a conflict, and writes nothing', async () => {
      const store = await create();
      await store.save(definition(), { expectedVersion: null });
      await store.save(definition({ title: 'Second' }), { expectedVersion: 1 });
      const error = await rejection(store.save(definition({ title: 'Stale' }), { expectedVersion: 1 }));
      expect(error).toMatchObject({ code: 'conflict', formId: 'event', actualVersion: 2 });
      expect((await store.load('event'))?.title).toBe('Second');
      expect((await store.listVersions('event')).length).toBe(2);
    });

    it('rejects a "new" save of an existing form, and an update of a missing one, as conflicts', async () => {
      const store = await create();
      await store.save(definition(), { expectedVersion: null });
      expect(await rejection(store.save(definition(), { expectedVersion: null }))).toMatchObject({
        code: 'conflict',
        actualVersion: 1,
      });
      expect(await rejection(store.save(definition({ id: 'other' }), { expectedVersion: 1 }))).toMatchObject({
        code: 'conflict',
        actualVersion: null,
      });
      expect(await store.load('other')).toBeUndefined();
    });

    it('rejects an invalid definition with its issues, and writes nothing', async () => {
      const store = await create();
      const invalid = { ...definition(), fields: [{ id: 'bad id', type: 'text' }] } as FormDef;
      const error = await rejection(store.save(invalid, { expectedVersion: null }));
      expect(error.code).toBe('invalid');
      expect(error.issues).toContainEqual(expect.objectContaining({ path: 'fields[0].id' }));
      expect(await store.list()).toEqual([]);
    });

    it('returns copies, so callers cannot change what is stored', async () => {
      const store = await create();
      const saved = await store.save(definition(), { expectedVersion: null });
      saved.title = 'Mutated';
      const loaded = await store.load('event');
      loaded!.fields.length = 0;
      expect(await store.load('event')).toMatchObject({ title: 'Event', fields: [{ id: 'name' }] });
    });

    it('keeps forms with unusual ids apart', async () => {
      const store = await create();
      await store.save(definition({ id: 'a:b/c d' }), { expectedVersion: null });
      await store.save(definition({ id: 'a' }), { expectedVersion: null });
      expect((await store.load('a:b/c d'))?.id).toBe('a:b/c d');
      expect((await store.list()).map((form) => form.id)).toEqual(['a', 'a:b/c d']);
    });

    it('stores migrations with the version they lead to', async () => {
      const store = await create();
      await store.save(definition(), { expectedVersion: null });
      await store.save(
        definition({
          fields: [{ id: 'fullName', type: 'text' }],
          migrations: [{ op: 'rename', from: 'name', to: 'fullName' }],
        }),
        { expectedVersion: 1 },
      );
      expect((await store.load('event', 2))?.migrations).toEqual([{ op: 'rename', from: 'name', to: 'fullName' }]);
    });
  });
}
