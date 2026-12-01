import { z } from 'zod';
import { parseFormDef, type DefinitionIssue, type FormDef } from './schema';

/**
 * Why a storage operation failed. A missing form or version is not an error:
 * `load` resolves to `undefined` instead.
 *
 * - `conflict`: `save` was based on an outdated version (see `actualVersion`).
 * - `invalid`: the definition to save failed validation (see `issues`).
 * - `corrupt`: stored data could not be read back as a valid definition.
 * - `unavailable`: the backing store failed (quota, access denied, network).
 */
export type StorageErrorCode = 'conflict' | 'invalid' | 'corrupt' | 'unavailable';

export class StorageError extends Error {
  readonly code: StorageErrorCode;
  readonly formId: string | undefined;
  /** For `conflict`: the latest stored version, or `null` if the form does not exist. */
  readonly actualVersion: number | null | undefined;
  /** For `invalid` and `corrupt`: why the definition was rejected. */
  readonly issues: readonly DefinitionIssue[];
  /** For HTTP stores: the response status, if there was one. */
  readonly status: number | undefined;

  constructor(
    code: StorageErrorCode,
    message: string,
    details: {
      formId?: string;
      actualVersion?: number | null;
      issues?: readonly DefinitionIssue[];
      status?: number;
      cause?: unknown;
    } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.name = 'StorageError';
    this.code = code;
    this.formId = details.formId;
    this.actualVersion = details.actualVersion;
    this.issues = details.issues ?? [];
    this.status = details.status;
  }
}

/** One stored form, as `list` reports it. */
export interface FormSummary {
  id: string;
  title?: string;
  latestVersion: number;
  /** ISO 8601 time of the latest save. */
  updatedAt: string;
}

/** One stored version of a form. */
export interface VersionSummary {
  version: number;
  /** ISO 8601 time the version was saved. */
  savedAt: string;
}

/** Options every storage operation accepts. */
export interface CallOptions {
  /**
   * Cancels the operation: it rejects with the signal's reason (an
   * `AbortError` by default) instead of a `StorageError`. Stores that do no
   * I/O only check it before they start.
   */
  signal?: AbortSignal;
}

export interface SaveOptions extends CallOptions {
  /**
   * The version this definition was edited from: the latest version when it
   * was loaded, or `null` for a new form. The save fails with a `conflict` if
   * the latest stored version is different, so concurrent edits are never
   * silently overwritten.
   */
  expectedVersion: number | null;
}

/**
 * Stores form definitions with an immutable version history. Every save
 * appends a new version; earlier versions stay loadable, so a submission can
 * always be shown against the exact definition it was collected with.
 */
export interface StorageAdapter {
  /** The latest version, or the given one. Resolves to `undefined` if it does not exist. */
  load(formId: string, version?: number, options?: CallOptions): Promise<FormDef | undefined>;
  /**
   * Stores `definition` as version `expectedVersion + 1` (or 1 for a new form),
   * whatever its own `version` says, and resolves to the stored definition.
   */
  save(definition: FormDef, options: SaveOptions): Promise<FormDef>;
  /** Every stored form, by ID. */
  list(options?: CallOptions): Promise<FormSummary[]>;
  /** A form's versions, oldest first; empty if the form does not exist. */
  listVersions(formId: string, options?: CallOptions): Promise<VersionSummary[]>;
}

/** The part of the Web Storage API the key-value stores need. */
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

const indexSchema = z.strictObject({
  forms: z.record(
    z.string(),
    z.strictObject({
      title: z.string().optional(),
      versions: z.array(z.strictObject({ version: z.number().int().positive(), savedAt: z.string() })).min(1),
    }),
  ),
});
type StoreIndex = z.infer<typeof indexSchema>;

interface KeyValueStoreOptions {
  /** Prefix for every key, so several stores can share one `Storage`. */
  prefix?: string;
  /** Clock for `savedAt` / `updatedAt`; injectable for tests. */
  now?: () => Date;
}

/**
 * A `StorageAdapter` over any synchronous key-value storage. Each definition
 * version is one key (`<prefix>:form:<id>:v<n>`) and an index key lists forms
 * and versions. Every operation runs synchronously inside its promise, so the
 * version check and the write cannot interleave with another save in the same
 * JavaScript context.
 */
function createKeyValueStore(getStorage: () => KeyValueStorage, options: KeyValueStoreOptions = {}): StorageAdapter {
  const prefix = options.prefix ?? 'loom-forms';
  const now = options.now ?? (() => new Date());
  const indexKey = `${prefix}:index`;
  const versionKey = (formId: string, version: number) => `${prefix}:form:${encodeURIComponent(formId)}:v${version}`;

  const access = <T>(operation: string, signal: AbortSignal | undefined, run: (storage: KeyValueStorage) => T): T => {
    signal?.throwIfAborted();
    let storage: KeyValueStorage;
    try {
      storage = getStorage();
    } catch (cause) {
      throw new StorageError('unavailable', `Storage is not available (${operation})`, { cause });
    }
    return run(storage);
  };

  const read = (storage: KeyValueStorage, key: string): string | null => {
    try {
      return storage.getItem(key);
    } catch (cause) {
      throw new StorageError('unavailable', `Could not read "${key}"`, { cause });
    }
  };

  const write = (storage: KeyValueStorage, key: string, value: string) => {
    try {
      storage.setItem(key, value);
    } catch (cause) {
      throw new StorageError('unavailable', `Could not write "${key}" (storage full or not allowed?)`, { cause });
    }
  };

  const readIndex = (storage: KeyValueStorage): StoreIndex => {
    const raw = read(storage, indexKey);
    if (raw === null) return { forms: {} };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      throw new StorageError('corrupt', 'The storage index is not valid JSON', { cause });
    }
    const result = indexSchema.safeParse(parsed);
    if (!result.success) throw new StorageError('corrupt', 'The storage index has an unexpected shape', { cause: result.error });
    return result.data;
  };

  const readDefinition = (storage: KeyValueStorage, formId: string, version: number): FormDef => {
    const raw = read(storage, versionKey(formId, version));
    if (raw === null) {
      throw new StorageError('corrupt', `Version ${version} of "${formId}" is listed but missing`, { formId });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      throw new StorageError('corrupt', `Version ${version} of "${formId}" is not valid JSON`, { formId, cause });
    }
    const result = parseFormDef(parsed);
    if (!result.success) {
      throw new StorageError('corrupt', `Version ${version} of "${formId}" is not a valid definition`, {
        formId,
        issues: result.issues,
      });
    }
    if (result.data.id !== formId || result.data.version !== version) {
      throw new StorageError('corrupt', `Stored "${formId}" v${version} holds "${result.data.id}" v${result.data.version}`, { formId });
    }
    return result.data;
  };

  return {
    load: async (formId, version, options) =>
      access('load', options?.signal, (storage) => {
        const entry = readIndex(storage).forms[formId];
        if (!entry) return undefined;
        const target = version ?? entry.versions.at(-1)!.version;
        if (!entry.versions.some((item) => item.version === target)) return undefined;
        return readDefinition(storage, formId, target);
      }),

    save: async (definition, { expectedVersion, signal }) =>
      access('save', signal, (storage) => {
        const formId = definition.id;
        const index = readIndex(storage);
        const entry = index.forms[formId];
        const latest = entry ? entry.versions.at(-1)!.version : null;
        if (latest !== expectedVersion) {
          const message =
            latest === null
              ? `"${formId}" does not exist yet; save it with expectedVersion null`
              : `"${formId}" is at version ${latest}, not ${expectedVersion ?? 'new'}; reload before saving`;
          throw new StorageError('conflict', message, { formId, actualVersion: latest });
        }

        const version = (latest ?? 0) + 1;
        const result = parseFormDef({ ...definition, version });
        if (!result.success) {
          throw new StorageError('invalid', `"${formId}" is not a valid definition`, { formId, issues: result.issues });
        }
        const savedAt = now().toISOString();
        // The version is written before the index, so the index never lists a version that isn't stored.
        write(storage, versionKey(formId, version), JSON.stringify(result.data));
        const next: StoreIndex = {
          forms: {
            ...index.forms,
            [formId]: {
              ...(result.data.title === undefined ? {} : { title: result.data.title }),
              versions: [...(entry?.versions ?? []), { version, savedAt }],
            },
          },
        };
        write(storage, indexKey, JSON.stringify(next));
        return structuredClone(result.data);
      }),

    list: async (options) =>
      access('list', options?.signal, (storage) =>
        Object.entries(readIndex(storage).forms)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([id, entry]) => {
            const latest = entry.versions.at(-1)!;
            return {
              id,
              ...(entry.title === undefined ? {} : { title: entry.title }),
              latestVersion: latest.version,
              updatedAt: latest.savedAt,
            };
          }),
      ),

    listVersions: async (formId, options) =>
      access('listVersions', options?.signal, (storage) => (readIndex(storage).forms[formId]?.versions ?? []).map((item) => ({ ...item }))),
  };
}

/** A `StorageAdapter` kept in memory: for tests, servers and examples. Data is copied in and out as JSON. */
export function createMemoryStore(options: Omit<KeyValueStoreOptions, 'prefix'> = {}): StorageAdapter {
  const data = new Map<string, string>();
  const storage: KeyValueStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
  return createKeyValueStore(() => storage, options);
}

export interface LocalStorageStoreOptions extends KeyValueStoreOptions {
  /** Defaults to `globalThis.localStorage`, looked up when each operation runs. */
  storage?: KeyValueStorage;
}

/**
 * A `StorageAdapter` in the browser's localStorage (or any injected
 * `Storage`). Stored data is untrusted: every load is re-validated. Two tabs
 * saving at the same moment can both pass the version check; use a server
 * store when that matters.
 */
export function createLocalStorageStore(options: LocalStorageStoreOptions = {}): StorageAdapter {
  return createKeyValueStore(() => {
    const storage = options.storage ?? globalThis.localStorage;
    if (!storage) throw new Error('localStorage is not available in this environment');
    return storage;
  }, options);
}
