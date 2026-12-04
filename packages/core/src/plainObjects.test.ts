import { describe, expect, it } from 'vitest';
import { isNonArrayObject, isPlainRecord } from './plainObjects';

class Point {
  x = 1;
}

const nullPrototype = Object.assign(Object.create(null), { a: 1 });

// [label, value, strict (isPlainRecord), loose (isNonArrayObject)]
const cases: [string, unknown, boolean, boolean][] = [
  ['undefined', undefined, false, false],
  ['null', null, false, false],
  ['a number', 1, false, false],
  ['a string', 'text', false, false],
  ['a function', () => 1, false, false],
  ['an array', [], false, false],
  ['an object literal', {}, true, true],
  ['an object with a null prototype', nullPrototype, true, true],
  ['a Date', new Date(0), false, true],
  ['a Map', new Map(), false, true],
  ['a class instance', new Point(), false, true],
];

describe('isPlainRecord', () => {
  it.each(cases)('%s', (_label, value, strict) => {
    expect(isPlainRecord(value)).toBe(strict);
  });
});

describe('isNonArrayObject', () => {
  it.each(cases)('%s', (_label, value, _strict, loose) => {
    expect(isNonArrayObject(value)).toBe(loose);
  });
});
