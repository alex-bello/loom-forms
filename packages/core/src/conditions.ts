import { deletePath, getPath } from './paths';
import type { AnyFieldTypeCore, FieldRegistry } from './registry';
import { formatIssuePath, type Condition, type DefinitionIssue, type FormDef, type FormValues, type SectionDef } from './schema';
import { formFields, formSections, locateFields, type FieldLocation, type SectionLocation } from './tree';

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

/** A node in the visibility graph: a field or a section, which live in separate ID namespaces. */
type NodeKey = `field:${string}` | `section:${string}`;
const fieldKey = (id: string): NodeKey => `field:${id}`;
const sectionKey = (id: string): NodeKey => `section:${id}`;

/**
 * Visibility for one set of values. A field or section is visible when its
 * enclosing section is visible and its own `showIf` (if any) holds. Conditions
 * read hidden fields as missing, so a chain A → B → C hides C once A hides B.
 * Results are memoized; anything on a reference cycle is hidden (fail closed),
 * which `checkDefinition` reports.
 */
class Visibility {
  private readonly fields = new Map<string, FieldLocation>();
  private readonly sections = new Map<string, SectionLocation>();
  private readonly memo = new Map<NodeKey, boolean>();
  /** Nodes currently being evaluated, outermost first. */
  private readonly path: NodeKey[] = [];
  /** Nodes found on a reference cycle; always hidden. */
  private readonly cyclic = new Set<NodeKey>();

  constructor(
    def: FormDef,
    private readonly values: FormValues,
    private readonly registry: FieldRegistry,
  ) {
    for (const location of locateFields(def)) this.fields.set(location.field.id, location);
    for (const location of formSections(def)) this.sections.set(location.section.id, location);
  }

  isVisible(id: string): boolean {
    const location = this.fields.get(id);
    return location ? this.node(fieldKey(id), location.field.showIf, location.sections.at(-1)) : false;
  }

  isSectionVisible(id: string): boolean {
    const location = this.sections.get(id);
    return location ? this.node(sectionKey(id), location.section.showIf, location.sections.at(-1)) : false;
  }

  private node(key: NodeKey, showIf: Condition | undefined, parent: SectionDef | undefined): boolean {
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
    const holds = (parent === undefined || this.isSectionVisible(parent.id)) && (showIf === undefined || this.evaluate(showIf));
    this.path.pop();
    const visible = holds && !this.cyclic.has(key);
    this.memo.set(key, visible);
    return visible;
  }

  /** The referenced field's value, or `undefined` if it is unknown or hidden. */
  private read(id: string): unknown {
    return this.fields.has(id) && this.isVisible(id) ? getPath(this.values, id) : undefined;
  }

  evaluate(condition: Condition): boolean {
    if (condition.all) return condition.all.every((child) => this.evaluate(child));
    if (condition.any) return condition.any.some((child) => this.evaluate(child));
    if (condition.not) return !this.evaluate(condition.not);
    if (condition.field === undefined) return false;

    const value = this.read(condition.field);
    if (condition.equals !== undefined) return jsonEqual(value, condition.equals);
    if (condition.notEquals !== undefined) return !jsonEqual(value, condition.notEquals);
    if (condition.in !== undefined) return condition.in.some((option) => jsonEqual(value, option));
    if (condition.notIn !== undefined) return !condition.notIn.some((option) => jsonEqual(value, option));
    if (condition.gt !== undefined) return isFiniteNumber(value) && value > condition.gt;
    if (condition.gte !== undefined) return isFiniteNumber(value) && value >= condition.gte;
    if (condition.lt !== undefined) return isFiniteNumber(value) && value < condition.lt;
    if (condition.lte !== undefined) return isFiniteNumber(value) && value <= condition.lte;

    const fieldType = this.registry.get(this.fields.get(condition.field)?.field.type ?? '');
    const empty = isFieldEmpty(fieldType, value);
    if (condition.isEmpty) return empty;
    if (condition.isNotEmpty) return !empty;
    return false;
  }
}

/**
 * Evaluates a condition against a values object, the same way `showIf` is
 * evaluated: references to hidden or unknown fields read as missing.
 */
export function evaluateCondition(condition: Condition, values: FormValues, def: FormDef, registry: FieldRegistry): boolean {
  return new Visibility(def, values, registry).evaluate(condition);
}

/**
 * IDs of the visible fields: those whose enclosing sections are all visible
 * and whose own `showIf` (if any) holds.
 */
export function getVisibleFieldIds(def: FormDef, values: FormValues, registry: FieldRegistry): ReadonlySet<string> {
  const visibility = new Visibility(def, values, registry);
  return new Set(formFields(def).filter((field) => visibility.isVisible(field.id)).map((field) => field.id));
}

/**
 * IDs of the visible sections. A visible section may still have no visible
 * fields; renderers skip sections with nothing to show.
 */
export function getVisibleSectionIds(def: FormDef, values: FormValues, registry: FieldRegistry): ReadonlySet<string> {
  const visibility = new Visibility(def, values, registry);
  return new Set(
    formSections(def)
      .filter(({ section }) => visibility.isSectionVisible(section.id))
      .map(({ section }) => section.id),
  );
}

/**
 * The values to submit: `values` without the values of hidden fields. Keys that
 * belong to no field are kept, and so are parent objects that end up empty.
 */
export function getSubmittedValues(def: FormDef, values: FormValues, registry: FieldRegistry): FormValues {
  const visible = getVisibleFieldIds(def, values, registry);
  return formFields(def).reduce((result, field) => (visible.has(field.id) ? result : deletePath(result, field.id)), values);
}

/** Built-in types whose values are never numbers, so `gt` / `gte` / `lt` / `lte` on them is a mistake. */
const NON_NUMERIC_TYPES: ReadonlySet<string> = new Set(['text', 'textarea', 'checkbox', 'select']);
const NUMERIC_OPERATORS = ['gt', 'gte', 'lt', 'lte'] as const;

interface ConditionReference {
  field: string;
  /** Path of the leaf condition, e.g. `['fields', 2, 'showIf', 'all', 0]`. */
  path: PropertyKey[];
  numericOperator: (typeof NUMERIC_OPERATORS)[number] | undefined;
}

function collectReferences(condition: Condition, path: PropertyKey[], out: ConditionReference[]): void {
  condition.all?.forEach((child, index) => collectReferences(child, [...path, 'all', index], out));
  condition.any?.forEach((child, index) => collectReferences(child, [...path, 'any', index], out));
  if (condition.not) collectReferences(condition.not, [...path, 'not'], out);
  if (condition.field !== undefined) {
    out.push({
      field: condition.field,
      path,
      numericOperator: NUMERIC_OPERATORS.find((operator) => condition[operator] !== undefined),
    });
  }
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
 * Problems with `showIf` conditions that the schema cannot see: references to
 * unknown fields, a field depending on itself, and reference cycles, including
 * through enclosing sections (errors); numeric comparisons on built-in text,
 * checkbox or select fields (warnings).
 */
export function checkConditions(def: FormDef, registry: FieldRegistry): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const fieldsById = new Map(locateFields(def).map((location) => [location.field.id, location] as const));
  const nodes = new Map<NodeKey, GraphNode>();

  const addNode = (
    key: NodeKey,
    label: string,
    path: PropertyKey[],
    showIf: Condition | undefined,
    parent: SectionDef | undefined,
    selfFieldId: string | undefined,
  ) => {
    const dependsOn = new Set<NodeKey>(parent ? [sectionKey(parent.id)] : []);
    if (showIf) {
      const references: ConditionReference[] = [];
      collectReferences(showIf, [...path, 'showIf'], references);
      for (const reference of references) {
        const target = fieldsById.get(reference.field)?.field;
        const at = formatIssuePath([...reference.path, 'field']);
        if (!target) {
          issues.push({ path: at, message: `Condition references unknown field "${reference.field}"`, severity: 'error' });
          continue;
        }
        if (target.id === selfFieldId) {
          issues.push({ path: at, message: `Field "${target.id}" cannot depend on itself`, severity: 'error' });
          continue;
        }
        dependsOn.add(fieldKey(target.id));
        if (reference.numericOperator && NON_NUMERIC_TYPES.has(target.type) && registry.has(target.type)) {
          issues.push({
            path: formatIssuePath([...reference.path, reference.numericOperator]),
            message: `"${reference.numericOperator}" compares numbers, but "${target.id}" is a ${target.type} field`,
            severity: 'warning',
          });
        }
      }
    }
    nodes.set(key, { key, label, reportPath: showIf ? [...path, 'showIf'] : path, dependsOn });
  };

  for (const { section, path, sections } of formSections(def)) {
    addNode(sectionKey(section.id), `section "${section.id}"`, path, section.showIf, sections.at(-1), undefined);
  }
  for (const { field, path, sections } of fieldsById.values()) {
    addNode(fieldKey(field.id), field.id, path, field.showIf, sections.at(-1), field.id);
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
