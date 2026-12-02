/**
 * Run in a consumer project that installed only the core tarball: checks that
 * React is not installed, and that core parses, validates and renders text and
 * Markdown in plain Node.
 */
import assert from 'node:assert/strict';

await assert.rejects(import('react'), { code: 'ERR_MODULE_NOT_FOUND' }, 'react must not be installed here');

const { coreRegistry, parseFormDefJson, renderMarkdown, renderText, validateForm } = await import('@loom-forms/core');

const parsed = parseFormDefJson(
  JSON.stringify({
    id: 'signup',
    version: 1,
    title: 'Sign up',
    fields: [
      { id: 'name', type: 'text', label: 'Name', required: true },
      { id: 'contact.email', type: 'text', label: 'Email' },
      { id: 'newsletter', type: 'checkbox', label: 'Newsletter' },
    ],
  }),
);
assert.ok(parsed.success, 'the definition parses');
const definition = parsed.data;
const values = { name: 'Ada', contact: { email: 'ada@example.com' }, newsletter: false };

assert.deepEqual(validateForm(definition, values, coreRegistry), {});
assert.deepEqual(Object.keys(validateForm(definition, {}, coreRegistry)), ['name']);
assert.equal(renderText(definition, values), 'Name: Ada\nEmail: ada@example.com\nNewsletter: No');
assert.match(renderMarkdown(definition, values, coreRegistry, { title: true }), /^## Sign up/);
assert.equal(parseFormDefJson('{"id":1}').success, false);

console.log('core: parsed, validated and rendered text and Markdown in Node without React');
