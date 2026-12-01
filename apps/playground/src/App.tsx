import {
  checkDefinition,
  defaultRegistry,
  Form,
  LoomFormsProvider,
  parseFormDefJson,
  type DefinitionIssue,
  type FormDef,
  type FormValues,
} from '@loom-forms/react';
import { useMemo, useState } from 'react';
import { baseUiComponents, baseUiRegistry } from './adapters/baseui';
import { ratingField } from './ratingField';
import sampleForm from './sample-form.json';

type Renderer = 'default' | 'baseui';

const registries = {
  default: defaultRegistry.with(ratingField),
  baseui: baseUiRegistry.with(ratingField),
};

/** Demonstrates precedence: this beats any `defaultValue` in the definition. */
const initialValues: FormValues = { contact: { email: 'ada@example.com' } };

const initialJson = JSON.stringify(sampleForm, null, 2);

function parseOrThrow(json: string): FormDef {
  const result = parseFormDefJson(json);
  if (!result.success) throw new Error('The bundled sample definition is invalid');
  return result.data;
}

export function App() {
  const [renderer, setRenderer] = useState<Renderer>('default');
  const [json, setJson] = useState(initialJson);
  const [parseIssues, setParseIssues] = useState<DefinitionIssue[]>([]);
  // The last valid definition keeps rendering while the JSON is mid-edit.
  const [preview, setPreview] = useState(() => ({ definition: parseOrThrow(initialJson), revision: 0 }));
  const [values, setValues] = useState<FormValues | null>(null);
  const [submitted, setSubmitted] = useState<FormValues | null>(null);

  const registry = registries[renderer];
  const registryIssues = useMemo(() => checkDefinition(preview.definition, registry), [preview.definition, registry]);
  const issues = parseIssues.length > 0 ? parseIssues : registryIssues;

  function handleJsonChange(next: string) {
    setJson(next);
    const result = parseFormDefJson(next);
    setParseIssues(result.issues);
    if (result.success) {
      setPreview((current) => ({ definition: result.data, revision: current.revision + 1 }));
      setValues(null);
    }
  }

  async function handleSubmit(next: FormValues) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    setSubmitted(next);
  }

  const form = (
    <Form
      // A new key remounts the form, resetting its state for the new definition.
      key={`${renderer}-${preview.revision}`}
      definition={preview.definition}
      initialValues={initialValues}
      onChange={setValues}
      onSubmit={handleSubmit}
      submitLabel="Register"
    />
  );

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>loom-forms playground</h1>
          <p>Stages 1–2: JSON definition → validated schema → rendered form.</p>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Renderer">
          {(
            [
              ['default', 'Unstyled defaults'],
              ['baseui', 'Base UI adapter'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={renderer === value}
              className="segmented-option"
              onClick={() => setRenderer(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="app-grid">
        <section className="panel">
          <div className="panel-header">
            <h2>Definition</h2>
            <span className={`status ${parseIssues.length > 0 ? 'status-error' : 'status-ok'}`}>
              {parseIssues.length > 0 ? 'Invalid — showing last valid version' : 'Valid'}
            </span>
          </div>
          <textarea
            className="json-editor"
            aria-label="Form definition JSON"
            spellCheck={false}
            value={json}
            onChange={(event) => handleJsonChange(event.target.value)}
          />
          {issues.length > 0 && (
            <ul className="issues">
              {issues.map((issue, index) => (
                <li key={index} data-severity={issue.severity}>
                  <code>{issue.path || '(root)'}</code> {issue.message}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>Rendered form</h2>
            <span className="status">{renderer === 'baseui' ? 'via <LoomFormsProvider>' : 'built-in registry'}</span>
          </div>
          <div className={`form-surface renderer-${renderer}`}>
            {renderer === 'baseui' ? (
              <LoomFormsProvider registry={registry} components={baseUiComponents}>
                {form}
              </LoomFormsProvider>
            ) : (
              <LoomFormsProvider registry={registry}>{form}</LoomFormsProvider>
            )}
          </div>
          <div className="output-grid">
            <div>
              <h3>Live values</h3>
              <pre>{values ? JSON.stringify(values, null, 2) : 'Edit a field to see values.'}</pre>
            </div>
            <div>
              <h3>Last submission</h3>
              <pre>{submitted ? JSON.stringify(submitted, null, 2) : 'Nothing submitted yet.'}</pre>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
