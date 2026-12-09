# Changelog

All notable changes to `@loom-forms/react`. The three loom-forms packages share one version number. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## 0.1.0 (unreleased)

The first release.

### Added

- The file field says why a file name was refused: new optional `FormMessages` keys `fileNameOddSpace` (a space that is not allowed), `fileNameTooManySpaces` (more than four spaces in a row) and `fileNameJoiner` (a stray zero-width joiner or non-joiner). Each falls back to `fileNameNotAllowed`, which still covers every other refusal, so an app that builds a complete messages object still compiles. An app that replaces `fileNameNotAllowed` but not these keys shows its own message for all refusals rather than our English text.
- `<Form>` in edit mode (validation on blur and submit, with a blur caused by a pointer press holding its error until the press ends so the click on Submit is not lost, conditional fields, sections and columns) and display mode (stored values, read-only).
- `<LoomFormsProvider>` for the registry, layout components and messages of every form below it.
- Unstyled built-in fields, and `defineFieldType` and `createFieldRegistry` for custom field types.
- Built-in `date`, `datetime` and `date-range` fields (`dateField`, `datetimeField`, `dateRangeField`): native date and datetime-local controls, and a date range as a group of two date inputs whose end cannot be picked before the start. The range reports one error for the field from either control, and counts as left only when focus leaves the group. New messages `rangeStart` and `rangeEnd`, and `.lf-date-range` styles.
- `useAsyncSearch(search, { delayMs })` for remote-backed controls: one debounced request after typing stops, the previous request aborted through its `AbortSignal`, out-of-order replies ignored, and the previous results kept on error, with `retry`. Returns `{ query, setQuery, results, status, error, retry }`; types `AsyncSearch`, `AsyncSearchOptions`, `AsyncSearchState` and `AsyncSearchStatus`.
- A `file` field (`fileField`) with a pluggable uploader: `UploadFunction`, supplied by `<LoomFormsProvider upload>` or `<Form upload>`. Idle, uploading (a progress bar that follows `onProgress`, Cancel), failed (Retry, with a fixed message: the uploader's own error text is never shown) and done (Replace, Remove) states, size and type checked before uploading, a status region that announces progress and results, and a disabled control when there is no uploader. A submit during an upload is refused, with a message that stays (and is announced again on each refusal) and focus on Cancel. `onUploadError` on `<Form>` and `<LoomFormsProvider>` (type `UploadErrorHandler`) receives a failed upload's error for logging. Cancel stays enabled in a disabled form, and a refused submit focuses the topmost uploading field. A file whose own name a reference cannot hold (invisible or control characters) is refused before upload with the new `fileNameNotAllowed` (or, for a name over 255 characters, `fileNameTooLong`) message. `FormMessages` gains required `fileNameNotAllowed` and `fileNameTooLong` keys, so an app that builds a complete messages object must add them. New messages `chooseFile`, `replaceFile`, `removeFile`, `cancelUpload`, `retryUpload`, `uploadsUnavailable`, `uploading`, `uploaded`, `uploadFailed`, `uploadInProgress`, `uploadCancelled` and `fileRemoved`, and `.lf-file` styles.
- A slider for `number` fields with `props.control: "slider"`: a native range between `validation.min` and `max`, with a readout (and `props.unit`), "Not set" until moved, and a Clear button. New messages `notSet` and `clear`, and `.lf-slider` styles.
- Replaceable layout components (`defaultComponents`).
- Repeating groups in both modes: Add, Remove, Move up and Move down with the keyboard, focus moved after each action and announced in a status region, with errors, touched state and focus following their items. New replaceable components `Repeat`, `RepeatItem`, `DisplayRepeat` and `DisplayRepeatItem`, and `FieldWrapperProps.name`; `FieldEditProps.name` is now the value path (`children[0].name` inside a group).
- Message catalog (`defaultFormMessages`), with overrides for translations.
- Optional `styles.css`: light and dark themes, forced colours, reduced motion and right-to-left layouts.
- Accessibility reviewed against WCAG 2.2 AA, including with VoiceOver.
- Re-exports `@loom-forms/core`.
