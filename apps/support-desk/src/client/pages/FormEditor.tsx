import { FormBuilder } from '@loom-forms/builder';
import {
  checkDefinition,
  parseFormDef,
  StorageError,
  type DefinitionIssue,
  type FormDef,
  type VersionSummary,
} from '@loom-forms/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { isReviewFormId, reviewFormIssues } from '../../shared/triage';
import { useApi } from '../context';
import { DateTime } from '../format';
import { clientRegistry } from '../registry';
import { RequireRole } from '../role';
import { LoadStatus, NotFound } from '../Status';
import { useLoad } from '../useLoad';

/** What a new form starts as. Its ID comes from the builder, so the admin renames it there. */
const NEW_FORM: FormDef = { id: 'new-form', version: 1, title: 'New form', fields: [] };

/** `/admin/forms/new` and `/admin/forms/:id` (admin): author a form with `<FormBuilder>` and save each edit as a new version. */
export function FormEditor() {
  return (
    <RequireRole needed="admin" title="Form editor">
      <EditorPage />
    </RequireRole>
  );
}

function EditorPage() {
  const id = useParams().id;
  // Different keys, so moving from "new" to the saved form (or between forms) starts the editor afresh.
  return id === undefined ? <Editor key="new" /> : <StoredEditor key={id} id={id} />;
}

/** A save of a new form moves here with the version in the router state; take it once, then clear it so a reload doesn't repeat it. */
function useSavedNotice(): number | undefined {
  const location = useLocation();
  const navigate = useNavigate();
  const [notice] = useState(() => {
    const state: unknown = location.state;
    return typeof state === 'object' && state !== null && 'saved' in state && typeof state.saved === 'number' ? state.saved : undefined;
  });
  useEffect(() => {
    if (notice !== undefined) navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
    // Once, on arrival.
  }, []);
  return notice;
}

function StoredEditor({ id }: { id: string }) {
  const { store } = useApi();
  const notice = useSavedNotice();
  // The latest version is the base of this edit; its history sits beside it.
  const loaded = useLoad(id, async (signal) => {
    const [definition, versions] = await Promise.all([store.load(id, undefined, { signal }), store.listVersions(id, { signal })]);
    return definition && { definition, versions };
  });

  if (loaded.status !== 'done') {
    return (
      <>
        <h1>Edit form</h1>
        <LoadStatus state={loaded} what="the form" />
      </>
    );
  }
  if (!loaded.data) return <NotFound what="form" />;
  return <Editor stored={loaded.data} savedNotice={notice} />;
}

type Outcome =
  | { kind: 'saved'; version: number }
  | { kind: 'reloaded'; version: number }
  | { kind: 'conflict'; actualVersion: number | null | undefined }
  | { kind: 'invalid'; issues: readonly DefinitionIssue[] }
  | { kind: 'error'; message: string };

const asSentence = (message: string) => (/[.!?]$/.test(message.trim()) ? message.trim() : `${message.trim()}.`);

/** Sorts a failed `store.save` into what the page shows. */
function outcomeOf(error: unknown): Outcome {
  if (error instanceof StorageError) {
    if (error.code === 'conflict') return { kind: 'conflict', actualVersion: error.actualVersion };
    if (error.code === 'invalid') return { kind: 'invalid', issues: error.issues };
    if (error.status === 403) return { kind: 'error', message: 'Switch to Admin to save forms, using the Role menu at the top.' };
  }
  return { kind: 'error', message: asSentence(error instanceof Error ? error.message : String(error)) };
}

interface Stored {
  definition: FormDef;
  versions: VersionSummary[];
}

function Editor({ stored, savedNotice }: { stored?: Stored; savedNotice?: number }) {
  const { store } = useApi();
  const navigate = useNavigate();
  const storedId = stored?.definition.id ?? null;

  const [definition, setDefinition] = useState<FormDef>(stored?.definition ?? NEW_FORM);
  // The latest version when this edit began (or when it was last saved), or `null` for a form not stored yet.
  // `save` is refused if the store has moved on since: that is what keeps two editors from overwriting each other.
  const [baseVersion, setBaseVersion] = useState<number | null>(stored?.definition.version ?? null);
  const [snapshot, setSnapshot] = useState(() => JSON.stringify(stored?.definition ?? NEW_FORM));
  const [versions, setVersions] = useState<VersionSummary[]>(stored?.versions ?? []);
  const [versionsError, setVersionsError] = useState<string>();
  const [outcome, setOutcome] = useState<Outcome | undefined>(savedNotice === undefined ? undefined : { kind: 'saved', version: savedNotice });
  const [saving, setSaving] = useState(false);
  const [confirmingReload, setConfirmingReload] = useState(false);
  const [copy, setCopy] = useState<'copied' | 'failed'>();
  // Loading another definition into the builder starts it afresh, so its undo history doesn't mix versions.
  const [builderKey, setBuilderKey] = useState(0);
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (outcome && outcome.kind !== 'saved' && outcome.kind !== 'reloaded') alert.current?.focus();
  }, [outcome]);

  const json = useMemo(() => JSON.stringify(definition, null, 2), [definition]);
  const dirty = JSON.stringify(definition) !== snapshot;

  // What stops a save: schema and `checkDefinition` errors, plus two rules of this app. Warnings are shown and don't block.
  const issues = useMemo(() => {
    const parsed = parseFormDef(definition);
    const found = parsed.success ? checkDefinition(parsed.data, clientRegistry) : parsed.issues;
    const own: DefinitionIssue[] = [];
    if (storedId !== null && definition.id !== storedId) {
      own.push({
        path: 'id',
        severity: 'error',
        message: `A stored form's ID can't change. Set it back to "${storedId}", or create a new form instead.`,
      });
    }
    if (definition.id === 'new') {
      own.push({ path: 'id', severity: 'error', message: 'The ID "new" is reserved for this page. Choose another.' });
    }
    // A new form can't take a review form's ID; a stored review form must keep the Status select the ticket list filters on.
    if (storedId === null && isReviewFormId(definition.id)) {
      own.push({
        path: 'id',
        severity: 'error',
        message: 'IDs ending in "-review" are reserved for review forms, which are set up for a form that already exists. Choose another.',
      });
    }
    return [...own, ...found, ...(parsed.success ? reviewFormIssues(parsed.data) : [])];
  }, [definition, storedId]);
  const errorCount = issues.filter((issue) => issue.severity === 'error').length;

  async function refreshVersions(formId: string) {
    try {
      setVersions(await store.listVersions(formId));
      setVersionsError(undefined);
    } catch (error) {
      setVersionsError(error instanceof Error ? error.message : String(error));
    }
  }

  async function save() {
    setSaving(true);
    setOutcome(undefined);
    setConfirmingReload(false);
    setCopy(undefined);
    try {
      const saved = await store.save(definition, { expectedVersion: baseVersion });
      setSnapshot(JSON.stringify(definition));
      if (storedId === null) {
        // Now a stored form: continue on its own page, which loads it as the base of the next edit.
        navigate(`/admin/forms/${encodeURIComponent(saved.id)}`, { replace: true, state: { saved: saved.version } });
        return;
      }
      setBaseVersion(saved.version);
      setOutcome({ kind: 'saved', version: saved.version });
      await refreshVersions(saved.id);
    } catch (error) {
      setOutcome(outcomeOf(error));
    } finally {
      setSaving(false);
    }
  }

  /** After a conflict: replaces the local edits with the latest stored version. */
  async function reloadLatest() {
    if (storedId === null) return;
    setConfirmingReload(false);
    try {
      const latest = await store.load(storedId);
      if (!latest) throw new Error(`"${storedId}" is no longer stored`);
      setDefinition(latest);
      setSnapshot(JSON.stringify(latest));
      setBaseVersion(latest.version);
      setBuilderKey((key) => key + 1);
      setOutcome({ kind: 'reloaded', version: latest.version });
      setCopy(undefined);
      await refreshVersions(storedId);
    } catch (error) {
      setOutcome({ kind: 'error', message: `Couldn’t load the latest version. ${asSentence(error instanceof Error ? error.message : String(error))}` });
    }
  }

  async function copyJson() {
    try {
      await navigator.clipboard.writeText(json);
      setCopy('copied');
    } catch {
      // No clipboard outside a secure context, or permission refused: show the JSON to copy by hand.
      setCopy('failed');
    }
  }

  const conflict = outcome?.kind === 'conflict' ? outcome : undefined;

  return (
    <div className="editor-page">
      <h1>{stored ? 'Edit form' : 'New form'}</h1>
      <p className="muted">
        <span>{baseVersion === null ? 'Not saved yet. Its ID comes from the form settings below.' : `Editing from version ${baseVersion}.`}</span>
        {dirty && <span> Unsaved changes.</span>}
      </p>

      <div className="editor-bar">
        <button type="button" onClick={save} disabled={saving || errorCount > 0} aria-describedby={errorCount > 0 ? 'save-blocked' : undefined}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <Link to="/admin/forms">Back to forms</Link>
      </div>
      {errorCount > 0 && (
        <p id="save-blocked" className="muted">
          Save is off until {errorCount === 1 ? 'the error' : `all ${errorCount} errors`} below {errorCount === 1 ? 'is' : 'are'} fixed.
        </p>
      )}
      <p role="status" className="editor-status">
        {outcome?.kind === 'saved' && `Saved as version ${outcome.version}.`}
        {outcome?.kind === 'reloaded' && `Loaded version ${outcome.version}. Your earlier edits were discarded.`}
      </p>

      {conflict && (
        <div ref={alert} tabIndex={-1} role="alert" className="notice notice-error">
          <h2>Not saved</h2>
          {baseVersion === null ? (
            <p>
              A form with the ID “{definition.id}” already exists{conflict.actualVersion ? ` (version ${conflict.actualVersion})` : ''}. Nothing
              was overwritten. Choose a different ID in the form settings, then save again.
            </p>
          ) : (
            <p>
              Someone saved {conflict.actualVersion ? `version ${conflict.actualVersion}` : 'a newer version'} while you were editing. Nothing was
              overwritten. Reload the latest version to continue from it, and copy your JSON first if you want to keep your edits.
            </p>
          )}
          {confirmingReload ? (
            <p>
              This discards your edits. <button type="button" onClick={reloadLatest}>Discard my edits and reload</button>{' '}
              <button type="button" onClick={() => setConfirmingReload(false)} autoFocus>
                Keep editing
              </button>
            </p>
          ) : (
            <p>
              {baseVersion !== null && (
                <>
                  <button type="button" onClick={() => setConfirmingReload(true)}>
                    Reload latest
                  </button>{' '}
                </>
              )}
              <button type="button" onClick={copyJson}>
                Copy my JSON
              </button>
            </p>
          )}
        </div>
      )}
      {outcome?.kind === 'invalid' && (
        <div ref={alert} tabIndex={-1} role="alert" className="notice notice-error">
          <h2>The server refused this definition</h2>
          {outcome.issues.length > 0 ? <IssueList issues={outcome.issues} /> : <p>It did not say why.</p>}
        </div>
      )}
      {outcome?.kind === 'error' && (
        <div ref={alert} tabIndex={-1} role="alert" className="notice notice-error">
          <p>Not saved. {outcome.message} Your edits are still here.</p>
        </div>
      )}
      <p role="status">{copy === 'copied' ? 'Your JSON is on the clipboard.' : ''}</p>
      {copy === 'failed' && (
        <div className="notice">
          <p>
            <label htmlFor="my-json">Couldn’t use the clipboard. Select and copy your definition here:</label>
          </p>
          <textarea id="my-json" readOnly rows={8} value={json} className="json-copy" onFocus={(event) => event.target.select()} />
        </div>
      )}

      {issues.length > 0 && (
        <section className="panel" aria-labelledby="issues-heading">
          <h2 id="issues-heading">Definition problems</h2>
          <IssueList issues={issues} />
        </section>
      )}

      <section aria-labelledby="builder-heading" className="editor-builder">
        <h2 id="builder-heading">Form definition</h2>
        <FormBuilder key={builderKey} definition={definition} onChange={setDefinition} registry={clientRegistry} />
      </section>

      <section className="panel" aria-labelledby="history-heading">
        <h2 id="history-heading">Version history</h2>
        {versionsError && (
          <p role="alert" className="notice notice-error">
            Couldn’t refresh the history. {versionsError}
          </p>
        )}
        {versions.length === 0 ? (
          <p>No versions yet. Saving stores version 1.</p>
        ) : (
          <ul className="versions">
            {[...versions].reverse().map((version) => (
              <li key={version.version}>
                Version {version.version} · saved <DateTime iso={version.savedAt} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Each problem with its severity in words (colour only repeats it) and where in the definition it is. */
function IssueList({ issues }: { issues: readonly DefinitionIssue[] }) {
  return (
    <ul className="issues">
      {issues.map((issue, index) => (
        <li key={index}>
          <strong>{issue.severity === 'error' ? 'Error' : 'Warning'}</strong>
          {issue.path && (
            <>
              {' '}
              in <code>{issue.path}</code>
            </>
          )}
          : {issue.message}
        </li>
      ))}
    </ul>
  );
}
