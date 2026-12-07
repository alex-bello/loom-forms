import type { FieldDef, FormDef } from '@loom-forms/core';
import { z } from 'zod';

/** A property panel for a field type's `props`, generated from its `propsSchema`. */
export interface PropsForm {
  /** A loom-forms definition with one field per property that maps onto a built-in type. */
  definition: FormDef;
  /** Properties edited as JSON because they do not map onto a built-in type (lists, objects, …). */
  jsonKeys: string[];
  /** Properties the schema requires. */
  required: ReadonlySet<string>;
  /**
   * The schema could not be read as an object of properties at all, so the
   * whole `props` object is edited as JSON.
   */
  wholeJson: boolean;
}

/** How generated settings are labelled; by default the readable key and the raw enum values. */
export interface PropsFormNames {
  label(key: string, fallback: string): string;
  option(key: string, value: string): string;
}

const plainNames: PropsFormNames = { label: (_key, fallback) => fallback, option: (_key, value) => value };

interface JsonSchemaProperty {
  type?: string | string[];
  enum?: unknown[];
  title?: string;
  description?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
}

/** `inputType` → "Input type". A schema's own `title` (Zod `.meta({ title })`) wins over this in the generated form. */
export function humanize(key: string): string {
  const words = key
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Keys that can be field IDs in the generated form (no dots: a dot would nest the value). */
const PLAIN_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Bounds beyond this are just "any integer", not a limit an author sets. */
const UNBOUNDED = Number.MAX_SAFE_INTEGER;

function numberField(key: string, property: JsonSchemaProperty, integer: boolean, names: PropsFormNames): FieldDef {
  let min = property.minimum;
  if (min === undefined && property.exclusiveMinimum !== undefined && integer) min = Math.floor(property.exclusiveMinimum) + 1;
  let max = property.maximum !== undefined && Math.abs(property.maximum) < UNBOUNDED ? property.maximum : undefined;
  if (max === undefined && property.exclusiveMaximum !== undefined && integer) max = Math.ceil(property.exclusiveMaximum) - 1;
  const validation = { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
  return {
    id: key,
    type: 'number',
    label: names.label(key, property.title ?? humanize(key)),
    ...(property.description ? { description: property.description } : {}),
    ...(Object.keys(validation).length > 0 ? { validation } : {}),
    ...(integer ? { props: { step: 1 } } : {}),
  };
}

function fieldFor(key: string, property: JsonSchemaProperty, names: PropsFormNames): FieldDef | undefined {
  if (!PLAIN_KEY.test(key)) return undefined;
  const type = Array.isArray(property.type) ? undefined : property.type;
  const common = { id: key, label: names.label(key, property.title ?? humanize(key)), ...(property.description ? { description: property.description } : {}) };
  if (type === 'string' && property.enum?.every((option) => typeof option === 'string')) {
    const options = (property.enum as string[]).map((value) => ({ value, label: names.option(key, value) }));
    return options.length > 0 ? { ...common, type: 'select', props: { options } } : undefined;
  }
  if (type === 'string' && property.enum === undefined) return { ...common, type: 'text' };
  if (type === 'number' || type === 'integer') return numberField(key, property, type === 'integer', names);
  if (type === 'boolean') return { ...common, type: 'checkbox' };
  return undefined;
}

/**
 * Turns a field type's `propsSchema` into a property panel: a loom-forms
 * definition for the properties that map onto built-in types (string → text,
 * string enum → select, number and integer → number with bounds, boolean →
 * checkbox) and a list of the rest, which are edited as JSON.
 */
export function propsFormFromSchema(propsSchema: z.ZodType | undefined, names: PropsFormNames = plainNames): PropsForm {
  const empty: PropsForm = { definition: { id: 'props', version: 1, fields: [] }, jsonKeys: [], required: new Set(), wholeJson: true };
  if (!propsSchema) return empty;
  let schema: { type?: unknown; properties?: Record<string, JsonSchemaProperty>; required?: string[] };
  try {
    schema = z.toJSONSchema(propsSchema, { io: 'input', unrepresentable: 'any' }) as typeof schema;
  } catch {
    return empty;
  }
  if (schema.type !== 'object' || !schema.properties) return empty;

  const fields: FieldDef[] = [];
  const jsonKeys: string[] = [];
  for (const [key, property] of Object.entries(schema.properties)) {
    const field = fieldFor(key, property, names);
    if (field) fields.push(field);
    else jsonKeys.push(key);
  }
  return {
    definition: { id: 'props', version: 1, fields },
    jsonKeys,
    required: new Set(schema.required ?? []),
    wholeJson: false,
  };
}

/** Structural equality for JSON-like values. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => Object.hasOwn(b, key) && jsonEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

/**
 * The field's `props` after one property changed, kept minimal: a value equal
 * to the type's default is removed, and so is an empty value (`''`, `null`,
 * or `false` with no default) unless the schema requires the property.
 * Returns `undefined` when no props are left.
 */
export function applyPropChange(
  props: Record<string, unknown> | undefined,
  key: string,
  value: unknown,
  defaults: Record<string, unknown> | undefined,
  required: ReadonlySet<string>,
): Record<string, unknown> | undefined {
  const next = { ...props };
  const hasDefault = defaults !== undefined && Object.hasOwn(defaults, key);
  const blank = value === '' || value === null || (value === false && !hasDefault);
  if (value === undefined || (hasDefault && jsonEqual(value, defaults[key])) || (blank && !required.has(key))) delete next[key];
  else next[key] = value;
  return Object.keys(next).length > 0 ? next : undefined;
}
