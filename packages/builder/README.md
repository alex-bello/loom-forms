# @loom-forms/builder

A visual editor for loom-forms definitions: a palette of field types, an outline of fields, sections, steps and repeating groups with drag-and-drop, a property panel generated from each type's settings, a live preview, and JSON import and export. It is keyboard-operable throughout, including drag-and-drop, and moves are announced to screen readers.

## Install

```bash
pnpm add @loom-forms/builder @loom-forms/react react react-dom
```

- **Peer dependencies:** React 18 or 19, and `react-dom`.
- **Dependencies:** `@loom-forms/core` and `@loom-forms/react` (the same version as this package), and [dnd-kit](https://dndkit.com).
- ES modules only, with TypeScript declarations.
- **TypeScript with React 19 types:** with `skipLibCheck: false`, `@dnd-kit/core` 6.3.1 reports `Cannot find namespace 'JSX'` in its own declarations, because `@types/react` 19 removed the global `JSX` namespace. `skipLibCheck: true`, the default in most project templates, avoids it. loom-forms' own declarations check cleanly either way.

## Example

```tsx
import { useState } from 'react';
import { FormBuilder } from '@loom-forms/builder';
import type { FormDef } from '@loom-forms/react';
import '@loom-forms/react/styles.css'; // optional: the preview's form styles
import '@loom-forms/builder/styles.css'; // optional: the builder's layout

const initial: FormDef = { id: 'signup', version: 1, fields: [] };

export function Editor() {
  const [definition, setDefinition] = useState<FormDef>(initial);
  return <FormBuilder definition={definition} onChange={setDefinition} />;
}
```

The builder is controlled: `onChange` receives a new definition after every edit, and you save it wherever you like. Your own field types appear in the palette when you pass their registry (`registry` prop or `<LoomFormsProvider>`), and `extensions` replaces the generated settings for a type.

## What is in it

- **`<FormBuilder>`** and its text catalog, `defaultBuilderMessages`. The palette lists every registered type (including `file`), and a `number`'s settings are generated with a "Control" dropdown (input or slider) and an "Integer only" checkbox. A field's **Cross-field rules** (`validation.rules`) and the form's **Settings (JSON)** are edited as JSON and checked against the schema; renaming a field's ID updates the rules and option `enabledIf` that read it.
- **Editing functions** with no React dependency: `insertItem`, `moveItem`, `removeItem`, `duplicateItem`, `updateItem`, `renameItem`, `createField`, `createSection`, `createRepeat` and `resolveDrop`. They refuse impossible edits with a `BuilderError`. `valuePath` and `valuePathChanges` give the value paths that migration steps use.
- **`styles.css`** (optional): the builder's layout, using the same `--lf-*` custom properties as `@loom-forms/react/styles.css`.

## Documentation

The repository's [README](https://github.com/alex-bello/loom-forms#readme) is the guide (see "Building forms visually"). These pages cover the rest:

- [Cross-field rules and form settings](https://github.com/alex-bello/loom-forms#cross-field-rules-and-form-settings)
- [Custom field types](https://github.com/alex-bello/loom-forms/blob/main/docs/custom-field-types.md), including how they appear in the builder
- [Translations](https://github.com/alex-bello/loom-forms/blob/main/docs/i18n.md)
- [Accessibility](https://github.com/alex-bello/loom-forms/blob/main/docs/accessibility.md), including the keyboard reference

## Licence

MIT. See [LICENSE](LICENSE).
