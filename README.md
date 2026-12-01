# loom-forms

Render React forms dynamically from a JSON definition, with field components you can swap for your own design system. See [docs/form-library-design.md](docs/form-library-design.md) for the full design and staged plan; this repo currently covers **Stages 1–2** (schema + registry, edit-mode renderer).

## Packages

| Path | Package | What it is |
| --- | --- | --- |
| `packages/core` | `@loom-forms/core` | Zod schema for definitions, field type registry, dot-path values, validation. No React. |
| `packages/react` | `@loom-forms/react` | `<Form>`, `<LoomFormsProvider>`, unstyled built-in fields, optional `styles.css`. Re-exports core. |
| `apps/playground` | — | Vite app: live JSON editor, plus an example Base UI adapter. |

## Getting started

```bash
pnpm install
pnpm dev         # playground at http://localhost:5173
pnpm test        # Vitest, all packages
pnpm typecheck
pnpm build       # Vite library builds + tsc declarations
```

During development, workspace packages resolve to each other's TypeScript source via the `source` export condition, so no build step is needed before running the playground or tests.

## Usage

```tsx
import { Form, parseFormDefJson } from '@loom-forms/react';
import '@loom-forms/react/styles.css'; // optional

const result = parseFormDefJson(jsonFromDatabase);
if (!result.success) console.error(result.issues); // [{ path: 'fields[2].id', message, severity }]

<Form
  definition={result.data}
  initialValues={{ contact: { email: 'ada@example.com' } }}
  onSubmit={async (values) => save(values)}
/>;
```

A definition:

```json
{
  "id": "signup",
  "version": 1,
  "fields": [
    { "id": "name", "type": "text", "label": "Name", "required": true },
    { "id": "contact.email", "type": "text", "label": "Email", "props": { "inputType": "email" } },
    { "id": "plan", "type": "select", "label": "Plan",
      "props": { "options": [{ "value": "free", "label": "Free" }, { "value": "pro", "label": "Pro" }] } }
  ]
}
```

- Field `id`s are the value keys; dots nest (`contact.email` → `values.contact.email`).
- Built-in types: `text`, `textarea`, `number`, `checkbox`, `select`.
- Rules: `required`, plus `validation: { min, max, minLength, maxLength, pattern, patternMessage }`.
- Value precedence: `initialValues` > field `defaultValue` > the type's empty value.
- Unknown types render a placeholder; `checkDefinition(def, registry)` reports them, and invalid `props`, ahead of time.

## Using your own design system

There are two override points, and both can be set once with `<LoomFormsProvider>`:

1. **Field types** (registry): replace `Edit` for built-ins or register new types. Core behavior (validation, `toText`) is kept by spreading the built-in:
   ```tsx
   const registry = defaultRegistry.with({ ...textField, Edit: MyTextInput }, ratingField);
   ```
2. **Layout components**: `Root`, `FieldWrapper` (label, description, error), `SubmitButton`, `UnknownField`.

```tsx
<LoomFormsProvider registry={registry} components={{ FieldWrapper: MyField, SubmitButton: MyButton }}>
  <Form definition={def} />
</LoomFormsProvider>
```

`Edit` components receive `id`, `name`, `invalid`, `required`, `disabled` and `describedBy`. Put `id` on the focusable element, because the form focuses it when submit fails. Libraries that link labels and errors themselves (like Base UI's `Field`) can ignore `describedBy`. See [apps/playground/src/adapters/baseui.tsx](apps/playground/src/adapters/baseui.tsx) for a complete Base UI adapter.
