/**
 * Run in a consumer project that installed the three tarballs: renders an
 * editable <Form>, a read-only <Form> and a <FormBuilder> in jsdom with the
 * React version installed there, and checks what they put on the page.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html lang="en"><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
// The DOM globals React and the packages expect, set before React DOM loads.
for (const key of Object.getOwnPropertyNames(dom.window)) {
  if (!(key in globalThis)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] });
}
for (const key of ['window', 'document', 'navigator']) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === 'window' ? dom.window : dom.window[key] });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const act = React.act ?? (await import('react-dom/test-utils')).act;
const { Form, parseFormDefJson } = await import('@loom-forms/react');
const { FormBuilder } = await import('@loom-forms/builder');
const h = React.createElement;

for (const entry of ['@loom-forms/react/styles.css', '@loom-forms/builder/styles.css']) {
  assert.ok(existsSync(fileURLToPath(import.meta.resolve(entry))), `${entry} resolves to a file`);
}

const parsed = parseFormDefJson(
  JSON.stringify({
    id: 'signup',
    version: 1,
    title: 'Sign up',
    fields: [
      { id: 'name', type: 'text', label: 'Name', required: true },
      { id: 'plan', type: 'select', label: 'Plan', props: { options: [{ value: 'free', label: 'Free' }, { value: 'pro', label: 'Pro' }] } },
    ],
  }),
);
assert.ok(parsed.success, 'the definition parses');
const definition = parsed.data;

async function render(element) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  await act(async () => root.render(element));
  return { container, unmount: () => act(async () => root.unmount()) };
}

// Edit mode: a required field fails on submit, then submits once filled in.
let submitted;
const edit = await render(h(Form, { definition, onSubmit: (values) => { submitted = values; } }));
const name = edit.container.querySelector('input');
assert.equal(edit.container.querySelector(`label[for="${name.id}"]`)?.textContent?.includes('Name'), true, 'the input is labelled');
assert.equal(name.getAttribute('aria-required'), 'true');
const form = edit.container.querySelector('form');
await act(async () => form.requestSubmit());
assert.equal(name.getAttribute('aria-invalid'), 'true', 'an empty required field is invalid after submit');
assert.equal(submitted, undefined);
const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
await act(async () => {
  setValue.call(name, 'Ada');
  name.dispatchEvent(new window.Event('input', { bubbles: true }));
});
await act(async () => form.requestSubmit());
assert.deepEqual(submitted, { name: 'Ada', plan: null });
await edit.unmount();

// Display mode.
const display = await render(h(Form, { mode: 'display', definition, values: { name: 'Ada', plan: 'pro' } }));
assert.match(display.container.textContent, /Ada/);
assert.match(display.container.textContent, /Pro/);
await display.unmount();

// A repeating group: Add creates an item and moves focus to its first control.
const family = parseFormDefJson(
  JSON.stringify({
    id: 'family',
    version: 1,
    fields: [{ kind: 'repeat', id: 'kids', title: 'Children', itemLabel: 'Child', fields: [{ id: 'kidName', type: 'text', label: 'Name' }] }],
  }),
);
assert.ok(family.success, 'the repeating group parses');
const repeat = await render(h(Form, { definition: family.data }));
const add = [...repeat.container.querySelectorAll('button')].find((button) => button.textContent === 'Add Child');
assert.ok(add, 'the group has an Add button');
await act(async () => add.click());
await act(async () => {}); // let a deferred focus run
const added = repeat.container.querySelector('input[name="kids[0].kidName"]');
assert.ok(added, 'Add created the first item');
assert.equal(document.activeElement, added, 'focus moved to the new item');
assert.equal(repeat.container.querySelector('[role="status"]')?.textContent, 'Child 1 added');
await repeat.unmount();

// The builder: palette, outline and preview of the same definition.
const builder = await render(h(FormBuilder, { definition, onChange: () => {} }));
const buttons = [...builder.container.querySelectorAll('button')].map((button) => button.textContent);
assert.ok(buttons.some((text) => text?.includes('Text')), 'the palette lists the text field type');
assert.ok(builder.container.textContent.includes('Name'), 'the outline lists the Name field');
await builder.unmount();

console.log(`render: Form (edit, display, a repeating group) and FormBuilder rendered with React ${React.version}`);
