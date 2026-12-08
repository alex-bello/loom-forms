/**
 * Type-checked, not run: the main API of each package as an app would use it,
 * compiled with `module: nodenext` against the installed tarballs' declarations.
 */
import { useState } from 'react';
import {
  checkDefinition,
  coreRegistry,
  parseFormDefJson,
  renderMarkdown,
  renderText,
  validateForm,
  type FieldErrors,
  type FormDef,
  type FormValues,
} from '@loom-forms/core';
import {
  Form,
  LoomFormsProvider,
  createFieldRegistry,
  defaultFieldTypes,
  defineFieldType,
  useAsyncSearch,
  type FormMessages,
} from '@loom-forms/react';
import { FormBuilder, createField, insertItem, type BuilderMessages } from '@loom-forms/builder';

const parsed = parseFormDefJson('{"id":"signup","version":1,"fields":[]}');
const definition: FormDef = parsed.success ? parsed.data : { id: 'empty', version: 1, fields: [] };
const values: FormValues = { name: 'Ada' };
const errors: FieldErrors = validateForm(definition, values, coreRegistry);
const text: string = renderText(definition, values) + renderMarkdown(definition, values, coreRegistry, { title: true });
const issueCount: number = checkDefinition(definition, coreRegistry).length + Object.keys(errors).length + text.length;

const counterField = defineFieldType<number | null>({
  type: 'acme:counter',
  label: 'Counter',
  emptyValue: null,
  toText: (value) => (typeof value === 'number' ? String(value) : ''),
  Edit: ({ id, value, onChange, onBlur, disabled, describedBy }) => (
    <button id={id} type="button" aria-describedby={describedBy} disabled={disabled} onBlur={onBlur} onClick={() => onChange((value ?? 0) + 1)}>
      {value ?? 0}
    </button>
  ),
});
const registry = createFieldRegistry([...defaultFieldTypes, counterField]);

/** The hook's public types, as an app's remote-backed control would use them. */
export function Picker() {
  const { query, setQuery, results, status, error, retry } = useAsyncSearch<string>(async (text, { signal }) => (signal.aborted ? [] : [text]), { delayMs: 200 });
  const failed: boolean = status === 'error' && error !== undefined;
  return <input value={query} onChange={(event) => setQuery(event.target.value)} onBlur={failed ? retry : undefined} aria-busy={status === 'loading'} data-count={results.length} />;
}
const formMessages: Partial<FormMessages> = { submit: 'Send' };
const builderMessages: Partial<BuilderMessages> = { paletteHeading: 'Add a field' };

export function App() {
  const [current, setCurrent] = useState<FormDef>(() => insertItem(definition, createField(definition, 'text', registry), null, 0));
  return (
    <LoomFormsProvider registry={registry} messages={formMessages}>
      <Form definition={current} onSubmit={async (submitted: FormValues) => void submitted} submitLabel={`Send (${issueCount})`} />
      <Form mode="display" definition={current} values={values} emptyText="Not answered" />
      <FormBuilder definition={current} onChange={setCurrent} messages={builderMessages} />
    </LoomFormsProvider>
  );
}
