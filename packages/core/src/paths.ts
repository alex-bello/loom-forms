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

/**
 * Returns a copy of `source` without the key at `path`, copying only the
 * objects along the path. Returns `source` itself when nothing is there.
 * Parent objects are kept even if they end up empty.
 */
export function deletePath<T extends Record<string, unknown>>(source: T, path: string): T {
  const [head, ...rest] = splitPath(path) as [string, ...string[]];
  if (!Object.hasOwn(source, head)) return source;
  if (rest.length === 0) {
    const { [head]: _removed, ...remaining } = source;
    return remaining as T;
  }
  const child = source[head];
  if (!isPlainObject(child)) return source;
  const nextChild = deletePath(child, rest.join('.'));
  return nextChild === child ? source : { ...source, [head]: nextChild };
}
