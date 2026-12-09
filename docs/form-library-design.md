# Dynamic Form Library: Design and Staged Plan

Status: draft, 2026-11-29. Library name undecided (candidate: `loom-forms`; `tessera` is taken on npm; availability of `loom-forms` not yet confirmed with `npm view`).

Decision: build our own rather than adopt SurveyJS / Form.io / FormEngine (see `form-library-research-2026-11.md`).

## Requirements
1. Render forms dynamically from a JSON definition.
2. Drag-and-drop builder that produces that JSON.
3. Definitions storable in a database or browser storage.
4. Custom input components that can be registered and then selected in the builder.
5. Render collected data: with default/initial values from an object, and as a text-only (display) version, including markdown output.

## Core model: three separate things
- **Definition**: JSON describing fields, layout, validation, conditions. Versioned.
- **Values**: plain object keyed by stable field IDs (never labels).
- **Mode**: `edit` or `display`.

Submissions are stored as `{ formId, definitionVersion, values }` so old data always renders against the definition it was collected with.

## Component contract
```ts
interface FieldType<V = unknown> {
  type: string;                       // e.g. "text", "select", "address"
  label: string;                      // shown in builder palette
  defaultProps?: Record<string, unknown>;
  propsSchema?: unknown;              // drives the builder's property editor
  Edit: React.FC<{ field: FieldDef; value: V; onChange(v: V): void; error?: string }>;
  Display?: React.FC<{ field: FieldDef; value: V }>; // optional rich read-only view
  toText(value: V, field: FieldDef): string;         // required: text-only output
  validate?(value: V, field: FieldDef): string | undefined;
}
```
Custom components implement this and register; builder palette and renderer both read from the same registry. `toText` being required means every component works in every output mode.

## Value precedence
`initialValues` prop > field `defaultValue` in definition > empty.

An empty string is not kept for a type that has another empty value: a `''` from `initialValues` or `defaultValue` starts as the type's `emptyValue` (`null` for `select` and the date types, `false` for `checkbox`) when the type counts `''` as empty. `text` and `textarea` keep `''`, and so do types that don't count `''` as empty and unknown types. An initial `''` does not fall through to `defaultValue`. A `showIf` condition sees the starting value, so `equals: ''` no longer holds for such a field. `checkDefinition` warns about such a `''` in a field's `defaultValue` or in a repeating group's default item, at its path (`fields[2].defaultValue`, `fields[4].defaultValue[1].age`).

## Output modes
- `<Form mode="edit" />`: interactive.
- `<Form mode="display" />`: read-only React; uses `Display`, falls back to `toText`.
- `renderText(def, values)` and `renderMarkdown(def, values)`: plain functions, no React, usable server-side, in emails, and as input to PDF generation. Pluggable `Formatter` interface (`text`, `markdown`, later `html`).
- Hidden-by-condition fields and empty values are omitted from text outputs.
- Markdown: writer only, no parser required. Needs an `escapeMd` helper for user-entered values. A sanitizing markdown renderer is only needed if authors may use markdown in help text.

## Stages
Each stage is independently useful and ends with something runnable.

### Stage 1: Definition schema + registry (no UI)
- Define TypeScript types and a JSON Schema / Zod schema for `FormDef`, `FieldDef`.
- Implement the `FieldType` registry (register, lookup, list).
- Built-in types: text, textarea, number, checkbox, select. (`date`, `datetime`, `date-range` and `file` were added afterwards; see the README.) A `file` value is a reference `{ id, name, size, type }`: the library never holds bytes, and the app supplies the uploader (see [File props](../README.md#usage)). `number` also has a `slider` control (`props.control`), with `props.step`, `props.integer` and `props.unit`.
- Unit tests: definition round-trips through JSON; unknown type handled gracefully.
- Done when: a hand-written JSON definition validates.

### Stage 2: Edit-mode renderer
- `<Form definition initialValues onChange onSubmit />`.
- Field IDs map to a values object; nested paths decided here (see open questions).
- Validation (required, min/max, pattern) via `validate`; pick form-state approach (own state, TanStack Form, or react-hook-form).
- Done when: the Stage 1 JSON renders, edits, validates and submits values.

### Stage 3: Defaults and display modes
- Value precedence rule.
- `mode="display"` rendering.
- `toText` on all built-ins; `renderText`.
- Done when: the same definition + values renders as editable form, read-only view, and plain text.

### Stage 4: Markdown formatter
- `Formatter` interface; `renderMarkdown` with escaping and multi-line handling.
- Snapshot tests including hostile values (`*`, `_`, `#`, backticks, pipes, leading `-`).
- Done when: markdown output is stable and safe for the test corpus.

### Stage 5: Conditional logic and layout
- Visibility conditions (`showIf` on field values), sections/groups, columns.
- Text outputs respect visibility.
- Decide on repeating groups here if needed.
- Added afterwards: conditions and validation rules that read other fields (`{ "field" }` and `{ "setting" }` operands, a form's `settings`, a select option's `enabledIf` and `disabledMessage`). See [Cross-field rules and form settings](../README.md#cross-field-rules-and-form-settings).
- Added afterwards: a **form wizard** (`layout: "wizard"` with top-level `step` items, conditional steps, `onStepComplete`, a step indicator, and builder support). See [Form wizard](../README.md#form-wizard), [Wizard accessibility](accessibility.md#wizard), [Wizard messages](i18n.md#wizard-messages) and [Wizard theming](theming.md#wizard).

### Stage 6: Builder v1
- Palette generated from registry; canvas with drag-and-drop (dnd-kit); reorder, delete, duplicate.
- Property panel driven by each type's `propsSchema`.
- Live preview using the Stage 2 renderer; JSON view; import/export.
- Done when: a form can be built visually and the JSON renders identically in the runtime.

### Stage 7: Persistence and versioning
- Storage adapter interface (`load`, `save`, `list`) with localStorage and HTTP/DB implementations.
- Definition versioning; submission records store `definitionVersion`.
- Migration helper for definition changes.

### Stage 8: Custom component authoring
- Documented recipe and a worked example (e.g. rating or address field).
- Validate registration (id uniqueness, required members).
- Done when: a custom component registered in app code appears in the builder palette and in all output modes.
- Added afterwards: a values-aware `validate` (`context.form`), `useAsyncSearch` for remote-backed controls, and an uploader recipe for the built-in `file` type; see [Custom field types](custom-field-types.md#validating-against-other-values), [Remote-backed controls](custom-field-types.md#remote-backed-controls-useasyncsearch) and [Uploads](custom-field-types.md#uploads-in-a-custom-type-and-the-file-recipe). The [support desk](../apps/support-desk/README.md) uses all of them in its application security scan request and review forms.

### Stage 9: Packaging and polish
- Package split (core / react renderer / builder), build, typings, docs site or README.
- Accessibility pass, theming hooks, i18n of built-in strings.
- Publish (scoped package is fine if the bare name is unavailable).

## Open questions
- Nested and repeating groups: value path syntax (`address.city`, `items[0].name`).
- Form state library: own vs TanStack Form vs react-hook-form.
- Plain text vs markdown as the default text format.
- Schema flavor: custom JSON vs JSON Schema + UI schema (interoperability with RJSF/JSON Forms vs expressiveness for builder metadata).
- Validation on the server: share the same definition-driven rules with the backend (.NET) or re-implement.
- Library name and npm scope.
- Sharing the slider's behaviour with design-system adapters (#68). The built-in slider and the playground's Base UI slider (`SliderEdit` in `apps/playground/src/adapters/baseui.tsx`) each implement "Not set" until the user acts, pointer-up and Home/End on an unset slider, and Clear with refocus. They are separate copies because Base UI's `Field.Label` only links Base UI controls, and the logic is small. Decided to keep the copy and not export anything yet. Revisit, and extract a hook from `@loom-forms/react` (value, readout text and event handlers, with each adapter rendering its own markup), when a second adapter needs the same behaviour or the two copies drift apart (a fix made in one and missed in the other).
- Browser-based checks (#68). Layout, touch-target size, forced-colors and right-to-left rendering cannot be checked in jsdom, so `apps/playground/src/sliderStyles.test.ts` matches rules in `packages/react/styles.css` as text, which works but breaks when a class is renamed or a rule reordered, and checks nothing about how the page is actually drawn. Future task: add a real-browser test setup (for example Vitest browser mode or Playwright) that renders the playground's sample form and checks the slider's 44px targets, a dark and a forced-colors pass, `dir="rtl"` and axe, and a phone-width viewport with no horizontal scroll. Then delete the CSS text test and the `css.include` setting in `apps/playground/vitest.config.ts`. Until then, the manual check on a 375px viewport and the VoiceOver pass in `docs/accessibility.md` cover it.
