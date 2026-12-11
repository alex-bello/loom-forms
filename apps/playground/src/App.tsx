import {
  checkDefinition,
  createHttpStore,
  createLocalStorageStore,
  createSubmission,
  defaultFormMessages,
  Form,
  LoomFormsProvider,
  parseFormDefJson,
  renderMarkdown,
  renderText,
  resolveInitialValues,
  type DefinitionIssue,
  type FormDef,
  type FormValues,
  type StorageAdapter,
  type Submission,
} from '@loom-forms/react';
import { defaultBuilderMessages, FormBuilder } from '@loom-forms/builder';
import { useEffect, useMemo, useState } from 'react';
import { baseUiComponents } from './adapters/baseui';
import { createFakeUpload } from './fakeUpload';
import { defaultAddressMessages } from './fields/address';
import { pseudo } from './pseudoLocale';
import { registries } from './registries';
import sampleForm from './sample-form.json';
import { StoragePanel } from './StoragePanel';
import { SubmissionView } from './SubmissionView';
import wizardForm from './wizard-form.json';
import spanForm from './span-form.json';
import spanWizardForm from './span-wizard-form.json';

type Backend = 'local' | 'http';

const stores: Record<Backend, StorageAdapter | undefined> = {
  /** Saved definitions survive reloads; the prefix keeps them apart from other apps on localhost. */
  local: createLocalStorageStore({ prefix: 'loom-forms-playground' }),
  /** The dev server's in-memory reference backend (devStorageApi.ts); production builds have no backend. */
  http: import.meta.env.DEV ? createHttpStore({ baseUrl: '/api' }) : undefined,
};

const backends: ReadonlyArray<readonly [Backend, string]> = import.meta.env.DEV
  ? [
      ['local', 'localStorage'],
      ['http', 'HTTP (dev server)'],
    ]
  : [['local', 'localStorage']];

type Renderer = 'default' | 'baseui';
type Theme = 'system' | 'light' | 'dark';
type Direction = 'ltr' | 'rtl';
type Locale = 'en' | 'pseudo';
type Uploads = 'ok' | 'fail';

/** Every catalog in the pseudo-locale, including the address field's own keys. */
const pseudoFormMessages = pseudo({ ...defaultFormMessages, ...defaultAddressMessages });
const pseudoBuilderMessages = pseudo(defaultBuilderMessages);
type View = 'edit' | 'display' | 'text' | 'markdown';
type Editor = 'json' | 'builder';
type Sample = 'event' | 'wizard' | 'span' | 'spanWizard';

/** The bundled definitions the playground can start from. */
const samples: Record<Sample, unknown> = { event: sampleForm, wizard: wizardForm, span: spanForm, spanWizard: spanWizardForm };

/** Demonstrates precedence: this beats any `defaultValue` in the definition. */
const initialValues: FormValues = { contact: { email: 'ada@example.com' } };

const sampleJson = (sample: Sample) => JSON.stringify(samples[sample], null, 2);
const initialJson = sampleJson('event');

function parseOrThrow(json: string): FormDef {
  const result = parseFormDefJson(json);
  if (!result.success) throw new Error('The bundled sample definition is invalid');
  return result.data;
}

interface SegmentedProps<T extends string> {
  label: string;
  options: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange(value: T): void;
  className?: string;
}

function Segmented<T extends string>({ label, options, value, onChange, className }: SegmentedProps<T>) {
  return (
    <div className={`segmented ${className ?? ''}`} role="radiogroup" aria-label={label}>
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          className="segmented-option"
          onClick={() => onChange(option)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function App() {
  const [renderer, setRenderer] = useState<Renderer>('default');
  const [view, setView] = useState<View>('edit');
  const [json, setJson] = useState(initialJson);
  const [parseIssues, setParseIssues] = useState<DefinitionIssue[]>([]);
  // The last valid definition keeps rendering while the JSON is mid-edit.
  const [preview, setPreview] = useState(() => ({ definition: parseOrThrow(initialJson), revision: 0 }));
  const [values, setValues] = useState<FormValues | null>(null);
  const [submitted, setSubmitted] = useState<Submission | null>(null);
  const [latestStored, setLatestStored] = useState<number | null>(null);
  const [backend, setBackend] = useState<Backend>('local');
  const [editor, setEditor] = useState<Editor>('json');
  const [sample, setSample] = useState<Sample>('event');
  /** The steps `onStepComplete` has reported, in order, for the wizard sample. */
  const [completedSteps, setCompletedSteps] = useState<Array<{ stepId: string; values: FormValues }>>([]);
  const [theme, setTheme] = useState<Theme>('system');
  const [direction, setDirection] = useState<Direction>('ltr');
  const [locale, setLocale] = useState<Locale>('en');
  const [uploads, setUploads] = useState<Uploads>('ok');
  const upload = useMemo(() => createFakeUpload({ mode: uploads }), [uploads]);
  const store = stores[backend] ?? stores.local!;
  const formMessages = locale === 'pseudo' ? pseudoFormMessages : undefined;

  // The library's stylesheets read `data-lf-theme` from any ancestor; on <html> it also themes the playground.
  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.lfTheme;
    else document.documentElement.dataset.lfTheme = theme;
  }, [theme]);

  const registry = registries[renderer];
  const registryIssues = useMemo(() => checkDefinition(preview.definition, registry), [preview.definition, registry]);
  const issues = parseIssues.length > 0 ? parseIssues : registryIssues;
  // Before the first edit, show what the edit form starts with.
  const startingValues = useMemo(
    () => resolveInitialValues(preview.definition, registry, initialValues),
    [preview.definition, registry],
  );
  const currentValues = values ?? startingValues;

  function handleJsonChange(next: string) {
    setJson(next);
    const result = parseFormDefJson(next);
    setParseIssues(result.issues);
    if (result.success) {
      setPreview((current) => ({ definition: result.data, revision: current.revision + 1 }));
      setValues(null);
      setCompletedSteps([]);
    }
  }

  function handleSampleChange(next: Sample) {
    setSample(next);
    handleJsonChange(sampleJson(next));
    setSubmitted(null);
  }

  /** The builder emits definitions directly; keeping its exact object avoids re-mounting its panels. */
  function handleBuilderChange(next: FormDef) {
    setJson(JSON.stringify(next, null, 2));
    setParseIssues([]);
    setPreview((current) => ({ definition: next, revision: current.revision + 1 }));
    setValues(null);
    setCompletedSteps([]);
  }

  async function handleSubmit(next: FormValues) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    // Recorded against the definition version it was collected with.
    setSubmitted(createSubmission(preview.definition, next));
  }

  // All three views render the same definition and values. Leaving edit view
  // unmounts the edit form, so it remounts from the live values to keep edits.
  const output =
    view === 'edit' ? (
      <Form
        // A new key remounts the form, resetting its state for the new definition.
        key={`${renderer}-${preview.revision}`}
        definition={preview.definition}
        initialValues={values ?? (sample === 'event' ? initialValues : undefined)}
        onChange={setValues}
        onSubmit={handleSubmit}
        onStepComplete={(stepId, stepValues) => setCompletedSteps((steps) => [...steps, { stepId, values: stepValues }])}
        submitLabel={sample === 'event' ? 'Register' : undefined}
      />
    ) : view === 'display' ? (
      <Form mode="display" definition={preview.definition} values={currentValues} />
    ) : view === 'text' ? (
      <pre className="text-output" aria-label="renderText output">
        {renderText(preview.definition, currentValues, registry, { messages: formMessages }) || '(No answers yet.)'}
      </pre>
    ) : (
      // The markdown source, not a rendered preview: the playground never injects HTML.
      <pre className="text-output" aria-label="renderMarkdown output">
        {renderMarkdown(preview.definition, currentValues, registry, { title: true, messages: formMessages })}
      </pre>
    );

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>loom-forms playground</h1>
          <p>Stages 1–9: one JSON definition, written by hand or in the builder, with sections, columns, conditional fields, a repeating group and custom field types (address, rating), rendered as a form, a read-only view, plain text and markdown, and saved as versions in localStorage or, in dev, through the HTTP storage contract. The switches above change the renderer, the colour scheme, the text direction and the built-in text.</p>
        </div>
        <div className="app-controls">
          <Segmented<Renderer>
            label="Renderer"
            options={[
              ['default', 'Unstyled defaults'],
              ['baseui', 'Base UI adapter'],
            ]}
            value={renderer}
            onChange={setRenderer}
          />
          <Segmented<Theme>
            label="Theme"
            options={[
              ['system', 'System'],
              ['light', 'Light'],
              ['dark', 'Dark'],
            ]}
            value={theme}
            onChange={setTheme}
          />
          <Segmented<Direction>
            label="Text direction"
            options={[
              ['ltr', 'LTR'],
              ['rtl', 'RTL'],
            ]}
            value={direction}
            onChange={setDirection}
          />
          <Segmented<Locale>
            label="Built-in text"
            options={[
              ['en', 'English'],
              ['pseudo', '⟦Pseudo⟧'],
            ]}
            value={locale}
            onChange={setLocale}
          />
          <Segmented<Uploads>
            label="Fake uploader"
            options={[
              ['ok', 'Succeeds'],
              ['fail', 'Fails'],
            ]}
            value={uploads}
            onChange={setUploads}
          />
        </div>
      </header>

      <LoomFormsProvider messages={formMessages}>
        <main className="app-grid" data-editor={editor} dir={direction}>
          <section className="panel">
            <div className="panel-header">
              <h2>Definition</h2>
              <Segmented<Sample>
                label="Sample"
                options={[
                  ['event', 'Event registration'],
                  ['wizard', 'Conditional wizard'],
                  ['span', 'Section span'],
                  ['spanWizard', 'Step with span'],
                ]}
                value={sample}
                onChange={handleSampleChange}
              />
              <Segmented<Editor>
                label="Editor"
                options={[
                  ['json', 'JSON'],
                  ['builder', 'Builder'],
                ]}
                value={editor}
                onChange={setEditor}
              />
              <span className={`status ${parseIssues.length > 0 ? 'status-error' : 'status-ok'}`}>
                {parseIssues.length > 0 ? 'Invalid — showing last valid version' : 'Valid'}
              </span>
            </div>
            {editor === 'builder' ? (
              <FormBuilder
                definition={preview.definition}
                onChange={handleBuilderChange}
                registry={registry}
                components={renderer === 'baseui' ? baseUiComponents : undefined}
                messages={locale === 'pseudo' ? pseudoBuilderMessages : undefined}
              />
            ) : (
              <>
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
              </>
            )}
            <StoragePanel<Backend>
              store={store}
              backends={backends}
              backend={backend}
              onBackendChange={setBackend}
              definition={preview.definition}
              onLoad={(definition) => handleJsonChange(JSON.stringify(definition, null, 2))}
              onVersionsChange={setLatestStored}
            />
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2>Output</h2>
              <span className="status">{renderer === 'baseui' ? 'via <LoomFormsProvider>' : 'built-in registry'}</span>
            </div>
            <Segmented<View>
              label="View"
              className="view-switch"
              options={[
                ['edit', 'Edit'],
                ['display', 'Display'],
                ['text', 'Text'],
                ['markdown', 'Markdown'],
              ]}
              value={view}
              onChange={setView}
            />
            <div className={`form-surface renderer-${renderer}`}>
              {renderer === 'baseui' ? (
                <LoomFormsProvider registry={registry} components={baseUiComponents} upload={upload}>
                  {output}
                </LoomFormsProvider>
              ) : (
                <LoomFormsProvider registry={registry} upload={upload}>
                  {output}
                </LoomFormsProvider>
              )}
            </div>
            <div className="output-grid">
              <div>
                <h3>Live values (onChange, includes hidden fields)</h3>
                <pre>{values ? JSON.stringify(values, null, 2) : 'Edit a field to see values.'}</pre>
              </div>
              <div>
                <h3>Last submission (onSubmit, visible fields only)</h3>
                <SubmissionView store={store} registry={registry} submission={submitted} latestVersion={latestStored} />
              </div>
            </div>
            {(sample === 'wizard' || sample === 'spanWizard') && (
              <div>
                <h3>Completed steps (onStepComplete)</h3>
                <pre className="step-log" aria-label="Completed steps">
                  {completedSteps.length > 0
                    ? completedSteps.map((step) => `${step.stepId}: ${JSON.stringify(step.values)}`).join('\n')
                    : 'Press Next to complete a step.'}
                </pre>
              </div>
            )}
          </section>
        </main>
      </LoomFormsProvider>
    </div>
  );
}
