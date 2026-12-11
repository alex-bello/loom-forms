import {
  defaultComponents,
  type DisplayFieldProps,
  type DisplayListProps,
  type DisplayRepeatProps,
  type DisplayRootProps,
  type DisplaySectionProps,
  type FieldWrapperProps,
  type FormComponents,
  type FormRootProps,
  type RepeatProps,
  type SectionProps,
  type SubmitButtonProps,
  type UnknownFieldProps,
} from '@loom-forms/react';
import { useId, type CSSProperties } from 'react';

/*
 * Lays a form's `columns` and each field's `span` out with Tailwind v4 classes,
 * in edit and display modes. Pass `formLayoutComponents` as `<Form components>`.
 *
 * Tailwind finds classes by scanning source text, so a class built from a
 * variable (`grid-cols-${n}`) never reaches the stylesheet. Every class here is
 * a full literal string in a lookup map, and the index is clamped to 1–4 first,
 * so a definition can never pick a class that is not listed.
 *
 * The `@min-[30rem]:` variants are container queries: one column below 30rem
 * of the nearest `@container` ancestor, the same rule the library's own
 * stylesheet uses. A container cannot query itself, so each grid sits inside
 * an `@container` element.
 */

/** `grid-template-columns` for a container of N columns. */
const GRID_COLUMNS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 @min-[30rem]:grid-cols-2',
  3: 'grid-cols-1 @min-[30rem]:grid-cols-3',
  4: 'grid-cols-1 @min-[30rem]:grid-cols-4',
};

/** `grid-column` for an item spanning N columns (one column when narrow). */
const COLUMN_SPAN: Record<number, string> = {
  1: '@min-[30rem]:col-span-1',
  2: '@min-[30rem]:col-span-2',
  3: '@min-[30rem]:col-span-3',
  4: '@min-[30rem]:col-span-4',
};

/** A whole number from 1 to 4; anything else (0, 2.5, NaN, 9) is brought into that range. */
export function clampColumns(value: number): 1 | 2 | 3 | 4 {
  if (!Number.isFinite(value)) return 1;
  return Math.min(4, Math.max(1, Math.trunc(value))) as 1 | 2 | 3 | 4;
}

export const gridColumnsClass = (columns: number): string => GRID_COLUMNS[clampColumns(columns)]!;
export const columnSpanClass = (span: number): string => COLUMN_SPAN[clampColumns(span)]!;

const GAP = 'gap-4';

/**
 * Also set `--lf-span` for the one place the library lays out our items: a repeating group's
 * item body is the library's own `.lf-section-body` grid, whose unlayered rule beats the
 * (layered) `col-span-*` class and reads this property instead.
 */
const spanVariable = (span: number): CSSProperties => ({ '--lf-span': clampColumns(span) }) as CSSProperties;

const Base = defaultComponents;

/** Edit mode: the library's `<form>` inside a container, with the items in a Tailwind grid. */
function Root({ columns, children, ...rest }: FormRootProps) {
  return (
    <div className="@container">
      {/* columns={1}: the default would add its own `.lf-form-body` grid, which we replace. */}
      <Base.Root {...rest} columns={1}>
        <div className={`grid ${GAP} ${gridColumnsClass(columns)}`}>{children}</div>
      </Base.Root>
    </div>
  );
}

/** A grid item: the default wrapper, so label, description, error and `aria-describedby` stay the library's. */
function FieldWrapper(props: FieldWrapperProps) {
  return (
    <div className={`min-w-0 ${columnSpanClass(props.span)}`} style={spanVariable(props.span)}>
      <Base.FieldWrapper {...props} />
    </div>
  );
}

function UnknownField(props: UnknownFieldProps) {
  return (
    <div className={`min-w-0 ${columnSpanClass(props.span)}`} style={spanVariable(props.span)}>
      <Base.UnknownField {...props} />
    </div>
  );
}

function SubmitButton(props: SubmitButtonProps) {
  return (
    <div className="col-span-full">
      <Base.SubmitButton {...props} />
    </div>
  );
}

/** A repeating group takes a full row; its items are laid out by the library. */
function Repeat(props: RepeatProps) {
  return (
    <div className="col-span-full min-w-0">
      <Base.Repeat {...props} />
    </div>
  );
}

/**
 * A fieldset with a legend and its own grid. It avoids `.lf-section` and `.lf-section-body`,
 * whose unlayered rules would override this grid's Tailwind classes. It is a container too,
 * so its children collapse by its width, not the form's.
 */
function Section({ section, title, description, columns, span, children }: SectionProps) {
  const body = (
    <>
      {description && <p className="lf-section-description">{description}</p>}
      <div className={`grid ${GAP} ${gridColumnsClass(columns)}`}>{children}</div>
    </>
  );
  // `span` is the section's own, clamped by the library to its parent's columns; a section without one gets the
  // parent's full width. It is also set as `--lf-span`: the library's own grid (a wizard step's body) places items by it.
  const className = `${columnSpanClass(span)} @container m-0 min-w-0 border-0 p-0 grid gap-2`;
  if (!title) {
    return (
      <div className={className} style={spanVariable(span)} data-section={section.id} data-columns={clampColumns(columns)}>
        {body}
      </div>
    );
  }
  return (
    <fieldset className={className} style={spanVariable(span)} data-section={section.id} data-columns={clampColumns(columns)}>
      <legend className="lf-section-title p-0">{title}</legend>
      {body}
    </fieldset>
  );
}

/**
 * Display mode: the library's root inside a container. With several columns the lists, sections and
 * repeating groups go in a grid of the form's columns; with one they stay the root's direct children.
 */
function DisplayRoot({ columns, children, ...rest }: DisplayRootProps) {
  return (
    <div className="@container">
      <Base.DisplayRoot {...rest} columns={1}>
        {clampColumns(columns) > 1 ? <div className={`grid gap-4 ${gridColumnsClass(columns)}`}>{children}</div> : children}
      </Base.DisplayRoot>
    </div>
  );
}

/** A run of consecutive fields as a `<dl>` grid; it takes a full row of its parent's grid. */
function DisplayList({ columns, children }: DisplayListProps) {
  return <dl className={`col-span-full m-0 grid gap-x-4 gap-y-3 ${gridColumnsClass(columns)}`}>{children}</dl>;
}

/** A repeating group in the read-only view takes a full row of its parent's grid; its items are laid out by the library. */
function DisplayRepeat(props: DisplayRepeatProps) {
  return (
    <div className="col-span-full min-w-0">
      <Base.DisplayRepeat {...props} />
    </div>
  );
}

/** A section of the read-only view: a group named by its heading, spanning `span` columns, with its own grid and container. */
function DisplaySection({ section, title, description, columns, span, depth, children }: DisplaySectionProps) {
  const Heading = `h${Math.min(depth + 2, 6)}` as 'h3' | 'h4' | 'h5' | 'h6';
  const headingId = useId();
  return (
    <section
      className={`${columnSpanClass(span)} @container min-w-0 grid gap-2`}
      style={spanVariable(span)}
      data-section={section.id}
      data-columns={clampColumns(columns)}
      role={title ? 'group' : undefined}
      aria-labelledby={title ? headingId : undefined}
    >
      {title && (
        <Heading id={headingId} className="lf-section-title m-0">
          {title}
        </Heading>
      )}
      {description && <p className="lf-section-description">{description}</p>}
      <div className={`grid gap-4 ${gridColumnsClass(columns)}`}>{children}</div>
    </section>
  );
}

/** The field carries the span class itself: a wrapper `<div>` is allowed in a `<dl>` only around a whole `<dt>`/`<dd>` pair, and this is that pair. */
function DisplayField({ field, label, empty, span, children }: DisplayFieldProps) {
  return (
    <div className={`lf-display-field min-w-0 ${columnSpanClass(span)}`} data-field-type={field.type} data-empty={empty || undefined}>
      <dt className="lf-display-label">{label}</dt>
      <dd className="lf-display-value">{children}</dd>
    </div>
  );
}

export const formLayoutComponents: Partial<FormComponents> = {
  Root,
  FieldWrapper,
  UnknownField,
  SubmitButton,
  Repeat,
  Section,
  DisplayRoot,
  DisplayList,
  DisplayRepeat,
  DisplayField,
  DisplaySection,
};
