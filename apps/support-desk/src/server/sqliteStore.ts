import { parseFormDef, StorageError, type DefinitionIssue, type FormDef, type StorageAdapter } from '@loom-forms/core';
import { inWriteTransaction, type Database } from './db';
import { reviewFormIssues } from '../shared/triage';

interface VersionRow {
  definition: string;
}

/**
 * A loom-forms `StorageAdapter` over SQLite: the piece you write to keep form
 * definitions in your own database. Wrap it with `createContractHandler` and
 * the browser can use `createHttpStore` against it.
 *
 * The rules every adapter must keep (checked by the library's conformance
 * suite in sqliteStore.test.ts):
 * - every save appends a version; old versions are never changed;
 * - `expectedVersion` must match the latest version, or the save is a `conflict`;
 * - stored data is untrusted: it is validated again on every load.
 */
export function createSqliteStore(db: Database, options: { now?: () => Date } = {}): StorageAdapter {
  const now = options.now ?? (() => new Date());

  /** Driver failures become `unavailable`; the store's own errors pass through. */
  const guard = <T>(formId: string | undefined, signal: AbortSignal | undefined, work: () => T): Promise<T> => {
    try {
      signal?.throwIfAborted();
      return Promise.resolve(work());
    } catch (error) {
      if (error instanceof StorageError || error === signal?.reason) return Promise.reject(error);
      return Promise.reject(
        new StorageError('unavailable', 'The forms database could not be read or written', {
          ...(formId === undefined ? {} : { formId }),
          cause: error,
        }),
      );
    }
  };

  const latestVersion = (formId: string): number | null => {
    const row = db.prepare('SELECT MAX(version) AS version FROM form_versions WHERE form_id = ?').get(formId) as
      | { version: number | null }
      | undefined;
    return row?.version ?? null;
  };

  const parseStored = (formId: string, json: string): FormDef => {
    let data: unknown;
    try {
      data = JSON.parse(json);
    } catch (cause) {
      throw new StorageError('corrupt', `Stored definition "${formId}" is not valid JSON`, { formId, cause });
    }
    const result = parseFormDef(data);
    if (!result.success) {
      throw new StorageError('corrupt', `Stored definition "${formId}" is no longer valid`, { formId, issues: result.issues });
    }
    return result.data;
  };

  return {
    load: (formId, version, options) =>
      guard(formId, options?.signal, () => {
        const row = (
          version === undefined
            ? db.prepare('SELECT definition FROM form_versions WHERE form_id = ? ORDER BY version DESC LIMIT 1').get(formId)
            : db.prepare('SELECT definition FROM form_versions WHERE form_id = ? AND version = ?').get(formId, version)
        ) as VersionRow | undefined;
        return row ? parseStored(formId, row.definition) : undefined;
      }),

    save: (definition, { expectedVersion, signal }) =>
      guard(definition?.id, signal, () => {
        const formId = definition?.id;
        const invalid = (issues: DefinitionIssue[]) =>
          new StorageError('invalid', 'The definition is not valid', { ...(typeof formId === 'string' ? { formId } : {}), issues });
        if (typeof formId !== 'string') {
          const parsed = parseFormDef(definition);
          throw invalid(parsed.success ? [] : parsed.issues);
        }
        return inWriteTransaction(db, () => {
          // The check and the insert run under one write lock, so two saves
          // from the same version cannot both succeed. As the storage contract
          // requires, the version check comes before validation.
          const actualVersion = latestVersion(formId);
          if (actualVersion !== expectedVersion) {
            throw new StorageError(
              'conflict',
              actualVersion === null
                ? `Form "${formId}" does not exist`
                : `Form "${formId}" is at version ${actualVersion}, not ${expectedVersion ?? 'new'}`,
              { formId, actualVersion },
            );
          }
          const parsed = parseFormDef({ ...definition, version: (actualVersion ?? 0) + 1 });
          if (!parsed.success) throw invalid(parsed.issues);
          const stored = parsed.data;
          // A review form must carry the Status select the ticket list filters on.
          const reviewIssues = reviewFormIssues(stored);
          if (reviewIssues.length > 0) throw invalid(reviewIssues);
          db.prepare('INSERT INTO form_versions (form_id, version, title, definition, saved_at) VALUES (?, ?, ?, ?, ?)').run(
            formId,
            stored.version,
            stored.title ?? null,
            JSON.stringify(stored),
            now().toISOString(),
          );
          return structuredClone(stored);
        });
      }),

    list: (options) =>
      guard(undefined, options?.signal, () => {
        const rows = db
          .prepare(
            `SELECT form_id, version, title, saved_at FROM form_versions AS v
             WHERE version = (SELECT MAX(version) FROM form_versions WHERE form_id = v.form_id)
             ORDER BY form_id`,
          )
          .all() as Array<{ form_id: string; version: number; title: string | null; saved_at: string }>;
        return rows.map((row) => ({
          id: row.form_id,
          title: row.title ?? undefined,
          latestVersion: row.version,
          updatedAt: row.saved_at,
        }));
      }),

    listVersions: (formId, options) =>
      guard(formId, options?.signal, () => {
        const rows = db
          .prepare('SELECT version, saved_at FROM form_versions WHERE form_id = ? ORDER BY version')
          .all(formId) as Array<{ version: number; saved_at: string }>;
        return rows.map((row) => ({ version: row.version, savedAt: row.saved_at }));
      }),
  };
}
