import type { z } from 'zod';
import { checkConditions } from './conditions';
import { checkMigrations } from './migrations';
import type { DefinitionIssue, FieldDef, FormDef } from './schema';
import { formatIssuePath } from './schema';
import { locateFields } from './tree';

/**
 * The framework-agnostic half of a field type: everything needed to validate a
 * value and render it as text, with no UI. UI packages (e.g. @loom-forms/react)
 * extend this with their own components.
 *
 * Function members use method syntax on purpose: TypeScript checks method
 * parameters bivariantly, so a `FieldTypeCore<number>` can be stored in a
 * registry of `FieldTypeCore<unknown>`.
 */
export interface FieldTypeCore<V = unknown> {
  /** Registry key, matched against `FieldDef.type`. */
  type: string;
  /** Human-readable name, shown in the builder palette. */
  label: string;
  /** The value of this field when nothing has been entered. */
  emptyValue: V;
  /** Defaults merged under `FieldDef.props`. */
  defaultProps?: Record<string, unknown>;
  /** Validates `FieldDef.props`; also drives the builder's property editor later. */
  propsSchema?: z.ZodType;
  /** Whether a value counts as "not filled in" for `required`. Defaults to `isEmptyValue`. */
  isEmpty?(value: V): boolean;
  /** Plain-text rendering of a value; required so every type works in text outputs. */
  toText(value: V, field: FieldDef): string;
  /** Type-specific validation, run after the generic rules pass. */
  validate?(value: V, field: FieldDef): string | undefined;
}

/**
 * `any` is deliberate here: registries hold field types with many different
 * value types, and UI extensions add component props that are contravariant in
 * the value type, which `unknown` cannot express.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyFieldTypeCore = FieldTypeCore<any>;

/** An immutable lookup of field types by `type`. */
export interface FieldRegistry<T extends AnyFieldTypeCore = AnyFieldTypeCore> {
  get(type: string): T | undefined;
  has(type: string): boolean;
  list(): readonly T[];
  /** Returns a new registry with these types added, replacing any with the same `type`. */
  with(...types: T[]): FieldRegistry<T>;
}

function assertValidFieldType(fieldType: AnyFieldTypeCore): void {
  if (typeof fieldType.type !== 'string' || fieldType.type.length === 0) {
    throw new Error('Field type must have a non-empty "type"');
  }
  if (typeof fieldType.toText !== 'function') {
    throw new Error(`Field type "${fieldType.type}" must implement toText()`);
  }
}

function buildRegistry<T extends AnyFieldTypeCore>(byType: ReadonlyMap<string, T>): FieldRegistry<T> {
  const list = Object.freeze([...byType.values()]);
  return {
    get: (type) => byType.get(type),
    has: (type) => byType.has(type),
    list: () => list,
    with: (...types) => {
      const next = new Map(byType);
      for (const fieldType of types) {
        assertValidFieldType(fieldType);
        next.set(fieldType.type, fieldType);
      }
      return buildRegistry(next);
    },
  };
}

/**
 * Creates a registry. Duplicate `type`s in the same call throw, because that is
 * almost always a mistake; use `registry.with(...)` to replace a type on purpose.
 */
export function createRegistry<T extends AnyFieldTypeCore>(types: readonly T[] = []): FieldRegistry<T> {
  const byType = new Map<string, T>();
  for (const fieldType of types) {
    assertValidFieldType(fieldType);
    if (byType.has(fieldType.type)) {
      throw new Error(`Duplicate field type "${fieldType.type}"; use registry.with() to replace a type`);
    }
    byType.set(fieldType.type, fieldType);
  }
  return buildRegistry(byType);
}

/** `FieldType.defaultProps` overlaid with the field's own `props`. */
export function resolveFieldProps(fieldType: AnyFieldTypeCore | undefined, field: FieldDef): Record<string, unknown> {
  return { ...fieldType?.defaultProps, ...field.props };
}

/**
 * Checks a parsed definition against a registry: unknown field types are
 * warnings (they render as placeholders), invalid `props` are errors, and
 * `showIf` and migration problems are reported as described in
 * `checkConditions` and `checkMigrations`.
 */
export function checkDefinition(def: FormDef, registry: FieldRegistry): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  for (const { field, path } of locateFields(def)) {
    const fieldType = registry.get(field.type);
    if (!fieldType) {
      issues.push({
        path: formatIssuePath([...path, 'type']),
        message: `Unknown field type "${field.type}"`,
        severity: 'warning',
      });
      continue;
    }
    if (!fieldType.propsSchema) continue;
    const result = fieldType.propsSchema.safeParse(resolveFieldProps(fieldType, field));
    if (result.success) continue;
    for (const issue of result.error.issues) {
      issues.push({
        path: formatIssuePath([...path, 'props', ...issue.path]),
        message: issue.message,
        severity: 'error',
      });
    }
  }
  issues.push(...checkConditions(def, registry), ...checkMigrations(def));
  return issues;
}
