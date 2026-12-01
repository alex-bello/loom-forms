import { z } from 'zod';
import { formSections, locateFields } from './tree';

/**
 * Field IDs are the keys used in the values object, so they must be stable and
 * never derived from labels. Dots create nested values: `address.city` is
 * stored at `values.address.city`.
 */
export const FIELD_ID_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;

/** Path segments that would let a definition write onto Object.prototype. */
export const FORBIDDEN_PATH_SEGMENTS: ReadonlySet<string> = new Set([
  '__proto__',
  'prototype',
  'constructor',
]);

function isValidRegExp(source: string): boolean {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}

export const validationRulesSchema = z.strictObject({
  /** Minimum numeric value (inclusive). */
  min: z.number().optional(),
  /** Maximum numeric value (inclusive). */
  max: z.number().optional(),
  /** Minimum string length. */
  minLength: z.number().int().nonnegative().optional(),
  /** Maximum string length. */
  maxLength: z.number().int().nonnegative().optional(),
  /** JavaScript regular expression source. Not implicitly anchored: use ^ and $. */
  pattern: z.string().refine(isValidRegExp, 'Invalid regular expression').optional(),
  /** Message shown when `pattern` does not match. */
  patternMessage: z.string().optional(),
});

const fieldIdSchema = z
  .string()
  .regex(FIELD_ID_PATTERN, 'Field id must be letters, digits and underscores, optionally dot-separated (e.g. "address.city")')
  .refine(
    (id) => id.split('.').every((segment) => !FORBIDDEN_PATH_SEGMENTS.has(segment)),
    'Field id may not contain the segments "__proto__", "prototype" or "constructor"',
  );

/** Operators that compare one field's value; a leaf condition has exactly one. */
export const CONDITION_OPERATORS = [
  'equals',
  'notEquals',
  'in',
  'notIn',
  'gt',
  'gte',
  'lt',
  'lte',
  'isEmpty',
  'isNotEmpty',
] as const;

/** Combinators that join other conditions. */
export const CONDITION_COMBINATORS = ['all', 'any', 'not'] as const;

/** How deeply `all` / `any` / `not` may nest inside one `showIf`. */
export const MAX_CONDITION_DEPTH = 8;

/**
 * A visibility condition: data, never code. Either a leaf,
 * `{ field, <one operator> }`, or exactly one combinator: `all` / `any` (a
 * non-empty list) or `not` (one condition). Modelled as one strict object with
 * a refinement instead of a union, so mistakes are reported at their exact
 * path (`showIf.all[1].field`) rather than as "no union member matched".
 */
export const conditionSchema = z
  .strictObject({
    /** The field whose value is tested. */
    field: fieldIdSchema.optional(),
    equals: z.json().optional(),
    notEquals: z.json().optional(),
    in: z.array(z.json()).optional(),
    notIn: z.array(z.json()).optional(),
    gt: z.number().optional(),
    gte: z.number().optional(),
    lt: z.number().optional(),
    lte: z.number().optional(),
    /** Uses the field type's `isEmpty`, the same rule as `required`. */
    isEmpty: z.literal(true).optional(),
    isNotEmpty: z.literal(true).optional(),
    get all() {
      return z.array(conditionSchema).min(1, '"all" needs at least one condition').optional();
    },
    get any() {
      return z.array(conditionSchema).min(1, '"any" needs at least one condition').optional();
    },
    get not() {
      return conditionSchema.optional();
    },
  })
  .superRefine((condition, ctx) => {
    const operators = CONDITION_OPERATORS.filter((key) => condition[key] !== undefined);
    const combinators = CONDITION_COMBINATORS.filter((key) => condition[key] !== undefined);
    const hasField = condition.field !== undefined;
    if (combinators.length > 1 || (combinators.length === 1 && (hasField || operators.length > 0))) {
      ctx.addIssue({ code: 'custom', message: 'A condition uses exactly one of "field", "all", "any" or "not"' });
    } else if (combinators.length === 0 && !hasField) {
      ctx.addIssue({ code: 'custom', message: 'A condition needs "field" and one operator, or "all", "any" or "not"' });
    } else if (hasField && operators.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: `A field condition needs exactly one operator (${CONDITION_OPERATORS.join(', ')})${
          operators.length > 1 ? `; found ${operators.join(', ')}` : ''
        }`,
      });
    }
  });

export type Condition = z.infer<typeof conditionSchema>;

/** Nesting depth of a condition: a leaf is 1. */
function conditionDepth(condition: Condition): number {
  const children = [...(condition.all ?? []), ...(condition.any ?? []), ...(condition.not ? [condition.not] : [])];
  return 1 + Math.max(0, ...children.map(conditionDepth));
}

export const fieldDefSchema = z.strictObject({
  id: fieldIdSchema,
  /** Key into the field type registry, e.g. "text", "select", or a custom type. */
  type: z.string().min(1),
  label: z.string().optional(),
  description: z.string().optional(),
  placeholder: z.string().optional(),
  required: z.boolean().optional(),
  disabled: z.boolean().optional(),
  /** Used when `initialValues` does not provide a value for this field. */
  defaultValue: z.unknown().optional(),
  validation: validationRulesSchema.optional(),
  /** Type-specific configuration (e.g. select options), checked by the type's `propsSchema`. */
  props: z.record(z.string(), z.unknown()).optional(),
  /** Show the field only while this condition holds; see `getVisibleFieldIds`. */
  showIf: conditionSchema.optional(),
  /** Columns this field spans in its section's grid (clamped to the section's `columns`). */
  span: z.number().int().min(1).max(4).optional(),
});

/** How deeply sections may nest inside each other. */
export const MAX_SECTION_DEPTH = 4;

/**
 * A titled group of fields and sections. It holds no value of its own: its
 * `id` names it for keys, DOM ids and conditions' error paths, and must not
 * equal a field ID. A hidden section (`showIf`) hides everything inside it.
 */
export const sectionDefSchema = z.strictObject({
  kind: z.literal('section'),
  id: fieldIdSchema,
  title: z.string().optional(),
  description: z.string().optional(),
  /** Grid columns for the section's direct children, 1–4. Defaults to 1. */
  columns: z.number().int().min(1).max(4).optional(),
  showIf: conditionSchema.optional(),
  get fields(): z.ZodArray<typeof formItemSchema> {
    return z.array(formItemSchema);
  },
});

/**
 * One step that turns values collected with the previous definition version
 * into values for this one. Steps are data, so they can be stored with the
 * definition and re-implemented by a backend; see `applyMigrations`.
 */
export const migrationStepSchema = z.discriminatedUnion('op', [
  /** Moves the value at `from` to `to` (overwriting `to`). */
  z.strictObject({ op: z.literal('rename'), from: fieldIdSchema, to: fieldIdSchema }),
  /** Removes the value at `field`. */
  z.strictObject({ op: z.literal('drop'), field: fieldIdSchema }),
  /** Replaces a string value at `field` that is a key of `map` with the mapped value. */
  z.strictObject({ op: z.literal('mapValues'), field: fieldIdSchema, map: z.record(z.string(), z.json()) }),
  /** Sets `value` at `field` when it has no value. */
  z.strictObject({ op: z.literal('setDefault'), field: fieldIdSchema, value: z.json() }),
]);

export type MigrationStep = z.infer<typeof migrationStepSchema>;

/** An entry in a `fields` array: a field, or a section holding more entries. */
export const formItemSchema: z.ZodUnion<[typeof sectionDefSchema, typeof fieldDefSchema]> = z.union([
  sectionDefSchema,
  fieldDefSchema,
]);

export const formDefSchema = z
  .strictObject({
    /** Optional pointer to a JSON Schema, so editors can offer completion. */
    $schema: z.string().optional(),
    id: z.string().min(1),
    /** Incremented whenever the definition changes; stored alongside submissions. */
    version: z.number().int().positive(),
    title: z.string().optional(),
    description: z.string().optional(),
    /** Fields and sections, in display order. Use `formFields(def)` for the flat list of fields. */
    fields: z.array(formItemSchema),
    /**
     * Steps that turn values collected with version `version - 1` into values
     * for this version, applied in order. See `migrateValues`.
     */
    migrations: z.array(migrationStepSchema).optional(),
  })
  .superRefine((def, ctx) => {
    const tooDeep = (showIf: Condition | undefined) => showIf !== undefined && conditionDepth(showIf) > MAX_CONDITION_DEPTH;
    const depthMessage = `Conditions may nest at most ${MAX_CONDITION_DEPTH} levels deep`;

    const fields = locateFields(def);
    const seen = new Map<string, Array<string | number>>();
    for (const { field, path } of fields) {
      if (seen.has(field.id)) {
        ctx.addIssue({ code: 'custom', path: [...path, 'id'], message: `Duplicate field id "${field.id}"` });
      } else {
        seen.set(field.id, path);
      }
      if (tooDeep(field.showIf)) ctx.addIssue({ code: 'custom', path: [...path, 'showIf'], message: depthMessage });
    }

    // "address" and "address.city" cannot both be fields: one would overwrite
    // the other in the values object.
    const ids = [...seen.keys()];
    for (const [id, path] of seen) {
      const parent = ids.find((other) => id.startsWith(`${other}.`));
      if (parent !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'id'],
          message: `Field id "${id}" is nested under field "${parent}", which already holds a value`,
        });
      }
    }

    const sectionIds = new Set<string>();
    for (const { section, path, sections } of formSections(def)) {
      if (sectionIds.has(section.id)) {
        ctx.addIssue({ code: 'custom', path: [...path, 'id'], message: `Duplicate section id "${section.id}"` });
      }
      sectionIds.add(section.id);
      if (seen.has(section.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'id'],
          message: `Section id "${section.id}" is also a field id; section and field ids must differ`,
        });
      }
      if (sections.length + 1 > MAX_SECTION_DEPTH) {
        ctx.addIssue({ code: 'custom', path, message: `Sections may nest at most ${MAX_SECTION_DEPTH} levels deep` });
      }
      if (tooDeep(section.showIf)) ctx.addIssue({ code: 'custom', path: [...path, 'showIf'], message: depthMessage });
    }
  });

export type ValidationRules = z.infer<typeof validationRulesSchema>;
export type FieldDef = z.infer<typeof fieldDefSchema>;
export type SectionDef = z.infer<typeof sectionDefSchema>;
export type FormItem = z.infer<typeof formItemSchema>;
export type FormDef = z.infer<typeof formDefSchema>;

/** A plain values object keyed by field ID (nested for dotted IDs). */
export type FormValues = Record<string, unknown>;

export interface DefinitionIssue {
  /** Location in the definition, e.g. `fields[2].id`. Empty for the root. */
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export type ParseResult<T> =
  | { success: true; data: T; issues: DefinitionIssue[] }
  | { success: false; issues: DefinitionIssue[] };

export function formatIssuePath(path: ReadonlyArray<PropertyKey>): string {
  return path.reduce<string>((out, segment) => {
    if (typeof segment === 'number') return `${out}[${segment}]`;
    return out ? `${out}.${String(segment)}` : String(segment);
  }, '');
}

/**
 * Deepest object/array nesting a definition may have. Far above any real form
 * (conditions are capped at MAX_CONDITION_DEPTH), but low enough that hostile
 * input cannot exhaust the stack in the recursive schema.
 */
export const MAX_DEFINITION_NESTING = 64;

/** Nesting depth of plain JSON data, measured iteratively so it cannot overflow. */
function nestingDepth(input: unknown, limit: number): number {
  let deepest = 0;
  const stack: Array<[unknown, number]> = [[input, 1]];
  while (stack.length > 0) {
    const [value, depth] = stack.pop()!;
    if (typeof value !== 'object' || value === null) continue;
    deepest = Math.max(deepest, depth);
    if (deepest > limit) return deepest;
    for (const child of Object.values(value)) stack.push([child, depth + 1]);
  }
  return deepest;
}

/** Validates an unknown value (e.g. parsed JSON from storage) as a form definition. */
export function parseFormDef(input: unknown): ParseResult<FormDef> {
  if (nestingDepth(input, MAX_DEFINITION_NESTING) > MAX_DEFINITION_NESTING) {
    return {
      success: false,
      issues: [{ path: '', message: `Definition is nested more than ${MAX_DEFINITION_NESTING} levels deep`, severity: 'error' }],
    };
  }
  const result = formDefSchema.safeParse(input);
  if (result.success) return { success: true, data: result.data, issues: [] };
  return {
    success: false,
    issues: expandItemUnionIssues(result.error.issues, [], input).map((issue) => ({
      path: formatIssuePath(issue.path),
      message: issue.message,
      severity: 'error',
    })),
  };
}

/** The value at `path` inside parsed JSON input, or `undefined`. */
function valueAt(input: unknown, path: ReadonlyArray<PropertyKey>): unknown {
  let current = input;
  for (const segment of path) {
    if (typeof current !== 'object' || current === null || !Object.hasOwn(current, segment)) return undefined;
    current = (current as Record<PropertyKey, unknown>)[segment];
  }
  return current;
}

type ParseIssue = z.core.$ZodIssue;

/**
 * Zod reports a failed field-or-section union as one "Invalid input" at the
 * entry. Report the issues of the branch the author meant instead (a `kind`
 * key means a section, anything else a field), at their full paths, so a typo
 * deep inside a section points at `fields[2].fields[0].type`.
 */
function expandItemUnionIssues(issues: readonly ParseIssue[], base: PropertyKey[], input: unknown): Array<{ path: PropertyKey[]; message: string }> {
  return issues.flatMap((issue) => {
    const path = [...base, ...issue.path];
    const isItemUnion =
      issue.code === 'invalid_union' && issue.errors.length === 2 && path.at(-2) === 'fields' && typeof path.at(-1) === 'number';
    if (!isItemUnion) return [{ path, message: issue.message }];
    const value = valueAt(input, path);
    const meantSection = typeof value === 'object' && value !== null && Object.hasOwn(value, 'kind');
    return expandItemUnionIssues(issue.errors[meantSection ? 0 : 1]!, path, input);
  });
}

/** Parses JSON text and validates it as a form definition. */
export function parseFormDefJson(json: string): ParseResult<FormDef> {
  let input: unknown;
  try {
    input = JSON.parse(json);
  } catch (error) {
    return {
      success: false,
      issues: [{ path: '', message: `Invalid JSON: ${(error as Error).message}`, severity: 'error' }],
    };
  }
  return parseFormDef(input);
}

/**
 * JSON Schema for form definitions, e.g. for editor completion or for
 * validating definitions in a non-JavaScript backend. Cross-field rules
 * (duplicate IDs, nested ID conflicts) are only enforced by `parseFormDef`.
 */
export function formDefJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(formDefSchema, { unrepresentable: 'any' }) as Record<string, unknown>;
}
