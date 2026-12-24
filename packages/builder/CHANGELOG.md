# Changelog

All notable changes to `@loom-forms/builder`. The three loom-forms packages share one version number. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 0.1.0 (unreleased)

The first release.

### Added

- Package metadata: `homepage`, `bugs` and `repository` point at the public repository, https://github.com/alex-bello/loom-forms, and the links in this README and changelog are absolute URLs to it, so they open from the registry's page.
- A **Columns** number field (1–4) on the form row for the standard layout, hidden for a wizard; `FormPatch` accepts `columns`. Switching to a wizard (and `setLayout(def, 'wizard')`) removes `columns`, as one undo step; switching back to standard does not restore it. It round-trips through the JSON view and undo and redo. An older reader rejects a definition that sets `columns`.
- `<FormBuilder>`: a palette of field types, an outline of fields, sections and repeating groups, a property panel generated from each type's `propsSchema`, a live preview, and JSON copy, download and import.
- Repeating groups: a palette entry, a container in the outline, a property panel (item label, minimum and maximum items, columns, starting items as JSON), drops and moves into and out of groups, and a `repeat-in-repeat` refusal for a group inside another. Moving a field into or out of a group, or renaming one inside it, notes the migration step stored submissions need.
- Drag-and-drop with a pointer or the keyboard, with every move announced, and undo and redo.
- `extensions` to replace a type's generated settings or give new fields starting props.
- Editing functions with no React dependency (`insertItem`, `moveItem`, `removeItem`, `duplicateItem`, `updateItem`, `renameItem`, `createField`, `createSection`, `createRepeat`, `resolveDrop`), and `valuePath` and `valuePathChanges` for migration paths.
- Message catalog (`defaultBuilderMessages`), with overrides for translations.
- Optional `styles.css` for the builder's layout.
- A `date`, `datetime` or `date-range` field has no "Validation" section in its property panel: none of its rules (minimum and maximum value, length, pattern) apply to a date, whose bounds are the "Min" and "Max" under the type's own settings. A `validation` already in the definition is left as it is, and `checkDefinition` still warns about it.
- Accessibility reviewed against WCAG 2.2 AA, including with VoiceOver.
