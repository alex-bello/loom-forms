import { getPath } from './paths';
import { MAX_REPEAT_ITEMS, type FieldDef, type FormDef, type FormItem, type FormValues, type RepeatDef, type SectionDef, type StepDef } from './schema';

/** Whether an entry in a `fields` array is a section rather than a field. */
export function isSection(item: FormItem): item is SectionDef {
  return 'kind' in item && item.kind === 'section';
}

/** Whether an entry in a `fields` array is a repeating group. */
export function isRepeat(item: FormItem): item is RepeatDef {
  return 'kind' in item && item.kind === 'repeat';
}

/** Whether an entry in a `fields` array is a step. */
export function isStep(item: FormItem): item is StepDef {
  return 'kind' in item && item.kind === 'step';
}

/** An entry that holds other entries: a section, a repeating group or a step. */
export type ContainerDef = SectionDef | RepeatDef | StepDef;

/** Whether an entry holds other entries (a section, a repeating group or a step) rather than being a field. */
export function isContainer(item: FormItem): item is ContainerDef {
  return isSection(item) || isRepeat(item) || isStep(item);
}

interface LocationBase {
  /** Path from the definition root, e.g. `['fields', 2, 'fields', 0]`. */
  path: Array<string | number>;
  /** Enclosing sections, outermost first (repeating groups are not included). */
  sections: readonly SectionDef[];
  /** Enclosing steps, outermost first. */
  steps: readonly StepDef[];
  /** Enclosing sections, repeating groups and steps, outermost first. */
  containers: readonly ContainerDef[];
  /** The nearest enclosing section, repeating group or step. */
  parent: ContainerDef | undefined;
}

/** A field with where it sits in the definition. */
export interface FieldLocation extends LocationBase {
  field: FieldDef;
  /** The repeating group the field belongs to: its value is stored once per item. */
  repeat: RepeatDef | undefined;
}

/** A section with where it sits in the definition. */
export interface SectionLocation extends LocationBase {
  section: SectionDef;
  /** The repeating group the section is inside, if any: it is shown once per item. */
  repeat: RepeatDef | undefined;
}

/** A step with where it sits in the definition. */
export interface StepLocation extends LocationBase {
  step: StepDef;
  /** The repeating group the step is inside, if any. */
  repeat: RepeatDef | undefined;
}

/** A repeating group with where it sits in the definition. */
export interface RepeatLocation extends LocationBase {
  repeat: RepeatDef;
  /** An enclosing repeating group; only in definitions the schema rejects, since repeats cannot nest. */
  within: RepeatDef | undefined;
}

interface Visitor {
  field?(location: FieldLocation): void;
  section?(location: SectionLocation): void;
  repeat?(location: RepeatLocation): void;
  step?(location: StepLocation): void;
}

function walk(items: readonly FormItem[], path: Array<string | number>, containers: readonly ContainerDef[], visitor: Visitor): void {
  const sections = containers.filter(isSection);
  const steps = containers.filter(isStep);
  const repeat = [...containers].reverse().find(isRepeat);
  const parent = containers.at(-1);
  items.forEach((item, index) => {
    const itemPath = [...path, 'fields', index];
    const base = { path: itemPath, sections, steps, containers, parent };
    if (isSection(item)) {
      visitor.section?.({ ...base, section: item, repeat });
      walk(item.fields, itemPath, [...containers, item], visitor);
    } else if (isStep(item)) {
      visitor.step?.({ ...base, step: item, repeat });
      walk(item.fields, itemPath, [...containers, item], visitor);
    } else if (isRepeat(item)) {
      visitor.repeat?.({ ...base, repeat: item, within: repeat });
      walk(item.fields, itemPath, [...containers, item], visitor);
    } else {
      visitor.field?.({ ...base, field: item, repeat });
    }
  });
}

/** Every field with its path and enclosing sections, depth-first in definition order, including fields inside repeating groups. */
export function locateFields(def: Pick<FormDef, 'fields'>): FieldLocation[] {
  const out: FieldLocation[] = [];
  walk(def.fields, [], [], { field: (location) => out.push(location) });
  return out;
}

/** Every section with its path and enclosing sections, depth-first in definition order. */
export function formSections(def: Pick<FormDef, 'fields'>): SectionLocation[] {
  const out: SectionLocation[] = [];
  walk(def.fields, [], [], { section: (location) => out.push(location) });
  return out;
}

/** Every step with its path and enclosing sections, depth-first in definition order. */
export function formSteps(def: Pick<FormDef, 'fields'>): StepLocation[] {
  const out: StepLocation[] = [];
  walk(def.fields, [], [], { step: (location) => out.push(location) });
  return out;
}

/** Every repeating group with its path and enclosing sections, depth-first in definition order. */
export function formRepeats(def: Pick<FormDef, 'fields'>): RepeatLocation[] {
  const out: RepeatLocation[] = [];
  walk(def.fields, [], [], { repeat: (location) => out.push(location) });
  return out;
}

/**
 * The definition's fields as a flat list, depth-first in definition order,
 * with sections, steps and repeating groups removed (their fields are included).
 * Use it for definition-level work such as ID checks. To read values, use
 * `locateValues`: a field inside a repeating group has one value per item.
 */
export function formFields(def: Pick<FormDef, 'fields'>): FieldDef[] {
  return locateFields(def).map((location) => location.field);
}

/**
 * A repeating group's items in `values`: its array, or `[]` when the value is
 * missing or not an array. Not capped; see `MAX_REPEAT_ITEMS`.
 */
export function repeatItems(values: FormValues, repeat: Pick<RepeatDef, 'id'>): readonly unknown[] {
  const items = getPath(values, repeat.id);
  return Array.isArray(items) ? items : [];
}

/** The value path of a field in one item of a repeating group, e.g. `children[2].name`. */
export function itemFieldPath(repeat: Pick<RepeatDef, 'id'>, index: number, fieldId: string): string {
  return `${repeat.id}[${index}].${fieldId}`;
}

/** One value a form holds: a field, or a field in one item of a repeating group. */
export interface ValueLocation {
  field: FieldDef;
  /** Where the value is stored: the field ID, or e.g. `children[1].name` inside an item. */
  path: string;
  /** Enclosing sections, outermost first. */
  sections: readonly SectionDef[];
  /** Enclosing steps, outermost first. */
  steps: readonly StepDef[];
  /** Enclosing sections, repeating groups and steps, outermost first. */
  containers: readonly ContainerDef[];
  /** The repeating group and item this value belongs to. */
  repeat: { repeat: RepeatDef; index: number } | undefined;
}

/**
 * Every value location of a definition for the given values, in definition
 * order: one per field, except that the fields of a repeating group appear
 * once per item, item by item (at most `MAX_REPEAT_ITEMS` items). Validation,
 * visibility, submit and the text outputs all work over these locations.
 */
export function locateValues(def: Pick<FormDef, 'fields'>, values: FormValues): ValueLocation[] {
  const fields = locateFields(def);
  const out: ValueLocation[] = [];
  for (let i = 0; i < fields.length; ) {
    const { field, sections, steps, containers, repeat } = fields[i]!;
    if (!repeat) {
      out.push({ field, path: field.id, sections, steps, containers, repeat: undefined });
      i += 1;
      continue;
    }
    // A repeating group's fields are contiguous in depth-first order.
    let end = i;
    while (end < fields.length && fields[end]!.repeat === repeat) end += 1;
    const group = fields.slice(i, end);
    const count = Math.min(repeatItems(values, repeat).length, MAX_REPEAT_ITEMS);
    for (let index = 0; index < count; index += 1) {
      for (const location of group) {
        out.push({
          field: location.field,
          path: itemFieldPath(repeat, index, location.field.id),
          sections: location.sections,
          steps: location.steps,
          containers: location.containers,
          repeat: { repeat, index },
        });
      }
    }
    i = end;
  }
  return out;
}
