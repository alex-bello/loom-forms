import { FORBIDDEN_PATH_SEGMENTS } from './schema';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A key of an object, or an index into an array. */
type Segment = string | number;

/** `name` followed by any number of `[index]` parts; an index is 0 or has no leading zeros. */
const PART = /^([^[\]]+)((?:\[(?:0|[1-9][0-9]*)\])*)$/;

/**
 * Splits a value path into keys and indexes: `children[2].name` becomes
 * `['children', 2, 'name']`. Throws on malformed indexes (`[-1]`, `[01]`,
 * `[1.5]`, `[]`) and on the segments that could reach `Object.prototype`.
 */
function splitPath(path: string): Segment[] {
  const segments: Segment[] = [];
  for (const part of path.split('.')) {
    const match = PART.exec(part);
    if (!match) throw new Error(`Invalid path "${path}"`);
    const key = match[1]!;
    if (FORBIDDEN_PATH_SEGMENTS.has(key)) {
      throw new Error(`Refusing to use path segment "${key}" in "${path}"`);
    }
    segments.push(key);
    for (const index of match[2]!.matchAll(/\[(\d+)\]/g)) segments.push(Number(index[1]));
  }
  return segments;
}

function child(current: unknown, segment: Segment): unknown {
  if (typeof segment === 'number') return Array.isArray(current) && segment < current.length ? current[segment] : undefined;
  return isPlainObject(current) && Object.hasOwn(current, segment) ? current[segment] : undefined;
}

/**
 * Reads a value path: dot-separated keys, with `[index]` for an item of an
 * array, e.g. `getPath(values, 'address.city')` or `getPath(values, 'children[0].name')`.
 * Returns `undefined` when anything along the path is missing or of another shape.
 */
export function getPath(source: unknown, path: string): unknown {
  let current: unknown = source;
  for (const segment of splitPath(path)) {
    current = child(current, segment);
    if (current === undefined) return undefined;
  }
  return current;
}

function setSegments(source: unknown, segments: readonly Segment[], value: unknown, path: string): unknown {
  const [head, ...rest] = segments as [Segment, ...Segment[]];
  if (typeof head === 'number') {
    const array = Array.isArray(source) ? source : [];
    if (head > array.length) {
      throw new RangeError(`Cannot write "${path}": index ${head} is past the end of an array of ${array.length}`);
    }
    const copy = [...array];
    copy[head] = rest.length === 0 ? value : setSegments(array[head], rest, value, path);
    return copy;
  }
  const object = isPlainObject(source) ? source : {};
  return { ...object, [head]: rest.length === 0 ? value : setSegments(object[head], rest, value, path) };
}

/**
 * Returns a copy of `source` with `value` at `path`. Only the objects and
 * arrays along the path are copied, so unchanged branches keep their identity
 * (cheap equality checks in React). Missing or wrongly shaped intermediates
 * are replaced with `{}` (or `[]` before an index). An index may be at most
 * one past the end of its array, so writes never leave holes.
 */
export function setPath<T extends Record<string, unknown>>(source: T, path: string, value: unknown): T {
  return setSegments(source, splitPath(path), value, path) as T;
}

function deleteSegments(source: unknown, segments: readonly Segment[]): unknown {
  const [head, ...rest] = segments as [Segment, ...Segment[]];
  if (typeof head === 'number') {
    if (!Array.isArray(source) || head >= source.length) return source;
    if (rest.length === 0) return source.filter((_item, index) => index !== head);
    const next = deleteSegments(source[head], rest);
    if (next === source[head]) return source;
    const copy = [...source];
    copy[head] = next;
    return copy;
  }
  if (!isPlainObject(source) || !Object.hasOwn(source, head)) return source;
  if (rest.length === 0) {
    const { [head]: _removed, ...remaining } = source;
    return remaining;
  }
  const next = deleteSegments(source[head], rest);
  return next === source[head] ? source : { ...source, [head]: next };
}

/**
 * Returns a copy of `source` without the value at `path`, copying only the
 * objects and arrays along the path. Returns `source` itself when nothing is
 * there. Parent objects are kept even if they end up empty. A path ending in
 * an index removes that item, so later items move up.
 */
export function deletePath<T extends Record<string, unknown>>(source: T, path: string): T {
  return deleteSegments(source, splitPath(path)) as T;
}
