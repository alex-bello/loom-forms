import { StorageError, type FormDef, type StorageAdapter, type VersionSummary } from '@loom-forms/react';
import { useCallback, useEffect, useState } from 'react';

interface StoragePanelProps<B extends string> {
  store: StorageAdapter;
  /** The backends to choose from, as `[value, label]`; the switch is hidden when there is only one. */
  backends: ReadonlyArray<readonly [B, string]>;
  backend: B;
  onBackendChange(backend: B): void;
  /** The definition currently in the editor (last valid version). */
  definition: FormDef;
  /** Puts a stored definition into the editor. */
  onLoad(definition: FormDef): void;
  /** Called after the version list changes, with the latest stored version. */
  onVersionsChange?(latest: number | null): void;
}

type Status = { kind: 'ok' | 'error'; text: string } | null;

/** Explains a storage failure in a sentence, using the typed error code. */
function describeError(error: unknown): string {
  if (!(error instanceof StorageError)) return error instanceof Error ? error.message : String(error);
  switch (error.code) {
    case 'conflict':
      return error.actualVersion === null
        ? `Conflict: "${error.formId}" is not stored yet.`
        : error.actualVersion === undefined
          ? `Conflict: "${error.formId}" changed elsewhere. Reload the list and save again.`
          : `Conflict: "${error.formId}" is now at version ${error.actualVersion}, so this save was based on an outdated version. Reload the list and save again.`;
    case 'invalid':
      return `Not saved, the definition is invalid: ${error.issues.map((issue) => `${issue.path || '(root)'} ${issue.message}`).join('; ')}`;
    case 'corrupt':
      return `Stored data is corrupt: ${error.message}`;
    case 'unavailable':
      return `Storage unavailable: ${error.message}`;
  }
}

/**
 * Saves the editor's definition as a new version in the chosen store and lists
 * the stored versions. Saves are based on the latest version this panel has
 * seen, so saving from a second tab that is behind produces a conflict.
 */
export function StoragePanel<B extends string>({
  store,
  backends,
  backend,
  onBackendChange,
  definition,
  onLoad,
  onVersionsChange,
}: StoragePanelProps<B>) {
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [status, setStatus] = useState<Status>(null);

  // A different store has a different history: forget what the previous one said.
  useEffect(() => {
    setVersions([]);
    setStatus(null);
  }, [store]);

  const refresh = useCallback(async () => {
    try {
      const next = await store.listVersions(definition.id);
      setVersions(next);
      onVersionsChange?.(next.at(-1)?.version ?? null);
    } catch (error) {
      setStatus({ kind: 'error', text: describeError(error) });
    }
  }, [store, definition.id, onVersionsChange]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const latest = versions.at(-1)?.version ?? null;

  async function save() {
    try {
      const saved = await store.save(definition, { expectedVersion: latest });
      setStatus({ kind: 'ok', text: `Saved "${saved.id}" as version ${saved.version}.` });
      onLoad(saved);
    } catch (error) {
      setStatus({ kind: 'error', text: describeError(error) });
    }
    await refresh();
  }

  async function load(version: number) {
    try {
      const stored = await store.load(definition.id, version);
      if (!stored) {
        setStatus({ kind: 'error', text: `Version ${version} is no longer stored.` });
        return;
      }
      onLoad(stored);
      setStatus({ kind: 'ok', text: `Loaded version ${version} into the editor. Saving it creates version ${(latest ?? 0) + 1}.` });
    } catch (error) {
      setStatus({ kind: 'error', text: describeError(error) });
    }
  }

  return (
    <div className="storage">
      <div className="storage-header">
        <h3>Storage</h3>
        {backends.length > 1 && (
          <label className="storage-backend">
            Backend
            <select value={backend} onChange={(event) => onBackendChange(event.target.value as B)}>
              {backends.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="storage-save" onClick={() => void save()}>
          {latest === null ? `Save "${definition.id}" as version 1` : `Save as version ${latest + 1}`}
        </button>
      </div>
      {status && (
        <p className={`storage-status storage-${status.kind}`} role="status">
          {status.text}
        </p>
      )}
      {versions.length === 0 ? (
        <p className="storage-empty">No stored versions of "{definition.id}" yet.</p>
      ) : (
        <ol className="storage-versions" aria-label="Stored versions">
          {versions.map(({ version, savedAt }) => (
            <li key={version} data-current={version === definition.version || undefined}>
              <span>
                v{version}
                {version === definition.version && ' (in editor)'}
              </span>
              <time dateTime={savedAt}>{new Date(savedAt).toLocaleString()}</time>
              <button type="button" onClick={() => void load(version)}>
                Load
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
