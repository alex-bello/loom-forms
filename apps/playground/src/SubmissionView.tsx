import {
  Form,
  loadSubmissionDefinition,
  migrateSubmission,
  type FormDef,
  type FormValues,
  type ReactFieldRegistry,
  type StorageAdapter,
  type Submission,
} from '@loom-forms/react';
import { useEffect, useState } from 'react';

type Mode = 'json' | 'collected' | 'migrated';

type Loaded =
  | { kind: 'loading' }
  | { kind: 'missing'; text: string }
  | { kind: 'error'; text: string }
  | { kind: 'ready'; definition: FormDef; values: FormValues };

interface SubmissionViewProps {
  store: StorageAdapter;
  registry: ReactFieldRegistry;
  submission: Submission | null;
  /** Changes whenever new versions are saved, so the "migrated" view reloads. */
  latestVersion: number | null;
}

/**
 * The last submission, shown three ways: raw JSON, against the exact stored
 * version it was collected with, or migrated to the latest stored version.
 */
export function SubmissionView({ store, registry, submission, latestVersion }: SubmissionViewProps) {
  const [mode, setMode] = useState<Mode>('json');
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });

  useEffect(() => {
    if (!submission || mode === 'json') return;
    let cancelled = false;
    setLoaded({ kind: 'loading' });
    const run = async (): Promise<Loaded> => {
      if (mode === 'collected') {
        const definition = await loadSubmissionDefinition(store, submission);
        return definition
          ? { kind: 'ready', definition, values: submission.values }
          : { kind: 'missing', text: `Version ${submission.definitionVersion} of "${submission.formId}" is not stored. Save the definition first.` };
      }
      const migrated = await migrateSubmission(store, submission);
      return migrated
        ? { kind: 'ready', ...migrated }
        : { kind: 'missing', text: `"${submission.formId}" is not stored. Save the definition first.` };
    };
    run()
      .then((result) => !cancelled && setLoaded(result))
      .catch((error: unknown) => !cancelled && setLoaded({ kind: 'error', text: error instanceof Error ? error.message : String(error) }));
    return () => {
      cancelled = true;
    };
  }, [store, submission, mode, latestVersion]);

  if (!submission) return <pre>Nothing submitted yet.</pre>;

  return (
    <div className="submission-view">
      <label className="submission-mode">
        Show
        <select value={mode} onChange={(event) => setMode(event.target.value as Mode)}>
          <option value="json">JSON (collected with v{submission.definitionVersion})</option>
          <option value="collected">As collected (v{submission.definitionVersion})</option>
          <option value="migrated">Migrated to latest{latestVersion === null ? '' : ` (v${latestVersion})`}</option>
        </select>
      </label>
      {mode === 'json' ? (
        <pre>{JSON.stringify(submission, null, 2)}</pre>
      ) : loaded.kind === 'ready' ? (
        <div className="submission-display" data-version={loaded.definition.version}>
          <Form mode="display" definition={loaded.definition} values={loaded.values} registry={registry} />
        </div>
      ) : (
        <p className={loaded.kind === 'error' ? 'storage-status storage-error' : 'storage-empty'}>
          {loaded.kind === 'loading' ? 'Loading…' : loaded.text}
        </p>
      )}
    </div>
  );
}
