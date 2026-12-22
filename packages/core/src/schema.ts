import { z } from 'zod';
import { formRepeats, formSections, formSteps, locateFields } from './tree';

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
  /**
   * Cross-field rules, checked after the type's own checks pass and only for a
   * non-empty value: for every rule whose `if` holds (default: always),
   * `require` must hold too, else the field's error is the rule's `message`.
   */
  get rules() {
    return z.array(validationRuleSchema).max(MAX_FIELD_RULES, `A field may have at most ${MAX_FIELD_RULES} rules`).optional();
  },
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

/** Names of form settings: field-ID style, without dots, and never a prototype key. */
const settingNameSchema = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Setting names are letters, digits and underscores, and do not start with a digit')
  .refine((name) => !FORBIDDEN_PATH_SEGMENTS.has(name), 'Setting name may not be "__proto__", "prototype" or "constructor"');

/** The most settings a form may define. */
export const MAX_FORM_SETTINGS = 50;

/** The most cross-field rules one field may have. */
export const MAX_FIELD_RULES = 10;

/** Longest message of a cross-field rule. */
export const MAX_RULE_MESSAGE_LENGTH = 200;

/**
 * What `gt` / `gte` / `lt` / `lte` compare a value with: a number, a string
 * (such as a date), `{ "field": id }` for another field's value, or
 * `{ "setting": name }` for one of the form's `settings`.
 */
const orderOperand = z.union([
  z.number(),
  z.string(),
  z.strictObject({ field: fieldIdSchema }),
  z.strictObject({ setting: settingNameSchema }),
]);

/** What an order operator compares with; see `conditionSchema`. */
export type ConditionOperand = z.infer<typeof orderOperand>;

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
    // A number compares numbers; a string compares strings in code-unit order, which is
    // time order for the zero-padded values of `date` and `datetime` fields.
    gt: orderOperand.optional(),
    gte: orderOperand.optional(),
    lt: orderOperand.optional(),
    lte: orderOperand.optional(),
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

/** One cross-field rule of a field's `validation.rules`. */
export const validationRuleSchema = z.strictObject({
  /** The rule applies only while this holds. Without it, the rule always applies. */
  if: conditionSchema.optional(),
  /** What must hold for the value to be accepted. */
  require: conditionSchema,
  /** The field's error when the rule applies and `require` does not hold. */
  message: z.string().min(1, 'A rule needs a message').max(MAX_RULE_MESSAGE_LENGTH, `A rule message is at most ${MAX_RULE_MESSAGE_LENGTH} characters`),
});

export type ValidationRule = z.infer<typeof validationRuleSchema>;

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
  /**
   * Columns this section takes in its parent's grid, 1–4 (clamped to the
   * parent's `columns`). Without it the section takes a full row.
   */
  span: z.number().int().min(1).max(4).optional(),
  showIf: conditionSchema.optional(),
  get fields(): z.ZodArray<typeof formItemSchema> {
    return z.array(formItemSchema);
  },
});

/**
 * A step of the form: a titled group of fields, sections and repeating groups
 * that counts as one level toward `MAX_SECTION_DEPTH`. Like a section it holds
 * no value of its own, its `id` is unique among steps and must differ from
 * every field, section and repeating group ID, and a hidden step (`showIf`)
 * hides everything inside it. In a standard form it renders as a titled section.
 */
export const stepDefSchema = z.strictObject({
  kind: z.literal('step'),
  id: fieldIdSchema,
  title: z.string(),
  description: z.string().optional(),
  /** Grid columns for the step's direct children, 1–4. Defaults to 1. */
  columns: z.number().int().min(1).max(4).optional(),
  showIf: conditionSchema.optional(),
  get fields(): z.ZodArray<typeof formItemSchema> {
    return z.array(formItemSchema);
  },
});

/** The most items a repeating group may hold; also its default `maxItems`. */
export const MAX_REPEAT_ITEMS = 100;

/**
 * Where a migration step reads or writes: a field ID, or `repeat[].field` for
 * a field inside every item of a repeating group (e.g. `children[].name`).
 */
const migrationPathSchema = z
  .string()
  .refine((path) => {
    const parts = path.split('[].');
    return parts.length <= 2 && parts.every((part) => fieldIdSchema.safeParse(part).success);
  }, 'Must be a field id, or "group[].field" for a field in every item of a repeating group (e.g. "children[].name")');

/** The repeating group a migration path reaches into, or `undefined` for a plain field ID. */
export function repeatOfMigrationPath(path: string): string | undefined {
  const index = path.indexOf('[].');
  return index === -1 ? undefined : path.slice(0, index);
}

/**
 * A repeating group: its fields are answered once per item. The group's `id`
 * holds the value, an array of item objects, so it shares the field-ID
 * namespace. Inside an item, field IDs are relative: field `name` in repeat
 * `children` is stored at `children[0].name`. Repeats may hold sections but
 * not other repeats.
 */
export const repeatDefSchema = z.strictObject({
  kind: z.literal('repeat'),
  id: fieldIdSchema,
  /** The group's heading (a `legend` in the form, a heading in text outputs). */
  title: z.string().optional(),
  description: z.string().optional(),
  /** What one item is called, e.g. "Child": items are headed "Child 1", "Child 2". */
  itemLabel: z.string().optional(),
  /** Fewest items the group accepts; also how many a new form starts with. Defaults to 0. */
  minItems: z.number().int().min(0).max(MAX_REPEAT_ITEMS).optional(),
  /** Most items the group accepts, at most `MAX_REPEAT_ITEMS` (its default). */
  maxItems: z.number().int().min(1).max(MAX_REPEAT_ITEMS).optional(),
  /** Grid columns for each item's direct children, 1–4. Defaults to 1. */
  columns: z.number().int().min(1).max(4).optional(),
  showIf: conditionSchema.optional(),
  /** Starting items when `initialValues` has none; otherwise `minItems` new items. */
  defaultValue: z.array(z.record(z.string(), z.unknown())).optional(),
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
  z
    .strictObject({ op: z.literal('rename'), from: migrationPathSchema, to: migrationPathSchema })
    .refine((step) => repeatOfMigrationPath(step.from) === repeatOfMigrationPath(step.to), {
      message: 'A rename with a "[]" path must stay inside the same repeating group (e.g. "children[].name" to "children[].fullName")',
      path: ['to'],
    }),
  /** Removes the value at `field`. */
  z.strictObject({ op: z.literal('drop'), field: migrationPathSchema }),
  /** Replaces a string value at `field` that is a key of `map` with the mapped value. */
  z.strictObject({ op: z.literal('mapValues'), field: migrationPathSchema, map: z.record(z.string(), z.json()) }),
  /** Sets `value` at `field` when it has no value. */
  z.strictObject({ op: z.literal('setDefault'), field: migrationPathSchema, value: z.json() }),
]);

export type MigrationStep = z.infer<typeof migrationStepSchema>;

/** An entry in a `fields` array: a field, or a section, repeating group or step holding more entries. */
export const formItemSchema: z.ZodUnion<[typeof sectionDefSchema, typeof repeatDefSchema, typeof stepDefSchema, typeof fieldDefSchema]> = z.union([
  sectionDefSchema,
  repeatDefSchema,
  stepDefSchema,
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
    /**
     * How the form is laid out: `"standard"` (the default) or `"wizard"`, where
     * every top-level item must be a step (`checkDefinition` reports otherwise).
     */
    layout: z.enum(['standard', 'wizard']).optional(),
    /**
     * Grid columns for the top-level items, 1–4. Defaults to 1. A top-level
     * field's `span` is clamped to it. Not allowed with `layout: "wizard"`
     * (`checkDefinition` reports it).
     */
    columns: z.number().int().min(1).max(4).optional(),
    /**
     * Wizard only: `true` adds a review page after the last visible step, where
     * the user checks the answers, can edit a step, and submits. The renderer
     * shows a built-in page unless the app gives its own. Not allowed without
     * `layout: "wizard"` (`checkDefinition` reports it); `false` is the same as
     * leaving it out. A definition that uses it needs a version of the library
     * that knows it (the schema is strict).
     */
    review: z.boolean().optional(),
    /** Fields and sections, in display order. Use `formFields(def)` for the flat list of fields. */
    fields: z.array(formItemSchema),
    /**
     * Steps that turn values collected with version `version - 1` into values
     * for this version, applied in order. See `migrateValues`.
     */
    migrations: z.array(migrationStepSchema).optional(),
    /**
     * Named constants that conditions can compare with, as `{ "setting": name }`
     * (e.g. `passThreshold: 70`). At most `MAX_FORM_SETTINGS`.
     */
    settings: z
      .record(settingNameSchema, z.union([z.string(), z.number(), z.boolean()]))
      .refine((settings) => Object.keys(settings).length <= MAX_FORM_SETTINGS, `A form may have at most ${MAX_FORM_SETTINGS} settings`)
      .optional(),
  })
  .superRefine((def, ctx) => {
    const tooDeep = (showIf: Condition | undefined) => showIf !== undefined && conditionDepth(showIf) > MAX_CONDITION_DEPTH;
    const depthMessage = `Conditions may nest at most ${MAX_CONDITION_DEPTH} levels deep`;

    const fields = locateFields(def);
    const repeats = formRepeats(def);
    // Fields and repeats both hold values, so they share one ID namespace.
    const seen = new Map<string, Array<string | number>>();
    const claim = (id: string, path: Array<string | number>) => {
      if (seen.has(id)) ctx.addIssue({ code: 'custom', path: [...path, 'id'], message: `Duplicate field id "${id}"` });
      else seen.set(id, path);
    };
    for (const { field, path } of fields) {
      claim(field.id, path);
      if (tooDeep(field.showIf)) ctx.addIssue({ code: 'custom', path: [...path, 'showIf'], message: depthMessage });
      field.validation?.rules?.forEach((rule, index) => {
        const at = [...path, 'validation', 'rules', index];
        if (tooDeep(rule.if)) ctx.addIssue({ code: 'custom', path: [...at, 'if'], message: depthMessage });
        if (tooDeep(rule.require)) ctx.addIssue({ code: 'custom', path: [...at, 'require'], message: depthMessage });
      });
    }
    for (const { repeat, path, within } of repeats) {
      claim(repeat.id, path);
      if (within) {
        ctx.addIssue({
          code: 'custom',
          path,
          message: `Repeating group "${repeat.id}" is inside repeating group "${within.id}"; repeating groups cannot be nested`,
        });
      }
      const max = repeat.maxItems ?? MAX_REPEAT_ITEMS;
      if (repeat.minItems !== undefined && repeat.minItems > max) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'minItems'],
          message: `minItems (${repeat.minItems}) is more than maxItems (${max})`,
        });
      }
      if (tooDeep(repeat.showIf)) ctx.addIssue({ code: 'custom', path: [...path, 'showIf'], message: depthMessage });
    }

    // "address" and "address.city" cannot both hold values in the same scope:
    // one would overwrite the other. Each repeating group's items are a scope
    // of their own; everything else is the top-level scope.
    const scopes = new Map<string | undefined, Array<[string, Array<string | number>]>>();
    const addToScope = (scope: string | undefined, id: string, path: Array<string | number>) =>
      scopes.set(scope, [...(scopes.get(scope) ?? []), [id, path]]);
    for (const { field, path, repeat } of fields) addToScope(repeat?.id, field.id, path);
    for (const { repeat, path, within } of repeats) addToScope(within?.id, repeat.id, path);
    for (const entries of scopes.values()) {
      for (const [id, path] of entries) {
        const parent = entries.find(([other]) => id.startsWith(`${other}.`))?.[0];
        if (parent !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [...path, 'id'],
            message: `Field id "${id}" is nested under field "${parent}", which already holds a value`,
          });
        }
      }
    }

    const sectionIds = new Set<string>();
    for (const { section, path, containers } of formSections(def)) {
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
      if (containers.length + 1 > MAX_SECTION_DEPTH) {
        ctx.addIssue({ code: 'custom', path, message: `Sections may nest at most ${MAX_SECTION_DEPTH} levels deep` });
      }
      if (tooDeep(section.showIf)) ctx.addIssue({ code: 'custom', path: [...path, 'showIf'], message: depthMessage });
    }
    for (const { repeat, path, containers } of repeats) {
      if (sectionIds.has(repeat.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'id'],
          message: `Repeating group id "${repeat.id}" is also a section id; section and field ids must differ`,
        });
      }
      if (containers.length + 1 > MAX_SECTION_DEPTH) {
        ctx.addIssue({ code: 'custom', path, message: `Sections and repeating groups may nest at most ${MAX_SECTION_DEPTH} levels deep` });
      }
    }

    const stepIds = new Set<string>();
    const otherIds = new Set([...sectionIds, ...repeats.map(({ repeat }) => repeat.id)]);
    for (const { step, path, containers } of formSteps(def)) {
      if (stepIds.has(step.id)) {
        ctx.addIssue({ code: 'custom', path: [...path, 'id'], message: `Duplicate step id "${step.id}"` });
      }
      stepIds.add(step.id);
      if (seen.has(step.id) || otherIds.has(step.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'id'],
          message: `Step id "${step.id}" is also a field, section or repeating group id; step ids must differ from them`,
        });
      }
      if (containers.length + 1 > MAX_SECTION_DEPTH) {
        ctx.addIssue({ code: 'custom', path, message: `Steps may nest at most ${MAX_SECTION_DEPTH} levels deep` });
      }
      if (tooDeep(step.showIf)) ctx.addIssue({ code: 'custom', path: [...path, 'showIf'], message: depthMessage });
    }
  });

export type ValidationRules = z.infer<typeof validationRulesSchema>;
export type FieldDef = z.infer<typeof fieldDefSchema>;
export type SectionDef = z.infer<typeof sectionDefSchema>;
export type StepDef = z.infer<typeof stepDefSchema>;
export type RepeatDef = z.infer<typeof repeatDefSchema>;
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
 * Zod reports a failed field, section or repeat union as one "Invalid input"
 * at the entry. Report the issues of the branch the author meant instead (see
 * below), at their full paths, so a typo
 * deep inside a section points at `fields[2].fields[0].type`.
 */
function expandItemUnionIssues(issues: readonly ParseIssue[], base: PropertyKey[], input: unknown): Array<{ path: PropertyKey[]; message: string }> {
  return issues.flatMap((issue) => {
    const path = [...base, ...issue.path];
    const isItemUnion =
      issue.code === 'invalid_union' && issue.errors.length === 4 && path.at(-2) === 'fields' && typeof path.at(-1) === 'number';
    if (!isItemUnion) return [{ path, message: issue.message }];
    const value = valueAt(input, path);
    const kind = typeof value === 'object' && value !== null && Object.hasOwn(value, 'kind') ? (value as { kind: unknown }).kind : undefined;
    // `kind: "repeat"` means a repeating group, `"step"` a step, any other `kind` a section, none a field.
    const branch = kind === 'repeat' ? 1 : kind === 'step' ? 2 : kind !== undefined ? 0 : 3;
    return expandItemUnionIssues(issue.errors[branch]!, path, input);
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
