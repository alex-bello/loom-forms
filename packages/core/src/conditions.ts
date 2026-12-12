import { isValidDate, isValidDateTime } from './dates';
import { deletePath, getPath } from './paths';
import type { AnyFieldTypeCore, FieldRegistry } from './registry';
import { isPlainRecord } from './plainObjects';
import { conditionSchema, formatIssuePath, type Condition, type ConditionOperand, type DefinitionIssue, type FieldDef, type FormDef, type FormValues, type RepeatDef } from './schema';
import {
  formRepeats,
  formSections,
  formSteps,
  isRepeat,
  isStep,
  itemFieldPath,
  locateFields,
  locateValues,
  repeatItems,
  type ContainerDef,
  type FieldLocation,
  type RepeatLocation,
  type SectionLocation,
  type StepLocation,
  type ValueLocation,
} from './tree';

/** Default emptiness check: null, undefined, '' and []. */
export function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

/** Whether a value counts as "not filled in": the type's `isEmpty`, else `isEmptyValue`. Used by `required` and `isEmpty`. */
export function isFieldEmpty(fieldType: AnyFieldTypeCore | undefined, value: unknown): boolean {
  return fieldType?.isEmpty ? fieldType.isEmpty(value) : isEmptyValue(value);
}

/** Structural equality for JSON values (objects compare by own keys, arrays by order). */
function jsonEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => jsonEqual(item, b[index]));
  }
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((key) => Object.hasOwn(b, key) && jsonEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
  );
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The operators that compare order: after, after or equal, before, before or equal. */
const ORDER_OPERATORS = ['gt', 'gte', 'lt', 'lte'] as const;
type OrderOperator = (typeof ORDER_OPERATORS)[number];

/**
 * `gt` / `gte` / `lt` / `lte`. A finite number compares with a finite number.
 * A string compares with a string, in code-unit order (JavaScript's `<` on
 * strings), which is time order for canonical `date` and `datetime` values.
 * Anything else, including an operand that could not be resolved
 * (`undefined`), never satisfies one.
 */
function compareOrder(operator: OrderOperator, value: unknown, operand: unknown): boolean {
  const order =
    isFiniteNumber(operand)
      ? isFiniteNumber(value)
        ? sign(value, operand)
        : undefined
      : typeof operand === 'string' && typeof value === 'string'
        ? sign(value, operand)
        : undefined;
  if (order === undefined) return false;
  return operator === 'gt' ? order > 0 : operator === 'gte' ? order >= 0 : operator === 'lt' ? order < 0 : order <= 0;
}

/** `-1` when `a` comes before `b`, `1` when after, `0` when equal. */
function sign<T extends number | string>(a: T, b: T): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * A node in the visibility graph: a field, section or repeating group, which
 * live in separate ID namespaces. Nodes inside a repeating group are
 * evaluated once per item, so their key carries the item index (`field:name@2`).
 */
type NodeKey = `${'field' | 'section' | 'step' | 'repeat'}:${string}`;
const fieldKey = (id: string, index?: number): NodeKey => `field:${id}${index === undefined ? '' : `@${index}`}`;
const sectionKey = (id: string, index?: number): NodeKey => `section:${id}${index === undefined ? '' : `@${index}`}`;
const stepKey = (id: string, index?: number): NodeKey => `step:${id}${index === undefined ? '' : `@${index}`}`;
const repeatKey = (id: string): NodeKey => `repeat:${id}`;

/** The item a condition is evaluated for: references to the same group's fields read this item. */
type Scope = { repeat: RepeatDef; index: number } | undefined;

/**
 * Visibility for one set of values. A field, section or repeating group is
 * visible when its enclosing section or group is visible and its own `showIf`
 * (if any) holds. Inside a repeating group this is decided per item, and a
 * condition there reads the same item's values for the group's fields.
 * Conditions read hidden fields as missing, so a chain A → B → C hides C once
 * A hides B. Results are memoized; anything on a reference cycle is hidden
 * (fail closed), which `checkConditions` reports.
 */
class Visibility {
  private readonly fields = new Map<string, FieldLocation>();
  private readonly sections = new Map<string, SectionLocation>();
  private readonly steps = new Map<string, StepLocation>();
  private readonly repeats = new Map<string, RepeatLocation>();
  private readonly memo = new Map<NodeKey, boolean>();
  /** Nodes currently being evaluated, outermost first. */
  private readonly path: NodeKey[] = [];
  /** Nodes found on a reference cycle; always hidden. */
  private readonly cyclic = new Set<NodeKey>();
  private readonly settings: FormDef['settings'];

  constructor(
    def: FormDef,
    private readonly values: FormValues,
    private readonly registry: FieldRegistry,
  ) {
    this.settings = def.settings;
    for (const location of locateFields(def)) this.fields.set(location.field.id, location);
    for (const location of formSections(def)) this.sections.set(location.section.id, location);
    for (const location of formSteps(def)) this.steps.set(location.step.id, location);
    for (const location of formRepeats(def)) this.repeats.set(location.repeat.id, location);
  }

  /** The scope for a node inside `repeat` (if any) at `index`; `null` when a repeated node is asked about without an index. */
  private scope(repeat: RepeatDef | undefined, index: number | undefined): Scope | null {
    if (!repeat) return undefined;
    return index === undefined ? null : { repeat, index };
  }

  /** Whether a field is visible; for a field inside a repeating group, in the item at `index`. */
  isVisible(id: string, index?: number): boolean {
    const location = this.fields.get(id);
    if (!location) return false;
    const scope = this.scope(location.repeat, index);
    if (scope === null) return false;
    return this.node(fieldKey(id, scope?.index), location.field.showIf, location.parent, scope);
  }

  /** Whether a section is visible; for a section inside a repeating group, in the item at `index`. */
  isSectionVisible(id: string, index?: number): boolean {
    const location = this.sections.get(id);
    if (!location) return false;
    const scope = this.scope(location.repeat, index);
    if (scope === null) return false;
    return this.node(sectionKey(id, scope?.index), location.section.showIf, location.parent, scope);
  }

  /** Whether a step is visible; for a step inside a repeating group, in the item at `index`. */
  isStepVisible(id: string, index?: number): boolean {
    const location = this.steps.get(id);
    if (!location) return false;
    const scope = this.scope(location.repeat, index);
    if (scope === null) return false;
    return this.node(stepKey(id, scope?.index), location.step.showIf, location.parent, scope);
  }

  /** Whether a repeating group is visible: when it is hidden, all its items are. */
  isRepeatVisible(id: string): boolean {
    const location = this.repeats.get(id);
    if (!location || location.within) return false;
    return this.node(repeatKey(id), location.repeat.showIf, location.parent, undefined);
  }

  private node(key: NodeKey, showIf: Condition | undefined, parent: ContainerDef | undefined, scope: Scope): boolean {
    const known = this.memo.get(key);
    if (known !== undefined) return known;
    if (!showIf && !parent) return true;
    const onPath = this.path.indexOf(key);
    if (onPath !== -1) {
      // Re-entered: every node from here to the top of the path is on the cycle.
      for (const member of this.path.slice(onPath)) this.cyclic.add(member);
      return false;
    }
    this.path.push(key);
    const parentVisible =
      parent === undefined ||
      (isRepeat(parent)
        ? this.isRepeatVisible(parent.id)
        : isStep(parent)
          ? this.isStepVisible(parent.id, scope?.index)
          : this.isSectionVisible(parent.id, scope?.index));
    const holds = parentVisible && (showIf === undefined || this.evaluate(showIf, scope));
    this.path.pop();
    const visible = holds && !this.cyclic.has(key);
    this.memo.set(key, visible);
    return visible;
  }

  /**
   * The referenced value, or `undefined` if it is unknown or hidden. A field
   * of a repeating group can only be read from inside the same group, where
   * it reads the current item. A repeating group reads as its items.
   */
  read(id: string, scope: Scope = undefined): unknown {
    const field = this.fields.get(id);
    if (field) {
      if (!field.repeat) return this.isVisible(id) ? getPath(this.values, id) : undefined;
      if (scope?.repeat !== field.repeat || !this.isVisible(id, scope.index)) return undefined;
      return getPath(this.values, itemFieldPath(field.repeat, scope.index, id));
    }
    const repeat = this.repeats.get(id);
    if (repeat && this.isRepeatVisible(id)) return repeatItems(this.values, repeat.repeat);
    return undefined;
  }

  /** The value of a form setting, or `undefined` if the form has no such setting. */
  setting(name: string): string | number | boolean | undefined {
    return this.settings && Object.hasOwn(this.settings, name) ? this.settings[name] : undefined;
  }

  /**
   * What an order operator compares with. A `{ field }` operand is read like
   * `condition.field`, and an empty answer reads as missing; a `{ setting }`
   * operand is the setting's value. `undefined` when it cannot be resolved.
   */
  private operand(operand: ConditionOperand, scope: Scope): unknown {
    if (typeof operand !== 'object') return operand;
    if ('setting' in operand) return this.setting(operand.setting);
    const value = this.read(operand.field, scope);
    const fieldType = this.registry.get(this.fields.get(operand.field)?.field.type ?? '');
    return isFieldEmpty(fieldType, value) ? undefined : value;
  }

  evaluate(condition: Condition, scope: Scope = undefined): boolean {
    if (condition.all) return condition.all.every((child) => this.evaluate(child, scope));
    if (condition.any) return condition.any.some((child) => this.evaluate(child, scope));
    if (condition.not) return !this.evaluate(condition.not, scope);
    if (condition.field === undefined) return false;

    const value = this.read(condition.field, scope);
    if (condition.equals !== undefined) return jsonEqual(value, condition.equals);
    if (condition.notEquals !== undefined) return !jsonEqual(value, condition.notEquals);
    if (condition.in !== undefined) return condition.in.some((option) => jsonEqual(value, option));
    if (condition.notIn !== undefined) return !condition.notIn.some((option) => jsonEqual(value, option));
    const operator = ORDER_OPERATORS.find((candidate) => condition[candidate] !== undefined);
    if (operator) return compareOrder(operator, value, this.operand(condition[operator]!, scope));

    const fieldType = this.registry.get(this.fields.get(condition.field)?.field.type ?? '');
    const empty = isFieldEmpty(fieldType, value);
    if (condition.isEmpty) return empty;
    if (condition.isNotEmpty) return !empty;
    return false;
  }
}

/**
 * Evaluates a condition against a values object, the same way `showIf` is
 * evaluated outside repeating groups: references to hidden or unknown fields,
 * and to fields inside repeating groups, read as missing.
 */
export function evaluateCondition(condition: Condition, values: FormValues, def: FormDef, registry: FieldRegistry): boolean {
  return new Visibility(def, values, registry).evaluate(condition);
}

/** What is visible for one set of values. Each answer is computed once and remembered. */
export interface FormVisibility {
  /**
   * Whether a condition holds. For a condition on fields of a repeating group,
   * give the item (the group and the item's index) whose values it reads.
   */
  evaluate(condition: Condition, item?: { repeat: RepeatDef; index: number }): boolean;
  /**
   * The value a condition on this field would read: `undefined` if the field is
   * unknown or hidden. For a field of a repeating group, give the item whose
   * values it reads; from outside the group (or without an item) it reads `undefined`.
   */
  read(id: string, item?: { repeat: RepeatDef; index: number }): unknown;
  /** The value of a form setting, or `undefined` if the form has no such setting. */
  setting(name: string): string | number | boolean | undefined;
  /** Whether a field is visible; for a field inside a repeating group, pass the item's index. */
  field(id: string, index?: number): boolean;
  /** Whether a section is visible; for a section inside a repeating group, pass the item's index. */
  section(id: string, index?: number): boolean;
  /** Whether a step is visible; for a step inside a repeating group, pass the item's index. */
  step(id: string, index?: number): boolean;
  /** Whether a repeating group is visible. A hidden group hides all its items. */
  repeat(id: string): boolean;
  /** Whether a value location (see `locateValues`) is visible. */
  location(location: Pick<ValueLocation, 'field' | 'repeat'>): boolean;
}

/** Visibility of every field, section and repeating group for one set of values. */
export function getFormVisibility(def: FormDef, values: FormValues, registry: FieldRegistry): FormVisibility {
  const visibility = new Visibility(def, values, registry);
  return {
    evaluate: (condition, item) => visibility.evaluate(condition, item),
    read: (id, item) => visibility.read(id, item),
    setting: (name) => visibility.setting(name),
    field: (id, index) => visibility.isVisible(id, index),
    section: (id, index) => visibility.isSectionVisible(id, index),
    step: (id, index) => visibility.isStepVisible(id, index),
    repeat: (id) => visibility.isRepeatVisible(id),
    location: ({ field, repeat }) => visibility.isVisible(field.id, repeat?.index),
  };
}

/**
 * IDs of the visible fields outside repeating groups: those whose enclosing
 * sections are all visible and whose own `showIf` (if any) holds. Fields
 * inside repeating groups are visible per item; see `getVisiblePaths`.
 */
export function getVisibleFieldIds(def: FormDef, values: FormValues, registry: FieldRegistry): ReadonlySet<string> {
  const visibility = new Visibility(def, values, registry);
  return new Set(
    locateFields(def)
      .filter(({ field, repeat }) => !repeat && visibility.isVisible(field.id))
      .map(({ field }) => field.id),
  );
}

/**
 * IDs of the visible sections outside repeating groups. A visible section may
 * still have no visible fields; renderers skip sections with nothing to show.
 */
export function getVisibleSectionIds(def: FormDef, values: FormValues, registry: FieldRegistry): ReadonlySet<string> {
  const visibility = new Visibility(def, values, registry);
  return new Set(
    formSections(def)
      .filter(({ section, repeat }) => !repeat && visibility.isSectionVisible(section.id))
      .map(({ section }) => section.id),
  );
}

/**
 * IDs of the visible steps outside repeating groups. A visible step may still
 * have no visible fields; renderers skip steps with nothing to show.
 */
export function getVisibleStepIds(def: FormDef, values: FormValues, registry: FieldRegistry): ReadonlySet<string> {
  const visibility = new Visibility(def, values, registry);
  return new Set(
    formSteps(def)
      .filter(({ step, repeat }) => !repeat && visibility.isStepVisible(step.id))
      .map(({ step }) => step.id),
  );
}

/** Value paths (see `locateValues`) of the visible values, e.g. `email` and `children[1].name`. */
export function getVisiblePaths(def: FormDef, values: FormValues, registry: FieldRegistry): ReadonlySet<string> {
  const visibility = getFormVisibility(def, values, registry);
  return new Set(locateValues(def, values).filter((location) => visibility.location(location)).map((location) => location.path));
}

/**
 * The values to submit: `values` without the values of hidden fields. Inside
 * a repeating group this is decided per item, and a hidden group is removed
 * whole. Keys that belong to no field are kept, and so are parent objects that
 * end up empty.
 */
export function getSubmittedValues(def: FormDef, values: FormValues, registry: FieldRegistry): FormValues {
  const visibility = getFormVisibility(def, values, registry);
  let result = locateValues(def, values).reduce(
    (out, location) => (visibility.location(location) ? out : deletePath(out, location.path)),
    values,
  );
  for (const { repeat, within } of formRepeats(def)) {
    if (!within && !visibility.repeat(repeat.id)) result = deletePath(result, repeat.id);
  }
  return result;
}

/** Built-in types whose values are never numbers, so `gt` / `gte` / `lt` / `lte` with a number on them is a mistake. */
const NON_NUMERIC_TYPES: ReadonlySet<string> = new Set(['text', 'textarea', 'checkbox', 'select', 'date-range', 'file']);
/** Built-in types that are not dates, so `gt` / `gte` / `lt` / `lte` with a string on them is a mistake. */
const NON_DATE_TYPES: ReadonlySet<string> = new Set(['text', 'textarea', 'checkbox', 'select', 'number', 'date-range', 'file']);
/** The types compared with dates as strings, and what an operand for each looks like. */
const DATE_OPERANDS: ReadonlyMap<string, { isValid: (value: unknown) => boolean; shape: string }> = new Map([
  ['date', { isValid: isValidDate, shape: 'a date as YYYY-MM-DD' }],
  ['datetime', { isValid: isValidDateTime, shape: 'a date and time as YYYY-MM-DDTHH:mm' }],
]);

interface ConditionReference {
  field: string;
  /**
   * Path of the leaf condition, e.g. `['fields', 2, 'showIf', 'all', 0]`; of the
   * operator for a field named by an operand, so `[...path, 'field']` is always
   * where the ID is written.
   */
  path: PropertyKey[];
  /** The order operator the condition uses (`gt`, `gte`, `lt` or `lte`), with its operand. */
  comparison: { operator: OrderOperator; operand: ConditionOperand } | undefined;
}

/** A setting named by an operand: `[...path, 'setting']` is where the name is written. */
interface SettingReference {
  name: string;
  path: PropertyKey[];
}

function comparisonOf(condition: Condition): ConditionReference['comparison'] {
  const operator = ORDER_OPERATORS.find((candidate) => condition[candidate] !== undefined);
  return operator ? { operator, operand: condition[operator]! } : undefined;
}

function collectReferences(condition: Condition, path: PropertyKey[], out: ConditionReference[], settings: SettingReference[]): void {
  condition.all?.forEach((child, index) => collectReferences(child, [...path, 'all', index], out, settings));
  condition.any?.forEach((child, index) => collectReferences(child, [...path, 'any', index], out, settings));
  if (condition.not) collectReferences(condition.not, [...path, 'not'], out, settings);
  if (condition.field !== undefined) {
    const comparison = comparisonOf(condition);
    out.push({ field: condition.field, path, comparison });
    const operand = comparison?.operand;
    if (typeof operand === 'object') {
      const at = [...path, comparison!.operator];
      if ('field' in operand) out.push({ field: operand.field, path: at, comparison: undefined });
      else settings.push({ name: operand.setting, path: at });
    }
  }
}

/** The kind of value a built-in type holds, as far as order comparisons care; `undefined` for a custom type. */
function comparisonKind(type: string): 'number' | 'date' | 'datetime' | 'other' | undefined {
  if (type === 'number' || type === 'date' || type === 'datetime') return type;
  return NON_DATE_TYPES.has(type) || NON_NUMERIC_TYPES.has(type) ? 'other' : undefined;
}

/** A field or section as a node of the dependency graph. */
interface GraphNode {
  key: NodeKey;
  label: string;
  /** Where to report a problem: its `showIf` if it has one, else the item itself. */
  reportPath: PropertyKey[];
  /** Fields its condition reads, and its enclosing section. */
  dependsOn: Set<NodeKey>;
}

/**
 * What is wrong with comparing a built-in type's value with this operand, if
 * anything. Numbers go with numbers and canonical date strings with `date` and
 * `datetime` fields; other types are not flagged, since only their author knows.
 */
function checkComparison(
  { operator, operand }: { operator: OrderOperator; operand: number | string },
  target: FieldDef,
): Pick<DefinitionIssue, 'message' | 'severity'> | undefined {
  const dateOperand = DATE_OPERANDS.get(target.type);
  if (typeof operand === 'number') {
    return dateOperand || NON_NUMERIC_TYPES.has(target.type)
      ? { message: `"${operator}" compares numbers, but "${target.id}" is a ${target.type} field`, severity: 'warning' }
      : undefined;
  }
  if (dateOperand) {
    return dateOperand.isValid(operand)
      ? undefined
      : { message: `"${operator}" needs ${dateOperand.shape} for "${target.id}", not ${JSON.stringify(operand)}`, severity: 'error' };
  }
  return NON_DATE_TYPES.has(target.type)
    ? { message: `"${operator}" compares dates, but "${target.id}" is a ${target.type} field`, severity: 'warning' }
    : undefined;
}

/**
 * Problems with `showIf` conditions that the schema cannot see: references to
 * unknown fields, a field depending on itself, references into a repeating
 * group from outside it, and reference cycles, including through enclosing
 * sections and groups (errors); numeric comparisons on built-in text,
 * checkbox, select or date range fields, or on a repeating group, and date
 * comparisons on fields that are not dates (warnings); and a date operand that
 * is not a valid value of the `date` or `datetime` field it is compared with (error).
 *
 * Operands count too: `{ "field": id }` is a reference like `field` (an
 * `showIf` that reads it depends on it, so cycles through operands are
 * found), `{ "setting": name }` must name one of the form's `settings` (error),
 * and comparing fields or settings that hold different kinds of value is a
 * warning. The conditions of `validation.rules` are checked the same way
 * except that they add no dependencies, since a rule decides no visibility.
 */
export function checkConditions(def: FormDef, registry: FieldRegistry): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const fieldsById = new Map(locateFields(def).map((location) => [location.field.id, location] as const));
  const repeatsById = new Map(formRepeats(def).map((location) => [location.repeat.id, location] as const));
  const settings = def.settings;
  const nodes = new Map<NodeKey, GraphNode>();
  const containerKey = (container: ContainerDef): NodeKey => (isRepeat(container) ? repeatKey(container.id) : isStep(container) ? stepKey(container.id) : sectionKey(container.id));

  /**
   * Checks the references in one condition. `edges` collects what a `showIf`
   * depends on; a rule's conditions pass none, because a rule reads values but
   * never decides what is visible, so it cannot take part in a cycle.
   */
  const checkReferences = (
    condition: Condition,
    path: PropertyKey[],
    ownRepeat: RepeatDef | undefined,
    selfId: string | undefined,
    edges: Set<NodeKey> | undefined,
  ) => {
    const references: ConditionReference[] = [];
    const settingReferences: SettingReference[] = [];
    collectReferences(condition, path, references, settingReferences);
    for (const reference of references) {
      const at = formatIssuePath([...reference.path, 'field']);
      if (reference.field === selfId) {
        issues.push({ path: at, message: `Field "${reference.field}" cannot depend on itself`, severity: 'error' });
        continue;
      }
      const repeat = repeatsById.get(reference.field)?.repeat;
      if (repeat) {
        edges?.add(repeatKey(repeat.id));
        if (reference.comparison) {
          const { operator, operand } = reference.comparison;
          issues.push({
            path: formatIssuePath([...reference.path, operator]),
            message: `"${operator}" compares ${typeof operand === 'number' ? 'numbers' : typeof operand === 'string' ? 'dates' : 'values'}, but "${repeat.id}" is a repeating group`,
            severity: 'warning',
          });
        }
        continue;
      }
      const location = fieldsById.get(reference.field);
      if (!location) {
        issues.push({ path: at, message: `Condition references unknown field "${reference.field}"`, severity: 'error' });
        continue;
      }
      const target = location.field;
      if (location.repeat && location.repeat !== ownRepeat) {
        issues.push({
          path: at,
          message: `Condition references "${target.id}" in repeating group "${location.repeat.id}"; only fields of the same group can refer to it`,
          severity: 'error',
        });
        continue;
      }
      edges?.add(fieldKey(target.id));
      if (reference.comparison && registry.has(target.type)) {
        const issue = checkOperand(reference.comparison, target);
        if (issue) issues.push({ path: formatIssuePath([...reference.path, reference.comparison.operator]), ...issue });
      }
    }
    for (const reference of settingReferences) {
      if (!settings || !Object.hasOwn(settings, reference.name)) {
        issues.push({
          path: formatIssuePath([...reference.path, 'setting']),
          message: `Condition references unknown setting "${reference.name}"`,
          severity: 'error',
        });
      }
    }
  };

  /** What is wrong with comparing `target` with this operand, if anything. Unknown fields and settings are reported elsewhere. */
  const checkOperand = (
    { operator, operand }: NonNullable<ConditionReference['comparison']>,
    target: FieldDef,
  ): Pick<DefinitionIssue, 'message' | 'severity'> | undefined => {
    if (typeof operand !== 'object') return checkComparison({ operator, operand }, target);
    if ('setting' in operand) {
      const value = settings && Object.hasOwn(settings, operand.setting) ? settings[operand.setting] : undefined;
      if (value === undefined) return undefined;
      return typeof value === 'boolean'
        ? { message: `"${operator}" cannot compare "${target.id}" with the boolean setting "${operand.setting}"`, severity: 'warning' }
        : checkComparison({ operator, operand: value }, target);
    }
    const other = fieldsById.get(operand.field)?.field;
    if (!other || !registry.has(other.type)) return undefined;
    const kinds = [comparisonKind(target.type), comparisonKind(other.type)];
    if (kinds[0] === undefined || kinds[1] === undefined || (kinds[0] === kinds[1] && kinds[0] !== 'other')) return undefined;
    return {
      message: `"${operator}" compares "${target.id}" (${target.type}) with "${other.id}" (${other.type}), which do not hold comparable values`,
      severity: 'warning',
    };
  };

  const addNode = (
    key: NodeKey,
    label: string,
    path: PropertyKey[],
    showIf: Condition | undefined,
    parent: ContainerDef | undefined,
    /** The repeating group the node is inside, whose fields its condition may read. */
    ownRepeat: RepeatDef | undefined,
    /** The ID this node holds a value under (a field or a repeating group). */
    selfId: string | undefined,
  ) => {
    const dependsOn = new Set<NodeKey>(parent ? [containerKey(parent)] : []);
    if (showIf) checkReferences(showIf, [...path, 'showIf'], ownRepeat, selfId, dependsOn);
    nodes.set(key, { key, label, reportPath: showIf ? [...path, 'showIf'] : path, dependsOn });
  };

  for (const { section, path, parent, repeat } of formSections(def)) {
    addNode(sectionKey(section.id), `section "${section.id}"`, path, section.showIf, parent, repeat, undefined);
  }
  for (const { step, path, parent, repeat } of formSteps(def)) {
    addNode(stepKey(step.id), `step "${step.id}"`, path, step.showIf, parent, repeat, undefined);
  }
  for (const { repeat, path, parent, within } of repeatsById.values()) {
    addNode(repeatKey(repeat.id), `repeating group "${repeat.id}"`, path, repeat.showIf, parent, within, repeat.id);
  }
  for (const { field, path, parent, repeat } of fieldsById.values()) {
    addNode(fieldKey(field.id), field.id, path, field.showIf, parent, repeat, field.id);
    // An option's `enabledIf` reads values like a rule does and decides no visibility.
    if (Array.isArray(field.props?.options)) {
      field.props.options.forEach((option: unknown, index) => {
        const parsed = isPlainRecord(option) && option.enabledIf !== undefined ? conditionSchema.safeParse(option.enabledIf) : undefined;
        if (parsed?.success) checkReferences(parsed.data, [...path, 'props', 'options', index, 'enabledIf'], repeat, undefined, undefined);
      });
    }
    field.validation?.rules?.forEach((rule, index) => {
      const at = [...path, 'validation', 'rules', index];
      if (rule.if) checkReferences(rule.if, [...at, 'if'], repeat, undefined, undefined);
      checkReferences(rule.require, [...at, 'require'], repeat, undefined, undefined);
    });
  }

  // A step's `showIf` is decided before its own fields are answered, so it may only read earlier steps (document order).
  const isBefore = (a: ReadonlyArray<string | number>, b: ReadonlyArray<string | number>) => {
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) return (a[i] as number) < (b[i] as number);
    return false;
  };
  for (const { step, path } of formSteps(def)) {
    if (!step.showIf) continue;
    const references: ConditionReference[] = [];
    collectReferences(step.showIf, [...path, 'showIf'], references, []);
    for (const reference of references) {
      const target = fieldsById.get(reference.field) ?? repeatsById.get(reference.field);
      if (!target) continue;
      const inside = target.path.length > path.length && path.every((segment, i) => target.path[i] === segment);
      if (!inside && isBefore(target.path, path)) continue;
      issues.push({
        path: formatIssuePath([...reference.path, 'field']),
        message: `Step "${step.id}" cannot show or hide itself by "${reference.field}", which is ${inside ? 'inside this step' : 'later in the form'}; a step's showIf may only read fields in earlier steps`,
        severity: 'error',
      });
    }
  }

  // Depth-first search for cycles; each node on a cycle is reported once.
  const state = new Map<NodeKey, 'active' | 'done'>();
  const reported = new Set<NodeKey>();
  const stack: NodeKey[] = [];
  const visit = (key: NodeKey): void => {
    state.set(key, 'active');
    stack.push(key);
    for (const next of nodes.get(key)?.dependsOn ?? []) {
      if (state.get(next) === 'active') {
        const cycle = [...stack.slice(stack.indexOf(next)), next];
        const description = cycle.map((member) => nodes.get(member)!.label).join(' → ');
        for (const member of cycle.slice(0, -1)) {
          if (reported.has(member)) continue;
          reported.add(member);
          issues.push({
            path: formatIssuePath(nodes.get(member)!.reportPath),
            message: `Condition is part of a reference cycle: ${description}`,
            severity: 'error',
          });
        }
      } else if (!state.has(next)) {
        visit(next);
      }
    }
    stack.pop();
    state.set(key, 'done');
  };
  for (const key of nodes.keys()) if (!state.has(key)) visit(key);

  return issues;
}
