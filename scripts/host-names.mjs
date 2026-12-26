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

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `text` with every name of one of `hosts` (any letter case, subdomains
 * included) replaced by "a private git host".
 */
export function redact(text, hosts) {
  const names = hosts.map(normalHost).filter(Boolean);
  if (names.length === 0) return text;
  return String(text).replace(new RegExp(`(?:[a-z0-9-]+\\.)*(?:${names.map(escape).join('|')})`, 'gi'), 'a private git host');
}

/**
 * Makes console.log, console.warn and console.error redact `hosts` from
 * every string they print: one place at a script's output boundary, so no
 * message, a tool's output or one written later included, names a host.
 */
export function redactConsole(hosts) {
  for (const method of ['log', 'warn', 'error']) {
    const print = console[method].bind(console);
    console[method] = (...args) => print(...args.map((arg) => (typeof arg === 'string' ? redact(arg, hosts) : arg)));
  }
}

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
