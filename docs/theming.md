# Theming

The default components carry no styles of their own. Two optional stylesheets give them a minimal look:

```ts
import '@loom-forms/react/styles.css';   // forms and the read-only view
import '@loom-forms/builder/styles.css'; // the builder's layout
```

You can restyle at three levels, from lightest to heaviest:

1. **Override the custom properties** below. Every colour, gap and radius the stylesheets use is one.
2. **Write your own CSS** against the stable class names and `data-*` attributes.
3. **Replace the components**: field `Edit` components through the registry, and layout components through `components` (see "Using your own design system" in the README). The stylesheets then don't apply to what you replaced.

## Custom properties

Set them on the element itself, or on any ancestor of it, for example `.my-app .lf-form { --lf-accent: #0a7; }`.

### `@loom-forms/react` (on `.lf-form` and `.lf-display`)

| Property | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--lf-gap` | `1rem` | | Space between fields and in section grids |
| `--lf-radius` | `6px` | | Inputs and the submit button |
| `--lf-text` | `#1f2328` | `#e6e8eb` | Text |
| `--lf-muted` | `#59636e` | `#a3acb9` | Descriptions, empty values, display labels |
| `--lf-border` | `#868e98` | `#6b7280` | Input borders (at least 3:1 against the surface, WCAG 1.4.11) |
| `--lf-surface` | `#ffffff` | `#16191d` | Input backgrounds |
| `--lf-accent` | `#2563eb` | `#7aa7ff` | Focus rings, checkboxes, the submit button |
| `--lf-on-accent` | `#ffffff` | `#0b1220` | Text on the submit button |
| `--lf-danger` | `#c62828` | `#ff8f87` | Errors, the required mark, invalid borders |

Set on each section body (and each repeating group item's body, and each wizard step's body, from the step's `columns`), and, when the definition sets `columns` above 1, on the form body (`.lf-form-body`) and on each read-only `.lf-display-list`: `--lf-columns`, the column count. Set on fields and on sections that span several columns (edit wrappers, `.lf-display-field`, `.lf-section` and `.lf-display-section`): `--lf-span`. A section without a `span` gets its parent's column count, so it takes a full row; inside every container `--lf-span` is reset to 1, so a section's span never reaches its children. The same 30rem container collapse as for sections applies (a container is size-contained, so give a form in a shrink-to-fit parent such as an inline-block or an auto-width flex item a width, and note that it becomes the containing block for `position: fixed` descendants such as a custom field's popup); the form (`.lf-form[data-columns]`) and the display root, sections and group items with `data-columns` are the containers, and on the built-in review page each step (`.lf-review-step`) is one too, so a step's answers (`.lf-review-step-body[data-columns]`) collapse whatever `Steps` wraps the review in.

### `@loom-forms/builder` (on `.lf-builder`)

| Property | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--lf-builder-border` | 18% of the text colour | | Row, palette and panel borders |
| `--lf-builder-muted` | 64% between the system text and background colours (`CanvasText`, `Canvas`) | | Hints, metadata, type names |
| `--lf-builder-accent` | `#2563eb` | `#7aa7ff` | Selection, the drop line, focus rings, the active tab |
| `--lf-builder-error` | `#b42318` | `#ff8f87` | Errors, refused drops |
| `--lf-builder-warning` | `#9a6700` | `#f2c14e` | Warnings |
| `--lf-builder-on-badge` | `#ffffff` | `#16191d` | Text on problem badges |
| `--lf-builder-surface` | `Canvas` | | The drop status line and the drag chip |
| `--lf-builder-repeat-rule` | 40% of the text colour | | The double rule beside a repeating group's items, and the stacked edge on its row |
| `--lf-builder-gap` | `16px` | | Space between the builder's columns |

The builder's text colour and font come from the page.

## Laying out spans with Tailwind

A definition's `columns` and each field's `span` reach your components as numbers (`FormRootProps.columns`, `SectionProps.columns` (a step's `columns` in a standard layout), `SectionProps.span` and `DisplaySectionProps.span` (the section's `span`, or its parent's full width, clamped to the parent's `columns`; a custom `Section` that ignores it takes one column of a multi-column parent), `StepsProps.columns` (the wizard's current step), `FieldWrapperProps.span`, and `DisplayRootProps.columns`, `DisplayListProps.columns`, `DisplayFieldProps.span` in display mode). Map them to utility classes in your own layout components and pass those as `<Form components>`. The support-desk sample app does this with Tailwind v4: see [`formLayout.tsx`](../apps/support-desk/src/client/formLayout.tsx).

```tsx
// Full literal strings: Tailwind finds classes by scanning source text, so `col-span-${n}` would never be generated.
const GRID = { 1: 'grid-cols-1', 2: 'grid-cols-1 @min-[30rem]:grid-cols-2', 3: 'grid-cols-1 @min-[30rem]:grid-cols-3', 4: 'grid-cols-1 @min-[30rem]:grid-cols-4' };
const SPAN = { 1: '@min-[30rem]:col-span-1', 2: '@min-[30rem]:col-span-2', 3: '@min-[30rem]:col-span-3', 4: '@min-[30rem]:col-span-4' };
const clamp = (n: number) => Math.min(4, Math.max(1, Math.trunc(n) || 1)) as 1 | 2 | 3 | 4;

const components: Partial<FormComponents> = {
  // A container can't query itself, so the grid sits inside an @container element.
  Root: ({ columns, children, ...rest }) => (
    <div className="@container">
      <defaultComponents.Root {...rest} columns={1}>
        <div className={`grid gap-4 ${GRID[clamp(columns)]}`}>{children}</div>
      </defaultComponents.Root>
    </div>
  ),
  FieldWrapper: (props) => (
    <div className={`min-w-0 ${SPAN[clamp(props.span)]}`}>
      <defaultComponents.FieldWrapper {...props} />
    </div>
  ),
  SubmitButton: (props) => (
    <div className="col-span-full">
      <defaultComponents.SubmitButton {...props} />
    </div>
  ),
};
```

Also override `Section` (a fieldset with its own `@container` and grid, taking a `col-span-N` class from its clamped `span`: its `SectionProps.span` is its parent's full width unless the section sets a `span`), `Repeat` (wrapped in `col-span-full`), and in display mode `DisplayRoot` (a grid of the form's columns when there are several), `DisplayList` (a `<dl>` grid taking `col-span-full`), `DisplayRepeat` (wrapped in `col-span-full`, like `Repeat`), `DisplaySection` (taking its `DisplaySectionProps.span`) and `DisplayField` (which carries the span class itself, so the `<dt>` and `<dd>` stay direct children of one grid item). Pass `columns={1}` to the default `Root` and `DisplayRoot` so they don't add the library's own grid as well.

The `@min-[30rem]:` variants collapse to one column below 30rem of the nearest `@container`, the same rule as the library's stylesheet. Keep the label, description and error inside the default `FieldWrapper`, so their `id`s and `aria-describedby` wiring stay the library's.

**The cascade gotcha.** Tailwind v4 puts its utilities in `@layer utilities`, and CSS outside any layer beats every layer, whatever the specificity. The library's stylesheet is not layered, so any of its rules that set the same property win over a Tailwind class on the same element. The ones that matter are `.lf-section-body` and `.lf-form-body` (they set `grid-template-columns` and `grid-column: span var(--lf-span)` on their children) and `.lf-display-list` (`display` and `gap`). Don't put those classes on elements you lay out with Tailwind. Use your own elements for the grids, as above.

Where the library still lays your components out (a repeating group's item body is its own `.lf-section-body` grid), also set `--lf-span` on the grid item, as `formLayout.tsx` does, so its rule applies your span. This holds for a `Section` too: a wizard step's body is the library's `.lf-section-body` grid, so a spanned section must set `--lf-span` as well as its Tailwind class.

`--lf-span` inherits, so reset it (to `1`) on any container of your own that holds items without their own `--lf-span`.

The same goes for a component library's `Section` that has its own class (the playground's Base UI adapter): its section would otherwise fall under the library's `span var(--lf-span, 1)` rule and take one column, so set `--lf-span` to `span` on it (the adapter also sets its own `--bui-span`, for its own grids).

The same applies to your own unlayered CSS: write the span in a Tailwind class or in unlayered CSS, not both.

Import `tailwindcss` before the library's stylesheet so ties between unlayered rules go to the library and your app CSS.

Tailwind's reset (preflight) is in `@layer base`, so your own unlayered rules and the library's styles win over it, but it still removes the browser's default heading sizes, margins, list styles and link underlines, and changes the look of form controls. Check your pages, and restore what you relied on in your own CSS.

## Light and dark

Each colour is written as `light-dark(light, dark)`, so forms and the builder follow the **page's** `color-scheme`, not the operating system directly:

- **A page that declares `color-scheme: light dark`** (on `:root`, say) gets the dark colours when the system is dark, and native controls match.
- **A page that declares nothing** stays light, so a light-only site never gets light text on its white background.
- **`data-lf-theme="light"` or `data-lf-theme="dark"`** on any ancestor, or on `<html>`, forces one scheme for everything inside it.

```html
<html data-lf-theme="dark">          <!-- everything dark -->
<div data-lf-theme="light">…</div>   <!-- this part light, whatever the page is -->
```

`light-dark()` needs Chrome or Edge 123, Firefox 120 or Safari 17.5. Older browsers ignore those colours, and text falls back to the page's colour.

## Forced colors

In forced-colors mode (Windows High Contrast and similar), the system replaces colours and removes backgrounds and shadows. The stylesheets keep every state visible:

- **Submit button:** gets a border.
- **Invalid inputs:** get a thicker dashed border.
- **Repeating groups:** each item is outlined, the buttons get system button colours (`GrayText` when disabled), and a group with too few or too many items gets a dashed border on its Add button.
- **Builder:**
  - the drop line is drawn in the system's highlight colour;
  - the selected row and an "inside" drop target are outlined in it;
  - a refused drop has a dashed outline;
  - badges and the active tab get borders;
  - a repeating group keeps its double rule (a border), while the stacked edge on its row (a shadow) is dropped; its row still names it "Repeating group".
- **Focus rings** are outlines, which forced colors keep.

## Reduced motion

The stylesheets have no animations. Under `prefers-reduced-motion: reduce` they turn off any transitions and smooth scrolling inside forms and the builder, including any you add, and dnd-kit's drop animation is already off.

## Right to left

Set `dir="rtl"` on the page or a container. The stylesheets use logical properties (`margin-inline-start`, `border-inline-start`, `text-align: start`), so labels, nested sections in the builder's outline, the selection marker and badges mirror. Drop lines are horizontal, so they work in either direction.

## Wizard

The wizard (`layout: "wizard"`) is styled by `@loom-forms/react/styles.css` and needs no new custom properties: it uses `--lf-gap`, `--lf-radius`, `--lf-text`, `--lf-muted`, `--lf-border`, `--lf-surface`, `--lf-accent`, `--lf-on-accent` and `--lf-danger` from the table above. Its classes are listed under [Class names](#class-names-and-data-attributes).

- **Layout:** `.lf-steps` is a grid with `--lf-gap` between the indicator's step and the fields; the step is a container (`container-type: inline-size`), so its section grids collapse as in sections. The indicator wraps onto several lines. The nav row is flex, with the submit button pushed to the end of the row.
- **Indicator:** a numbered circle (`--lf-border` outline) before each title. The current step (`data-state="current"`) gets bold `--lf-text` and a filled `--lf-accent` circle with `--lf-on-accent` text; other steps are `--lf-muted`. Completed steps are underlined buttons, at least 44 px high.
- **Focus:** the step heading and the indicator and nav buttons get a 2px `--lf-accent` outline when focused with the keyboard. The failure message uses `--lf-danger`.
- **Light and dark:** every colour comes from the properties above, so the wizard follows `color-scheme` and `data-lf-theme` like the rest of the form (see [Light and dark](#light-and-dark)).
- **Forced colors:** the step circles get `ButtonText` borders and the current step's circle is `Highlight` with `HighlightText`; completed steps are `LinkText` (`GrayText` when disabled); Back gets a `ButtonText` border (`GrayText` when disabled); the failure message gets a dashed border; and the focus ring on the heading is `Highlight`. Next is the submit button, so it gets the submit button's border.
- **Right to left:** the circle's margin is `margin-inline-end`, so the indicator and the nav mirror.
- **Review state:** with `<Form review>`, the default `Steps` renders the review as `.lf-step.lf-review`, so it looks like a step and needs no styles of its own; style the content you return from `review` yourself. A custom `Steps` that ignores `StepsProps.review` renders no review heading (and no `children`) in the review state, so the review is empty and focus has nowhere to go: render `title` under `headingId`, and `children`, when `review` is `true`. The library does not warn about it. While `review` is true, `StepsProps.step` is `undefined` and `StepsProps.index` is 0, so don't show a "Step N of M" count then.
- **Built-in review page:** with the definition's `review: true` (and no `<Form review>`), the review state holds a read-only view (`.lf-display`) of the answers, one `.lf-review-step` per visible step. It needs no new custom properties: the view inside the page (`.lf-review-page .lf-display`) takes the form's `--lf-*` values (it inherits them rather than resetting them, as a standalone `.lf-display` does), so a theme set on the form reaches it. A read-only view that your own `review` returns is not inside `.lf-review-page`, so it keeps the standalone defaults as before. Each step has a `--lf-border` rule above it, a header row (`.lf-review-step-header`, flex, wrapping) with the step heading and the Edit button (`.lf-review-edit`: `--lf-accent` text on `--lf-surface`, a `--lf-border` outline, at least 44 px, and the 2px `--lf-accent` focus ring), then the description and the answers. Light and dark follow `color-scheme` like the rest of the form. In forced colors the rule is `CanvasText`, the button gets a `ButtonText` border and text (`GrayText` when disabled) and its focus ring is `Highlight`. In right-to-left pages the header row mirrors: the button stays at the end of the row, which is the left edge. Below 30rem a step with `columns` above 1 shows its answers in one column, like a display section. To change the markup, replace `ReviewStep` in `components`.
- **Builder:** a step's outline row is bold like a section's (`.lf-builder-item[data-kind="step"]`). The layout selector uses the builder's normal form styles.

## Class names and data attributes

These are stable, and you can style against them.

**Forms (`@loom-forms/react`):**

| Selector | Element |
| --- | --- |
| `.lf-form` | The `<form>` |
| `.lf-title`, `.lf-form-description` | Form title and description |
| `.lf-field` | One field's wrapper, with `data-field-type`, `data-invalid`, `data-required`, `data-disabled` |
| `.lf-label`, `.lf-required`, `.lf-description`, `.lf-error` | Its label, required mark, description and error |
| `.lf-inline` | Label and control side by side (checkboxes) |
| `.lf-input`, `.lf-textarea`, `.lf-select`, `.lf-checkbox` | Built-in controls (the date and datetime fields use `.lf-input`) |
| `.lf-date-range`, `.lf-date-range-part`, `.lf-date-range-label` | A date range's group, each of its two controls with its label, and that label |
| `.lf-unknown` | Placeholder for an unregistered type |
| `.lf-section` | A section, with `data-section` (its ID) and `data-columns` |
| `.lf-section-title`, `.lf-section-description`, `.lf-section-body` | Its legend, description and grid. A repeating group directly inside the grid (a section's or step's) takes a full row; a section spans its `--lf-span` columns |
| `.lf-form-body` | With form-level `columns` above 1: the grid holding the form's items (the form has `data-columns`). Sections (by their `--lf-span`, a full row by default), repeating groups, the submit button and `.lf-announcer` take a full row |
| `.lf-repeat` | A repeating group's `<fieldset>`, with `data-repeat` (its ID), `data-count` and `data-invalid` |
| `.lf-repeat-items` | The list of its items (absent when there are none) |
| `.lf-repeat-item` | One item, with `data-index` (from 0) |
| `.lf-repeat-item-header`, `.lf-repeat-item-title`, `.lf-repeat-item-actions` | The item's header: its heading and its buttons |
| `.lf-repeat-button` | Move up, Move down and Remove |
| `.lf-repeat-add` | The Add button |
| `.lf-steps` | The wizard's current step and its live region (the live region is `.lf-announcer`) |
| `.lf-step` | The current step's `<section>`, with `data-step` (its ID) and, when the step sets `columns` above 1, `data-columns`. Its `.lf-section-body` is the grid (`--lf-columns`); it collapses to one column below 30rem like a section |
| `.lf-step-title` | Its heading (an `h3`, focused after a step change) |
| `.lf-review` | With `<Form review>`, the review state's `<section>` (also `.lf-step`, with `data-review`). Its heading is `.lf-step-title` |
| `.lf-review-body` | What `review` returned, or the built-in review page, under the review heading |
| `.lf-review-page` | The built-in review page (`review: true` in the definition), inside `.lf-review-body`: a wrapper around its read-only view |
| `.lf-review-step` | On the built-in review page (`review: true` in the definition), one visible step's `<section role="group">` (also `.lf-display-section`), with `data-step` (its ID) |
| `.lf-review-step-header`, `.lf-review-step-title` | Its header row, and its heading (an `h4`, also `.lf-section-title`) |
| `.lf-review-edit` | The step's Edit button |
| `.lf-review-step-body` | The step's answers; with step `columns` above 1 it has `data-columns` and is a `--lf-columns` grid |
| `.lf-step-indicator` | The step indicator's `<ol>` (only when more than one step is visible) |
| `.lf-step-indicator-item` | One step in it, with `data-state` (`completed`, `current` or `upcoming`). Its number is drawn with a CSS counter |
| `.lf-step-indicator-button`, `.lf-step-indicator-label` | A completed step (a button that jumps back) and any other step (plain text) |
| `.lf-step-nav` | The row holding Back, and Next or Submit |
| `.lf-step-back`, `.lf-step-next` | Back and Next (Next is also `.lf-submit`) |
| `.lf-step-error` | The message shown when `onStepComplete` fails (`role="alert"`) |
| `.lf-announcer` | The visually hidden status region for item announcements (hidden with inline styles, so it stays hidden without the stylesheet) |
| `.lf-submit` | The submit button |

**The read-only view:**

| Selector | Element |
| --- | --- |
| `.lf-display` | The view |
| `.lf-display-list` | A `<dl>` of consecutive fields |
| `.lf-display-field` | One field, with `data-field-type` and `data-empty` |
| `.lf-display-label`, `.lf-display-value` | Its `<dt>` and `<dd>` |
| `.lf-display-section` | A section, or a step (a stepped form's steps are sections in the read-only view and in the standard layout, where edit mode uses `.lf-section`) |
| `.lf-display-repeat` | A repeating group (also a `.lf-display-section`) |
| `.lf-display-repeat-item` | One item, with `data-index`; its heading is `.lf-repeat-item-title` |
| `.lf-repeat-more` | The "…and 3 more items" line past the cap |

**The builder:**

| Selector | Element |
| --- | --- |
| `.lf-builder` | The builder |
| `.lf-builder-palette`, `.lf-builder-structure`, `.lf-builder-panel`, `.lf-builder-output` | Its four areas |
| `.lf-builder-item` | An outline item, with `data-kind` (`field`, `section`, `step` or `repeat`), `data-selected`, `data-dragging`. A group's items are in its nested `.lf-builder-outline`, or its `.lf-builder-empty` when it has none |
| `.lf-builder-row` | An item's row, with `data-drop` (`before`, `after` or `inside`) and `data-drop-refused` |
| `.lf-builder-handle`, `.lf-builder-select`, `.lf-builder-row-actions` | Drag handle, select button, actions |
| `.lf-builder-drop-end` | End-of-list drop area |
| `.lf-builder-drop-status` | The status line while dragging, with `data-refused` |
| `.lf-builder-canvas[data-dragging]` | The outline while a drag is in progress |
| `.lf-builder-badge[data-severity]` | Problem count (`error` or `warning`) |
| `.lf-builder-properties`, `.lf-builder-group` | Property panel and its groups |
