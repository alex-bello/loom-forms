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
- **Field types:** `createRegistry` and `checkFieldType`, and the built-in `text`, `textarea`, `number`, `checkbox`, `select`, `date`, `datetime` and `date-range` types in `coreRegistry`; `isDateFieldType` tells whether a type name is one of the three date types.
- **Values:** path helpers for dotted and indexed paths (`getPath`, `setPath`, `deletePath`), `locateValues`, `validateField`, `validateForm`, `evaluateCondition`, `getVisibleFieldIds` and `getSubmittedValues`.
- **Output:** `renderText` and `renderMarkdown`.
- **Storage:** the `StorageAdapter` interface, in-memory, `localStorage` and HTTP stores, submission records and `migrateValues`.
- **Messages:** `defaultCoreMessages`, the English text of validation errors, which can be overridden for translations.

## Documentation

The repository's [README](../../README.md) is the guide. These pages cover the rest:

- [Custom field types](../../docs/custom-field-types.md)
- [Storage HTTP contract](../../docs/storage-http-contract.md)
- [Translations](../../docs/i18n.md)
- [Design](../../docs/form-library-design.md)

## Licence

MIT. See [LICENSE](LICENSE).
