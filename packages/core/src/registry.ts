import type { z } from 'zod';
import { checkConditions } from './conditions';
import { isDateFieldType } from './dates';
import { isEmptyStringForType } from './emptyString';
import type { FieldTypeContext } from './messages';
import { checkMigrations } from './migrations';
import { getPath } from './paths';
import { isNonArrayObject, isPlainRecord } from './plainObjects';
import type { DefinitionIssue, FieldDef, FormDef } from './schema';
import { formatIssuePath } from './schema';
import { formRepeats, formSteps, isStep, locateFields } from './tree';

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
  /**
   * Plain-text rendering of a value; required so every type works in text
   * outputs. `context.messages` is the catalog in use, for words like "Yes".
   */
  toText(value: V, field: FieldDef, context?: FieldTypeContext): string;
  /**
   * Type-specific validation, run after the generic rules pass. Read messages
   * from `context.messages` so they can be translated.
   */
  validate?(value: V, field: FieldDef, context?: FieldTypeContext): string | undefined;
  /**
   * Checks one field of a definition for mistakes only this type can see (for
   * example a control that needs bounds the author left out). Called by
   * `checkDefinition` for every field of this type; each item's `path` is
   * relative to the field (`['validation', 'min']`). It receives the field as
   * written, without `defaultProps` applied (see `resolveFieldProps`), and with
   * any `props` that failed `propsSchema` left out (those are reported
   * separately, and their defaults apply), so it can trust the shape of the
   * rest. If it throws, `checkDefinition` reports one error for the field.
   */
  checkField?(field: FieldDef): readonly FieldCheckIssue[];
}

/** One problem `FieldTypeCore.checkField` found: where in the field (relative to it), and what is wrong. */
export interface FieldCheckIssue {
  path: ReadonlyArray<string | number>;
  message: string;
  severity: 'error' | 'warning';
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
  /**
   * Returns a new registry with these types added, replacing any registered
   * type with the same `type`. Each type is checked as in `createRegistry`, and
   * the same `type` twice in one call throws.
   */
  with(...types: T[]): FieldRegistry<T>;
}

/**
 * Allowed field type names: a letter first, then letters, digits, `_` and `-`,
 * with `.` or `:` between segments for namespaces (`acme:address`, `geo.point`).
 */
export const FIELD_TYPE_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*(?:[.:][A-Za-z][A-Za-z0-9_-]*)*$/;
export const MAX_FIELD_TYPE_LENGTH = 64;

/** One problem with a field type: the member at fault (`''` for the whole type) and what is wrong. */
export interface FieldTypeIssue {
  member: string;
  message: string;
}

/** Thrown by `createRegistry` and `registry.with` for a field type that cannot be registered. */
export class FieldTypeError extends Error {
  override readonly name = 'FieldTypeError';
  /** The offending type's `type`, when it is a string. */
  readonly type: string | undefined;
  readonly issues: readonly FieldTypeIssue[];

  constructor(type: string | undefined, issues: readonly FieldTypeIssue[], message?: string) {
    super(message ?? `Field type ${type === undefined ? '' : `${JSON.stringify(type)} `}is invalid: ${issues.map((issue) => issue.message).join('; ')}`);
    this.type = type;
    this.issues = issues;
  }
}

/**
 * Every problem that stops a field type from being registered, or `[]`.
 * Never throws and never calls the type's own functions. Checks the
 * framework-agnostic members only; UI packages add their own (see
 * `createFieldRegistry` in `@loom-forms/react`).
 */
export function checkFieldType(fieldType: unknown): FieldTypeIssue[] {
  if (typeof fieldType !== 'object' || fieldType === null) {
    return [{ member: '', message: 'a field type must be an object' }];
  }
  const candidate = fieldType as Record<string, unknown>;
  const issues: FieldTypeIssue[] = [];
  const add = (member: string, message: string) => issues.push({ member, message });

  const { type } = candidate;
  if (typeof type !== 'string' || type.length === 0) add('type', 'type must be a non-empty string');
  else if (type.length > MAX_FIELD_TYPE_LENGTH) add('type', `type must be at most ${MAX_FIELD_TYPE_LENGTH} characters`);
  else if (!FIELD_TYPE_PATTERN.test(type)) {
    add('type', 'type must start with a letter and use only letters, digits, "_" and "-", with "." or ":" between parts');
  }
  if (typeof candidate.label !== 'string' || candidate.label.trim().length === 0) add('label', 'label must be a non-empty string');
  if (candidate.emptyValue === undefined) add('emptyValue', 'emptyValue is missing (use null for "no value")');
  if (typeof candidate.toText !== 'function') add('toText', 'toText must be a function');
  for (const member of ['isEmpty', 'validate', 'checkField'] as const) {
    if (candidate[member] !== undefined && typeof candidate[member] !== 'function') add(member, `${member} must be a function`);
  }
  if (candidate.defaultProps !== undefined && !isPlainRecord(candidate.defaultProps)) add('defaultProps', 'defaultProps must be a plain object');
  const schema = candidate.propsSchema as { safeParse?: unknown } | undefined;
  if (schema !== undefined && (typeof schema !== 'object' || schema === null || typeof schema.safeParse !== 'function')) {
    add('propsSchema', 'propsSchema must be a schema with safeParse(), for example a Zod schema');
  }
  return issues;
}

/** Options for `createRegistry`. */
export interface RegistryOptions<T extends AnyFieldTypeCore> {
  /**
   * Extra checks run on every type registered with this registry and the
   * registries `with` derives from it, after `checkFieldType`. UI packages use
   * this for their component members.
   */
  check?(fieldType: T): readonly FieldTypeIssue[];
}

function assertValidFieldType<T extends AnyFieldTypeCore>(fieldType: T, options: RegistryOptions<T>): void {
  const issues = checkFieldType(fieldType);
  if (typeof fieldType === 'object' && fieldType !== null && options.check) issues.push(...options.check(fieldType));
  if (issues.length === 0) return;
  const type = typeof fieldType === 'object' && fieldType !== null && typeof fieldType.type === 'string' ? fieldType.type : undefined;
  throw new FieldTypeError(type, issues);
}

/** Checks each type and refuses the same `type` twice in one list. */
function collect<T extends AnyFieldTypeCore>(types: readonly T[], options: RegistryOptions<T>, hint: string): Map<string, T> {
  const byType = new Map<string, T>();
  for (const fieldType of types) {
    assertValidFieldType(fieldType, options);
    if (byType.has(fieldType.type)) {
      throw new FieldTypeError(
        fieldType.type,
        [{ member: 'type', message: `"${fieldType.type}" appears twice` }],
        `Duplicate field type "${fieldType.type}"; ${hint}`,
      );
    }
    byType.set(fieldType.type, fieldType);
  }
  return byType;
}

function buildRegistry<T extends AnyFieldTypeCore>(byType: ReadonlyMap<string, T>, options: RegistryOptions<T>): FieldRegistry<T> {
  const list = Object.freeze([...byType.values()]);
  return {
    get: (type) => byType.get(type),
    has: (type) => byType.has(type),
    list: () => list,
    with: (...types) => {
      const added = collect(types, options, 'pass each type once');
      return buildRegistry(new Map([...byType, ...added]), options);
    },
  };
}

/**
 * Creates a registry. Every type is checked with `checkFieldType` (and
 * `options.check`); a type that fails throws a `FieldTypeError` listing every
 * problem. Duplicate `type`s in the same call throw too, because that is
 * almost always a mistake; use `registry.with(...)` to replace a type on purpose.
 */
export function createRegistry<T extends AnyFieldTypeCore>(types: readonly T[] = [], options: RegistryOptions<T> = {}): FieldRegistry<T> {
  return buildRegistry(collect(types, options, 'use registry.with() to replace a type'), options);
}

/** `FieldType.defaultProps` overlaid with the field's own `props`. */
export function resolveFieldProps(fieldType: AnyFieldTypeCore | undefined, field: FieldDef): Record<string, unknown> {
  return { ...fieldType?.defaultProps, ...field.props };
}

/**
 * Checks a parsed definition against a registry: unknown field types are
 * warnings (they render as placeholders), invalid `props` are errors,
 * `validation.min` and `max` on a date, datetime or date range field are
 * warnings (they only compare numbers; its bounds are `props.min` and `max`),
 * and `showIf` and migration problems are reported as described in
 * `checkConditions` and `checkMigrations` (that covers the conditions of
 * `validation.rules` too: unknown fields and settings, mismatched operands);
 * a rule with a blank message is an error, and a type's own `checkField`
 * findings are added as it reports them (it sees `props` without the ones
 * that failed `propsSchema`). The date checks go by type name, so a
 * type that replaces `date`, `datetime` or `date-range` is checked like it.
 *
 * A `''` default is a warning when the field starts empty instead (see
 * `isEmptyStringForType`: `select`, `number`, `checkbox`, `date`, `datetime`,
 * and custom types that count `''` as empty but have another `emptyValue`):
 * a field's `defaultValue`, and a field's value in a default item of a
 * repeating group. This calls the type's `isEmpty` with `''`.
 *
 * A step anywhere but the top level, and any top-level item that is not a
 * step when `layout` is `"wizard"`, are errors, as is a step `showIf` that
 * reads a field in the same or a later step (see `checkConditions`).
 * `review: true` without `layout: "wizard"` is an error too.
 *
 * `def` must have passed `parseFormDef`: field IDs are read as value paths here,
 * and an ID the schema refuses can throw.
 */
export function checkDefinition(def: FormDef, registry: FieldRegistry): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const emptyDefault = (path: ReadonlyArray<string | number>, type: string): DefinitionIssue => ({
    path: formatIssuePath(path),
    message: `"" is not a ${type} value, so the field starts empty instead; remove the default`,
    severity: 'warning',
  });
  for (const { field, path } of locateFields(def)) {
    // A blank message passes the schema (it has a character) but shows the user nothing.
    field.validation?.rules?.forEach((rule, index) => {
      if (rule.message.trim() !== '') return;
      issues.push({
        path: formatIssuePath([...path, 'validation', 'rules', index, 'message']),
        message: 'Rule message is empty; say what the user should change',
        severity: 'error',
      });
    });
    const fieldType = registry.get(field.type);
    if (!fieldType) {
      issues.push({
        path: formatIssuePath([...path, 'type']),
        message: `Unknown field type "${field.type}"`,
        severity: 'warning',
      });
      continue;
    }
    // The numeric rules never apply to a date's string (or a range's object), so say where the bounds go.
    if (isDateFieldType(field.type)) {
      for (const rule of ['min', 'max'] as const) {
        if (field.validation?.[rule] === undefined) continue;
        issues.push({
          path: formatIssuePath([...path, 'validation', rule]),
          message: `"${rule}" does not apply to a ${field.type} field; use props.${rule}`,
          severity: 'warning',
        });
      }
    }
    if (isEmptyStringForType(fieldType, field.defaultValue)) issues.push(emptyDefault([...path, 'defaultValue'], field.type));
    const result = fieldType.propsSchema?.safeParse(resolveFieldProps(fieldType, field));
    const badKeys = new Set<string>();
    if (result && !result.success) {
      for (const issue of result.error.issues) {
        issues.push({
          path: formatIssuePath([...path, 'props', ...issue.path]),
          message: issue.message,
          severity: 'error',
        });
        if (typeof issue.path[0] === 'string') badKeys.add(issue.path[0]);
        // An unknown key in a strict object has no path of its own; the names are on the issue.
        const unknown = (issue as { keys?: unknown }).keys;
        if (Array.isArray(unknown)) for (const key of unknown) if (typeof key === 'string') badKeys.add(key);
      }
      // A type's own check reads `props`, so it sees them without the ones that failed (their defaults apply instead).
      // `props` that are not an object cannot be read at all, so the check is skipped.
      if (field.props !== undefined && !isPlainRecord(field.props)) continue;
    }
    const checked =
      badKeys.size === 0 ? field : { ...field, props: Object.fromEntries(Object.entries(field.props ?? {}).filter(([key]) => !badKeys.has(key))) };
    try {
      for (const found of fieldType.checkField?.(checked) ?? []) {
        issues.push({ path: formatIssuePath([...path, ...found.path]), message: found.message, severity: found.severity });
      }
    } catch (error) {
      issues.push({
        path: formatIssuePath(path),
        message: `The check for ${field.type} fields failed: ${error instanceof Error ? error.message : String(error)}`,
        severity: 'error',
      });
    }
  }
  // A default item's value is a starting value too: `createRepeatItem` replaces the same `''`.
  for (const { repeat, path } of formRepeats(def)) {
    if (!Array.isArray(repeat.defaultValue)) continue;
    const fields = locateFields(repeat).map((location) => location.field);
    repeat.defaultValue.forEach((item: unknown, index) => {
      if (!isNonArrayObject(item)) return;
      for (const field of fields) {
        const fieldType = registry.get(field.type);
        if (fieldType && isEmptyStringForType(fieldType, getPath(item, field.id))) {
          issues.push(emptyDefault([...path, 'defaultValue', index, field.id], field.type));
        }
      }
    });
  }
  if (def.layout === 'wizard' && def.columns !== undefined) {
    issues.push({
      path: 'columns',
      message: 'A wizard form has no form-level columns; set `columns` on a step instead',
      severity: 'error',
    });
  }
  if (def.review === true && def.layout !== 'wizard') {
    issues.push({
      path: 'review',
      message: '`review` needs `layout: "wizard"`; a standard form has no review state',
      severity: 'error',
    });
  }
  if (def.layout === 'wizard') {
    def.fields.forEach((item, index) => {
      if (isStep(item)) return;
      issues.push({
        path: formatIssuePath(['fields', index]),
        message: 'A wizard form holds only steps at the top level; put this inside a step',
        severity: 'error',
      });
    });
  }
  for (const { path, containers } of formSteps(def)) {
    if (containers.length === 0) continue;
    issues.push({
      path: formatIssuePath(path),
      message: 'A step must be at the top level of the form, not inside a step, section or repeating group',
      severity: 'error',
    });
  }
  issues.push(...checkConditions(def, registry), ...checkMigrations(def));
  return issues;
}
