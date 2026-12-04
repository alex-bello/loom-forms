/**
 * Two guards for "is this a record I can read keys from". Internal: not
 * exported from the package. They differ only in which prototypes they accept,
 * so each module says which meaning it needs by which one it imports.
 */

/** A plain object, as `JSON.parse` makes them: not an array, a class instance, a `Date` or a `Map`. */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Any object that is not an array, whatever its prototype: a class instance, a
 * `Date` or a `Map` passes. For reading keys from, or using as a base for, a
 * value that may not have come from `JSON.parse`; use `isPlainRecord` where such
 * values must be refused.
 */
export function isNonArrayObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
