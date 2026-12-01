import { FORBIDDEN_PATH_SEGMENTS } from './schema';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function splitPath(path: string): string[] {
  const segments = path.split('.');
  for (const segment of segments) {
    if (FORBIDDEN_PATH_SEGMENTS.has(segment)) {
      throw new Error(`Refusing to use path segment "${segment}" in "${path}"`);
    }
  }
  return segments;
}

/** Reads a dot-separated path, e.g. `getPath(values, 'address.city')`. */
export function getPath(source: unknown, path: string): unknown {
  let current: unknown = source;
  for (const segment of splitPath(path)) {
    if (!isPlainObject(current) || !Object.hasOwn(current, segment)) return undefined;
    current = current[segment];
  }
  return current;
}

/**
 * Returns a copy of `source` with `value` at `path`. Only the objects along the
 * path are copied, so unchanged branches keep their identity (cheap equality
 * checks in React). Non-object intermediates are replaced with `{}`.
 */
export function setPath<T extends Record<string, unknown>>(source: T, path: string, value: unknown): T {
  const [head, ...rest] = splitPath(path) as [string, ...string[]];
  const child = rest.length === 0 ? value : setPath(isPlainObject(source[head]) ? source[head] : {}, rest.join('.'), value);
  return { ...source, [head]: child };
}
