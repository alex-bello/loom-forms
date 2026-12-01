import { coreRegistry, valueToText } from './builtins';
import { getVisibleFieldIds } from './conditions';
import { getPath } from './paths';
import { fieldTypeContext, type CoreMessages, type MessageOverrides } from './messages';
import type { FieldRegistry } from './registry';
import type { FieldDef, FormDef, FormValues, SectionDef } from './schema';
import { locateFields } from './tree';

/** Options shared by the text outputs. */
export interface TextOptions {
  /** Overrides of the core catalog, for words the built-ins write (such as "Yes"). */
  messages?: MessageOverrides<CoreMessages>;
}

/** One field of a definition, rendered as text. */
export interface TextEntry {
  field: FieldDef;
  /** The field's label, or its ID when it has none. */
  label: string;
  /** The type's `toText` of the value; generic text for unregistered types. */
  text: string;
  /** True when `text` is `''`: the field counts as unanswered in read-only outputs. */
  empty: boolean;
  /** Enclosing sections, outermost first; empty for top-level fields. */
  sections: readonly SectionDef[];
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
  options: TextOptions = {},
): TextEntry[] {
  const visible = getVisibleFieldIds(def, values, registry);
  const context = fieldTypeContext(options.messages);
  return locateFields(def)
    .filter(({ field }) => visible.has(field.id))
    .map(({ field, sections }) => {
      const value = getPath(values, field.id);
      const fieldType = registry.get(field.type);
      const text = fieldType ? fieldType.toText(value, field, context) : valueToText(value);
      return { field, label: field.label ?? field.id, text, empty: text === '', sections };
    });
}

/** A run of consecutive entries that share the same titled sections. */
export interface TextEntryGroup {
  /**
   * Titled sections this group enters that the previous group was not in,
   * outermost first, with their heading level (1 for a top-level titled section).
   * Empty when the group continues an enclosing section or the top level.
   */
  headings: Array<{ section: SectionDef; level: number }>;
  entries: TextEntry[];
}

/**
 * Splits entries into runs by their titled enclosing sections, for formatters
 * that print section headings. Untitled sections group fields for layout only
 * and do not start a new run. Without sections there is a single group.
 */
export function groupTextEntries(entries: readonly TextEntry[]): TextEntryGroup[] {
  const groups: TextEntryGroup[] = [];
  let previous: readonly SectionDef[] = [];
  for (const entry of entries) {
    const chain = entry.sections.filter((section) => section.title);
    const same = groups.length > 0 && chain.length === previous.length && chain.every((section, index) => section === previous[index]);
    if (!same) {
      let shared = 0;
      while (shared < chain.length && shared < previous.length && chain[shared] === previous[shared]) shared += 1;
      groups.push({
        headings: chain.slice(shared).map((section, index) => ({ section, level: shared + index + 1 })),
        entries: [],
      });
    }
    groups[groups.length - 1]!.entries.push(entry);
    previous = chain;
  }
  return groups;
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
  options: TextOptions = {},
): string {
  const answered = getTextEntries(def, values, registry, options).filter((entry) => !entry.empty);
  return formatter.format(answered, def);
}

function textLine({ label, text }: TextEntry): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length === 1) return `${label}: ${text}`;
  return [`${label}:`, ...lines.map((line) => (line === '' ? '' : `  ${line}`))].join('\n');
}

/**
 * Plain text: one `Label: value` line per entry. A value spanning several
 * lines goes under its label, indented two spaces. A titled section's title
 * goes on its own line before its entries, with a blank line between groups.
 */
export const textFormatter: Formatter = {
  format: (entries) =>
    groupTextEntries(entries)
      .map(({ headings, entries: group }) =>
        [...headings.map(({ section }) => section.title!), ...group.map(textLine)].join('\n'),
      )
      .join('\n\n'),
};

/**
 * Plain-text rendering of a definition and its values, with no React: for
 * servers, emails and PDF input. Empty fields are left out and the form title
 * is not included. See `textFormatter` for the layout.
 */
export function renderText(def: FormDef, values: FormValues, registry: FieldRegistry = coreRegistry, options: TextOptions = {}): string {
  return renderWith(textFormatter, def, values, registry, options);
}
