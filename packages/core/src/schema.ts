import { z } from 'zod';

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
});

export const formDefSchema = z
  .strictObject({
    /** Optional pointer to a JSON Schema, so editors can offer completion. */
    $schema: z.string().optional(),
    id: z.string().min(1),
    /** Incremented whenever the definition changes; stored alongside submissions. */
    version: z.number().int().positive(),
    title: z.string().optional(),
    description: z.string().optional(),
    fields: z.array(fieldDefSchema),
  })
  .superRefine((def, ctx) => {
    const seen = new Map<string, number>();
    def.fields.forEach((field, index) => {
      if (seen.has(field.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['fields', index, 'id'],
          message: `Duplicate field id "${field.id}"`,
        });
      }
      seen.set(field.id, index);
      if (field.showIf && conditionDepth(field.showIf) > MAX_CONDITION_DEPTH) {
        ctx.addIssue({
          code: 'custom',
          path: ['fields', index, 'showIf'],
          message: `Conditions may nest at most ${MAX_CONDITION_DEPTH} levels deep`,
        });
      }
    });

    // "address" and "address.city" cannot both be fields: one would overwrite
    // the other in the values object.
    const ids = [...seen.keys()];
    for (const [id, index] of seen) {
      const parent = ids.find((other) => id.startsWith(`${other}.`));
      if (parent !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['fields', index, 'id'],
          message: `Field id "${id}" is nested under field "${parent}", which already holds a value`,
        });
      }
    }
  });

export type ValidationRules = z.infer<typeof validationRulesSchema>;
export type FieldDef = z.infer<typeof fieldDefSchema>;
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
    issues: result.error.issues.map((issue) => ({
      path: formatIssuePath(issue.path),
      message: issue.message,
      severity: 'error',
    })),
  };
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
