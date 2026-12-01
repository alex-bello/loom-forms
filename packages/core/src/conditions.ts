import { deletePath, getPath } from './paths';
import type { AnyFieldTypeCore, FieldRegistry } from './registry';
import { formatIssuePath, type Condition, type DefinitionIssue, type FieldDef, type FormDef, type FormValues } from './schema';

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

/**
 * Visibility for one set of values. A field is visible when it has no `showIf`
 * or its condition holds. Conditions read hidden fields as missing, so a chain
 * A → B → C hides C once A hides B. Results are memoized per field; a field in
 * a reference cycle is hidden (fail closed), which `checkDefinition` reports.
 */
class Visibility {
  private readonly fields = new Map<string, FieldDef>();
  private readonly memo = new Map<string, boolean>();
  /** Fields currently being evaluated, outermost first. */
  private readonly path: string[] = [];
  /** Fields found on a reference cycle; always hidden. */
  private readonly cyclic = new Set<string>();

  constructor(
    def: FormDef,
    private readonly values: FormValues,
    private readonly registry: FieldRegistry,
  ) {
    for (const field of def.fields) this.fields.set(field.id, field);
  }

  isVisible(id: string): boolean {
    const known = this.memo.get(id);
    if (known !== undefined) return known;
    const field = this.fields.get(id);
    if (!field) return false;
    if (!field.showIf) return true;
    const onPath = this.path.indexOf(id);
    if (onPath !== -1) {
      // Re-entered: every field from here to the top of the path is on the cycle.
      for (const member of this.path.slice(onPath)) this.cyclic.add(member);
      return false;
    }
    this.path.push(id);
    const holds = this.evaluate(field.showIf);
    this.path.pop();
    const visible = holds && !this.cyclic.has(id);
    this.memo.set(id, visible);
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

    const fieldType = this.registry.get(this.fields.get(condition.field)?.type ?? '');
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

/** IDs of the fields whose `showIf` currently holds (all fields without one). */
export function getVisibleFieldIds(def: FormDef, values: FormValues, registry: FieldRegistry): ReadonlySet<string> {
  const visibility = new Visibility(def, values, registry);
  return new Set(def.fields.filter((field) => visibility.isVisible(field.id)).map((field) => field.id));
}

/**
 * The values to submit: `values` without the values of hidden fields. Keys that
 * belong to no field are kept, and so are parent objects that end up empty.
 */
export function getSubmittedValues(def: FormDef, values: FormValues, registry: FieldRegistry): FormValues {
  const visible = getVisibleFieldIds(def, values, registry);
  return def.fields.reduce((result, field) => (visible.has(field.id) ? result : deletePath(result, field.id)), values);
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

/**
 * Problems with `showIf` conditions that the schema cannot see: references to
 * unknown fields, a field depending on itself, and reference cycles (errors);
 * numeric comparisons on built-in text, checkbox or select fields (warnings).
 */
export function checkConditions(def: FormDef, registry: FieldRegistry): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const indexById = new Map(def.fields.map((field, index) => [field.id, index] as const));
  const edges = new Map<string, Set<string>>();

  def.fields.forEach((field, index) => {
    if (!field.showIf) return;
    const references: ConditionReference[] = [];
    collectReferences(field.showIf, ['fields', index, 'showIf'], references);
    const targets = new Set<string>();
    for (const reference of references) {
      const target = def.fields[indexById.get(reference.field) ?? -1];
      const at = formatIssuePath([...reference.path, 'field']);
      if (!target) {
        issues.push({ path: at, message: `Condition references unknown field "${reference.field}"`, severity: 'error' });
        continue;
      }
      if (target.id === field.id) {
        issues.push({ path: at, message: `Field "${field.id}" cannot depend on itself`, severity: 'error' });
        continue;
      }
      targets.add(target.id);
      if (reference.numericOperator && NON_NUMERIC_TYPES.has(target.type) && registry.has(target.type)) {
        issues.push({
          path: formatIssuePath([...reference.path, reference.numericOperator]),
          message: `"${reference.numericOperator}" compares numbers, but "${target.id}" is a ${target.type} field`,
          severity: 'warning',
        });
      }
    }
    edges.set(field.id, targets);
  });

  // Depth-first search for cycles; each field in a cycle is reported once.
  const state = new Map<string, 'active' | 'done'>();
  const reported = new Set<string>();
  const stack: string[] = [];
  const visit = (id: string): void => {
    state.set(id, 'active');
    stack.push(id);
    for (const next of edges.get(id) ?? []) {
      if (state.get(next) === 'active') {
        const cycle = [...stack.slice(stack.indexOf(next)), next];
        for (const member of cycle.slice(0, -1)) {
          if (reported.has(member)) continue;
          reported.add(member);
          issues.push({
            path: formatIssuePath(['fields', indexById.get(member)!, 'showIf']),
            message: `Condition is part of a reference cycle: ${cycle.join(' → ')}`,
            severity: 'error',
          });
        }
      } else if (!state.has(next)) {
        visit(next);
      }
    }
    stack.pop();
    state.set(id, 'done');
  };
  for (const id of edges.keys()) if (!state.has(id)) visit(id);

  return issues;
}
