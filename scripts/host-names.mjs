/**
 * Finding a private host's name in text, shared by check-packages.mjs (via
 * packages/package-links.mjs) and check-history.mjs.
 *
 * The match is a plain substring match in any letter case, so a subdomain
 * (`ci.<host>`) matches too, and so does any longer name that ends with the
 * host's labels. That is meant for the long, dotted names of git hosts; a
 * very short host name would match unrelated text.
 */

/** A host name in lower case, without the trailing dot of a fully qualified name. */
export const normalHost = (host) => host.toLowerCase().replace(/\.$/, '');

/**
 * Whether `content` (a string, or bytes searched as Latin-1 and as UTF-16LE,
 * so binary files and UTF-16 text are covered) names one of `hosts`.
 * Compressed content (gzip, zip, PNG text chunks) is not unpacked.
 */
export function namesHost(content, hosts) {
  const names = hosts.map(normalHost).filter(Boolean);
  if (names.length === 0) return false;
  const texts = typeof content === 'string'
    ? [content]
    : [Buffer.from(content).toString('latin1'), Buffer.from(content).toString('utf16le'), Buffer.from(content).subarray(1).toString('utf16le')];
  return texts.some((text) => {
    const lower = text.toLowerCase();
    return names.some((host) => lower.includes(host));
  });
}
