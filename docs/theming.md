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

Set on each section body (and each repeating group item's body): `--lf-columns`, the column count. Set on fields that span several columns: `--lf-span`.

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
| `.lf-section-title`, `.lf-section-description`, `.lf-section-body` | Its legend, description and grid |
| `.lf-repeat` | A repeating group's `<fieldset>`, with `data-repeat` (its ID), `data-count` and `data-invalid` |
| `.lf-repeat-items` | The list of its items (absent when there are none) |
| `.lf-repeat-item` | One item, with `data-index` (from 0) |
| `.lf-repeat-item-header`, `.lf-repeat-item-title`, `.lf-repeat-item-actions` | The item's header: its heading and its buttons |
| `.lf-repeat-button` | Move up, Move down and Remove |
| `.lf-repeat-add` | The Add button |
| `.lf-announcer` | The visually hidden status region for item announcements (hidden with inline styles, so it stays hidden without the stylesheet) |
| `.lf-submit` | The submit button |

**The read-only view:**

| Selector | Element |
| --- | --- |
| `.lf-display` | The view |
| `.lf-display-list` | A `<dl>` of consecutive fields |
| `.lf-display-field` | One field, with `data-field-type` and `data-empty` |
| `.lf-display-label`, `.lf-display-value` | Its `<dt>` and `<dd>` |
| `.lf-display-section` | A section |
| `.lf-display-repeat` | A repeating group (also a `.lf-display-section`) |
| `.lf-display-repeat-item` | One item, with `data-index`; its heading is `.lf-repeat-item-title` |
| `.lf-repeat-more` | The "…and 3 more items" line past the cap |

**The builder:**

| Selector | Element |
| --- | --- |
| `.lf-builder` | The builder |
| `.lf-builder-palette`, `.lf-builder-structure`, `.lf-builder-panel`, `.lf-builder-output` | Its four areas |
| `.lf-builder-item` | An outline item, with `data-kind` (`field`, `section` or `repeat`), `data-selected`, `data-dragging`. A group's items are in its nested `.lf-builder-outline`, or its `.lf-builder-empty` when it has none |
| `.lf-builder-row` | An item's row, with `data-drop` (`before`, `after` or `inside`) and `data-drop-refused` |
| `.lf-builder-handle`, `.lf-builder-select`, `.lf-builder-row-actions` | Drag handle, select button, actions |
| `.lf-builder-drop-end` | End-of-list drop area |
| `.lf-builder-drop-status` | The status line while dragging, with `data-refused` |
| `.lf-builder-canvas[data-dragging]` | The outline while a drag is in progress |
| `.lf-builder-badge[data-severity]` | Problem count (`error` or `warning`) |
| `.lf-builder-properties`, `.lf-builder-group` | Property panel and its groups |
