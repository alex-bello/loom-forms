# @loom-forms/react

Renders loom-forms definitions as React forms: an editable form, a read-only view of stored values, or both from the same JSON. The built-in fields are unstyled HTML controls that you can replace with your own design system, field by field or with custom field types.

It re-exports everything from [`@loom-forms/core`](https://github.com/alex-bello/loom-forms/blob/main/packages/core/README.md), so most apps need only this package.

## Install

```bash
pnpm add @loom-forms/react react react-dom
```

- **Peer dependency:** React 18 or 19. `react-dom` is not imported by this package; your app needs it to render in a browser.
- ES modules only, with TypeScript declarations.

## Example

```tsx
import { Form, parseFormDefJson } from '@loom-forms/react';
import '@loom-forms/react/styles.css'; // optional

const result = parseFormDefJson(jsonFromDatabase);
if (!result.success) throw new Error('Invalid form definition');

export function Signup() {
  return <Form definition={result.data} onSubmit={async (values) => save(values)} />;
}
```

Show stored values read-only with the same definition:

```tsx
<Form mode="display" definition={result.data} values={submission.values} emptyText="Not answered" />
```

## What is in it

- **`<Form>`:** edit mode (validation, conditional fields, sections and columns, repeating groups with keyboard add, remove and reorder; on a failed submit, focus moves to the first invalid field) and display mode.
- **`<LoomFormsProvider>`:** sets the field registry, layout components and message overrides for every form below it.
- **Field types:** `defineFieldType` and `createFieldRegistry` for your own, and the built-ins in `defaultRegistry`, including a `number` with `props.control: "slider"` (a native range that starts "Not set" and has a Clear button) and `file`, which calls the `upload(file, { signal, onProgress })` function you pass to `<Form upload>` or `<LoomFormsProvider upload>` and shows progress, Cancel, Retry and the result.
- **`useAsyncSearch(search, { delayMs })`:** the debounced (300 ms by default), abortable search hook for remote-backed controls; it returns `{ query, setQuery, results, status, error, retry }` and ignores out-of-order replies.
- **Cross-field rules:** `<Form>` evaluates a definition's `validation.rules` and select options' `enabledIf` (a disabled option shows its `disabledMessage`), and a custom `Edit` receives the form as `FieldEditProps.form` (`values`, `evaluate`, `read(id)`, `setting`). A custom `Display` gets the same context as `FieldDisplayProps.form`, set by `<Form mode="display">` and absent if you render it yourself. `toText` gets it as `context.form`. `form.read(id)` returns a visible field's value (scoped to the repeating-group item) or `undefined`, which is how a computed field such as the playground's `total` works (see [Custom field types](https://github.com/alex-bello/loom-forms/blob/main/docs/custom-field-types.md#a-field-computed-from-other-fields-the-total-recipe)).
- **Layout components:** `defaultComponents`, each replaceable through the `components` prop or the provider.
- **`styles.css`** (optional): light and dark themes, forced colours, reduced motion and right-to-left layouts, all through `--lf-*` custom properties.

## Documentation

The repository's [README](https://github.com/alex-bello/loom-forms#readme) is the guide. These pages cover the rest:

- [Custom field types](https://github.com/alex-bello/loom-forms/blob/main/docs/custom-field-types.md), with recipes for remote search (`useAsyncSearch`) and for the `file` uploader
- [Cross-field rules and form settings](https://github.com/alex-bello/loom-forms#cross-field-rules-and-form-settings)
- [Translations](https://github.com/alex-bello/loom-forms/blob/main/docs/i18n.md)
- [Theming](https://github.com/alex-bello/loom-forms/blob/main/docs/theming.md)
- [Accessibility](https://github.com/alex-bello/loom-forms/blob/main/docs/accessibility.md): what your own components must keep when they replace the defaults

## Licence

MIT. See [LICENSE](LICENSE).
