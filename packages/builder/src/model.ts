import {
  FIELD_ID_PATTERN,
  FORBIDDEN_PATH_SEGMENTS,
  deletePath,
  getPath,
  isContainer,
  isRepeat,
  isSection,
  isStep,
  MAX_SECTION_DEPTH,
  type AnyFieldTypeCore,
  type Condition,
  type FieldDef,
  type FieldRegistry,
  type FormDef,
  type FormItem,
  type RepeatDef,
  type SectionDef,
  type StepDef,
  setPath,
} from '@loom-forms/core';

/**
 * Pure, immutable edits of a `FormDef`, addressed by item ID. Field, section
 * and repeating-group IDs are all different in a valid definition, so an ID
 * names one item. A parent is a section's or repeating group's ID, or `null`
 * for the definition's root.
 *
 * Every function returns a new definition and never changes its input. Keys
 * the builder does not know about are carried over untouched.
 */

export type ParentId = string | null;

export type BuilderErrorCode =
  | 'unknown-item'
  | 'not-a-section'
  | 'into-itself'
  | 'too-deep'
  | 'repeat-in-repeat'
  | 'step-not-top-level'
  | 'wizard-needs-step'
  | 'invalid-id'
  | 'duplicate-id';

/**
 * Why the model refused an edit or a drop, with the details a message needs.
 * The builder turns it into text through its message catalog
 * (`BuilderMessages.problem`); `describeProblem` gives the English text.
 */
export type BuilderProblem =
  | { kind: 'no-item'; id: string }
  | { kind: 'no-section'; id: string }
  | { kind: 'not-a-section'; id: string }
  /** Moving a section into itself. */
  | { kind: 'into-itself' }
  /** Moving a section into a section inside it. */
  | { kind: 'into-descendant' }
  /** Dropping a section onto itself or anything inside it. */
  | { kind: 'into-own-tree' }
  | { kind: 'too-deep'; max: number }
  /** A repeating group inside another one, at any depth. */
  | { kind: 'repeat-in-repeat' }
  /** A step anywhere but the top level of the form. */
  | { kind: 'step-not-top-level' }
  /** Anything but a step at the top level of a wizard form. */
  | { kind: 'wizard-needs-step' }
  | { kind: 'duplicate-id'; id: string }
  | { kind: 'id-format'; id: string }
  | { kind: 'id-reserved'; id: string }
  | { kind: 'form-needs-id' }
  | { kind: 'nowhere' };

const PROBLEM_CODES: Record<BuilderProblem['kind'], BuilderErrorCode> = {
  'no-item': 'unknown-item',
  'no-section': 'unknown-item',
  nowhere: 'unknown-item',
  'not-a-section': 'not-a-section',
  'into-itself': 'into-itself',
  'into-descendant': 'into-itself',
  'into-own-tree': 'into-itself',
  'too-deep': 'too-deep',
  'repeat-in-repeat': 'repeat-in-repeat',
  'step-not-top-level': 'step-not-top-level',
  'wizard-needs-step': 'wizard-needs-step',
  'duplicate-id': 'duplicate-id',
  'id-format': 'invalid-id',
  'id-reserved': 'invalid-id',
  'form-needs-id': 'invalid-id',
};

/** The coarse code for a problem, as `BuilderError.code` and drop refusals report it. */
export const problemCode = (problem: BuilderProblem): BuilderErrorCode => PROBLEM_CODES[problem.kind];

/** The English text for a problem, as used by `BuilderError.message` and drop refusals' `reason`. */
export function describeProblem(problem: BuilderProblem): string {
  switch (problem.kind) {
    case 'no-item':
      return `No item "${problem.id}"`;
    case 'no-section':
      return `No section "${problem.id}"`;
    case 'not-a-section':
      return `"${problem.id}" is a field, not a section or repeating group`;
    case 'into-itself':
      return 'A section cannot be moved into itself';
    case 'into-descendant':
      return 'A section cannot be moved into a section inside it';
    case 'into-own-tree':
      return 'A section cannot go inside itself or a section inside it';
    case 'too-deep':
      return `Sections and repeating groups may nest at most ${problem.max} levels deep`;
    case 'repeat-in-repeat':
      return 'A repeating group cannot go inside another repeating group';
    case 'step-not-top-level':
      return 'A step can only go at the top level of the form, not inside a step, section or repeating group';
    case 'wizard-needs-step':
      return 'A wizard form holds only steps at the top level: put this inside a step';
    case 'duplicate-id':
      return `The id "${problem.id}" is already used`;
    case 'id-format':
      return 'Use letters, digits and underscores, optionally dot-separated (e.g. "address.city")';
    case 'id-reserved':
      return 'The segments "__proto__", "prototype" and "constructor" are not allowed';
    case 'form-needs-id':
      return 'A form needs an id';
    case 'nowhere':
      return 'There is nowhere to drop it here';
  }
}

/** An edit the model refuses; the definition is left unchanged. */
export class BuilderError extends Error {
  readonly code: BuilderErrorCode;
  /** What went wrong, for translated messages. */
  readonly problem: BuilderProblem;
  constructor(problem: BuilderProblem) {
    super(describeProblem(problem));
    this.name = 'BuilderError';
    this.code = problemCode(problem);
    this.problem = problem;
  }
}

/** Where an item sits in the definition. */
export interface ItemLocation {
  item: FormItem;
  /** The enclosing section's or repeating group's ID, or `null` at the root. */
  parent: ParentId;
  index: number;
  /** Number of enclosing sections and repeating groups. */
  depth: number;
  /** The enclosing repeating group's ID, for items inside one. */
  repeat: string | undefined;
}

/** Field, section and repeating-group properties that `updateItem` may change (not `id`, `kind` or `fields`). */
export type FieldPatch = Partial<Omit<FieldDef, 'id'>>;
export type SectionPatch = Partial<Omit<SectionDef, 'id' | 'kind' | 'fields'>>;
export type RepeatPatch = Partial<Omit<RepeatDef, 'id' | 'kind' | 'fields'>>;
export type StepPatch = Partial<Omit<StepDef, 'id' | 'kind' | 'fields'>>;
export type FormPatch = Partial<Pick<FormDef, 'id' | 'title' | 'description' | 'settings' | 'columns'>>;

const clone = <T>(value: T): T => structuredClone(value);

function visit(
  items: readonly FormItem[],
  parent: ParentId,
  depth: number,
  fn: (location: ItemLocation) => boolean | void,
  repeat?: string,
): boolean {
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    if (fn({ item, parent, index, depth, repeat }) === true) return true;
    if (isContainer(item) && visit(item.fields, item.id, depth + 1, fn, isRepeat(item) ? item.id : repeat)) return true;
  }
  return false;
}

/** Every item with its location, depth-first in definition order, including items inside repeating groups. */
export function listItems(def: Pick<FormDef, 'fields'>): ItemLocation[] {
  const out: ItemLocation[] = [];
  visit(def.fields, null, 0, (location) => void out.push(location));
  return out;
}

export function findItem(def: Pick<FormDef, 'fields'>, id: string): ItemLocation | undefined {
  let found: ItemLocation | undefined;
  visit(def.fields, null, 0, (location) => {
    if (location.item.id !== id) return false;
    found = location;
    return true;
  });
  return found;
}

/** Every field and section ID in the definition. */
export function itemIds(def: Pick<FormDef, 'fields'>): Set<string> {
  return new Set(listItems(def).map(({ item }) => item.id));
}

/** How many nesting levels an item occupies: 0 for a field, 1 + its deepest child for a section or repeating group. */
export function sectionHeight(item: FormItem): number {
  return isContainer(item) ? 1 + Math.max(0, ...item.fields.map(sectionHeight)) : 0;
}

/** Whether an item is a repeating group or holds one. */
export function holdsRepeat(item: FormItem): boolean {
  return isRepeat(item) || ((isSection(item) || isStep(item)) && item.fields.some(holdsRepeat));
}

/** Whether items placed in `parent` would be inside a repeating group: `parent` is one, or is inside one. */
export function inRepeat(def: Pick<FormDef, 'fields'>, parent: ParentId): boolean {
  if (parent === null) return false;
  const location = findItem(def, parent);
  return location !== undefined && (isRepeat(location.item) || location.repeat !== undefined);
}

/**
 * Why `item` cannot be placed in `parent` because of its nesting, or
 * `undefined` if it can: a step anywhere but the top level, a repeating group
 * inside another one, anything but a step at the top level of a wizard form, or
 * more than `MAX_SECTION_DEPTH` levels of containers.
 */
export function placementProblem(def: Pick<FormDef, 'fields' | 'layout'>, item: FormItem, parent: ParentId): BuilderProblem | undefined {
  if (isStep(item) && parent !== null) return { kind: 'step-not-top-level' };
  if (def.layout === 'wizard' && parent === null && !isStep(item)) return { kind: 'wizard-needs-step' };
  if (holdsRepeat(item) && inRepeat(def, parent)) return { kind: 'repeat-in-repeat' };
  const depth = parent === null ? 0 : (findItem(def, parent)?.depth ?? -1) + 1;
  if (depth + sectionHeight(item) > MAX_SECTION_DEPTH) return { kind: 'too-deep', max: MAX_SECTION_DEPTH };
  return undefined;
}

/** The list of items in `parent`: the root's, or a section's or repeating group's. */
function childrenOf(def: FormDef, parent: ParentId): FormItem[] {
  if (parent === null) return def.fields;
  const location = findItem(def, parent);
  if (!location) throw new BuilderError({ kind: 'no-section', id: parent });
  const { item } = location;
  if (!isContainer(item)) throw new BuilderError({ kind: 'not-a-section', id: parent });
  return item.fields;
}

function requireItem(def: FormDef, id: string): ItemLocation {
  const location = findItem(def, id);
  if (!location) throw new BuilderError({ kind: 'no-item', id });
  return location;
}

const clampIndex = (index: number, length: number) => Math.max(0, Math.min(Number.isFinite(index) ? Math.trunc(index) : length, length));

/** Why `id` cannot be used, or `undefined` if it is a well-formed ID. */
export function idProblemOf(id: string): BuilderProblem | undefined {
  if (!FIELD_ID_PATTERN.test(id)) return { kind: 'id-format', id };
  if (id.split('.').some((segment) => FORBIDDEN_PATH_SEGMENTS.has(segment))) return { kind: 'id-reserved', id };
  return undefined;
}

/** Why `id` cannot be used, in English, or `undefined` if it is a well-formed ID. */
export function idProblem(id: string): string | undefined {
  const problem = idProblemOf(id);
  return problem && describeProblem(problem);
}

/** Whether `id` would clash with an existing ID, including nesting under or over a field ("a" and "a.b"). */
function clashes(id: string, ids: ReadonlySet<string>): boolean {
  if (ids.has(id)) return true;
  for (const other of ids) if (other.startsWith(`${id}.`) || id.startsWith(`${other}.`)) return true;
  return false;
}

/** `base` followed by the smallest number that makes an unused ID: `text1`, `text2`, … */
export function uniqueId(def: Pick<FormDef, 'fields'>, base: string, taken: ReadonlySet<string> = itemIds(def)): string {
  let stem = base.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(?=[0-9])/, 'field_') || 'field';
  if (FORBIDDEN_PATH_SEGMENTS.has(stem)) stem = `${stem}_`;
  for (let n = 1; ; n += 1) {
    const candidate = `${stem}${n}`;
    if (!clashes(candidate, taken)) return candidate;
  }
}

/** Inserts `item` (with everything inside it) into `parent` at `index` (clamped to the list). */
export function insertItem(def: FormDef, item: FormItem, parent: ParentId, index: number): FormDef {
  const next = clone(def);
  const siblings = childrenOf(next, parent);
  const problem = placementProblem(next, item, parent);
  if (problem) throw new BuilderError(problem);
  const taken = itemIds(next);
  for (const { item: inner } of [{ item }, ...listItems(isContainer(item) ? item : { fields: [] })]) {
    if (clashes(inner.id, taken)) throw new BuilderError({ kind: 'duplicate-id', id: inner.id });
    taken.add(inner.id);
  }
  siblings.splice(clampIndex(index, siblings.length), 0, clone(item));
  return next;
}

/**
 * Moves an item to `parent` at `index`. The index counts positions in the
 * target list as it is once the item has been taken out of its old place.
 */
export function moveItem(def: FormDef, id: string, parent: ParentId, index: number): FormDef {
  const next = clone(def);
  const location = requireItem(next, id);
  if (parent !== null) {
    if (parent === id) throw new BuilderError({ kind: 'into-itself' });
    if (isContainer(location.item) && findItem(location.item, parent)) throw new BuilderError({ kind: 'into-descendant' });
  }
  const target = childrenOf(next, parent);
  const problem = placementProblem(next, location.item, parent);
  if (problem) throw new BuilderError(problem);
  const source = childrenOf(next, location.parent);
  const [moved] = source.splice(location.index, 1);
  target.splice(clampIndex(index, target.length), 0, moved!);
  return next;
}

export function removeItem(def: FormDef, id: string): FormDef {
  const next = clone(def);
  const location = requireItem(next, id);
  childrenOf(next, location.parent).splice(location.index, 1);
  return next;
}

/** Copies an item (and everything inside a section or repeating group) right after it, with fresh IDs. */
export function duplicateItem(def: FormDef, id: string): { definition: FormDef; id: string } {
  const location = requireItem(def, id);
  const taken = itemIds(def);
  const fresh = (oldId: string) => {
    const newId = uniqueId(def, `${oldId.replace(/\./g, '_').replace(/[0-9]+$/, '')}`, taken);
    taken.add(newId);
    return newId;
  };
  const renames = new Map<string, string>();
  const copy = (item: FormItem): FormItem => {
    const id = fresh(item.id);
    if (!isSection(item) && !isStep(item)) renames.set(item.id, id);
    return isContainer(item) ? { ...clone(item), id, fields: item.fields.map(copy) } : { ...clone(item), id };
  };
  // Conditions inside a duplicated section or group that refer to its own fields (or the group) follow the copies.
  const remap = (item: FormItem): FormItem => {
    let showIf = item.showIf;
    if (showIf) for (const [from, to] of renames) showIf = renameInCondition(showIf, from, to);
    let out = { ...item, ...(showIf ? { showIf } : {}) } as FormItem;
    if (!isSection(out) && !isRepeat(out) && !isStep(out)) for (const [from, to] of renames) out = renameInRules(out, from, to);
    return isContainer(out) ? { ...out, fields: out.fields.map(remap) } : out;
  };
  const duplicate = copy(location.item);
  const remapped = isContainer(duplicate) ? remap(duplicate) : duplicate;
  return { definition: insertItem(def, remapped, location.parent, location.index + 1), id: remapped.id };
}

/**
 * Applies a shallow patch to a field, section, step or repeating group. A key set to
 * `undefined` is removed, so cleared properties do not linger as empty values.
 */
export function updateItem(def: FormDef, id: string, patch: FieldPatch | SectionPatch | RepeatPatch | StepPatch): FormDef {
  const next = clone(def);
  const location = requireItem(next, id);
  const target = childrenOf(next, location.parent);
  const updated: Record<string, unknown> = { ...location.item };
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'id' || key === 'kind' || key === 'fields') continue;
    if (value === undefined) delete updated[key];
    else updated[key] = clone(value);
  }
  target[location.index] = updated as FormItem;
  return next;
}

/** Applies a shallow patch to the form's own properties; `undefined` removes optional ones. */
export function updateForm(def: FormDef, patch: FormPatch): FormDef {
  const next: Record<string, unknown> = clone(def);
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'id' && (typeof value !== 'string' || value === '')) throw new BuilderError({ kind: 'form-needs-id' });
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as FormDef;
}

/**
 * Switches the form's layout. To `wizard`, every loose top-level item moves
 * into one new first step (titled `stepTitle`, with an unused ID), in their
 * order, and the form-level `columns` is removed (a wizard has none, and the
 * Form panel hides the control); to `standard`, steps stay as they are and
 * read as sections. Nothing else changes. Refused if the wrapped items would
 * nest too deep.
 */
export function setLayout(def: FormDef, layout: 'standard' | 'wizard', stepTitle = 'Step'): FormDef {
  const next = clone(def);
  if (layout === 'standard') {
    delete next.layout;
    return next;
  }
  next.layout = 'wizard';
  delete next.columns;
  const loose = next.fields.filter((item) => !isStep(item));
  if (loose.length === 0) return next;
  if (loose.some((item) => 1 + sectionHeight(item) > MAX_SECTION_DEPTH)) throw new BuilderError({ kind: 'too-deep', max: MAX_SECTION_DEPTH });
  const step: StepDef = { ...createStep(def, stepTitle), fields: loose };
  next.fields = [step, ...next.fields.filter(isStep)];
  return next;
}

/** `{ "field": id }` operands of `gt` / `gte` / `lt` / `lte` follow a rename too. */
const ORDER_KEYS = ['gt', 'gte', 'lt', 'lte'] as const;

function renameInCondition(condition: Condition, from: string, to: string): Condition {
  const out: Condition = { ...condition };
  if (out.field === from) out.field = to;
  for (const key of ORDER_KEYS) {
    const operand = out[key];
    if (typeof operand === 'object' && 'field' in operand && operand.field === from) out[key] = { field: to };
  }
  if (out.all) out.all = out.all.map((child) => renameInCondition(child, from, to));
  if (out.any) out.any = out.any.map((child) => renameInCondition(child, from, to));
  if (out.not) out.not = renameInCondition(out.not, from, to);
  return out;
}

const isPlainRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A field's `validation.rules`, and the `enabledIf` of its select options, with
 * `from` renamed to `to` in their conditions; `field` itself if it has neither.
 */
function renameInRules(field: FieldDef, from: string, to: string): FieldDef {
  const rules = field.validation?.rules;
  const options = field.props?.options;
  const gated = Array.isArray(options) && options.some((option) => isPlainRecord(option) && isPlainRecord(option.enabledIf));
  if (!rules && !gated) return field;
  let out = field;
  if (rules) {
    out = {
      ...out,
      validation: {
        ...out.validation,
        rules: rules.map((rule) => ({
          ...rule,
          ...(rule.if ? { if: renameInCondition(rule.if, from, to) } : {}),
          require: renameInCondition(rule.require, from, to),
        })),
      },
    };
  }
  if (gated) {
    out = {
      ...out,
      props: {
        ...out.props,
        options: (options as unknown[]).map((option) =>
          isPlainRecord(option) && isPlainRecord(option.enabledIf)
            ? { ...option, enabledIf: renameInCondition(option.enabledIf as Condition, from, to) }
            : option,
        ),
      },
    };
  }
  return out;
}

/** Moves a key in every item of a repeating group's `defaultValue`. */
function renameInItems(items: RepeatDef['defaultValue'], from: string, to: string): RepeatDef['defaultValue'] {
  return items?.map((item) => {
    const value = getPath(item, from);
    return value === undefined ? item : setPath(deletePath(item, from), to, value);
  });
}

/**
 * Changes an item's ID. Renaming a field or repeating group also updates every
 * `showIf` and field rule that refers to it (including as an operand), and renaming a field inside a repeating group
 * updates the keys of the group's `defaultValue` items. Values already stored
 * under the old ID are not touched: a stored form needs a `rename` migration
 * step for them (`valuePath` gives its paths).
 */
export function renameItem(def: FormDef, id: string, newId: string): FormDef {
  const location = requireItem(def, id);
  if (newId === id) return clone(def);
  const problem = idProblemOf(newId);
  if (problem) throw new BuilderError(problem);
  const others = itemIds(def);
  others.delete(id);
  if (clashes(newId, others)) throw new BuilderError({ kind: 'duplicate-id', id: newId });

  const next = clone(def);
  const renamed = findItem(next, id)!;
  childrenOf(next, renamed.parent)[renamed.index] = { ...renamed.item, id: newId } as FormItem;
  if (!isSection(location.item) && !isStep(location.item)) {
    for (const { item, parent, index } of listItems(next)) {
      let updated: FormItem = item;
      if (updated.showIf) updated = { ...updated, showIf: renameInCondition(updated.showIf, id, newId) } as FormItem;
      if (!isSection(updated) && !isRepeat(updated) && !isStep(updated)) updated = renameInRules(updated, id, newId);
      if (updated !== item) childrenOf(next, parent)[index] = updated;
    }
    if (location.repeat !== undefined) {
      const group = findItem(next, location.repeat)!;
      const repeat = group.item as RepeatDef;
      if (repeat.defaultValue) {
        childrenOf(next, group.parent)[group.index] = { ...repeat, defaultValue: renameInItems(repeat.defaultValue, id, newId) };
      }
    }
  }
  return next;
}

/** Builder-side options for a field type; see `BuilderExtension` in the React layer. */
export interface CreateFieldOptions {
  /** Props a new field starts with, e.g. one option for a select. */
  initialProps?: Record<string, unknown>;
  /** The new field's label; defaults to the type's label. */
  label?: string;
}

/** A new field of `type` with an unused ID and the type's label. */
export function createField(
  def: Pick<FormDef, 'fields'>,
  type: string,
  registry: FieldRegistry<AnyFieldTypeCore>,
  options: CreateFieldOptions = {},
): FieldDef {
  const fieldType = registry.get(type);
  return {
    id: uniqueId(def, type),
    type,
    label: options.label ?? fieldType?.label ?? type,
    ...(options.initialProps ? { props: clone(options.initialProps) } : {}),
  };
}

/** A new, empty section with an unused ID, titled `title`. */
export function createSection(def: Pick<FormDef, 'fields'>, title = 'Section'): SectionDef {
  return { kind: 'section', id: uniqueId(def, 'section'), title, fields: [] };
}

/** A new, empty step with an unused ID, titled `title`. */
export function createStep(def: Pick<FormDef, 'fields'>, title = 'Step'): StepDef {
  return { kind: 'step', id: uniqueId(def, 'step'), title, fields: [] };
}

/** A new, empty repeating group with an unused ID, titled `title`. */
export function createRepeat(def: Pick<FormDef, 'fields'>, title = 'Repeating group'): RepeatDef {
  return { kind: 'repeat', id: uniqueId(def, 'repeat'), title, fields: [] };
}

/**
 * Where a field's or repeating group's values are stored, written the way
 * migration steps write it: `name` for a field outside repeating groups (and
 * for a group itself), `children[].name` for a field in every item of group
 * `children`. `undefined` for sections, which hold no values, and unknown IDs.
 */
export function valuePath(def: Pick<FormDef, 'fields'>, id: string): string | undefined {
  const location = findItem(def, id);
  if (!location || isSection(location.item) || isStep(location.item)) return undefined;
  return location.repeat === undefined ? id : `${location.repeat}[].${id}`;
}

/** A field or repeating group whose values are stored somewhere else after an edit. */
export interface ValuePathChange {
  id: string;
  from: string;
  to: string;
}

/**
 * The fields and repeating groups that are in both definitions under the same
 * ID but store their values at a different path in `after`: those moved into
 * or out of a repeating group, or between groups. Stored values need a
 * migration step; a `rename` cannot carry them across a group's boundary (D40).
 */
export function valuePathChanges(before: Pick<FormDef, 'fields'>, after: Pick<FormDef, 'fields'>): ValuePathChange[] {
  const changes: ValuePathChange[] = [];
  for (const { item } of listItems(after)) {
    if (isSection(item) || isStep(item)) continue;
    const from = valuePath(before, item.id);
    const to = valuePath(after, item.id)!;
    if (from !== undefined && from !== to) changes.push({ id: item.id, from, to });
  }
  return changes;
}
