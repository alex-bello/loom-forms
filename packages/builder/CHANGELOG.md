# Changelog

All notable changes to `@loom-forms/builder`. The three loom-forms packages share one version number. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 0.1.0 (unreleased)

The first release.

### Added

- `<FormBuilder>`: a palette of field types, an outline of fields and sections, a property panel generated from each type's `propsSchema`, a live preview, and JSON copy, download and import.
- Definitions with repeating groups import, preview and export unchanged. A group is shown as one item that can be moved, duplicated or deleted; its settings and fields are edited in the JSON view for now.
- Drag-and-drop with a pointer or the keyboard, with every move announced, and undo and redo.
- `extensions` to replace a type's generated settings or give new fields starting props.
- Editing functions with no React dependency (`insertItem`, `moveItem`, `removeItem`, `duplicateItem`, `updateItem`, `renameItem`, `createField`, `createSection`, `resolveDrop`).
- Message catalog (`defaultBuilderMessages`), with overrides for translations.
- Optional `styles.css` for the builder's layout.
- Accessibility reviewed against WCAG 2.2 AA, including with VoiceOver.
