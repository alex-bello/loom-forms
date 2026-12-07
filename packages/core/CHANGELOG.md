# Changelog

All notable changes to `@loom-forms/core`. The three loom-forms packages share one version number. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 0.1.0 (unreleased)

The first release.

### Added

- Form definition schema (`formDefSchema`, `parseFormDef`, `parseFormDefJson`), with problems reported by path, and a JSON Schema export (`formDefJsonSchema`).
- Number fields take `props.control` (`"input"` or `"slider"`), `props.integer` (new message `notAnInteger`) and `props.unit`. A field type may define `checkField(field)`, which `checkDefinition` calls; `number` uses it to require a slider's bounds.
- Field type registry (`createRegistry`) with registration checks (`checkFieldType`, `FieldTypeError`), and the built-in `text`, `textarea`, `number`, `checkbox` and `select` types.
- Built-in `date` (`YYYY-MM-DD`), `datetime` (`YYYY-MM-DDTHH:mm`, local time with no timezone) and `date-range` (`{ start, end }`, both ends or neither, the end not before the start) types, with optional inclusive `props.min` and `props.max`. Values are checked with string logic only (never `Date`), so results do not depend on the timezone. Text output is the stored string, and a range prints as `start/end`. Seven new `CoreMessages` entries (`invalidDate`, `invalidDateTime`, `dateMin`, `dateMax`, `invalidRange`, `incompleteRange`, `endBeforeStart`); `checkDefinition` warns that `validation.min` and `max` do not apply to them. `resolveInitialValues` and `createRepeatItem` now copy a plain object or array `emptyValue` or `defaultValue`, so no two fields or repeating-group items share one.
- `isDateFieldType(type)`: whether a field type name is `date`, `datetime` or `date-range`. It goes by name, as `checkDefinition`'s date checks do, so a type that replaces one of them counts too. The list behind it stays internal.
- `checkDefinition`: unknown field types, invalid `props`, and `showIf` references to unknown fields or cycles. It warns about a `''` default that starts as the type's `emptyValue` instead (see Starting values below), in a field's `defaultValue` and in a repeating group's default items; the builder, the playground and the support-desk form editor list it with the other warnings.
- Dot-path values, validation rules (`required`, `min`, `max`, `minLength`, `maxLength`, `pattern`), and `showIf` conditions with `getVisibleFieldIds` and `getSubmittedValues`.
- `gt`, `gte`, `lt` and `lte` accept a string operand as well as a number: it compares with a value that is a string, in code-unit order, which is time order for `date` and `datetime` values. A number operand behaves as before. **A backend that mirrors the condition table must add this rule** (see the README), and a reader without it rejects a definition that uses a string operand, so remove those (and the date types) before downgrading. `checkDefinition` reports a string operand that is not a valid value of the `date` or `datetime` field it is compared with, and warns about comparisons with the wrong kind of field. The JSON Schema export allows `["number", "string"]` for these operators.
- Starting values: a `''` from `initialValues`, a field's `defaultValue` or a repeating group's items starts as the type's `emptyValue` when the type counts `''` as empty (its `isEmpty`) and its `emptyValue` is not `''`: `null` for `select`, `date`, `datetime` and `number`, `false` for `checkbox`. `text`, `textarea`, a bare `''` on `date-range` and types that keep `''` are unchanged. `showIf` conditions see the starting value, so `equals: ''` no longer holds for such a field.
- Sections (nested up to 4 levels) and columns.
- Repeating groups (`"kind": "repeat"`): an array of items with the same fields, one level deep, with `minItems`, `maxItems` (capped at `MAX_REPEAT_ITEMS`, 100), `itemLabel`, `columns` and `defaultValue`. Conditions inside a group are scoped to the item; `validateForm` reports item errors at indexed paths (`children[1].name`) and the group's own count errors at its ID; text and markdown output give each item a heading (`itemHeading`) and say how many items past the cap are not shown (`moreItems`). Indexed paths in `getPath`, `setPath` and `deletePath`, `locateValues`, `createRepeatItem`, and `group[].field` paths in migration steps.
- Plain-text (`renderText`) and Markdown (`renderMarkdown`) output through a `Formatter` interface.
- Versioned storage: the `StorageAdapter` interface, in-memory, `localStorage` and HTTP stores (with a documented REST contract), submission records, and value migrations between definition versions.
- Message catalog for validation errors (`defaultCoreMessages`), with overrides for translations.
