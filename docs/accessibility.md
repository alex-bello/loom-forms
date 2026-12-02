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
| react | Edit form pristine; with every error showing after a failed submit; with a field shown by a condition; disabled; with an unregistered type. Read-only view with answers, empty fields and sections. Every built-in type and sections with columns are included. |
| builder | Form selected (with reported problems); empty form; a field, a section, an empty section, a dropdown with its options editor, a custom type with generated settings, an unknown type and a field with problems each selected; a refused rename; the JSON tab and a failed import; invalid JSON in a JSON box; mid keyboard drag, with the status line and drop areas showing. |
| playground | The sample form, including the custom address and rating types, with the unstyled defaults and with the Base UI adapter: pristine, with errors, and read-only. |

**Rules switched off in jsdom,** because a single component can't satisfy them or jsdom can't evaluate them:

- `color-contrast`, `color-contrast-enhanced`: jsdom has no layout or computed colours. Checked in the browser run below.
- `region`, `landmark-one-main`, `page-has-heading-one`: page-level. The host page provides the landmarks and the top heading around a form.

**Also tested:**
- **Label in Name (WCAG 2.5.3):** every builder control with visible text has that text in its accessible name. axe checks this only in browsers, so the builder tests check it directly.
- **Keyboard behaviour:** the dropdown's "Move to…", the Preview and JSON tabs, keyboard drag and drop, focus after each action, and focus on the first invalid field after a failed submit.

**In a real browser** (the axe run, recorded for Stage 9b):
- axe 4.14.1 in Chrome against the playground: both renderers (unstyled defaults and Base UI), in light and dark.
- States: the edit form pristine and with errors, the read-only view, and the builder with the form, a field, a section, a dropdown, the rating type and the address type selected, plus its JSON tab.
- 40 runs, no violations.

**By hand:** the keyboard walkthrough below, and contrast ratios worked out for every colour token (see [Colours](#colours)).

## Keyboard

| Where | Keys |
| --- | --- |
| Form | Tab and Shift+Tab move through the fields in reading order. Checkboxes toggle with Space. Enter submits. A failed submit moves focus to the first invalid field, whose error is linked with `aria-describedby`. |
| Builder palette | Tab to an entry, Enter or Space to add it after the selection. |
| Builder outline | Tab to an item's name, Enter or Space to select it. Alt+↑ and Alt+↓ move the selected item. Its toolbar holds move up and down, "Move to…" (choose a section, then press Move), Duplicate and Delete. Focus stays on the item after each action. |
| Drag with the keyboard | Tab to an item's handle (⠿). Space or Enter picks it up, ↑ and ↓ step through every place it can go, Space or Enter drops it, Escape cancels. Each step is announced. |
| Undo and redo | Ctrl/⌘+Z, and Shift+Ctrl/⌘+Z (or Ctrl+Y). Focus stays in the outline. |
| Preview and JSON tabs | The tab list is one Tab stop. ← and → (or Home and End) switch tabs. |

**Recorded walkthrough** (Chrome, real key presses):
- **Form:** Tab order matches the layout, through every built-in type, the address parts and the rating stars, then leaves the form; there are no traps. Every control showed a visible focus indicator. Enter on submit moved focus to "Full name", which is marked invalid, required, and described by its error.
- **Builder:** Tab order is palette, form row, then each row's handle and name, with the selected row's toolbar after it; disabled buttons are skipped. Alt+↓ moved Email and announced "Moved Email to position 2 in section Contact details.", keeping focus on Email. ⌘Z restored it with focus kept. → on the Preview tab moved to the JSON tab and selected it.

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

**`Section` and `DisplaySection`:** keep the title as the group's name. The defaults render a `<fieldset>` with a `<legend>` in edit mode, and a `<section role="group">` labelled by its heading in the read-only view. An unnamed `<section>` has no role, so screen readers don't announce where it starts.

**`Root`:** keep `noValidate`. The library validates, reports errors next to fields and manages focus itself.

**Translations:** when a control has both visible text and an `aria-label`, the label must contain the visible text (WCAG 2.5.3). The builder catalog's `addOption` and `addOptionTo`, and `duplicate` and `duplicateItem`, are such pairs.

## Known limitations

- **Screen readers:** checked with VoiceOver only (see the checklist below). NVDA and JAWS are untested.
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

Record any finding with its step number. Fix it, or add it to the known limitations with the reason.
