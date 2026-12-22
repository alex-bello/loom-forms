# Accessibility

**Target:** [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA, for:

- the default components of `@loom-forms/react`: the edit form, the read-only view and the unknown-field placeholder;
- their optional stylesheet, in light and dark;
- `@loom-forms/builder` and its optional stylesheet.

Components you supply (field `Edit` and `Display` components, layout components, a design-system adapter) are covered only as far as they keep the contracts below.

## How it is tested

**Automated, on every `pnpm test`:** [axe-core](https://github.com/dequelabs/axe-core) checks the WCAG 2.0–2.2 A and AA rules plus its best practices in these states.

| Package | States checked |
| --- | --- |
| react | Edit form pristine; with every error showing after a failed submit; with a field shown by a condition; disabled; with an unregistered type. Read-only view with answers, empty fields and sections. Every built-in type and sections with columns are included. The date, datetime and date range fields: pristine, with errors (a missing range, one end, an end before the start), disabled, and read-only. Repeating groups pristine, with errors inside items and with the group's own error, and read-only. A stepped form without `layout` (a step shown by a condition, with errors, and read-only). Wizard layout: the first step, with errors showing after a failed Next, a later step, after a failed Submit, disabled, a step with a repeating group, a step with the `onStepComplete` failure message showing, and the step indicator on the first step, on a later step with a jump-back button, and disabled. |
| builder | Form selected (with reported problems); empty form; a field, a section, an empty section, a dropdown with its options editor, a custom type with generated settings, an unknown type, a field with problems, a repeating group, a field inside one and an empty one each selected; the note after moving a field into a group, and a refused group inside a group; a refused rename; the JSON tab and a failed import; invalid JSON in a JSON box; mid keyboard drag, with the status line and drop areas showing. A step selected, a step with problems selected, an empty step and a field inside a step selected, and the form in the standard and the wizard layout (the layout selector). |
| playground | The sample form, including the custom address and rating types, its date fields and date range, and its repeating group, with the unstyled defaults and with the Base UI adapter: pristine, with errors, and read-only; the repeating group again after adding, moving and removing items. The conditional wizard sample, with the unstyled defaults and with the Base UI adapter: the first step, and after moving on with Next. |
| support desk | The searchable scan-model combobox (closed, open with its options, filtered, with no match, inside a form) and the user picker (closed, with matches, with no match, after a failed search), each with its states. Not the file field in the app: that is covered under react above. |

**Rules switched off in jsdom,** because a single component can't satisfy them or jsdom can't evaluate them:

- `color-contrast`, `color-contrast-enhanced`: jsdom has no layout or computed colours. Checked in the browser run below.
- `region`, `landmark-one-main`, `page-has-heading-one`: page-level. The host page provides the landmarks and the top heading around a form.

**Also tested:**
- **Label in Name (WCAG 2.5.3):** every builder control with visible text has that text in its accessible name. axe checks this only in browsers, so the builder tests check it directly.
- **Heading order:** item headings in repeating groups never skip a level, including inside the builder's preview.
- **Wizard behaviour:** focus moves to the step heading and the "Step N of M: Title" announcement after Next, Back and a jump back; Next that fails focuses the first error (or a repeating group's Add button); Enter in a field acts as Next; the indicator can be operated by keyboard; and the `onStepComplete` failure message takes focus. Also in the pseudo-locale and in a right-to-left page with a custom catalog.
- **Keyboard behaviour:** adding, moving and removing items of a repeating group, with focus and announcements after each; the dropdown's "Move to…", the Preview and JSON tabs, keyboard drag and drop, focus after each action, and focus on the first invalid field after a failed submit.

**In a real browser** (the axe run, recorded for Stage 9b):
- axe 4.14.1 in Chrome against the playground: both renderers (unstyled defaults and Base UI), in light and dark.
- States: the edit form pristine and with errors, the read-only view, and the builder with the form, a field, a section, a dropdown, the rating type and the address type selected, plus its JSON tab.
- 40 runs, no violations.
- Repeating groups (Item 9a), axe 4.14.1 in Chrome: both renderers, light and dark, in edit mode pristine and with errors inside items, in the read-only view, and the builder with the group selected. 12 runs, no violations.
- Repeating groups in the builder (Item 9b), axe 4.14.1 in Chrome: both renderers, light and dark, with a group built in the builder selected, a field moved into it selected, and a field inside it selected; then, in light and dark, an empty group selected, a refused group inside a group, and the note after moving a field out of a group. 18 runs, no violations.

**By hand:** the keyboard walkthrough below, and contrast ratios worked out for every colour token (see [Colours](#colours)).

## Keyboard

| Where | Keys |
| --- | --- |
| Form | Tab and Shift+Tab move through the fields in reading order. Checkboxes toggle with Space. Enter submits. A failed submit moves focus to the first invalid field, whose error is linked with `aria-describedby`. |
| Wizard | Tab reaches the step indicator's jump-back buttons (completed steps only), then the step's fields, then Back and Next (or Submit on the last step). Enter in a field acts as Next on every step but the last. See [Wizard](#wizard) for where focus goes. |
| Repeating group | Tab reaches each item's heading buttons (Move up, Move down, Remove) before its fields, and Add after the last item. Enter or Space presses them. See [Repeating groups](#repeating-groups) for where focus goes. |
| Builder palette | Tab to an entry, Enter or Space to add it after the selected field, or at the end of the selected section or repeating group. |
| Builder outline | Tab to an item's name, Enter or Space to select it. Alt+↑ and Alt+↓ move the selected item. Its toolbar holds move up and down, "Move to…" (choose a section or repeating group, then press Move), Duplicate and Delete. Focus stays on the item after each action. |
| Searchable dropdown and user picker (sample app, [support desk](../apps/support-desk/README.md)) | Tab to the box; typing filters (dropdown) or searches after a pause (picker). ↓ and ↑ open the dropdown's list and move the highlight, wrapping; Home and End jump to the first and last option while the dropdown is open; in the picker ↓ and ↑ move through the results once they are listed. Enter chooses the highlighted option and, only then, does not submit the form (with no list open it submits); Escape closes the list and puts back the chosen label or name. Emptying the box clears the choice. |
| Drag with the keyboard | Tab to an item's handle (⠿). Space or Enter picks it up, ↑ and ↓ step through every place it can go, Space or Enter drops it, Escape cancels. Each step is announced. |
| Undo and redo | Ctrl/⌘+Z, and Shift+Ctrl/⌘+Z (or Ctrl+Y). Focus stays in the outline. |
| Preview and JSON tabs | The tab list is one Tab stop. ← and → (or Home and End) switch tabs. |

**Recorded walkthrough** (Chrome, real key presses):
- **Form:** Tab order matches the layout, through every built-in type, the address parts and the rating stars, then leaves the form; there are no traps. Every control showed a visible focus indicator. Enter on submit moved focus to "Full name", which is marked invalid, required, and described by its error.
- **Repeating group** (unstyled defaults, then Base UI): Tab from "Additional guests" reached "Add Child"; Enter added Child 1, announced "Child 1 added" and put focus in its name. Ticking "Has allergies" showed "Allergy details" for that child only. A second Add focused Child 2's name. Shift+Tab reached "Move Child 2 up" (Move down, disabled, was skipped); Enter announced "Child 2 is now Child 1" and focused the moved item's heading, because its Move up was now disabled. "Move Child 1 down" moved it back, with Byron's allergy answer still in his item. "Remove Child 2" announced "Child 2 removed" and focused the "Child 1" heading. Submitting with an empty second child focused its name, invalid and described by "This field is required"; moving that child up took both errors with it.
- **Builder:** Tab order is palette, form row, then each row's handle and name, with the selected row's toolbar after it; disabled buttons are skipped. Alt+↓ moved Email and announced "Moved Email to position 2 in section Contact details.", keeping focus on Email. ⌘Z restored it with focus kept. → on the Preview tab moved to the JSON tab and selected it.
- **Repeating groups in the builder:** from the form row, Shift+Tab reached the palette's "Repeating group"; Enter announced "Added Repeating group to the form." and put focus on the new group's row. With the group selected, Enter on "Text" announced "Added Text to repeating group Repeating group." The group's ID, title, item label and item counts were typed in its panel; minimum 5 with maximum 3 listed "minItems (5) is more than maxItems (3)" on the group, and renaming it showed the `rename` step. Picking up "I agree to the code of conduct" by its handle, ↓ announced "position 1 of 3 in repeating group Pets", and Space moved it there, announced the move, returned focus to the handle and showed the note with its `drop` step. A pointer drag of another field into the group did the same. With a group selected, the palette's "Repeating group" was refused with "A repeating group cannot go inside another repeating group", in the alert and the status. The Output panel showed the new group in Edit, Display, Text and Markdown.

## Errors and pointer presses

An error is shown once its field has been left, and it is exposed through `aria-describedby` and `aria-invalid` on the control (there is no live region for it). When focus is taken from a field by a primary-button pointer press, the error appears when the press ends instead of when it starts: otherwise it could push the Submit button out from under the pointer, and the click would land on the form and submit nothing. Nothing else changes: a blur caused by the keyboard, a script or assistive technology shows its error at once, what is announced and when is the same, and a failed submit still shows every error and focuses the first invalid control.

## Repeating groups

Each item is a `group` named by its heading ("Child 2"), and its buttons name the item ("Remove Child 2"), so a screen reader user always knows which item a button acts on. The heading can take focus (`tabindex="-1"`) but is not a Tab stop.

| After | Focus goes to | Announced (polite `status` region) |
| --- | --- | --- |
| Add | the new item's first visible control (its heading if it has none) | "Child 3 added" |
| Remove | the heading of the item that took its place, else the previous item's heading, else Add | "Child 2 removed" |
| Move up / Move down | the same button on the moved item, or the item's heading once that button is disabled (at the top or bottom) | "Child 2 is now Child 1" |
| A failed submit | the first invalid control, inside its item; Add, for too few items | the error, through `aria-describedby` |

- The live region is rendered only when the form has a repeating group, and is empty until the first action. Repeating the same action twice is still announced (the text alternates with a no-break space).
- Remove is disabled at `minItems`, Add at `maxItems`, and Move at the ends. Disabled buttons are skipped by Tab.
- Item headings are one level below the closest heading above them: `h3` in edit mode, where group and section titles are `<legend>`s, and one below the group's heading in the read-only view.
- Errors and touched state follow their item when another item is removed or moved, so an error never jumps to a different child.

## Wizard

With `layout: "wizard"` the form shows one step at a time (see [Form wizard](../README.md#form-wizard)). The current step is a `<section>` named by its heading, an `h3` under the form title's `h2`, with the description under it. The heading can take focus (`tabindex="-1"`) but is not a Tab stop.

| After | Focus goes to | Announced (polite `status` region) |
| --- | --- | --- |
| Next, Back, or a jump back from the indicator | the new step's heading | "Step 2 of 4: Title" (N counts the visible steps, from 1) |
| A failed Next | the first invalid control in the step; Add, for a repeating group with too few items | the error, through `aria-describedby` |
| A failed Submit, with the first error in an earlier step | that step's first invalid control, after the wizard shows the step | "Step 1 of 4: Title" |
| Next while a file uploads | the topmost uploading field's Cancel button | the field says to wait |
| `onStepComplete` rejects | the failure message ("This step could not be completed. Please try again."), a `role="alert"` that can take focus | the alert |
| Next on the last visible step, with a review (`<Form review>` or the definition's `review: true`) | the review heading ("Review your answers"); otherwise the first uncompleted step shows, with focus on its heading | "Review your answers before you submit" (`reviewAnnouncement`); for an uncompleted step, "Step 2 of 4: Title. Complete this step before the review" (`reviewIncompleteAnnouncement`) |
| Edit in the review, or a jump from it through the indicator | the step's heading | "Step 2 of 4: Title" |
| A valid Next on a step reached from the review, with no visible step left to complete (otherwise the first such step shows, as in the row above) | the edited step's Edit button (its `id` from `editProps`; on the built-in page, the step's own Edit button); the review heading if it is not rendered or is disabled | "Review your answers before you submit" |

- **The live region** is always rendered and visually hidden with inline styles, so it works without the stylesheet, and it is polite (`role="status"`). When an answer hides the current step, the wizard moves to a neighbouring step without moving focus or announcing it.
- **The step indicator** is an `<ol>` named "Steps" (`stepsLabel`). The current item has `aria-current="step"`. Completed steps are buttons that go back to that step, keeping values and running no validation; the current and upcoming steps are plain text, never buttons. It is not rendered when only one step is visible, and its buttons are disabled while the form is submitting, disabled, or running `onStepComplete`. Its buttons are at least 44 px high, and the step numbers are drawn by CSS counters.
- **Back and Next** are buttons: Back has `type="button"` and Next is the form's submit button, so Enter in a field works. While `onStepComplete` runs they are disabled, and so are the fields, so what was sent stays what the user sees.
- **Focus** on the step heading has a visible ring (2px, the accent colour, or `Highlight` in forced colors).
- **Heading order** holds: step heading `h3`; repeating group item headings are one level below the closest heading above them, as in [Repeating groups](#repeating-groups).
- **The review state** (`<Form review>`) is a `<section>` named by its heading, an `h3` like a step's, that can take focus and is not a Tab stop. It holds what `review` returned, followed by Back and the form's Submit. Edit buttons should be real `<button>`s with the spread `editProps(stepId)`: the `id` is how focus comes back to them, and `disabled` is true while an upload, `onStepComplete` or a submit is running. Give each Edit a name that says which step it edits ("Edit About you"), not just "Edit". The review has no item in the step indicator; there every completed step is a button, which acts as Edit. Tests run axe on the review state.
- **The built-in review page** (the definition's `review: true`, no `<Form review>`) follows the same contract. Each visible step is a `<section role="group">` named by its heading, an `h4` under the review's `h3` (a step whose title is empty is named by its ID); sections inside a step are `h5` and below, and repeating-group headings move down a level too, so heading order holds. Each step's Edit button shows "Edit" (`reviewEdit`) and is named "Edit About you" (`editStep(title)`), through a visually hidden span, so every Edit has its own name and the visible word is part of it (WCAG 2.5.3). The button is at least 44 px high and wide, and has the 2px focus ring (`Highlight` in forced colors). The answers are the read-only view's `<dl>` lists, with `reviewEmptyValue` for an unanswered field. A visible step with nothing to show (every field in it hidden) is left off the page. Tests check that the default English catalog and the German example in [i18n.md](i18n.md#wizard-messages) keep the `reviewEdit` word inside `editStep(title)`. The library can't check an app's own catalog, so a translation must keep it too. The page is a nested read-only `<Form>`: it adds no live region (the wizard's stays the only one) and its IDs are unique. Tests run axe on it, in the react package and on the playground's wizard with the default and Base UI renderers, and check the single live region, unique IDs and the focus return. A custom `ReviewStep` must spread `editProps` on a real `<button>` (the `id` is how focus comes back) and give it the accessible name `editLabel`.
- **Read-only view and standard layout:** steps are titled sections (a `<section role="group">` labelled by its heading in the read-only view, a `<fieldset>` in edit mode), with none of the above.
- **Your own components:** `Steps` must put `headingId` on the step heading with `tabIndex={-1}` (the form focuses it after a step change), name the step's region by it, and keep an element with `role="status"` mounted and rendering `announcement`. With `<Form review>` it must also render, when `review` is `true` (and `step` is `undefined`), a heading with `title` and `headingId` and the `children`, or the review has no heading to focus. `StepIndicator` must be a list (ideally an `<ol>` named by `label`) that marks the current step with `aria-current="step"`, offers a button only where `onSelect` is given, and honours `disabled`. `StepNav` must render Next as a `type="submit"` button and `submit` on the last step, and keep Back out of the submit path (`type="button"`).

## Colours

The default stylesheets meet the contrast minimums in both schemes:
- **Text:** 4.5:1, for body text, descriptions, errors and hints.
- **Input borders and focus rings:** 3:1, under WCAG 1.4.11.

| Token | Light | Dark |
| --- | --- | --- |
| `--lf-text` on `--lf-surface` | 15.8:1 | 14.4:1 |
| `--lf-muted` (descriptions) | 6.1:1 | 7.7:1 |
| `--lf-border` (input borders) | 3.3:1 | 3.6:1 |
| `--lf-accent` (focus rings) | 5.2:1 | 7.4:1 |
| `--lf-danger` (errors) | 5.6:1 | 8.0:1 |
| Submit text on `--lf-accent` | 5.2:1 | 7.8:1 |
| `--lf-builder-muted` (hints, type names) | 6.7:1 | 7.6:1 |
| `--lf-builder-error` / `--lf-builder-warning` | 6.6:1 / 4.9:1 | 8.0:1 / 10.5:1 |

If you override these tokens, keep the same minimums. The builder's 18% `--lf-builder-border` is decorative: every control it outlines also has a text label.

**Forced colors (Windows High Contrast):** see [theming.md](theming.md#forced-colors). Drop lines, the selection, refused drops, badges and focus rings all have outline, border or system-colour fallbacks.

## Contracts for your own components

Replacing a component means taking on what it did for accessibility.

**A field's `Edit` component:**
- **`id`:** put it on the focusable control (the first one, for a group). The label points there, and a failed submit focuses it.
- **`aria-describedby={describedBy}`:** links the description and error to the control. For a group of controls, put it on the first control and on each invalid one, not only on the group: VoiceOver doesn't read a group's description when focus lands inside the group.
- **State attributes:** set `aria-invalid` when `invalid`, `aria-required` when `required`, and `disabled` when `disabled`. Don't use the native `required` attribute: an empty control with it fails the browser's own constraint check, and VoiceOver announces "invalid data" before anything is typed.
- **`onBlur`:** call it when focus leaves, because errors appear after a field has been left. For a group, call it when focus leaves the group, not when it moves between the group's controls; otherwise a part is marked invalid before it is reached.
- **Several controls:** wrap them in `role="group"` named after the field, and give each control its own label. Mark only the parts that are wrong as invalid. The [address example](../apps/playground/src/fields/address.tsx) shows this.
- **Targets:** at least 24 × 24 px (WCAG 2.5.8), and a focus indicator with 3:1 contrast. If you draw focus rings with `box-shadow`, add `outline: 2px solid transparent`, so forced-colors mode, which removes shadows, still shows focus.

**`FieldWrapper`:**
- render a `<label htmlFor={controlId}>`, or a non-label element when the control is a group (as the Base UI adapter does for `select`, `rating` and `address`);
- render the description with `id={descriptionId}` and the error with `id={errorId}`;
- if you show a required mark, hide it from screen readers. The control's `aria-required` already says so.

**`Section` and `DisplaySection`:** keep the title as the group's name. The defaults render a `<fieldset>` with a `<legend>` in edit mode, and a `<section role="group">` labelled by its heading in the read-only view. An unnamed `<section>` has no role, so screen readers don't announce where it starts. A section's `span` only changes its width: DOM order, the fieldset, legend and heading stay as they are, so reading order follows the definition, and a custom component that places sections in a grid should keep that order.

**`Repeat` and `RepeatItem`:** put every ID from `ids` on its element: the form moves focus to them after Add, Remove and Move. Name each item's group by its heading (`aria-labelledby`), give the heading `tabIndex={-1}`, and render it at `headingLevel`. Keep the button labels from `labels` (they name the item), and use native `disabled` from `canRemove`, `canMoveUp`, `canMoveDown` and `canAdd`. Put the group's description and error IDs in its `aria-describedby`. The Base UI adapter in the playground shows a replacement that keeps all of this.

**`Root`:** keep `noValidate`. The library validates, reports errors next to fields and manages focus itself.

**Translations:** when a control has both visible text and an `aria-label`, the label must contain the visible text (WCAG 2.5.3). The builder catalog's `addOption` and `addOptionTo`, and `duplicate` and `duplicateItem`, are such pairs.

## Known limitations

- **Screen readers:** checked with VoiceOver only (see the checklist below). NVDA and JAWS are untested.
- **Date fields:** covered by axe and by keyboard tests (focus on a failed submit, an error shown only once focus leaves the date range, not while it moves between its two controls), but **not yet by the VoiceOver checklist**: step 27 is to be run. The native date and datetime-local controls look and are read differently between browsers and operating systems. In the Base UI adapter the range's two inputs are not bound to Base UI's `Field`, so they point at its description and error by id (tested).
- **Slider (`number` with `props.control: "slider"`):** covered by axe and by keyboard tests (unset, set, Home and End, Clear and its focus), but **not yet by the VoiceOver checklist**: step 28 is to be run. Two choices rest on that run: the visible readout is an `<output>` with `role="none"`, so a drag does not announce through its implicit live region and the spoken value comes from `aria-valuetext` ("Not set", "42", "42 points"); and Clear stays in place, disabled while the slider is unset, and returns focus to the slider.
- **File field (`file`):** covered by axe (idle, uploading, failed, done, unavailable, invalid) and by keyboard and focus tests, but **not yet by the VoiceOver checklist**: step 29 is to be run. The field is a group whose first button carries the field's id (a failed submit focuses it, and its name adds the field's label, "Choose file (Scan)"); the native file input is hidden and opened by that button. One `role="status"` region both shows and announces the state; progress is announced in tenths so it does not chatter. When a button that had focus goes away (Cancel, Remove, a finished or failed upload), focus moves to the field's first button. Submitting during an upload is refused: the same region says to wait or cancel, and focus goes to Cancel. Each refusal remounts the text inside the region (a new element, not an alternating space) so it is announced again, and progress wording keeps following after the refusal. Choosing the same refused file again (wrong type, too large, unsafe or too long name) also remounts it, and so does every new idle or failed status (uploaded, cancelled, removed, failed); the intent is that a repeated idle refusal is announced again. Whether VoiceOver announces a repeated refusal is part of step 29 and has not been confirmed yet. The bar itself is hidden from assistive technology.
- **Searchable dropdown and user picker (the support desk's custom components):** covered by axe and by keyboard, announcement and focus tests, but **not yet by the VoiceOver checklist** (no step; to be run). Both follow the ARIA 1.2 combobox pattern with a list popup: the input has `role="combobox"` and keeps focus, `aria-controls` always points at a `listbox` (hidden while there is nothing to list), `aria-activedescendant` names the highlighted option, `aria-expanded` follows the list, and a `role="status"` region that exists before its text announces "N results available", "No results" and, for the picker, "Searching…" and "The search failed. Your chosen user is unchanged." Typing never stores text: the dropdown stores an option's value and the picker the user's id, and leaving the box with other text puts the chosen label or name back. These two are an example app's code, not library components; a design-system replacement of them must keep the same markup, announcements and keys. The playground's [remote-search example](../apps/playground/src/fields/remoteSearch.tsx) follows the same pattern.
- **Wizard:** covered by axe and by keyboard, focus and announcement tests (see [How it is tested](#how-it-is-tested)), but **not yet by the VoiceOver checklist** (no step; to be run), and not by the in-browser axe run. What a screen reader reads on a step change, and the heading's focus ring in forced colors, are therefore unconfirmed. The step indicator's numbers are CSS counters, so they are not part of the list items' text.
- **Tab stops in the outline:** each row is two (its handle and its name), so long forms take many Tab presses. A tree with arrow-key navigation would shorten this.
- **The status line while dragging** is sticky at the bottom of the viewport. Near the bottom edge, it can cover the row being dragged (WCAG 2.4.11). Scrolling a little shows it.
- **Forced colors:** the CSS is in place, but the axe and keyboard runs were done without forced-colors emulation. Check with Chrome DevTools: Rendering → Emulate CSS media feature `forced-colors: active`.
- **Diagnostics:** definition problems (schema and `checkDefinition`) are English-only; see [i18n.md](i18n.md).
- **Playground examples:** the rating example puts each star in the Tab order (five stops), and the Base UI demo's dropdown highlights its active option with a background colour only. These are examples, not library components.

## VoiceOver review

The repository owner ran the checklist below on 2026-12-01 (VoiceOver on macOS). Steps 4, 6, 8, 10–14, 16 and 18 passed as written. The others led to these changes:

| Step | Found | Change |
| --- | --- | --- |
| 1 | "required" was only announced after leaving the field and coming back, which was really the error text. On the re-run, the empty field was read as "invalid data" before anything was typed | Built-in controls (and the Base UI demo's) set `aria-required` and no longer set the native `required`, whose built-in constraint check made an empty field invalid |
| 2, 3, 5 | The address and rating descriptions were read with the group, and the address's "Enter the city" was not read with the input that had focus. The descriptions were also notes for developers ("a custom field type…"), which make no sense to someone filling in the form | The examples put the description and error on the first control and on each invalid part, not on the group; the contracts above now say so. The sample form's descriptions are written for the person filling it in. On the re-run, City was read as "invalid data" after typing a street and pressing Tab: moving between parts counted as leaving the field. The address and rating now report leaving only when focus leaves the group |
| 7 | Sections in the read-only view were not announced | Titled sections are a `group` named by their heading |
| 9, 15 | The expected announcements were unclear or too strong | The steps now say what VoiceOver reads |
| 17 | The ID box kept showing `1bad` with no error on it, so the rename looked accepted | The ID box checks the format itself and is marked invalid with the reason; the refused rename is still announced |

A re-run on 2026-12-02 passed steps 1, 2, 3 and 5. In steps 7, 9, 15 and 17, VoiceOver reported "web content empty" and read nothing from the page; the same states expose their content in Chrome's accessibility tree, so those steps are to be run again in a fresh VoiceOver session.

## VoiceOver checklist

Run with VoiceOver (⌘F5) in Safari and in Chrome on macOS, using `pnpm dev`, with the playground set to Unstyled defaults and then Base UI adapter. For each step, note what VoiceOver says and whether it matches.

**Edit form:**

1. Tab to "Full name". *Expected:* its label, "required" and "edit text" are announced on the first visit, with no stray "star" and no "invalid data".
2. Tab to the address group. *Expected:* "Delivery address, group", then "Street, edit text" followed by the field's description. Each part has its own name.
3. Tab to a rating star. *Expected:* "How excited are you?, group", then "1 of 5, button" followed by the field's description.
4. Leave Full name empty and press Enter on Register. *Expected:* focus moves to Full name, which is announced as "invalid data" with "This field is required".
5. Type a street only, then submit, then Tab to City. *Expected:* "City, invalid data, edit text", then "Enter the city". The same error is read on Street.
6. Tick "Call me if the event is cancelled". *Expected:* the Phone field appears after it, and Tab reaches it.

**Read-only view:**

7. Switch to Display, then read on from the View switch with VO+→. The read-only view has nothing to Tab to; VO+⌘H jumps to its "Event registration" heading. *Expected:* each label is read before its answer. Each section is announced as a group with its title, as in edit mode, and its title is also a heading. Unanswered fields read "—".

**Builder** (Builder mode):

8. Tab to the palette's "Text" and press Enter. *Expected:* "Added Text to …" is announced.
9. Tab to an item's name and press Space. *Expected:* before: "Email Text · contact.email, toggle button". After Space: "selected" is added, and Tab then reaches the item's toolbar ("Actions for Email, toolbar").
10. Press Alt+↓. *Expected:* "Moved … to position … in …", with focus still on the item.
11. In "Move to…", choose a section; nothing should happen yet. Then press Move. *Expected:* the item moves and is announced.
12. Tab to a handle and press Space, then ↓ three times, then Space. *Expected:* the instructions are read on the handle; each step reads "Name: position x of y in …"; the drop reads "Moved …".
13. Repeat with Escape instead of the final Space. *Expected:* "Cancelled. … stays where it was."
14. Drag a section onto one of its own fields with the keyboard. *Expected:* "… cannot go here: A section cannot go inside itself or a section inside it."
15. On the Preview tab, press →. *Expected:* "JSON, selected, tab, 2 of 2". Focus stays on the tab: VoiceOver reads the panel only when you move into it (Tab, or VO+→), where it is announced as "JSON, tab panel".
16. Paste `{"id": 3}` and press Import pasted JSON. *Expected:* the error and its list of problems are announced.
17. Select a field, change its ID to `1bad`, and Tab away. *Expected:* "ID not changed: …" is announced, the ID box is marked invalid with "Use letters, digits and underscores…" read with it, and the outline still shows the old ID.

**Then, in Chrome DevTools** with `forced-colors: active`:

18. In both the form and the builder, check that the focus rings, input borders, selected row, drop line, refused-drop outline and badges are all visible.

**Repeating groups** (edit form, then Display):

19. Tab to "Add Child" in "Children attending" and press Enter. *Expected:* "Child 1 added" is announced, and focus is on "Child's name" in the new item, read with its group "Child 1".
20. Add a second child, Shift+Tab to "Move Child 2 up" and press Enter. *Expected:* "Child 2 is now Child 1", with focus on the moved item's heading (its Move up button is now disabled).
21. Tab to "Remove Child 2" and press Enter. *Expected:* "Child 2 removed", with focus on the "Child 1" heading.
22. Leave a child's name empty and submit. *Expected:* focus moves to that child's name, read as "invalid data" with "This field is required".
23. Switch to Display. *Expected:* "Children attending" is a group with its heading, and each child is a group named "Child 1", "Child 2", with the answers read under it.

**Repeating groups in the builder** (Builder mode):

24. Select the form row, Tab back to the palette's "Repeating group" and press Enter, then press Enter on "Text". *Expected:* "Added Repeating group to the form.", then "Added Text to repeating group Repeating group."; the outline reads the group's row as "Repeating group · repeat1".
25. Drag "Full name" into the group with the keyboard. *Expected:* a step reads "Full name: position … in repeating group …", the drop reads "Moved Full name to position … in repeating group …", and VO+→ from the panel's heading reaches the note naming `name → repeat1[].name`.
26. With the group selected, press Enter on the palette's "Repeating group". *Expected:* "Not done: A repeating group cannot go inside another repeating group" is announced.

**Dates** (edit form, sample form's Travel section, both renderers):

27. Tab to "Hotel nights". *Expected:* the group is read as "Hotel nights", then "Start date" with the field's description ("First and last night, if we are booking your room."). Pick a start date only, Tab to "End date", and Tab on past it. *Expected:* no error is shown while focus is between the two controls, and "Enter both a start date and an end date" is shown once it has left the group. Press Submit. *Expected:* focus moves to "Start date", read as "invalid data" with that message; Tab to "End date": read as "invalid data" with the same message. Then pick an end date before the start. *Expected:* "The end date must not be before the start date" is read with either control.

**Slider** (edit form, sample form's "Rate the venue" and "Music volume", both renderers):

28. Tab to "Rate the venue". *Expected:* read as a slider named "Rate the venue" with its description, and "Not set" as its value. Press Right Arrow. *Expected:* the value is read as "2 points" and the readout shows it. Press Home, then End. *Expected:* "1 points" and "100 points". Tab to "Clear" and press Enter. *Expected:* focus returns to the slider and it is read as "Not set". Then, with it unset, press Home. *Expected:* "1 points" (an unset slider has no change event, so this is set by the key itself). Submit with the field required (add `"required": true` in the JSON editor) and unset. *Expected:* focus moves to the slider, read as "invalid data" with "This field is required".

**File upload** (edit form, sample form's "Badge photo", both renderers; use the Fake uploader switch for step 29):

29. Tab to "Badge photo". *Expected:* read as "Choose file (Badge photo)", a button, with its description. Press Space and pick an image. *Expected:* "Uploading ada.png…" and then progress in tenths is announced, and focus is on "Cancel" while it runs. When it finishes: "Uploaded ada.png (2 KB)" is announced and focus is on "Replace". Tab to "Remove ada.png" and press Enter. *Expected:* "Removed ada.png" is announced and focus returns to "Choose file". Pick a text file. *Expected:* the accepted-types message is announced. Pick the same text file again. *Expected:* the accepted-types message is announced a second time; if VoiceOver stays silent, record that with step 29 and the browser. Start an upload (Succeeds, or slow) and press Submit. *Expected:* "Wait for ada.png to finish uploading, or cancel it, before submitting" is announced and focus is on "Cancel". Press Submit a second time. *Expected:* the wait message is announced again; if silent, record that. Switch the uploader to Fails and pick an image. *Expected:* the failure is announced and focus is on "Retry".

Record any finding with its step number. Fix it, or add it to the known limitations with the reason.
