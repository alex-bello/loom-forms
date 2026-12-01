import { coreRegistry, valueToText } from './builtins';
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
 * Renders every field of a definition as text, in definition order. This is
 * the shared step behind the read-only view, `renderText` and the other text
 * formatters, so they always agree on what each answer says.
 *
 * Values are used exactly as given: defaults are never filled in, so stored
 * data is shown as it was collected and a missing value is empty.
 */
export function getTextEntries(
  def: FormDef,
  values: FormValues,
  registry: FieldRegistry = coreRegistry,
): TextEntry[] {
  return def.fields.map((field) => {
    const value = getPath(values, field.id);
    const fieldType = registry.get(field.type);
    const text = fieldType ? fieldType.toText(value, field) : valueToText(value);
    return { field, label: field.label ?? field.id, text, empty: text === '' };
  });
}

/**
 * Plain-text rendering of a definition and its values, with no React: for
 * servers, emails and PDF input. One `Label: value` line per answered field;
 * empty fields are left out. A value spanning several lines goes under its
 * label, indented two spaces. The form title is not included.
 */
export function renderText(def: FormDef, values: FormValues, registry: FieldRegistry = coreRegistry): string {
  return getTextEntries(def, values, registry)
    .filter((entry) => !entry.empty)
    .map(({ label, text }) => {
      const lines = text.replace(/\r\n?/g, '\n').split('\n');
      if (lines.length === 1) return `${label}: ${text}`;
      return [`${label}:`, ...lines.map((line) => (line === '' ? '' : `  ${line}`))].join('\n');
    })
    .join('\n');
}
