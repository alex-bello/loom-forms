# loom-forms

Render React forms dynamically from a JSON definition, with field components you can swap for your own design system. See [docs/form-library-design.md](docs/form-library-design.md) for the full design and staged plan; this repo currently covers **Stages 1–5** (schema + registry, edit-mode renderer, read-only, text and markdown output, conditional fields, sections and columns), the **Stage 6** form builder with drag-and-drop, **Stage 7** (versioned storage, migrations and the HTTP storage contract), **Stage 8** (custom field types: registration checks and a recipe) and **Stage 9** (translatable built-in text; light, dark, high-contrast and right-to-left styles; an accessibility review against WCAG 2.2 AA; and publish-ready packages), plus **repeating groups** in forms, every output and the builder. Nothing is published yet: see [docs/releasing.md](docs/releasing.md).

## Packages

| Path | Package | What it is |
| --- | --- | --- |
| `packages/core` | [`@loom-forms/core`](packages/core/README.md) | Zod schema for definitions, field type registry (with registration checks), dot and indexed value paths (`children[0].name`), validation, `renderText` / `renderMarkdown`, versioned storage and migrations. No React. |
| `packages/react` | [`@loom-forms/react`](packages/react/README.md) | `<Form>` (edit and display modes), `<LoomFormsProvider>`, unstyled built-in fields, optional `styles.css`. Re-exports core. |
| `packages/builder` | [`@loom-forms/builder`](packages/builder/README.md) | `<FormBuilder>`: palette, outline of fields, sections and repeating groups, drag-and-drop (pointer and keyboard), generated property panel, preview, JSON import/export, undo. Optional `styles.css`. |
| `apps/playground` | — | Vite app: JSON editor or builder, Edit / Display / Text / Markdown views, storage panel, an example Base UI adapter, a repeating group in the sample form, and the custom address and rating field types (tested). |
| `apps/support-desk` | — | [Sample app](apps/support-desk/README.md): loom-forms in an ordinary React + Node app. Request forms stored in SQLite behind the storage contract, filed by requesters and validated again on the server, read by staff against the form version they were filed with (or migrated to the latest), and edited by admins with the builder. Start here to see real-world usage. |

Each package has its own README, licence and changelog. The three share one version number.

## Installing

Once published (see [docs/releasing.md](docs/releasing.md)), install the packages you need with their peer dependencies:

```bash
pnpm add @loom-forms/react react react-dom                     # forms; includes core
pnpm add @loom-forms/builder @loom-forms/react react react-dom # the visual builder too
pnpm add @loom-forms/core                                      # no React: servers and scripts
```

- **React:** 18 or 19.
- **Modules:** ES modules only, with TypeScript declarations that work with both `moduleResolution: "bundler"` and `"nodenext"`.
- **Stylesheets:** optional, imported as `@loom-forms/react/styles.css` and `@loom-forms/builder/styles.css`.

`pnpm run check:packages` (part of `pnpm run validate`) proves this against the packed tarballs: it installs them in throwaway projects with React 18 and 19, type-checks and renders them, and runs core in Node without React.

## Getting started

```bash
pnpm install
pnpm dev         # playground at http://localhost:5173
pnpm --filter support-desk dev   # sample support desk at http://localhost:5174
pnpm test        # Vitest for all packages and apps, then node:test for scripts/
pnpm typecheck
pnpm build       # Vite library builds + tsc declarations
```

During development, workspace packages resolve to each other's TypeScript source via the `source` export condition, so no build step is needed before running the playground or tests.

## Usage

```tsx
import { Form, parseFormDefJson } from '@loom-forms/react';
import '@loom-forms/react/styles.css'; // optional

const result = parseFormDefJson(jsonFromDatabase);
if (!result.success) console.error(result.issues); // [{ path: 'fields[2].id', message, severity }]

<Form
  definition={result.data}
  initialValues={{ contact: { email: 'ada@example.com' } }}
  onSubmit={async (values) => save(values)}
/>;
```

A definition:

```json
{
  "id": "signup",
  "version": 1,
  "fields": [
    { "id": "name", "type": "text", "label": "Name", "required": true },
    { "id": "contact.email", "type": "text", "label": "Email", "props": { "inputType": "email" } },
    { "id": "plan", "type": "select", "label": "Plan",
      "props": { "options": [{ "value": "free", "label": "Free" }, { "value": "pro", "label": "Pro" }] } }
  ]
}
```

- Field `id`s are the value keys; dots nest (`contact.email` → `values.contact.email`).
- Built-in types: `text`, `textarea`, `number`, `checkbox`, `select`, `date`, `datetime`, `date-range` and `file` (see [Dates and date ranges](#dates-and-date-ranges)). Your own types: see [Custom field types](docs/custom-field-types.md) for a values-aware `validate` (`context.form`), `checkField`, and `useAsyncSearch`, the debounced, abortable search hook for remote-backed controls (`{ query, setQuery, results, status, error, retry }`).
- **File props:** a `file` field holds a reference `{ id, name, size, type }` (or `null`), never the bytes; `id` may be up to 256 characters and `name` and `type` up to 255, with no control, invisible format (zero-width, byte-order mark, direction, tag), line-separator, blank-filler (Hangul, Braille, Khmer inherent vowels, Mongolian selectors) or broken-surrogate characters in any of them. An `id` or `type` also allows no space but a plain one and no combining marks. A `name` may hold only four kinds of space (plain, no-break U+00A0, narrow no-break U+202F, which macOS writes before AM and PM, and ideographic U+3000), at most four in a row, anywhere inside it but not at its ends, needs a visible character, needs each combining mark to follow a base (at most eight in a row), and allows a variation selector only once, after an emoji, a digit or `#`/`*`, a Han, kana or Hangul character, CJK punctuation or a non-ASCII math symbol. Only a `name` may hold a zero-width non-joiner or joiner, after a letter (and its marks) of Arabic, Syriac, an Indic script, Sinhala, Myanmar or Khmer, between the emoji of an emoji sequence (with or without a skin tone), or, for the non-joiner, between a Latin and an Arabic letter, never after Han, Cyrillic, Greek, Hebrew or Latin text. A `name` also allows the Arabic, Syriac and Kaithi number signs and the England, Scotland and Wales flag emoji. `fileRefProblem` says which rule a value breaks, and a file whose own name breaks them is refused before upload with a "rename the file" message. A stored reference that breaks these rules reads as no file (see "File names: accepted limits and notes on stored references" in the [core package README](packages/core/README.md#file-names-accepted-limits-and-notes-on-stored-references), which also lists what the filter does not catch). `id` and `name` are untrusted: never use `name` as a path or `id` as a URL without checking it. The client check is not enforcement: a server must call `isFileRef` or `fileRefProblem` on every reference it receives, as well as checking `size` and `type`. `size` and `type` are what the client claims: a server must check them against the stored file before relying on them. `props.accept` lists the MIME types (`image/png`, `image/*`) or extensions (`.pdf`) allowed, and `props.maxSizeBytes` the largest size. The app supplies `upload(file, { signal, onProgress })`, which stores the file and resolves with the reference: `<LoomFormsProvider upload>` for every form, or `<Form upload>` for one (the form's wins). The field shows idle, uploading (a bar that follows `onProgress`, indeterminate until it is called, and Cancel), failed (a fixed message and Retry: the uploader's own error text is never shown; `onUploadError(error, file)` on `<Form>` or `<LoomFormsProvider>` receives it for logging; when the uploader stores a file but resolves with a malformed reference, the `TypeError`'s `cause` is that reference, so the handler can delete the orphaned file, which the library never does; the reference is untrusted and may hold the file name, an `id` that is a storage key or URL, other fields the uploader added, or a non-plain object, so check it and log only what you have checked, such as a validated `id`, and never `JSON.stringify` it blindly; the error's message is fixed text and safe to log) and done (name and size, Replace, Remove); size and type are checked before anything is sent, and a status region announces progress and results. With no `upload` it renders a disabled control that says so. **A submit during an upload is refused**: the field says to wait or cancel and focus moves to its Cancel button, because the new file counts only once its upload has finished. Text and markdown output is `report.pdf (12.3 KB)`. The words are the `chooseFile`, `replaceFile`, `removeFile`, `cancelUpload`, `retryUpload`, `fileNameNotAllowed`, `fileNameTooLong`, optional `fileNameOddSpace`, `fileNameTooManySpaces` and `fileNameJoiner` (each falls back to `fileNameNotAllowed`), `uploadsUnavailable`, `uploading`, `uploaded`, `uploadFailed`, `uploadInProgress`, `uploadCancelled` and `fileRemoved` messages, plus core's `invalidFile`, `fileTooLarge` and `fileTypeNotAccepted`. Not included: several files in one field (use a repeating group), drag and drop, resumable uploads.
- Rules: `required`, plus `validation: { min, max, minLength, maxLength, pattern, patternMessage }`. (`min` and `max` compare numbers; dates take `props.min` and `props.max` instead.)
- **Number props:** `step`, `control` (`"input"`, the default, or `"slider"`), `integer` (whole numbers only; a decimal fails with `notAnInteger`, and a fractional `step` is replaced by 1 in the controls) and `unit` (shown after a slider's value). A slider is a native range between `validation.min` and `validation.max`, which it requires (`checkDefinition` reports a missing bound or `min` above `max` as an error, and `integer` with a fractional `step` as a warning). It starts "Not set" with the thumb at the minimum and stays `null` until the user moves it (so `required` fails until then); a Clear button returns it to `null`. Display and text output show the number as before. The slider's words are the `notSet` and `clear` messages.
- Value precedence: `initialValues` > field `defaultValue` > the type's empty value. An empty string (`''`) starts as the type's empty value (`null` for `select`, `date`, `datetime` and `number`, `false` for `checkbox`) when the type counts `''` as empty, so those fields don't start with `''`. `text`, `textarea`, a bare `''` on `date-range` (it is an invalid range) and custom types that keep `''` are unchanged. A `showIf` condition then sees the empty value, so `equals: ''` on such a field no longer holds.
- Unknown types render a placeholder; `checkDefinition(def, registry)` reports them, and invalid `props`, ahead of time. It also warns about a `''` default that starts as the empty value instead (a field's `defaultValue`, or a field's value in a repeating group's default item), so the author can remove it.

## Sections and columns

Group fields into sections by putting a `"kind": "section"` entry in any `fields` array. Sections can nest (up to 4 levels), lay out their direct children in `columns` (1–4), and take a `showIf` condition that hides everything inside them:

```json
{ "kind": "section", "id": "contactDetails", "title": "Contact details", "columns": 2,
  "fields": [
    { "id": "contact.email", "type": "text", "label": "Email", "span": 2 },
    { "id": "contact.byPhone", "type": "checkbox", "label": "Call me" },
    { "id": "contact.phone", "type": "text", "label": "Phone",
      "showIf": { "field": "contact.byPhone", "equals": true } }
  ] }
```

- A section holds no value: values are still keyed by field `id` (`contact.email` → `values.contact.email`), wherever the field sits. A section `id` must be unique among sections and must not equal a field ID.
- A field's `span` (1–4) is how many of its container's columns it takes, clamped to that container's `columns`: a section's, a step's, a repeating group's, or, at the top level, the form's own optional `columns` (1–4, default 1). Without form-level `columns` every top-level field takes the full width.
- **Section `span`** (1–4, optional) is how many of its parent's columns a section takes, separately from its own `columns` (which lay out its children). The parent is whatever directly holds it: the form, a step, a section or a repeating group item. Without a `span` a section takes a full row, as sections always did; a `span` larger than the parent's `columns` is clamped to them, and with a one-column parent it has no effect. `{ "kind": "section", "id": "address", "columns": 3, "span": 2, … }` in a four-column form takes two columns and lays its fields out in three. DOM order, `<fieldset>` and `<legend>` are unchanged, and it works the same in edit and display modes. Custom `Section` and `DisplaySection` components receive the resolved number as `SectionProps.span` and `DisplaySectionProps.span` (additive); a custom component that ignores it is placed in one column of a multi-column parent, so read `span` (as `FieldWrapperProps.span`) to keep sections on their own row. Repeating groups still take a full row.
- **Form-level `columns`** lays out the top-level items in a grid in both edit and display modes. Sections (unless they set `span`), repeating groups, the submit button and the live region take a full row. It is not allowed with `layout: "wizard"` (`checkDefinition` reports an error at `columns`; put `columns` on a step, or on a section inside a step). Custom components receive it as `FormRootProps.columns`, `DisplayRootProps.columns`, `DisplayListProps.columns`, `DisplaySectionProps.columns` and `DisplayRepeatItemProps.columns`, and `DisplayFieldProps.span` (all additive: a component that ignores them keeps working). With `columns` of 1 or omitted the default markup is unchanged. In display mode the default `DisplayList` now also lays out in a grid inside a section or group with `columns` above 1, as edit mode does.
- **Upgrading and rolling back:** a definition that sets `columns` or a section `span` is not understood by a reader without this support: it fails to parse (the schemas are strict). Update every backend and reader that parses definitions, and any non-JS validator built from `formDefJsonSchema()`, before publishing a definition that sets form-level `columns` or a section `span`. Remove them from the definition before reverting the library.
- Untitled sections only group fields for layout. Titled sections render as `<fieldset>` and `<legend>` in edit mode and get a heading in display, text and markdown output.
- With `@loom-forms/react/styles.css`, a section's grid (and the form's, when it sets `columns`) collapses to one column when it is narrower than 30rem (a container query, so it works in sidebars too). Without it, `--lf-columns` and `--lf-span` are exposed as CSS custom properties for your own styles.
- **Breaking:** `FormDef.fields` holds fields, sections and [repeating groups](#repeating-groups). Use `formFields(def)` for the flat list of fields (depth-first, in order, including those inside groups), `formSections(def)` for the sections with their enclosing sections and paths, and `formRepeats(def)` for the groups.

## Repeating groups

A `"kind": "repeat"` entry collects a list of answers with the same fields, such as one entry per child. Its `id` holds an array of objects, one per item:

```json
{ "kind": "repeat", "id": "children", "title": "Children attending", "itemLabel": "Child",
  "minItems": 0, "maxItems": 4, "columns": 2,
  "fields": [
    { "id": "childName", "type": "text", "label": "Child's name", "required": true },
    { "id": "childAge", "type": "number", "label": "Age", "validation": { "min": 0, "max": 11 } },
    { "id": "childAllergies", "type": "checkbox", "label": "Has allergies" },
    { "id": "childAllergyDetails", "type": "textarea", "label": "Allergy details",
      "showIf": { "field": "childAllergies", "equals": true } }
  ] }
```

```json
{ "children": [
  { "childName": "Byron", "childAge": 8, "childAllergies": false },
  { "childName": "Annabella", "childAge": 5, "childAllergies": true, "childAllergyDetails": "Peanuts" }
] }
```

- **One level only:** a repeating group can hold fields and sections, but not another repeating group. Groups count toward the 4-level nesting limit.
- A group's `id` is a value, so it shares the field ID namespace, and **field IDs stay unique across the whole definition**, inside groups too. A child's value is stored under its `id` inside each item, and its path is `children[0].childName`.
- `minItems` (0–100) and `maxItems` (1–100) are checked on submit, with the error on the group itself ("Add at least 2 items"). The form never shows more than `MAX_REPEAT_ITEMS` (100) items, whatever `maxItems` says.
- Initial items come from `initialValues`, then the group's `defaultValue` (an array of item objects), then `minItems` empty items. Each new item starts with its fields' own defaults.
- **Edit mode:** each item has a heading ("Child 1", from `itemLabel`), Move up, Move down and Remove buttons, and the group ends with an Add button. Remove is disabled at `minItems` and Add at `maxItems`. Errors, touched state and focus follow an item when others are added, removed or moved. See [docs/accessibility.md](docs/accessibility.md#repeating-groups) for focus and announcements.
- **Display, text and markdown output:** a titled group gets a heading, and each item a sub-heading. Items with nothing answered are left out but keep their numbers, and past 100 items a line says how many more there are.
- `FieldErrors` and `getTextEntries` use value paths (`children[1].childName`) as keys, in page order.
- Indexed paths are strict: `getPath`, `setPath` and `deletePath` accept `a[0].b`, but refuse leading zeros (`a[01]`) and `__proto__`-style segments, and `setPath` writes at most one past the end of an array. `deletePath` on an index removes that item.
- `<FormBuilder>` builds repeating groups like sections: see [Building forms visually](#building-forms-visually).

## Form wizard

A definition can render as a **wizard**: one step at a time, each with a Next button that checks that step's answers, and Submit on the last visible step. Set `"layout": "wizard"` and make every top-level item a `"kind": "step"`:

```json
{ "id": "workshop-signup", "version": 1, "title": "Workshop sign-up", "layout": "wizard",
  "fields": [
    { "kind": "step", "id": "about", "title": "About you",
      "fields": [
        { "id": "name", "type": "text", "label": "Full name", "required": true },
        { "id": "bringingGuest", "type": "checkbox", "label": "I am bringing a guest" }
      ] },
    { "kind": "step", "id": "guest", "title": "Your guest", "description": "Only shown when you are bringing a guest.",
      "showIf": { "field": "bringingGuest", "equals": true },
      "fields": [ { "id": "guestName", "type": "text", "label": "Guest name", "required": true } ] },
    { "kind": "step", "id": "contact", "title": "Contact",
      "fields": [ { "id": "email", "type": "text", "label": "Email", "required": true } ] }
  ] }
```

The playground ([apps/playground/src/wizard-form.json](apps/playground/src/wizard-form.json)) and the support desk ([Refund request (guided)](apps/support-desk/src/shared/seed/refund-request-wizard.json)) each have a working conditional wizard.

### The definition

- **`layout`** is `"standard"` (the default, and what a definition without it means) or `"wizard"`. Only the wizard layout changes how the form looks to the user.
- **A `step`** has `id`, `title`, optional `description`, `columns` and `showIf`, and `fields`, which can hold fields, sections and repeating groups. A step holds no value: values stay keyed by field `id`, wherever the field sits. A step `id` must be unique among steps and must not equal a field, section or repeating group ID (`parseFormDef` refuses a duplicate, so a definition with one never reaches `checkDefinition`). A step counts as one of the 4 nesting levels.
- **Step `columns`** (1–4, default 1) lay out the step's direct children in a grid, as a section's `columns` do: a field's `span` is clamped to it, in the wizard and in the standard layout (where the step is a titled section that takes the full form row, whatever the form's own `columns`), and in the read-only view. Sections and repeating groups inside the step take a full row and keep their own `columns`. A step without `columns` renders exactly as before. This is how a wizard gets multi-column layouts, since it has no form-level `columns`. Custom components receive it as `StepsProps.columns` (new, additive) and, in a standard layout, `SectionProps.columns` and `DisplaySectionProps.columns`.
- **Steps are top-level only**, in both layouts: not inside another step, a section or a repeating group. With `layout: "wizard"`, the top level holds nothing but steps. `checkDefinition` reports both as errors.
- **`showIf` on a step** uses the same conditions as everywhere else, and a hidden step hides everything inside it. It may only read fields in **earlier** steps, because the answer isn't known yet when the step is decided: `checkDefinition` reports a `showIf` that reads a field in the same step or a later one (in document order) as an error. A cycle through steps is reported like any other.
- **Standard layout** renders each visible step as a titled section, so a stepped definition works without a wizard, and switching layout loses no content (this is about your own app, not older readers: see "Upgrading and rolling back" below). The same goes for the read-only view, `renderText` and `renderMarkdown` in either layout: they show visible steps as titled sections (display) or headings (text and markdown) with no wizard chrome, and leave out hidden steps.
- **Hidden steps' values** stay in the form's state but never reach `onSubmit`, `onStepComplete` or the server: `getSubmittedValues` leaves out the fields of a hidden step, as it does for any hidden field. This is a client-side guarantee: a crafted request can still carry such values, so a server must itself call `getSubmittedValues` (or validate only the visible values) to drop them as well as to avoid requiring them, as the support desk does. `onChange` reports the full live values, hidden steps included, so do not persist drafts from it without the same filtering.
- A step that is visible but has nothing visible inside it is skipped by the wizard, like a hidden one.
- **`review`** (boolean, optional) adds a review page after the last visible step: see [Review before submitting](#review-before-submitting). It needs `layout: "wizard"`: `checkDefinition` reports `review: true` on a standard form (or one without `layout`) as an error at `review`. `review: false` is the same as leaving it out. Like `layout`, it is a key older readers refuse (the schema is strict): update every reader that parses definitions, and any validator built from `formDefJsonSchema()`, before publishing a definition that sets it, and remove it before reverting the library.
- **Breaking:** `FormDef.fields` widens again, to fields, sections, repeating groups and steps. Use `formFields(def)` for the flat list of fields (inside steps too), `formSections(def)` and `formRepeats(def)` as before, and the new `formSteps(def)` for the steps with their enclosing containers and paths. Also new: `StepDef`, `isStep`, `getVisibleStepIds` and `FormVisibility.step(id)`. Code that walks `def.fields` itself and only handles fields, sections and groups needs a case for `kind: "step"`.
- **Upgrading and rolling back:** a definition with `layout` or a step is not understood by a reader without this support: it fails to parse (the schemas are strict, so an unknown `layout` key or `kind: "step"` item is refused). Upgrade order: update every backend and reader that parses definitions, such as a server using an older `@loom-forms/core` (and any non-JS validator built from `formDefJsonSchema()`), first, then publish stepped definitions. Setting `layout` back to `"standard"`, or switching back in the builder, does not make a definition readable by older versions, because it keeps the `kind: "step"` items. To roll back, replace each step with a section holding the same fields, or unpublish the definition or revert its stored version, before reverting the library. Step `columns` is a further key: a reader that knows steps but not step `columns` refuses a step that sets it (strict schemas), so update every reader before publishing a definition whose steps set `columns`, and remove those keys before reverting the library.

### How the wizard behaves

- Only the current step renders, with its title (an `h3`) and description. The step indicator and Back, Next and Submit sit around it.
- **Next** checks the visible fields of the current step, and a repeating group's own error. If any fail, the user stays on the step and focus moves to the first error. A file still uploading blocks Next, as it blocks submit (the field says to wait). If all is valid, the answers are kept, [`onStepComplete`](#step-callbacks) runs, and the wizard moves to the next visible step. Enter in a field on any step but the last acts as Next.
- **Back** goes to the previous visible step, keeps every value and runs no validation.
- **The step indicator** is an ordered list of the visible steps, with the current one marked. Steps the user has passed with Next are buttons that jump back (keeping values, running no validation); a step not yet reached is plain text, because jumping forward is not supported. It is not shown when only one step is visible.
- **Submit** replaces Next on the last visible step and checks the whole form. If an earlier step has errors, the wizard goes to the first step with an error and shows them.
- **Changing an earlier answer** updates which steps are visible at once: the indicator, the "N of M" count and which step is last all follow. If the current step becomes hidden, the wizard moves to the next visible step, else the previous one. If no step is visible, only Submit shows.
- After a step change, focus moves to the new step's heading and a polite live region announces "Step 2 of 4: Title"; see [docs/accessibility.md](docs/accessibility.md#wizard).

### Review before submitting

A wizard can end on a review of the answers, with an Edit button per step. Set `"review": true` in the definition and every app that renders it gets a built-in review page, with no code:

```json
{ "id": "workshop-signup", "version": 1, "title": "Workshop sign-up", "layout": "wizard", "review": true,
  "fields": [ … ] }
```

The built-in page is the read-only view of the answers (the visible values, as `onSubmit` would receive them), rendered with the form's own registry, display components and messages, under the "Review your answers" heading. It leaves out the form's title and description, which the form already shows. Each visible step is a group named by its title (an `h4`; a step whose title is empty is named by its ID), with an Edit button beside the heading and the step's answers below; sections and repeating groups inside a step are one heading level lower. Hidden steps don't appear, and neither does a visible step with nothing to show (every field in it hidden), so it has no Edit button on the page. An unanswered field shows `reviewEmptyValue`. The playground's conditional wizard ([apps/playground/src/wizard-form.json](apps/playground/src/wizard-form.json)) has it on.

- **`ReviewStep`** (in `components`, or `LoomFormsProvider`'s `components`) renders one step of the built-in page. It receives `ReviewStepProps`: `step`, `title` (the step's title, or its ID), `description`, `columns`, `span`, `depth` (2: a step sits under the review's `h3`), `editProps` (spread them on the Edit `<button>`: the `id` is where focus returns after an edit), `editLabel` (the button's accessible name, `messages.editStep(title)`) and `children` (the step's answers). The default is a `<section role="group">` named by its `<h4 class="lf-review-step-title">`, with `<button class="lf-review-edit">` showing `messages.reviewEdit` ("Edit") and named `editLabel` ("Edit About you"). Everything else on the page goes through the display components (`DisplayRoot`, `DisplayList`, `DisplayField`, `DisplaySection`, …).
- **Messages:** `reviewEdit` (the button's visible text, "Edit"), `editStep(title)` (its accessible name, "Edit About you") and `reviewEmptyValue` (unanswered fields; unless you give it, it is the `emptyValue` in effect, so an app that already overrides `emptyValue` gets the same wording). See [docs/i18n.md](docs/i18n.md#wizard-messages).

To render the review yourself, pass `review` to `<Form>`: it renders what the user sees in the review state, and Loom keeps the navigation, focus and announcements. **The prop always wins:** with `review` set, the definition's flag changes nothing and the built-in page is not shown. With neither, a wizard ends on its last step as before.

```tsx
<Form
  definition={def}
  onSubmit={save}
  review={({ values, editProps }) => (
    <>
      <h4>About you</h4>
      <p>Name: {String(values.name ?? '')}</p>
      <button {...editProps('about')}>Edit About you</button>
      <h4>Contact</h4>
      <p>Email: {String(values.email ?? '')}</p>
      <button {...editProps('contact')}>Edit Contact</button>
    </>
  )}
/>
```

- **With a review** (the `review` prop or the definition's `review: true`), the last visible step shows Next instead of Submit. A valid Next there (with `onStepComplete` and the upload check, as on any step) shows the review: the `reviewTitle` heading ("Review your answers"), what `review` returned (or the built-in page), Back and the form's Submit. Back goes to the last visible step. Without either a wizard ends on its last step as before, and in a standard layout both are ignored. Everything below applies to the built-in page as well: it uses `editProps` the same way. With no visible step only Submit shows, as before.
- **The context** (type `WizardReviewContext`) has `values`, the visible values only, as `onSubmit` would receive them (a hidden step's values are absent); `editProps(stepId)`, the props for that step's Edit button (`{ id, type: 'button', onClick, disabled }`, type `ReviewEditProps`), to spread on a `<button>`; and `disabled`, true while an upload, `onStepComplete` or a submit is running or the form is disabled.
- **Edit** shows the step with its values, focuses its heading and announces it, as Back does. A jump from the review through the step indicator is an Edit too. The edited step counts as completed again only once its own Next passes (its checks and `onStepComplete`). A valid Next there goes to the first visible step not completed yet, in order (such as a step the change revealed), and otherwise back to the review; steps already completed are skipped. Invalid input keeps the user on the step with its errors. If the user leaves the edited step by Back, a valid Next on the earlier step brings them back to it before the review. Edit does nothing for a hidden step, or while `disabled` is true.
- **The review shows only once every visible step is completed.** Whatever the path, a valid Next that would show the review first goes to the first visible step not completed, in order: for example a step revealed by an answer on the last step after Back from the review. The live region then says why ("Step 2 of 4: Title. Complete this step before the review", `reviewIncompleteAnnouncement`). A completed step that becomes hidden is no longer completed, so if it shows again it is visited again. A completed step in which an answer elsewhere showed or hid a field is visited again too, so its `onStepComplete` sees the fields it now has. The step is compared with the fields its Next checked only when the wizard decides where to go (Next, and whether the review can show), so if its fields change back before then, it counts as completed again and is not visited; throughout, it stays completed in the step indicator, a button that goes back to it. This includes a change made during the step's own `onStepComplete` (a new `definition`, say): the step shows again before the review whatever the timing. A change while the review is shown leaves the review for that step. Fields inside repeating-group items don't count: a step's fields are compared by its own fields and the repeating groups in it, not by what is visible inside each item, so an answer elsewhere that shows or hides a field inside the items of a completed step's repeating group does not send the user back to that step (its Next still checks the item fields visible when it runs).
- **Submit from the review** checks the whole form. If a step has an error, the wizard shows the first such step with focus on the error, and a valid Next there returns to the review. While `onSubmit` runs the review stays, even if a step's fields change meanwhile (a new `definition`, say). If the submit then fails (`onSubmit` throws or rejects), the wizard leaves the review for that step as above; if it succeeds, the review stays, with focus where it was and nothing announced, until the user leaves it or that step's fields change again. A step that the change showed during the submit, never completed, is treated the same way.
- **Inside the form:** the review renders inside the `<form>`, so give any button you add there `type="button"` (spreading `editProps` does this for Edit), or it submits the form.
- **Don't memoize** `editProps`, or the context it comes from: a new context comes with each render, and an old one can carry a stale `disabled`.
- **Focus:** entering the review focuses its heading. Coming back after an Edit, focus goes to the Edit button of the step that was edited (by the `id` from `editProps`), or the review heading if that button is not rendered or is disabled. The review has no item in the step indicator, and nothing is stored: to roll back, remove the `review` prop or the definition's `review` key.

### Step callbacks

```tsx
<Form
  definition={def}
  onStepComplete={async (stepId, values) => { await saveDraft(stepId, values); }}
  onSubmit={save}
/>
```

- **`onStepComplete(stepId, values)`** runs after a valid Next, with the step's ID and the answers so far (every visible field, including steps not reached yet, with hidden fields removed, as in `onSubmit`). It may be async. It is not called by Back, the indicator or Submit, and is ignored in a standard form.
- **If it throws or rejects**, the user stays on the step and sees the fixed `stepCompleteFailed` message ("This step could not be completed. Please try again."), which takes focus. The error itself is never shown, so it can't leak server details: log it inside the callback.
- **While it runs**, Back, Next, the indicator and the fields are disabled, so a second Next can't fire it twice. It runs again on every valid Next after going Back, so make it idempotent.
- **Uploads:** Next while a `file` field is still uploading is refused with the same `uploadInProgress` message and focus as submit, and `onStepComplete` is not called.
- `onSubmit` is unchanged: the server still receives one submission, and the library keeps no draft of its own. Save drafts from `onStepComplete` if you need them.

### Replaceable components

Like `Section`, the wizard's layout is replaceable through `components` (see [Using your own design system](#using-your-own-design-system)):

| Component | Renders | Notes |
| --- | --- | --- |
| `Steps` | The current step (`step`, `title`, `description`, `children`) and the live region | Put `headingId` on the heading with `tabIndex={-1}`: it takes focus after a step change. Keep an element with `role="status"` mounted and render `announcement` in it. `step` is `undefined` when no step is visible, and in the review state, where `review` is `true` and `title` and `children` are the review's heading and content. |
| `StepIndicator` | The list of visible steps (`items`, `label`, `disabled`) | Each item has `state` (`completed`, `current` or `upcoming`) and an `onSelect` only for a completed step. It is rendered only when more than one step is visible. |
| `StepNav` | Back, Next and Submit (`isFirst`, `isLast`, `onBack`, `backLabel`, `nextLabel`, `isSubmitting`, `disabled`, `submit`) | Next must be a `type="submit"` button, so Enter in a field works; render `submit` when `isLast`. |
| `ReviewStep` | One step on the built-in review page (`step`, `title`, `description`, `columns`, `span`, `depth`, `editProps`, `editLabel`, `children`) | Only for a definition with `review: true` and no `review` prop. Spread `editProps` on a `<button>` and give it the accessible name `editLabel`. See [Review before submitting](#review-before-submitting). |

In a standard layout, steps render through `Section` (edit) and `DisplaySection` (display), and in display mode a wizard renders through `DisplaySection` too. Types: `StepsProps`, `StepIndicatorProps`, `StepIndicatorItem`, `StepNavProps` and `ReviewStepProps`. The accessibility contract is in [docs/accessibility.md](docs/accessibility.md#wizard), the new messages (`next`, `back`, `stepsLabel`, `stepCompleteFailed`, `stepAnnouncement`, `reviewTitle`, `reviewAnnouncement`, `reviewEdit`, `editStep`, `reviewEmptyValue`) in [docs/i18n.md](docs/i18n.md#wizard-messages), and the styles in [docs/theming.md](docs/theming.md#wizard).

### In the builder

`<FormBuilder>` ([Building forms visually](#building-forms-visually)) edits wizards:

- **Step** is in the palette. It is always added at the top level of the form: after the top-level item that contains the selection, or at the end. Fields added from the palette go into the selected step; in a wizard with nothing selected inside a step, they go to the end of the last step, and are refused when the form has no step.
- **Steps are containers in the outline** that you can reorder (buttons, Alt+↑/↓, or drag, with keyboard drag announced), duplicate and delete, each as one undo step. "Move to…" offers only the form for a step.
- **The step panel** has ID, title, description and `showIf` (as JSON). Problems, such as a `showIf` that reads a later step, show on the step that has them.
- **The layout selector** on the form row switches between Standard and Wizard. Switching to a wizard wraps the loose top-level items in one new first step (as one undo step); switching back keeps the steps as sections and removes `layout` from the definition. The preview shows the wizard one step at a time.
- **Refused edits:** in a wizard, a field or section can't be dropped or moved to the top level, and a step can't go inside a step, section or repeating group; the builder says why and changes nothing.
- The model functions `createStep(def)` and `setLayout(def, layout)` are exported, with no React dependency. `createStep` returns an empty step with a unique ID; `setLayout` to `"wizard"` also removes the form-level `columns` (a wizard has none), and throws a `BuilderError` of kind `too-deep` if wrapping loose items into a step would nest them too deeply. The other edit functions and drops refuse a step anywhere but the top level (`step-not-top-level`) and a non-step at the top level of a wizard (`wizard-needs-step`).

## Dates and date ranges

Three built-in types hold calendar dates as plain strings, with no timezone and no `Date` objects:

| Type | Stored value | Control |
| --- | --- | --- |
| `date` | `"2026-12-03"` (`YYYY-MM-DD`: years 0001–9999, real calendar days, leap years included), or `null` | `<input type="date">` |
| `datetime` | `"2026-12-03T14:30"` (`YYYY-MM-DDTHH:mm`: local time, no seconds, no zone), or `null` | `<input type="datetime-local">` |
| `date-range` | `{ "start": "2026-12-03", "end": "2026-12-10" }`, or `{ "start": null, "end": null }` | two date inputs in a group ("Start date", "End date") |

```json
{ "id": "hotelNights", "type": "date-range", "label": "Hotel nights", "required": true,
  "props": { "min": "2026-12-09", "max": "2026-12-15" } }
```

- **Bounds:** `props.min` and `props.max`, inclusive, each a valid value in the type's own format, with `min` not after `max`. For a range, `min` bounds the start and `max` the end. `validation.min` and `max` only compare numbers and never apply to these types; `checkDefinition` warns and points to `props`. A malformed bound is an error there, and is ignored when validating.
- **A range is both ends or neither.** One end alone is an error whether or not the field is required, the end may be the start day but not before it, and an empty range fails `required`. The value must have exactly the keys `start` and `end`; anything else (an array, an extra key) is reported as an invalid range, never stored as empty. One message is shown for the field, from either control.
- **No timezone, no locale.** Checks are plain string and number logic, never `Date`, so a server and a browser in any timezone agree. The formats are fixed-width and zero-padded, so strings compare in time order.
- **Text output** is the stored string (`2026-12-03T14:30` keeps its `T`) and a complete range prints as an ISO interval, `2026-12-03/2026-12-10`. Anything malformed prints as it is stored, so no answer is dropped. To format for a locale, replace the type's `toText` (`Intl.DateTimeFormat`).
- **Conditions:** `equals`, `in` and `isEmpty` work on all three, and `gt` / `gte` / `lt` / `lte` take a date string for `date` and `datetime` fields (see the table below).
- **Messages** (`invalidDate`, `invalidDateTime`, `dateMin`, `dateMax`, `invalidRange`, `incompleteRange`, `endBeforeStart`, and the range's labels `rangeStart` and `rangeEnd`) are in the message catalogs, so they translate like the rest.
- **The controls** are the browser's. A date's year is capped at 9999 unless `props.max` says otherwise, because without a `max` a browser lets people type a five- or six-digit year that the four-digit format refuses.
- **Upgrading and rolling back:** a definition that uses these types, or a string operand of `gt` / `gte` / `lt` / `lte`, is not understood by a reader without them. A string operand makes the whole definition fail to parse, and the date types show as unknown-type placeholders (a server such as the support desk then refuses answers to them). Update every backend that mirrors the condition table before publishing such definitions, and remove them before reverting.
- **Not included:** time-only fields, timezone-aware instants, seconds, relative dates ("today"), open-ended ranges, and a datetime range.

## Conditional fields

A field with `showIf` is shown only while its condition holds. Conditions are JSON data, never code:

```json
{ "id": "guestNames", "type": "textarea", "label": "Guest names", "required": true,
  "showIf": { "field": "guests", "gt": 0 } }
```

```json
"showIf": { "all": [
  { "field": "ticket", "in": ["vip", "student"] },
  { "not": { "field": "contact.phone", "isEmpty": true } }
] }
```

| Condition | True when the referenced field's value… |
| --- | --- |
| `{ field, equals: v }` | equals `v` (deep, structural equality for objects and arrays; no type coercion) |
| `{ field, notEquals: v }` | does not equal `v` |
| `{ field, in: [v…] }` | equals one of the listed values |
| `{ field, notIn: [v…] }` | equals none of them |
| `{ field, gt / gte / lt / lte: n }` with a number `n` | is a finite number and compares as `>` / `>=` / `<` / `<=` to `n` (never true for strings, `null` or `NaN`) |
| `{ field, gt / gte / lt / lte: "text" }` with a string | is a string and compares as `>` / `>=` / `<` / `<=` to it in code-unit order, as JavaScript's `<` does for strings (never true for numbers, `null` or anything that is not a string). The values of `date` (`"2026-12-03"`) and `datetime` (`"2026-12-03T14:30"`) fields are fixed-width and zero-padded, so for them that is time order |
| `{ field, isEmpty: true }` | is empty by the field type's `isEmpty`, the same rule as `required` (an unchecked checkbox is empty) |
| `{ field, isNotEmpty: true }` | is not empty |
| `{ all: [c…] }` / `{ any: [c…] }` / `{ not: c }` | all / any of the conditions hold / the condition does not hold |

- A leaf has exactly one operator. `all` and `any` need at least one condition, and nesting is capped at 8 levels.
- **A condition that reads a hidden field sees it as missing**, so in a chain A → B → C, hiding B also hides C, even if B still holds a value. A field that references an unknown field reads it as missing too.
- **Hidden fields keep their value** in form state, so showing them again restores it. They are **not validated** (a hidden `required` field never blocks submit) and are **left out** of `onSubmit`, the display view, `renderText` and `renderMarkdown`.
- `onChange` reports the full live values, including hidden ones. `onSubmit` receives `getSubmittedValues(def, values, registry)`: the same values without hidden fields. Parent objects are kept even if that empties them.
- `checkDefinition` reports references to unknown fields, a field depending on itself and reference cycles as errors (fields in a cycle are always hidden), and a number operand of `gt` / `gte` / `lt` / `lte` on a built-in text, paragraph, checkbox, select, date, datetime or date range field, or a string operand on a text, paragraph, checkbox, select, number or date range field, as warnings. A string operand that is not a valid value of the `date` or `datetime` field it is compared with (`"soon"`, `"2023-02-29"`, a date for a datetime field) is an error. Other custom types are not checked; a type named `date`, `datetime` or `date-range` is checked by its name, even if it replaces the built-in.
- **Inside a repeating group, conditions are scoped to the item.** A field that references another field of the same group reads that field *in the same item*, so ticking "Has allergies" in one child shows the details for that child only. A field outside the group cannot reference the group's fields (`checkDefinition` reports it as an error), but it can reference the group itself, which reads its array (`isEmpty` / `isNotEmpty` work; `gt` and the like on a group are a warning). A hidden group hides all its items, and `getSubmittedValues` leaves it out entirely.
### Cross-field rules and form settings

`gt` / `gte` / `lt` / `lte` also take `{ "field": "<id>" }` (another field's value) or `{ "setting": "<name>" }` (a value from the form's `settings`) as their operand. A `{ field }` operand is read exactly as `field` is: hidden or empty reads as missing, and inside a repeating group it reads the same item. An operand that cannot be resolved, or whose type differs from the tested value (a number against a string, a boolean setting), makes the comparison `false`, so guard a rule with `if` when the other field may be empty.

```json
{
  "settings": { "passThreshold": 70 },
  "fields": [
    { "id": "scanStarted", "type": "date" },
    {
      "id": "scanEnded",
      "type": "date",
      "validation": {
        "rules": [
          {
            "if": { "field": "scanStarted", "isNotEmpty": true },
            "require": { "field": "scanEnded", "gte": { "field": "scanStarted" } },
            "message": "The scan cannot end before it started"
          }
        ]
      }
    }
  ]
}
```

- `settings` holds at most 50 named strings, numbers or booleans; names are letters, digits and underscores, without dots.
- `validation.rules` holds at most 10 rules per field; a message is 1-200 characters and each condition follows the same depth limit as `showIf`. After the field's own checks pass, and only for a non-empty value, every rule whose `if` holds (default: always) must have `require` hold, otherwise the field's error is the rule's `message`. A rule only reads values; it does not make a field visible or hidden, so it cannot create a reference cycle. A `showIf` that reads another field through an operand does depend on it.
- `validateForm` evaluates rules (in the browser and on a server alike). `validateField` takes the form as an optional fifth argument and skips rules without it. A field type's `validate` receives the same thing as `context.form` (`values`, `evaluate(condition)`, `read(id)`, `setting(name)`). `read(id)` is the value of one field as a condition reads it, scoped to the repeating-group item, and `undefined` for a hidden or unknown field; `values` is the whole form, hidden fields included.
- `checkDefinition` reports an unknown field or setting in a rule or operand as an error, and an operand that holds a different kind of value than the field it is compared with as a warning.
- **Gating select options:** an option of a `select` may carry `enabledIf` (a condition, read like a rule) and `disabledMessage`, for example `{ "value": "pass", "label": "Pass", "enabledIf": { "field": "score", "gte": { "setting": "passThreshold" } }, "disabledMessage": "Pass needs a score of at least 70" }`. The form shows the option disabled with the message after its label (a native option cannot carry a description), and keeps a chosen value selected if the option becomes disabled. `validate` rejects a chosen option whose `enabledIf` does not hold with the `disabledMessage` (the "not a valid option" message if there is none), in the browser and on a server alike. An `enabledIf` that cannot be resolved (an empty or unknown field, or no form to read) does not hold, so the option is disabled. The message is authored text, not derived from the setting. A custom `Edit` receives the form as `FieldEditProps.form` (`values`, `evaluate`, `read`, `setting`) and `isSelectOptionEnabled(option, form)` does the check.
- **Upgrading and rolling back:** a definition with `settings`, `validation.rules` or an object operand is not understood by a reader without this support: it fails to parse. Update every backend that mirrors the condition table first.

- `evaluateCondition` and `getVisibleFieldIds` are exported for server-side checks. A backend that validates submissions (for example in .NET) must implement the table above exactly.

## Read-only and text output

The same definition renders stored values as a read-only view, or as plain text with no React:

```tsx
<Form mode="display" definition={def} values={submission.values} emptyText="Not answered" />;
```

```ts
import { renderText } from '@loom-forms/core';

renderText(def, submission.values, registry); // "Name: Ada\nEmail: ada@example.com\nNewsletter: No"
```

- Values are shown **exactly as given**: `defaultValue` is never filled in, so a stored submission shows what was actually answered.
- Each field's text comes from its type's `toText`. A field is empty when that text is `''`: the view shows `emptyText` (default "—") and `renderText` leaves it out. An unchecked checkbox prints "No", so it still counts as an answer.
- In display mode, a type's `Display` component is used when it has one (see the playground's rating field).
- Values spanning several lines are indented under their label in text output. Fields without a label use their ID. Unregistered types fall back to generic text, so no stored answer is dropped.
- `getTextEntries(def, values, registry)` returns `{ field, path, label, text, empty, sections, containers, repeat }` for every visible field, one per item for fields in repeating groups (`repeat` gives the group, the item's index and the item count). `groupTextEntries` groups them under their headings, as `renderText` and `renderMarkdown` do.
- With sections, `renderText` puts each titled section's title on its own line before its fields, with a blank line between groups. Sections with nothing answered are left out.
- `<Form>`'s props are typed per mode: `onSubmit`, `initialValues` and `onChange` are rejected with `mode="display"`, and `values` without it. Switching `mode` on one element resets edit state, so keep values in your own state.

## Markdown output

```ts
import { renderMarkdown } from '@loom-forms/core';

renderMarkdown(def, values, registry);                    // bulleted list
renderMarkdown(def, values, registry, { title: true });   // with "## Title" and description first
```

```md
- **Full name:** Ada Lovelace
- **Email:** ada\@example.com
- **Dietary requirements or notes:**\
  Vegetarian\
  No \*nuts\*, please
```

- One `- **Label:** value` item per answered field. Empty fields are left out by the same rule as `renderText`.
- Each titled section becomes a heading (`###` at the top level, one level deeper per nesting, at most `######`) followed by its own list. A list that follows another without a heading in between switches to `*` bullets, so the two don't merge into one list.
- A value spanning several lines goes under its label with hard breaks (`\`); blank lines become paragraphs within the item.
- **Every label, value, title and description is escaped** with `escapeMd`, so input like `*bold*`, `# heading`, `<script>`, `[link](javascript:…)` or `| a | b |` renders as literal text. Bare URLs and email addresses are escaped too, so they are not auto-linked. This is tested by rendering hostile input through a CommonMark + GFM parser; renderers outside those specs may differ.
- Each line's leading and trailing whitespace is trimmed in markdown (leading spaces would start a code block).
- `escapeMd(text)` is exported for your own markdown.

### Custom formats

`renderText` and `renderMarkdown` are both `renderWith(formatter, def, values, registry)`. A `Formatter` receives the answered entries (empty ones are already removed) and the definition:

```ts
import { renderWith, type Formatter } from '@loom-forms/core';

const csv: Formatter = {
  format: (entries) => entries.map(({ field, text }) => `${field.id},${JSON.stringify(text)}`).join('\n'),
};
renderWith(csv, def, values, registry);
```

## Building forms visually

`@loom-forms/builder` edits a definition with a palette, an outline and a property panel, and shows the result through `<Form>`:

```tsx
import { FormBuilder } from '@loom-forms/builder';
import '@loom-forms/builder/styles.css'; // optional layout

const [definition, setDefinition] = useState<FormDef>(initial);
<FormBuilder definition={definition} onChange={setDefinition} registry={registry} components={components} />;
```

- **Controlled:** the builder never keeps its own copy. `onChange` receives a new definition after every edit, including one with problems; the builder shows them on the item and in the panel. Save it wherever you like, for example with a `StorageAdapter`.
- **Palette:** every type in the registry (by `label`), plus Section and Repeating group. A new item goes after the selected field, into the selected section or repeating group, or at the end.
- **Outline:** select an item to move it up or down (also Alt+↑/↓), move it to another section or repeating group, duplicate it (with fresh IDs) or delete it. Moves are announced to screen readers and keep focus on the item. Undo and redo with the buttons or Ctrl/⌘+Z and Shift+Ctrl/⌘+Z (100 steps; typing in one property is one step).
- **Drag-and-drop** (with [dnd-kit](https://dndkit.com)): drag a palette entry onto the outline, or drag a row by its handle (⠿) or its name to reorder it, move it into or out of a section or repeating group, or between them. A line shows where it will land (the upper half of a row means before it, the lower half after a field or first inside a section or group), and every list gets an "End of …" area while dragging, so empty sections and groups can be filled too. A drop that isn't allowed (a section into itself, a repeating group into another, nesting deeper than 4 levels) is outlined in red, says why, and changes nothing. Each drop is one undo step.
- **Dragging with the keyboard:** focus a row's handle and press Space or Enter to pick it up, ↑/↓ to step through every place it could go, Space or Enter to drop it, or Escape to cancel. Each step is announced with the item, its position and where it would go, for example "Name: position 2 of 3 in section Contact." or "… in repeating group Children." Palette entries are added with Enter (after the selection), and the move buttons above remain the alternative to dragging.
- **Property panel:** itself a loom-forms form. Fields have ID, label, description, placeholder, required, disabled, column span, validation rules and a default value (edited with the field's own control). Sections have ID, title, description, columns and a **Column span** (how many of the parent's columns the section takes; its hint says it has no effect while the parent has one column, as for a field); steps have ID, title, description and columns (a field's Column span hint inside a step follows the step's Columns). The form row has a **Columns** number field (1–4) for the standard layout; it is hidden for a wizard, and switching to a wizard removes `columns` as part of the same undo step (an imported definition that still sets both lists the `checkDefinition` error). `updateForm` accepts `columns` in its `FormPatch`. `showIf` is edited as JSON and checked against the condition schema. The same goes for **Cross-field rules** (`validation.rules`, a "Rules (JSON)" box under the field's validation) and, on the form row, the form's **Settings (JSON)**; see [Cross-field rules and form settings](#cross-field-rules-and-form-settings). A `select`'s options editor keeps an option's `enabledIf` and `disabledMessage` untouched; edit them in the JSON tab.
- **Repeating groups** are containers in the outline, marked as repeating, with their fields and sections inside. Their panel has ID, title, description, item label, minimum and maximum items (up to 100), columns, starting items (`defaultValue`, as JSON) and `showIf`. Problems show on the item they concern: `minItems` over `maxItems` on the group, and a condition outside a group that reads a field inside it on the field with the condition. A group can't go inside another group, at any depth, from the palette, "Move to…" or a drop.
- **Renaming an ID** updates every `showIf`, rule and option `enabledIf` that refers to it, and the keys of a group's starting items when the field is inside that group. Submissions already stored keep the old key, so the panel suggests the `rename` migration step for the next version, with `[]` paths inside a group (`{ "op": "rename", "from": "children[].name", "to": "children[].fullName" }`).
- **Moving a field into, out of or between repeating groups** changes where its values are stored (`name` becomes `children[].name`). A `rename` can't carry stored values across a group's boundary, so the panel lists the changed paths and suggests a `drop` step for each old one.
- **Type settings** are generated from each type's `propsSchema`: strings become text inputs, string enums dropdowns, numbers and integers number inputs (with their bounds), booleans checkboxes, and anything else a JSON box. Values equal to `defaultProps` are left out of `props`, so the JSON stays minimal.
- **JSON tab:** copy, download `{id}.json`, or import pasted JSON or a file (at most 1 MB). Imports go through `parseFormDefJson`; a failed import lists its problems and changes nothing.

Replace the generated settings for a type, or give new fields starting props, with `extensions`:

```tsx
const extensions: BuilderExtensions = {
  rating: { PropsEditor: RatingSettings, initialProps: { max: 5 } }, // PropsEditor gets { field, fieldType, props, onChange }
};
<FormBuilder definition={definition} onChange={setDefinition} extensions={extensions} />;
```

The built-in select uses this for its options editor. The editing functions behind the builder (`insertItem`, `moveItem`, `removeItem`, `duplicateItem`, `updateItem`, `renameItem`, `createField`, `createSection`, `createRepeat`) are exported, have no React dependency, and refuse impossible edits (unknown IDs, duplicate IDs, a section inside itself, a repeating group inside another, nesting deeper than 4 levels) with a `BuilderError`. So is `resolveDrop(definition, dragged, over, placement)`, which turns a drop into the `{ parent, index }` for `insertItem` or `moveItem`, or a refusal with a reason; drag-and-drop has no editing logic of its own. `valuePath(definition, id)` gives a field's value path as migration steps write it (`children[].name`), and `valuePathChanges(before, after)` lists the fields an edit moved to another path.

## Storing definitions and versions

A `StorageAdapter` stores definitions with an **immutable version history**: every save appends a new version and keeps the old ones, so a submission can always be shown against the exact definition it was collected with.

```ts
import { createLocalStorageStore, createMemoryStore, StorageError } from '@loom-forms/core';

const store = createLocalStorageStore({ prefix: 'my-app' }); // or createMemoryStore()

const v1 = await store.save(definition, { expectedVersion: null }); // new form → version 1
const v2 = await store.save(edited, { expectedVersion: 1 });        // based on v1 → version 2

await store.load('event');      // latest (v2)
await store.load('event', 1);   // exactly v1
await store.load('missing');    // undefined
await store.list();             // [{ id, title, latestVersion, updatedAt }]
await store.listVersions('event'); // [{ version: 1, savedAt }, { version: 2, savedAt }]
```

- `save` stores the definition as `expectedVersion + 1` (1 for a new form), whatever its own `version` says, and returns the stored copy.
- **Conflicts:** `expectedVersion` is the version the edit started from. If someone saved in between, `save` rejects with `StorageError` code `conflict` and `actualVersion`, and writes nothing, so concurrent edits are never silently overwritten.
- **Errors** are typed and never swallowed: `conflict`, `invalid` (the definition fails validation; see `issues`), `corrupt` (stored data no longer parses; stored data is treated as untrusted and re-validated on every load) and `unavailable` (quota, access denied). A missing form or version resolves to `undefined`.
- The localStorage store keeps one key per version plus an index under its prefix. Two tabs saving at the same moment can both pass the version check; use a server-backed store when that matters.
- **Cancellation:** every operation takes an optional `signal` (`store.list({ signal })`, `store.load(id, undefined, { signal })`, `store.save(def, { expectedVersion, signal })`). An aborted call rejects with the signal's reason, not a `StorageError`.

### Storing definitions on a server

`createHttpStore` is the same `StorageAdapter` over a REST backend. The backend implements the [storage HTTP contract](docs/storage-http-contract.md): five routes, `409` for conflicts, `422` for invalid definitions, and an **atomic** version check.

```ts
import { createHttpStore } from '@loom-forms/core';

const store = createHttpStore({
  baseUrl: '/api', // routes: /api/forms, /api/forms/{id}, /api/forms/{id}/versions[/{version}]
  headers: async () => ({ Authorization: `Bearer ${await getToken()}` }), // or a plain object
  // fetch: customFetch, // defaults to globalThis.fetch
});
```

- **Headers:** `headers` is called and awaited before every request, so tokens can be refreshed. The library never stores or logs them.
- **Validation and errors:** every definition the server returns is validated again. Malformed responses reject as `corrupt`; network failures and unexpected statuses reject as `unavailable`, with `status`. There are no retries or caching. The [contract](docs/storage-http-contract.md#error-mapping-in-the-client) has the full mapping.
- **Reference backend:** `createContractHandler(store, { basePath })` turns any `StorageAdapter` into a web-standard `(Request) => Promise<Response>` handler that implements the contract. It is the reference for backend implementations, and works anywhere `Request` and `Response` exist (Node 18+, Deno, Bun, workers). It does no authentication or CORS. The playground mounts it, backed by `createMemoryStore()`, on its dev server ([apps/playground/devStorageApi.ts](apps/playground/devStorageApi.ts)).

### Submissions and migrations

Store submissions yourself (`createSubmission(definition, values)` gives `{ formId, definitionVersion, values }`), then:

```tsx
const definition = await loadSubmissionDefinition(store, submission); // the version it was collected with
<Form mode="display" definition={definition} values={submission.values} />;

const { definition: latest, values } = await migrateSubmission(store, submission); // migrated to the latest version
```

A definition version can carry `migrations`: the steps that turn values collected with the **previous** version into values for this one. They are JSON, stored with the definition, applied in order across every version in between:

```json
"migrations": [
  { "op": "rename", "from": "phone", "to": "contact.phone" },
  { "op": "drop", "field": "fax" },
  { "op": "mapValues", "field": "ticket", "map": { "gold": "vip" } },
  { "op": "setDefault", "field": "guests", "value": 0 }
]
```

| Step | Effect |
| --- | --- |
| `rename` | Moves the value at `from` to `to`, overwriting `to`. Nothing happens if `from` has no value. |
| `drop` | Removes the value at `field`. |
| `mapValues` | If the value at `field` is a string that is a key of `map`, replaces it with the mapped value. |
| `setDefault` | Sets `value` at `field` only if it has no value. |

In a repeating group, a step's path can be `group[].field` to apply it to every item: `{ "op": "rename", "from": "children[].name", "to": "children[].childName" }`. A rename with `[]` must stay inside the same group.

Keys no step mentions are kept. `applyMigrations(values, steps)` and `migrateValues(values, laterVersions)` are exported for servers; a backend that migrates stored submissions must implement the table above exactly. `checkDefinition` warns about steps that write to a field the version doesn't have, or remove or move a field it still has.

## Custom field types

Register your own field types once, and they work in the editable form, the read-only view, text and markdown output, and the builder (palette, generated settings, default value). **[docs/custom-field-types.md](docs/custom-field-types.md)** walks through the contract step by step with a worked example, the playground's [address field](apps/playground/src/fields/address.tsx): an object value with its own emptiness rule, validation, multi-line text and `Display`.

```tsx
import { defaultRegistry, defineFieldType } from '@loom-forms/react';

const ratingField = defineFieldType<number | null>({
  type: 'rating',               // letters, digits, _ and -, with . or : between parts (acme:rating)
  label: 'Rating',              // the palette entry
  emptyValue: null,
  toText: (value) => (value == null ? '' : `${value} / 5`), // '' when empty: left out of text output
  Edit: RatingStars,            // a component; receives value, onChange, id, describedBy, …
});
const registry = defaultRegistry.with(ratingField);
```

- **Registration is checked.** `createRegistry` and `registry.with()` throw a `FieldTypeError` listing every problem with a type: a bad `type` name, a missing `label`, `emptyValue` or `toText`, members of the wrong kind, or the same type twice in one call. `defaultRegistry` (and `createFieldRegistry`) also check that `Edit` and `Display` are components and `labelPlacement` is valid. `checkFieldType(fieldType)` reports the core problems without throwing.
- **Replacing** a type registered earlier is allowed: that is how a design system swaps a built-in's `Edit` (below).
- Markdown always escapes `toText`, so custom types can't break the markdown output.
- **Reading other fields.** `toText`'s `context.form`, `Edit`'s `form` and `Display`'s `form` (set by `<Form mode="display">`) all give the type the rest of the form: `form.read(id)` returns another field's value if it is visible (scoped to the same repeating-group item), and `undefined` if it is hidden or unknown. `renderText`, `renderMarkdown` and the read-only view supply it too, so a computed field such as the playground's `total` shows the same number everywhere. `form` is absent when you call a member by hand, and a `Formatter` passed to `renderWith` gets finished entries, not a `form`. A computed field stores `null`: a server must not trust the key and works the figure out again. See the [total recipe](docs/custom-field-types.md#a-field-computed-from-other-fields-the-total-recipe).

## Using your own design system

There are two override points, and both can be set once with `<LoomFormsProvider>`:

1. **Field types** (registry): replace `Edit` for built-ins or register new types. Core behavior (validation, `toText`) is kept by spreading the built-in:
   ```tsx
   const registry = defaultRegistry.with({ ...textField, Edit: MyTextInput }, ratingField);
   ```
2. **Layout components**: `Root`, `FieldWrapper` (label, description, error; gets the field's `span`), `SubmitButton`, `UnknownField`, `Section` (a `<fieldset>` with a column grid), `Repeat` and `RepeatItem` (a repeating group and one item, with its heading and buttons), and `Steps`, `StepIndicator` and `StepNav` (the [wizard](#form-wizard)); for display mode `DisplayRoot`, `DisplaySection`, `DisplayRepeat`, `DisplayRepeatItem`, `DisplayList` (wraps each run of consecutive fields, a `<dl>` by default) and `DisplayField` (label and value). Replacement `Repeat` and `RepeatItem` components must keep the focus and naming contract in [docs/accessibility.md](docs/accessibility.md#repeating-groups). **Breaking:** `DisplayRoot` no longer renders the `<dl>` itself; `DisplayList` does, so `dt`/`dd` stay inside a `dl` next to sections.

```tsx
<LoomFormsProvider registry={registry} components={{ FieldWrapper: MyField, SubmitButton: MyButton }}>
  <Form definition={def} />
</LoomFormsProvider>
```

`Edit` components receive `id`, `name`, `invalid`, `required`, `disabled` and `describedBy`. Put `id` on the focusable element, because the form focuses it when submit fails. Libraries that link labels and errors themselves (like Base UI's `Field`) can ignore `describedBy`. See [apps/playground/src/adapters/baseui.tsx](apps/playground/src/adapters/baseui.tsx) for a complete Base UI adapter.

An error is shown once its field has been left. While a primary-button pointer press is in progress the mark is held, and the error appears when the press ends (after the `click`, or a short time after the pointer is released with no click). Without this, an error that appears because pressing Submit blurred the field above it would shift the layout, move the button from under the pointer and lose the click. It is applied below your components, so a replacement `FieldWrapper` or `SubmitButton` needs no space reserved for errors and no code of its own. Keyboard and programmatic blurs show their error at once, and a failed submit shows every error and moves focus as before.

## Translations and theming

**Every built-in string is replaceable.** Each package has a typed message catalog with English defaults, and you pass only the entries you want to change:

```tsx
<LoomFormsProvider messages={{ required: () => 'Pflichtfeld', submit: 'Absenden', yes: 'Ja', no: 'Nein' }}>
  <Form definition={def} />
</LoomFormsProvider>;

renderText(def, values, registry, { messages: { yes: 'Ja', no: 'Nein' } });
<FormBuilder definition={def} onChange={setDef} messages={{ undo: 'Rückgängig', redo: 'Wiederholen' }} />;
```

- **`CoreMessages`:** validation messages and the words in text output.
- **`FormMessages`:** core's, plus the submit label, empty value and placeholders.
- **`BuilderMessages`:** every label, hint and screen-reader announcement in the builder.
- **Custom types** read their own keys from `context.messages` in `toText` and `validate`, or from `useFormMessages()` in components.

See **[docs/i18n.md](docs/i18n.md)** for the catalogs, a complete German example, and what stays untranslated (the author's content and diagnostics).

**The optional stylesheets:**
- **Light and dark:** they follow the page's `color-scheme`, so a page with `color-scheme: light dark` gets dark forms when the system is dark, and `data-lf-theme="light"` or `"dark"` on any ancestor forces one.
- **Forced colors:** every state stays visible in high-contrast modes.
- **Reduced motion** is respected.
- **Right to left:** layouts mirror under `dir="rtl"`.

**[docs/theming.md](docs/theming.md)** lists every custom property, class name and data attribute. The playground has switches for the theme, text direction and a pseudo-locale that marks every built-in string as `⟦…⟧`.

## Accessibility

The default components and the builder target **WCAG 2.2 AA**. axe-core checks them in every test run, across the form, the read-only view and the builder, and the builder is fully keyboard-operable, with announced drag-and-drop. **[docs/accessibility.md](docs/accessibility.md)** covers:

- how it is tested;
- the keyboard reference;
- contrast ratios for every colour token;
- what your own `Edit`, `FieldWrapper` and other components must keep when they replace the defaults;
- known limitations;
- a VoiceOver checklist.

