import type { FieldDef, FormDef, FormItem, SectionDef } from './schema';

/** Whether an entry in a `fields` array is a section rather than a field. */
export function isSection(item: FormItem): item is SectionDef {
  return 'kind' in item && item.kind === 'section';
}

/** A field with where it sits in the definition. */
export interface FieldLocation {
  field: FieldDef;
  /** Path from the definition root, e.g. `['fields', 2, 'fields', 0]`. */
  path: Array<string | number>;
  /** Enclosing sections, outermost first. */
  sections: readonly SectionDef[];
}

/** A section with where it sits in the definition. */
export interface SectionLocation {
  section: SectionDef;
  path: Array<string | number>;
  /** Enclosing sections, outermost first (not including this one). */
  sections: readonly SectionDef[];
}

function walk(
  items: readonly FormItem[],
  path: Array<string | number>,
  ancestors: readonly SectionDef[],
  onField: (location: FieldLocation) => void,
  onSection: (location: SectionLocation) => void,
): void {
  items.forEach((item, index) => {
    const itemPath = [...path, 'fields', index];
    if (isSection(item)) {
      onSection({ section: item, path: itemPath, sections: ancestors });
      walk(item.fields, itemPath, [...ancestors, item], onField, onSection);
    } else {
      onField({ field: item, path: itemPath, sections: ancestors });
    }
  });
}

/** Every field with its path and enclosing sections, depth-first in definition order. */
export function locateFields(def: Pick<FormDef, 'fields'>): FieldLocation[] {
  const out: FieldLocation[] = [];
  walk(def.fields, [], [], (location) => out.push(location), () => {});
  return out;
}

/** Every section with its path and enclosing sections, depth-first in definition order. */
export function formSections(def: Pick<FormDef, 'fields'>): SectionLocation[] {
  const out: SectionLocation[] = [];
  walk(def.fields, [], [], () => {}, (location) => out.push(location));
  return out;
}

/**
 * The definition's fields as a flat list, depth-first in definition order,
 * with sections removed. Use this wherever every field matters (values,
 * validation, text output) instead of `def.fields`, which may hold sections.
 */
export function formFields(def: Pick<FormDef, 'fields'>): FieldDef[] {
  return locateFields(def).map((location) => location.field);
}
