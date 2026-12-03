# Changelog

All notable changes to `@loom-forms/core`. The three loom-forms packages share one version number. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 0.1.0 (unreleased)

The first release.

### Added

- Form definition schema (`formDefSchema`, `parseFormDef`, `parseFormDefJson`), with problems reported by path, and a JSON Schema export (`formDefJsonSchema`).
- Field type registry (`createRegistry`) with registration checks (`checkFieldType`, `FieldTypeError`), and the built-in `text`, `textarea`, `number`, `checkbox` and `select` types.
- `checkDefinition`: unknown field types, invalid `props`, and `showIf` references to unknown fields or cycles.
- Dot-path values, validation rules (`required`, `min`, `max`, `minLength`, `maxLength`, `pattern`), and `showIf` conditions with `getVisibleFieldIds` and `getSubmittedValues`.
- Sections (nested up to 4 levels) and columns.
- Repeating groups (`"kind": "repeat"`): an array of items with the same fields, one level deep, with `minItems`, `maxItems` (capped at `MAX_REPEAT_ITEMS`, 100), `itemLabel`, `columns` and `defaultValue`. Conditions inside a group are scoped to the item; `validateForm` reports item errors at indexed paths (`children[1].name`) and the group's own count errors at its ID; text and markdown output give each item a heading (`itemHeading`) and say how many items past the cap are not shown (`moreItems`). Indexed paths in `getPath`, `setPath` and `deletePath`, `locateValues`, `createRepeatItem`, and `group[].field` paths in migration steps.
- Plain-text (`renderText`) and Markdown (`renderMarkdown`) output through a `Formatter` interface.
- Versioned storage: the `StorageAdapter` interface, in-memory, `localStorage` and HTTP stores (with a documented REST contract), submission records, and value migrations between definition versions.
- Message catalog for validation errors (`defaultCoreMessages`), with overrides for translations.
