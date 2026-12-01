# loom-forms

Render React forms dynamically from a JSON definition, with field components you can swap for your own design system. See [docs/form-library-design.md](docs/form-library-design.md) for the full design and staged plan; this repo currently covers **Stages 1–4** (schema + registry, edit-mode renderer, read-only, text and markdown output).

## Packages

| Path | Package | What it is |
| --- | --- | --- |
| `packages/core` | `@loom-forms/core` | Zod schema for definitions, field type registry, dot-path values, validation, `renderText` / `renderMarkdown`. No React. |
| `packages/react` | `@loom-forms/react` | `<Form>` (edit and display modes), `<LoomFormsProvider>`, unstyled built-in fields, optional `styles.css`. Re-exports core. |
| `apps/playground` | — | Vite app: live JSON editor, Edit / Display / Text / Markdown views, plus an example Base UI adapter. |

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

## Read-only and text output

The same definition renders stored values as a read-only view, or as plain text with no React:

```tsx
<Form mode="display" definition={def} values={submission.values} emptyText="Not answered" />;
```

```ts
import { renderText } from '@loom-forms/core';

renderText(def, submission.values, registry); // "Name: Ada\nEmail: ada@example.com\nNewsletter: No"
```

- Values are shown **exactly as given**: `defaultValue` is never filled in, so a stored submission shows what was actually answered.
- Each field's text comes from its type's `toText`. A field is empty when that text is `''`: the view shows `emptyText` (default "—") and `renderText` leaves it out. An unchecked checkbox prints "No", so it still counts as an answer.
- In display mode, a type's `Display` component is used when it has one (see the playground's rating field).
- Values spanning several lines are indented under their label in text output. Fields without a label use their ID. Unregistered types fall back to generic text, so no stored answer is dropped.
- `getTextEntries(def, values, registry)` returns `{ field, label, text, empty }` for every field.
- `<Form>`'s props are typed per mode: `onSubmit`, `initialValues` and `onChange` are rejected with `mode="display"`, and `values` without it. Switching `mode` on one element resets edit state, so keep values in your own state.

## Markdown output

```ts
import { renderMarkdown } from '@loom-forms/core';

renderMarkdown(def, values, registry);                    // bulleted list
renderMarkdown(def, values, registry, { title: true });   // with "## Title" and description first
```

```md
- **Full name:** Ada Lovelace
- **Email:** ada\@example.com
- **Dietary requirements or notes:**\
  Vegetarian\
  No \*nuts\*, please
```

- One `- **Label:** value` item per answered field. Empty fields are left out by the same rule as `renderText`.
- A value spanning several lines goes under its label with hard breaks (`\`); blank lines become paragraphs within the item.
- **Every label, value, title and description is escaped** with `escapeMd`, so input like `*bold*`, `# heading`, `<script>`, `[link](javascript:…)` or `| a | b |` renders as literal text. Bare URLs and email addresses are escaped too, so they are not auto-linked. This is tested by rendering hostile input through a CommonMark + GFM parser; renderers outside those specs may differ.
- Each line's leading and trailing whitespace is trimmed in markdown (leading spaces would start a code block).
- `escapeMd(text)` is exported for your own markdown.

### Custom formats

`renderText` and `renderMarkdown` are both `renderWith(formatter, def, values, registry)`. A `Formatter` receives the answered entries (empty ones are already removed) and the definition:

```ts
import { renderWith, type Formatter } from '@loom-forms/core';

const csv: Formatter = {
  format: (entries) => entries.map(({ field, text }) => `${field.id},${JSON.stringify(text)}`).join('\n'),
};
renderWith(csv, def, values, registry);
```

## Using your own design system

There are two override points, and both can be set once with `<LoomFormsProvider>`:

1. **Field types** (registry): replace `Edit` for built-ins or register new types. Core behavior (validation, `toText`) is kept by spreading the built-in:
   ```tsx
   const registry = defaultRegistry.with({ ...textField, Edit: MyTextInput }, ratingField);
   ```
2. **Layout components**: `Root`, `FieldWrapper` (label, description, error), `SubmitButton`, `UnknownField`, and for display mode `DisplayRoot` and `DisplayField` (label and value).

```tsx
<LoomFormsProvider registry={registry} components={{ FieldWrapper: MyField, SubmitButton: MyButton }}>
  <Form definition={def} />
</LoomFormsProvider>
```

`Edit` components receive `id`, `name`, `invalid`, `required`, `disabled` and `describedBy`. Put `id` on the focusable element, because the form focuses it when submit fails. Libraries that link labels and errors themselves (like Base UI's `Field`) can ignore `describedBy`. See [apps/playground/src/adapters/baseui.tsx](apps/playground/src/adapters/baseui.tsx) for a complete Base UI adapter.
