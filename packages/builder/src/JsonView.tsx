import { parseFormDefJson, type DefinitionIssue, type FormDef } from '@loom-forms/core';
import { useId, useState } from 'react';

/** Imported files larger than this are refused before they are read. */
export const MAX_IMPORT_BYTES = 1024 * 1024;

export interface JsonViewProps {
  definition: FormDef;
  /** Called with a parsed, schema-valid definition. */
  onImport(definition: FormDef): void;
}

type Status = { kind: 'ok' | 'error'; text: string; issues?: DefinitionIssue[] } | undefined;

/** The definition as JSON, with copy, download and import (pasted text or a file). */
export function JsonView({ definition, onImport }: JsonViewProps) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<Status>();
  const json = JSON.stringify(definition, null, 2);

  const importText = (text: string, source: string) => {
    const result = parseFormDefJson(text);
    if (!result.success) {
      setStatus({ kind: 'error', text: `Not imported: ${source} is not a valid form definition.`, issues: result.issues });
      return;
    }
    onImport(result.data);
    setStatus({ kind: 'ok', text: `Imported "${result.data.title ?? result.data.id}" from ${source}.` });
  };

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error('the clipboard is not available here');
      await navigator.clipboard.writeText(json);
      setStatus({ kind: 'ok', text: 'Copied the JSON to the clipboard.' });
    } catch (error) {
      setStatus({ kind: 'error', text: `Could not copy: ${error instanceof Error ? error.message : String(error)}` });
    }
  };

  const download = () => {
    if (typeof URL.createObjectURL !== 'function') {
      setStatus({ kind: 'error', text: 'Downloads are not available here; copy the JSON instead.' });
      return;
    }
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${definition.id.replace(/[^A-Za-z0-9._-]/g, '_') || 'form'}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setStatus({ kind: 'error', text: `Not imported: ${file.name} is larger than ${MAX_IMPORT_BYTES / 1024} KB.` });
      return;
    }
    importText(await file.text(), file.name);
  };

  return (
    <div className="lf-builder-json">
      <div className="lf-builder-json-actions">
        <button type="button" onClick={() => void copy()}>
          Copy JSON
        </button>
        <button type="button" onClick={download}>
          Download {definition.id}.json
        </button>
      </div>
      <pre className="lf-builder-json-output" aria-label="Definition JSON" tabIndex={0}>
        {json}
      </pre>
      <h4>Import</h4>
      <label htmlFor={`${id}-paste`}>Paste a definition</label>
      <textarea id={`${id}-paste`} rows={6} spellCheck={false} value={draft} onChange={(event) => setDraft(event.target.value)} />
      <div className="lf-builder-json-actions">
        <button type="button" disabled={draft.trim() === ''} onClick={() => importText(draft, 'the pasted text')}>
          Import pasted JSON
        </button>
        <label className="lf-builder-file">
          Import a file
          <input type="file" accept=".json,application/json" onChange={(event) => void importFile(event.target.files?.[0])} />
        </label>
      </div>
      {status && (
        <div className={`lf-builder-status lf-builder-status-${status.kind}`} role={status.kind === 'error' ? 'alert' : 'status'}>
          <p>{status.text}</p>
          {status.issues && (
            <ul>
              {status.issues.map((issue, index) => (
                <li key={index}>
                  <code>{issue.path || '(root)'}</code> {issue.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
