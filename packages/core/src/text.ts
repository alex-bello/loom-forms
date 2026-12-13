import { coreRegistry, valueToText } from './builtins';
import { getFormVisibility } from './conditions';
import { getPath } from './paths';
import { defaultCoreMessages, fieldTypeContext, type CoreMessages, type FieldTypeContext, type MessageOverrides } from './messages';
import type { FieldRegistry } from './registry';
import { MAX_REPEAT_ITEMS, type FieldDef, type FormDef, type FormValues, type RepeatDef, type SectionDef, type StepDef } from './schema';
import { isRepeat, isStep, locateValues, repeatItems, type ContainerDef } from './tree';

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
  /** Enclosing steps, outermost first; empty outside steps. */
  steps: readonly StepDef[];
  /** Where the value is stored: the field ID, or e.g. `children[1].name` inside an item. */
  path: string;
  /** Enclosing sections, repeating groups and steps, outermost first. */
  containers: readonly ContainerDef[];
  /**
   * For a field inside a repeating group: the group, the item's index, and how
   * many items the group holds in the values (which may exceed the
   * `MAX_REPEAT_ITEMS` that are rendered).
   */
  repeat: { repeat: RepeatDef; index: number; count: number } | undefined;
}

/**
 * Renders every visible field of a definition as text, in definition order,
 * with the fields of a repeating group once per item (see `locateValues`).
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
  const visibility = getFormVisibility(def, values, registry);
  const base = fieldTypeContext(options.messages);
  return locateValues(def, values)
    .filter((location) => visibility.location(location))
    .map(({ field, path, sections, steps, containers, repeat }) => {
      const value = getPath(values, path);
      const fieldType = registry.get(field.type);
      // Scoped like `showIf`: inside a repeating group, `evaluate` and `read` see that item.
      const scope = repeat && { repeat: repeat.repeat, index: repeat.index };
      const context: FieldTypeContext = {
        ...base,
        form: {
          values,
          evaluate: (condition) => visibility.evaluate(condition, scope),
          read: (id) => visibility.read(id, scope),
          setting: (name) => visibility.setting(name),
        },
      };
      const text = fieldType ? fieldType.toText(value, field, context) : valueToText(value);
      return {
        field,
        label: field.label ?? field.id,
        text,
        empty: text === '',
        sections,
        steps,
        path,
        containers,
        repeat: repeat && { ...repeat, count: repeatItems(values, repeat.repeat).length },
      };
    });
}

/**
 * A heading a formatter prints before a run of entries: a titled section, a
 * step, a titled repeating group, or one item of a repeating group ("Child 2").
 */
export interface TextHeading {
  /** The heading's text, unescaped. */
  title: string;
  /** 1 for a top-level heading, one more per enclosing heading. */
  level: number;
  /** Set for a section's heading. */
  section?: SectionDef;
  /** Set for a step's heading. */
  step?: StepDef;
  /** Set for a repeating group's heading and its items' headings. */
  repeat?: RepeatDef;
  /** Set for an item's heading: the item's index in the values (counting from 0). */
  index?: number;
}

/** A run of consecutive entries under the same headings. */
export interface TextEntryGroup {
  /**
   * Headings this group enters that the previous group was not under,
   * outermost first. Empty when the group continues an enclosing heading or
   * the top level.
   */
  headings: TextHeading[];
  entries: TextEntry[];
  /**
   * Set on the last group of a repeating group's items when the group holds
   * more than `MAX_REPEAT_ITEMS` items: those are not rendered, and formatters
   * print `text` after the group's entries instead.
   */
  moreItems?: { repeat: RepeatDef; count: number; text: string };
}

/** One step of an entry's heading chain; equal steps share a heading. */
interface ChainStep {
  def: SectionDef | RepeatDef | StepDef;
  /** The item index, for an item heading. */
  index: number | undefined;
  title: string;
}

function headingChain(entry: TextEntry, messages: CoreMessages): ChainStep[] {
  const chain: ChainStep[] = [];
  for (const container of entry.containers) {
    if (isStep(container)) {
      chain.push({ def: container, index: undefined, title: container.title });
      continue;
    }
    if (!isRepeat(container)) {
      // Untitled sections group fields for layout only.
      if (container.title) chain.push({ def: container, index: undefined, title: container.title });
      continue;
    }
    if (container.title) chain.push({ def: container, index: undefined, title: container.title });
    if (entry.repeat?.repeat === container) {
      chain.push({ def: container, index: entry.repeat.index, title: messages.itemHeading(container, entry.repeat.index + 1) });
    }
  }
  return chain;
}

const sameStep = (a: ChainStep, b: ChainStep) => a.def === b.def && a.index === b.index;

/**
 * Splits entries into runs by their headings, for formatters that print
 * them: titled sections, titled repeating groups, and each item of a
 * repeating group (headed by `messages.itemHeading`, e.g. "Child 2"). Untitled
 * sections group fields for layout only and do not start a new run. Without
 * sections or repeating groups there is a single group.
 */
export function groupTextEntries(entries: readonly TextEntry[], messages: CoreMessages = defaultCoreMessages): TextEntryGroup[] {
  const groups: TextEntryGroup[] = [];
  let previous: ChainStep[] = [];
  entries.forEach((entry, position) => {
    const chain = headingChain(entry, messages);
    const same = groups.length > 0 && chain.length === previous.length && chain.every((step, index) => sameStep(step, previous[index]!));
    if (!same) {
      let shared = 0;
      while (shared < chain.length && shared < previous.length && sameStep(chain[shared]!, previous[shared]!)) shared += 1;
      groups.push({
        headings: chain.slice(shared).map((step, index) => ({
          title: step.title,
          level: shared + index + 1,
          ...(isRepeat(step.def)
            ? { repeat: step.def, ...(step.index === undefined ? {} : { index: step.index }) }
            : isStep(step.def)
              ? { step: step.def }
              : { section: step.def }),
        })),
        entries: [],
      });
    }
    const group = groups[groups.length - 1]!;
    group.entries.push(entry);
    previous = chain;
    // After the last rendered entry of a group holding more items than are shown.
    const repeat = entry.repeat;
    if (repeat && repeat.count > MAX_REPEAT_ITEMS && entries[position + 1]?.repeat?.repeat !== repeat.repeat) {
      const count = repeat.count - MAX_REPEAT_ITEMS;
      group.moreItems = { repeat: repeat.repeat, count, text: messages.moreItems(count, repeat.repeat) };
    }
  });
  return groups;
}

/**
 * Turns answered fields into one output format. `renderWith` calls it with the
 * non-empty entries only, so every format shares one rule for what is left out.
 */
export interface Formatter {
  /**
   * Receives only answered entries, in definition order, and the catalog in
   * use (for words such as item headings; see `groupTextEntries`).
   */
  format(entries: readonly TextEntry[], definition: FormDef, context?: FieldTypeContext): string;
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
  return formatter.format(answered, def, fieldTypeContext(options.messages));
}

function textLine({ label, text }: TextEntry): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length === 1) return `${label}: ${text}`;
  return [`${label}:`, ...lines.map((line) => (line === '' ? '' : `  ${line}`))].join('\n');
}

/**
 * Plain text: one `Label: value` line per entry. A value spanning several
 * lines goes under its label, indented two spaces. Headings (titled sections
 * and repeating groups, and each item, e.g. "Child 1") go on their own lines
 * before their entries, with a blank line between groups.
 */
export const textFormatter: Formatter = {
  format: (entries, _definition, context) =>
    groupTextEntries(entries, context?.messages)
      .map(({ headings, entries: group, moreItems }) =>
        [...headings.map(({ title }) => title), ...group.map(textLine), ...(moreItems ? [moreItems.text] : [])].join('\n'),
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
