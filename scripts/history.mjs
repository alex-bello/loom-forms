/**
 * The parts of check-history.mjs that need no git checkout, tested in
 * history.test.mjs.
 */
import { namesHost } from './host-names.mjs';

/**
 * The objects in the output of `git cat-file --batch`: each is a header
 * line `<oid> <type> <size>`, then `size` bytes of content and a newline. A
 * `<name> missing` or `ambiguous` line is an error: every object asked for
 * must be read, or the check could pass without seeing it.
 */
export function parseCatFileBatch(output) {
  const buffer = Buffer.isBuffer(output) ? output : Buffer.from(output);
  const objects = [];
  let offset = 0;
  while (offset < buffer.length) {
    const newline = buffer.indexOf(0x0a, offset);
    if (newline === -1) throw new Error('git cat-file --batch output ends in the middle of a header');
    const header = buffer.toString('utf8', offset, newline).split(' ');
    offset = newline + 1;
    if (header[1] === 'missing' || header[1] === 'ambiguous') throw new Error(`git cat-file --batch could not read an object (${header[1]})`);
    const [oid, type, size] = header;
    const length = Number(size);
    if (!oid || !type || !Number.isInteger(length) || offset + length > buffer.length) {
      throw new Error('git cat-file --batch output is not in the expected form');
    }
    objects.push({ oid, type, content: buffer.subarray(offset, offset + length) });
    offset += length + 1;
  }
  return objects;
}

/**
 * The objects whose raw content (see `namesHost`: binary and UTF-16 content
 * and tree entry names are searched too) contains one of `hosts`, a
 * subdomain included, in any letter case.
 */
export function objectsNamingHost(objects, hosts) {
  return objects.filter(({ content }) => namesHost(content, hosts));
}
