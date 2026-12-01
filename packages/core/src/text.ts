import { coreRegistry, valueToText } from './builtins';
import { getVisibleFieldIds } from './conditions';
import { getPath } from './paths';
import type { FieldRegistry } from './registry';
import type { FieldDef, FormDef, FormValues } from './schema';

/** One field of a definition, rendered as text. */
export interface TextEntry {
  field: FieldDef;
  /** The field's label, or its ID when it has none. */
  label: string;
  /** The type's `toText` of the value; generic text for unregistered types. */
  text: string;
  /** True when `text` is `''`: the field counts as unanswered in read-only outputs. */
  empty: boolean;
}

/**
 * Renders every visible field of a definition as text, in definition order.
 * This is the shared step behind the read-only view, `renderText` and the
 * other text formatters, so they always agree on what each answer says.
 * Fields hidden by `showIf` are left out entirely.
 *
 * Values are used exactly as given: defaults are never filled in, so stored
 * data is shown as it was collected and a missing value is empty.
 */
export function getTextEntries(
  def: FormDef,
  values: FormValues,
  registry: FieldRegistry = coreRegistry,
): TextEntry[] {
  const visible = getVisibleFieldIds(def, values, registry);
  return def.fields.filter((field) => visible.has(field.id)).map((field) => {
    const value = getPath(values, field.id);
    const fieldType = registry.get(field.type);
    const text = fieldType ? fieldType.toText(value, field) : valueToText(value);
    return { field, label: field.label ?? field.id, text, empty: text === '' };
  });
}

/**
 * Turns answered fields into one output format. `renderWith` calls it with the
 * non-empty entries only, so every format shares one rule for what is left out.
 */
export interface Formatter {
  /** Receives only answered entries, in definition order. */
  format(entries: readonly TextEntry[], definition: FormDef): string;
}

/**
 * Renders a definition and its values with any formatter: collects every
 * field's text, drops empty ones, and hands the rest to `formatter.format`.
 */
export function renderWith(
  formatter: Formatter,
  def: FormDef,
  values: FormValues,
  registry: FieldRegistry = coreRegistry,
): string {
  const answered = getTextEntries(def, values, registry).filter((entry) => !entry.empty);
  return formatter.format(answered, def);
}

/**
 * Plain text: one `Label: value` line per entry. A value spanning several
 * lines goes under its label, indented two spaces.
 */
export const textFormatter: Formatter = {
  format: (entries) =>
    entries
      .map(({ label, text }) => {
        const lines = text.replace(/\r\n?/g, '\n').split('\n');
        if (lines.length === 1) return `${label}: ${text}`;
        return [`${label}:`, ...lines.map((line) => (line === '' ? '' : `  ${line}`))].join('\n');
      })
      .join('\n'),
};

/**
 * Plain-text rendering of a definition and its values, with no React: for
 * servers, emails and PDF input. Empty fields are left out and the form title
 * is not included. See `textFormatter` for the layout.
 */
export function renderText(def: FormDef, values: FormValues, registry: FieldRegistry = coreRegistry): string {
  return renderWith(textFormatter, def, values, registry);
}
