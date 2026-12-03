# Changelog

All notable changes to `@loom-forms/react`. The three loom-forms packages share one version number. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 0.1.0 (unreleased)

The first release.

### Added

- `<Form>` in edit mode (validation on blur and submit, conditional fields, sections and columns) and display mode (stored values, read-only).
- `<LoomFormsProvider>` for the registry, layout components and messages of every form below it.
- Unstyled built-in fields, and `defineFieldType` and `createFieldRegistry` for custom field types.
- Replaceable layout components (`defaultComponents`).
- Repeating groups in both modes: Add, Remove, Move up and Move down with the keyboard, focus moved after each action and announced in a status region, with errors, touched state and focus following their items. New replaceable components `Repeat`, `RepeatItem`, `DisplayRepeat` and `DisplayRepeatItem`, and `FieldWrapperProps.name`; `FieldEditProps.name` is now the value path (`children[0].name` inside a group).
- Message catalog (`defaultFormMessages`), with overrides for translations.
- Optional `styles.css`: light and dark themes, forced colours, reduced motion and right-to-left layouts.
- Accessibility reviewed against WCAG 2.2 AA, including with VoiceOver.
- Re-exports `@loom-forms/core`.
