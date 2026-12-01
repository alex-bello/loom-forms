import { parseFormDefJson, type DefinitionIssue, type FormDef } from '@loom-forms/core';
import { useId, useState } from 'react';
import { useBuilderMessages } from './messages';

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
  const messages = useBuilderMessages();
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<Status>();
  const json = JSON.stringify(definition, null, 2);
  const fileName = `${definition.id.replace(/[^A-Za-z0-9._-]/g, '_') || 'form'}.json`;

  const importText = (text: string, source: string) => {
    const result = parseFormDefJson(text);
    if (!result.success) {
      setStatus({ kind: 'error', text: messages.importFailed(source), issues: result.issues });
      return;
    }
    onImport(result.data);
    setStatus({ kind: 'ok', text: messages.importedFrom(result.data.title ?? result.data.id, source) });
  };

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error(messages.clipboardUnavailable);
      await navigator.clipboard.writeText(json);
      setStatus({ kind: 'ok', text: messages.copied });
    } catch (error) {
      setStatus({ kind: 'error', text: messages.copyFailed(error instanceof Error ? error.message : String(error)) });
    }
  };

  const download = () => {
    if (typeof URL.createObjectURL !== 'function') {
      setStatus({ kind: 'error', text: messages.downloadUnavailable });
      return;
    }
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setStatus({ kind: 'error', text: messages.fileTooLarge(file.name, MAX_IMPORT_BYTES / 1024) });
      return;
    }
    importText(await file.text(), file.name);
  };

  return (
    <div className="lf-builder-json">
      <div className="lf-builder-json-actions">
        <button type="button" onClick={() => void copy()}>
          {messages.copyJson}
        </button>
        <button type="button" onClick={download}>
          {messages.download(`${definition.id}.json`)}
        </button>
      </div>
      <pre className="lf-builder-json-output" aria-label={messages.definitionJson} tabIndex={0}>
        {json}
      </pre>
      <h4>{messages.importHeading}</h4>
      <label htmlFor={`${id}-paste`}>{messages.pasteLabel}</label>
      <textarea id={`${id}-paste`} rows={6} spellCheck={false} value={draft} onChange={(event) => setDraft(event.target.value)} />
      <div className="lf-builder-json-actions">
        <button type="button" disabled={draft.trim() === ''} onClick={() => importText(draft, messages.pastedText)}>
          {messages.importPasted}
        </button>
        <label className="lf-builder-file">
          {messages.importFile}
          <input type="file" accept=".json,application/json" onChange={(event) => void importFile(event.target.files?.[0])} />
        </label>
      </div>
      {status && (
        <div className={`lf-builder-status lf-builder-status-${status.kind}`} role={status.kind === 'error' ? 'alert' : 'status'}>
          <p>{status.text}</p>
          {status.issues && (
            <ul data-diagnostics="">
              {status.issues.map((issue, index) => (
                <li key={index}>
                  <code>{issue.path || messages.rootPath}</code> {issue.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
