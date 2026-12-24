# @loom-forms/core

The framework-agnostic part of loom-forms: the JSON schema for form definitions, the field type registry, validation, conditional fields, repeating groups, plain-text and Markdown output, versioned storage and migrations. It has no React dependency, so it also runs on a server or in a script.

Most React apps install [`@loom-forms/react`](https://github.com/alex-bello/loom-forms/blob/main/packages/react/README.md) instead, which re-exports everything here.

## Install

```bash
pnpm add @loom-forms/core
```

ES modules only, with TypeScript declarations. Its one dependency is [Zod](https://zod.dev) 4.

## Example

```ts
import { coreRegistry, parseFormDefJson, renderText, validateForm } from '@loom-forms/core';

const result = parseFormDefJson(jsonFromDatabase);
if (!result.success) throw new Error(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join('\n'));

const definition = result.data;
const values = { name: 'Ada', contact: { email: 'ada@example.com' } };

validateForm(definition, values, coreRegistry); // {} when every visible field is valid
renderText(definition, values); // "Name: Ada\nEmail: ada@example.com"
```

A definition is JSON:

```json
{
  "id": "signup",
  "version": 1,
  "fields": [
    { "id": "name", "type": "text", "label": "Name", "required": true },
    { "id": "contact.email", "type": "text", "label": "Email" }
  ]
}
```

## What is in it

- **Definitions:** `formDefSchema`, `parseFormDef`, `parseFormDefJson` and `checkDefinition`, which report every problem with a path such as `fields[2].id`.
- **Field types:** `createRegistry` and `checkFieldType`, and the built-in `text`, `textarea`, `number`, `checkbox`, `select`, `date`, `datetime`, `date-range` and `file` types in `coreRegistry`; `isDateFieldType` tells whether a type name is one of the three date types.
  - **`number`** also takes `props.control` (`"input"` or `"slider"`), `props.step`, `props.integer` and `props.unit`. A slider needs `validation.min` and `validation.max`; `checkDefinition` reports it when they are missing.
  - **`file`** holds a reference `{ id, name, size, type }` (or `null`), never the bytes; `props.accept` and `props.maxSizeBytes` limit it, and `fileRefProblem`, `isFileRef` and `formatFileSize` are exported. The app's `upload` function lives in `@loom-forms/react`; a server checks the stored file, not the client's claim.
- **Cross-field rules:** a definition's `settings` (named values) and a field's `validation.rules` read other fields, through `{ "field": … }` and `{ "setting": … }` operands. A select option may carry `enabledIf` and `disabledMessage` (`isSelectOptionEnabled`). `validateForm` evaluates them, so a server gets the same result as the browser; a field type's `validate` and `toText` receive the form as `context.form` (`values`, `evaluate(condition)`, `read(id)` and `setting(name)`). `read(id)` is the value of one field as a condition reads it, scoped to the repeating-group item (`undefined` if hidden or unknown), and `values` is the whole form, hidden fields included. `renderText`, `renderMarkdown` and every formatter supply it to `toText`; a `Formatter` itself gets finished entries.
- **Values:** path helpers for dotted and indexed paths (`getPath`, `setPath`, `deletePath`), `locateValues`, `validateField`, `validateForm`, `evaluateCondition`, `getVisibleFieldIds` and `getSubmittedValues`.
- **Output:** `renderText` and `renderMarkdown`.
- **Storage:** the `StorageAdapter` interface, in-memory, `localStorage` and HTTP stores, submission records and `migrateValues`.
- **Messages:** `defaultCoreMessages`, the English text of validation errors, which can be overridden for translations.

## File names: accepted limits and notes on stored references

`isFileRef`, `fileRefProblem`, `fileNameProblem` (and `fileNameProblemCode` for a stable code) and `isSafeFileName` share one rule set. Their JSDoc lists the rules; these notes cover what the rules accept on purpose, what they do not catch, and what to do about stored references.

**The client check is not enforcement.** A server must call `isFileRef` or `fileRefProblem` on every reference it receives or reads back, in addition to checking `size` and `type` against the stored file.

- **This filter is not a covert-channel defence.** A name, `id` or `type` that passes can still carry hidden data, and any hidden data can reach logs, UIs and downstream parsers. The filter removes some of the cheapest channels (invisible format characters, odd spaces, long space runs); it does not remove them all. Marks and selectors are accepted on purpose: a name may hold up to eight combining marks per base, and each can be any of about 2,500 marks (`\p{M}` has 2,543 code points in Unicode 17, about 11 bits each), so one base carries about 100 bits and a 255-unit name made mostly of marks carries on the order of 2,500 bits (over 300 bytes), before counting the order and number of marks. One variation selector per digit, emoji or Han character (also after kana, Hangul, CJK punctuation and non-ASCII math symbols) adds a bit or more each. A total cap was rejected because it would refuse long Thai and Indic names, which stack marks legitimately; the length limit is the only bound.
- **Unassigned, noncharacter and private-use code points are refused (#123).** The invisible-character check covers `\p{Cc}`, `\p{Cf}`, `\p{Cn}`, `\p{Co}`, `\p{Zl}` and `\p{Zp}`, in a name, an `id` and a `type`, with the code `invisible`. That closes the hidden-data and blank-text carriers that were once accepted without limit: unassigned code points (U+2065, U+FFF0, U+E01F0 to U+E0FFF), noncharacters (U+FFFF, U+FDD0) and private use (U+E000, U+F0000). **Accepted limit: `\p{Cn}` follows the Unicode table of the runtime.** The older side is the one that refuses: a runtime with an older table reads a character that a newer Unicode version has since assigned (a recent emoji, say) as unassigned and refuses the name as `invisible`, while a newer runtime accepts and stores it. A stored reference that a reader's runtime refuses reads as no file there (an empty field, and "Upload a valid file" on a required one). There is no bundled Unicode table, and `engines.node` allows runtimes (Node 20) whose table predates recent emoji, so run every reader of a stored reference on the same Unicode level or newer than the runtime that stored it. A variation selector after the combining marks U+302A to U+302F is refused as a stray mark.
- **Hangul fillers (#122).** A name may hold the fillers U+115F and U+1160 only in archaic syllable sequences of the shape initial, vowel, final jamo (one to three initial, one to three vowel and up to three final jamo), with a filler standing in for the missing initial or vowel jamo: U+115F, vowel jamo and optional final jamo; U+115F U+1160 and final jamo; or initial jamo, U+1160 and optional final jamo. A longer run is not a syllable, so `U+1100 U+1160 U+1161` and four vowel or four final jamo are refused. A name holds at most four such syllables; a fifth makes the whole name read as `invisible`, because a filler is invisible and each syllable can carry a few hidden bits (`ᄀᅠ` renders like `ᄀ`; a name may still carry tens of bits this way, far less than marks and selectors). Names only (an `id` or `type` never may), and no table of real syllables.
- **A decomposed accented letter in an `id` or `type` is rejected.** An `id` or `type` allows no combining mark, so `cafe` + U+0301 fails while the precomposed `é` passes. A name accepts both. If your uploader echoes the original file name into the `id`, normalize it first (`name.normalize('NFC')` fixes most decomposed letters; letters with no precomposed form still fail, so prefer a generated id).
- **Stored references that break the rules read as no file.** The field shows nothing and `validate` says "Upload a valid file". Nothing rewrites them for you, and `migrateValues` cannot: it runs a definition's `migrations` steps (rename, drop, map, set a default), not changes to a reference's `id` or `name`. If you have stored references from pre-release builds, run a one-off script that reads each reference and rewrites it, or sets it to `null`, then writes it back:

  ```ts
  import { fileRefProblem } from '@loom-forms/core';

  for (const row of await loadRows()) {
    const ref = row.values.scan; // the file field's value: a reference or null
    if (ref === null || ref === undefined || fileRefProblem(ref) === undefined) continue;
    console.warn(row.id, fileRefProblem(ref)); // which rule it breaks
    // file fields inside repeating groups are not covered here; a required field becomes empty once set to null
    // rewrite the reference (for a decomposed id: { ...ref, id: ref.id.normalize('NFC') }) or set it to null
    await saveRow(row.id, { ...row.values, scan: null });
  }
  ```

  NFC fixes only the decomposed-id case. Odd spaces, runs of five or more spaces, stray joiners and repeated selectors are not fixable by NFC: rename the file in the reference or drop it.
- **Unicode versions.** The rules use `\p{Cf}` and other Unicode property classes, which follow the JavaScript runtime's Unicode version. A character assigned in a newer version can pass one runtime and fail another. The server is authoritative: run `isFileRef` or `fileRefProblem` on every submitted and stored reference there. A newly assigned character can fail the other way round for `\p{Cn}` (#123): an older runtime refuses what a newer one accepted, so a reader on an older table sees a stored reference as no file; a `\p{Cf}` character is the reverse (an older runtime accepts it).
- **Refusal codes.** `fileNameProblemCode` covers a name only. An `id` or `type` refused for a combining mark or a space other than U+0020 is reported by `fileRefProblem` text, not by a code.
- **Messages.** In `@loom-forms/react`, `FormMessages` gained required `fileNameNotAllowed` and `fileNameTooLong` keys with the file field (a type-level change for an app that builds a full messages object), and optional `fileNameOddSpace`, `fileNameTooManySpaces` and `fileNameJoiner` (see [Translating built-in text](https://github.com/alex-bello/loom-forms/blob/main/docs/i18n.md)).

## Documentation

The repository's [README](https://github.com/alex-bello/loom-forms#readme) is the guide. These pages cover the rest:

- [Cross-field rules and form settings](https://github.com/alex-bello/loom-forms#cross-field-rules-and-form-settings), and [the `file` field](https://github.com/alex-bello/loom-forms#usage) (see "File props")
- [Custom field types](https://github.com/alex-bello/loom-forms/blob/main/docs/custom-field-types.md), including a values-aware `validate`
- [Storage HTTP contract](https://github.com/alex-bello/loom-forms/blob/main/docs/storage-http-contract.md)
- [Translating built-in text](https://github.com/alex-bello/loom-forms/blob/main/docs/i18n.md)
- [Design](https://github.com/alex-bello/loom-forms/blob/main/docs/form-library-design.md)

## Licence

MIT. See [LICENSE](LICENSE).
