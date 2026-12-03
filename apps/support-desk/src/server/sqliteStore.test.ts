// @vitest-environment node
import { StorageError } from '@loom-forms/core';
import { describe, expect, it } from 'vitest';
// Test-only deep import: the library's own conformance suite for storage
// adapters, which is not part of its public API (design decision D18 on #36).
import { describeStorageAdapter } from '../../../../packages/core/src/test/storageConformance';
import { openDatabase } from './db';
import { createSqliteStore } from './sqliteStore';

describeStorageAdapter('SQLite', () => createSqliteStore(openDatabase(':memory:')));

describe('createSqliteStore', () => {
  const definition = { id: 'event', version: 1, title: 'Event', fields: [{ id: 'name', type: 'text', label: 'Name' }] };

  it('treats a stored definition that no longer parses as corrupt', async () => {
    const db = openDatabase(':memory:');
    const store = createSqliteStore(db);
    await store.save(definition, { expectedVersion: null });
    db.prepare("UPDATE form_versions SET definition = '{\"id\":\"event\"}'").run();
    await expect(store.load('event')).rejects.toMatchObject({ code: 'corrupt', formId: 'event' });
  });

  it('reports driver failures as unavailable', async () => {
    const db = openDatabase(':memory:');
    const store = createSqliteStore(db);
    db.close();
    const error = await store.list().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StorageError);
    expect(error).toMatchObject({ code: 'unavailable' });
  });

  it('keeps a database-level primary key as a backstop against duplicate versions', async () => {
    const db = openDatabase(':memory:');
    await createSqliteStore(db).save(definition, { expectedVersion: null });
    expect(() =>
      db.prepare("INSERT INTO form_versions (form_id, version, definition, saved_at) VALUES ('event', 1, '{}', '')").run(),
    ).toThrow(/UNIQUE|PRIMARY KEY/);
  });
});
