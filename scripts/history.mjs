/**
 * The parts of check-history.mjs that need no git checkout, tested in
 * history.test.mjs.
 */

/**
 * The objects in the output of `git cat-file --batch`: each is a header
 * line `<oid> <type> <size>`, then `size` bytes of content and a newline. A
 * `<name> missing` line is skipped.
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
    if (header[1] === 'missing') continue;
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
 * The objects whose raw content (read as Latin-1, so binary content and
 * tree entry names are searched too) contains one of `hosts`, a subdomain
 * included, in any letter case.
 */
export function objectsNamingHost(objects, hosts) {
  const names = hosts.map((host) => host.toLowerCase().replace(/\.$/, '')).filter(Boolean);
  return objects.filter(({ content }) => {
    const text = content.toString('latin1').toLowerCase();
    return names.some((host) => text.includes(host));
  });
}
