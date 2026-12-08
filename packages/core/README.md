# @loom-forms/core

The framework-agnostic part of loom-forms: the JSON schema for form definitions, the field type registry, validation, conditional fields, repeating groups, plain-text and Markdown output, versioned storage and migrations. It has no React dependency, so it also runs on a server or in a script.

Most React apps install [`@loom-forms/react`](../react/README.md) instead, which re-exports everything here.

## Install

```bash
pnpm add @loom-forms/core
```

ES modules only, with TypeScript declarations. Its one dependency is [Zod](https://zod.dev) 4.

## Example

```ts
import { coreRegistry, parseFormDefJson, renderText, validateForm } from '@loom-forms/core';

const result = parseFormDefJson(jsonFromDatabase);
if (!result.success) throw new Error(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join('\n'));

const definition = result.data;
const values = { name: 'Ada', contact: { email: 'ada@example.com' } };

validateForm(definition, values, coreRegistry); // {} when every visible field is valid
renderText(definition, values); // "Name: Ada\nEmail: ada@example.com"
```

A definition is JSON:

```json
{
  "id": "signup",
  "version": 1,
  "fields": [
    { "id": "name", "type": "text", "label": "Name", "required": true },
    { "id": "contact.email", "type": "text", "label": "Email" }
  ]
}
```

## What is in it

- **Definitions:** `formDefSchema`, `parseFormDef`, `parseFormDefJson` and `checkDefinition`, which report every problem with a path such as `fields[2].id`.
- **Field types:** `createRegistry` and `checkFieldType`, and the built-in `text`, `textarea`, `number`, `checkbox`, `select`, `date`, `datetime`, `date-range` and `file` types in `coreRegistry`; `isDateFieldType` tells whether a type name is one of the three date types.
  - **`number`** also takes `props.control` (`"input"` or `"slider"`), `props.step`, `props.integer` and `props.unit`. A slider needs `validation.min` and `validation.max`; `checkDefinition` reports it when they are missing.
  - **`file`** holds a reference `{ id, name, size, type }` (or `null`), never the bytes; `props.accept` and `props.maxSizeBytes` limit it, and `fileRefProblem`, `isFileRef` and `formatFileSize` are exported. The app's `upload` function lives in `@loom-forms/react`; a server checks the stored file, not the client's claim.
- **Cross-field rules:** a definition's `settings` (named values) and a field's `validation.rules` read other fields, through `{ "field": … }` and `{ "setting": … }` operands. A select option may carry `enabledIf` and `disabledMessage` (`isSelectOptionEnabled`). `validateForm` evaluates them, so a server gets the same result as the browser; a field type's `validate` receives the form as `context.form`.
- **Values:** path helpers for dotted and indexed paths (`getPath`, `setPath`, `deletePath`), `locateValues`, `validateField`, `validateForm`, `evaluateCondition`, `getVisibleFieldIds` and `getSubmittedValues`.
- **Output:** `renderText` and `renderMarkdown`.
- **Storage:** the `StorageAdapter` interface, in-memory, `localStorage` and HTTP stores, submission records and `migrateValues`.
- **Messages:** `defaultCoreMessages`, the English text of validation errors, which can be overridden for translations.

## Documentation

The repository's [README](../../README.md) is the guide. These pages cover the rest:

- [Cross-field rules and form settings](../../README.md#cross-field-rules-and-form-settings), and [the `file` field](../../README.md#usage) (see "File props")
- [Custom field types](../../docs/custom-field-types.md), including a values-aware `validate`
- [Storage HTTP contract](../../docs/storage-http-contract.md)
- [Translations](../../docs/i18n.md)
- [Design](../../docs/form-library-design.md)

## Licence

MIT. See [LICENSE](LICENSE).
