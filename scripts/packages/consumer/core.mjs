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

// A repeating group: errors at indexed paths, an item-scoped condition, and a heading per item.
const family = parseFormDefJson(
  JSON.stringify({
    id: 'family',
    version: 1,
    fields: [
      {
        kind: 'repeat',
        id: 'kids',
        title: 'Children',
        itemLabel: 'Child',
        minItems: 1,
        fields: [
          { id: 'kidName', type: 'text', label: 'Name', required: true },
          { id: 'kidNote', type: 'text', label: 'Note', showIf: { field: 'kidName', equals: 'Bo' } },
        ],
      },
    ],
  }),
);
assert.ok(family.success, 'the repeating group parses');
const kids = { kids: [{ kidName: 'Ada', kidNote: 'hidden' }, { kidName: '' }, { kidName: 'Bo', kidNote: 'shown' }] };
assert.deepEqual(Object.keys(validateForm(family.data, kids, coreRegistry)), ['kids[1].kidName']);
assert.deepEqual(Object.keys(validateForm(family.data, { kids: [] }, coreRegistry)), ['kids']);
assert.equal(renderText(family.data, kids), 'Children\nChild 1\nName: Ada\n\nChild 3\nName: Bo\nNote: shown');

console.log('core: parsed, validated and rendered text and Markdown in Node without React, with a repeating group');
