/**
 * Rules for the links a published package carries: the URLs in its manifest
 * and the links in its Markdown files. Used by check-packages.mjs on each
 * tarball, and tested in package-links.test.mjs.
 *
 * Markdown links are found with patterns, not a full parser, in CommonMark's
 * order: fenced code and HTML comment blocks first, then, one paragraph at a
 * time, code spans and inline comments as they come. What is read: inline
 * links and images, reference definitions (not footnotes), autolinks
 * (`<https://…>`), bare `http(s)://` and `www.` URLs (which GitHub-flavoured
 * Markdown turns into links), and the `href`, `src` and `srcset` attributes
 * of HTML tags. Known limits, which can only report a problem that isn't
 * there, never miss one: a link in a 4-space indented code block is still
 * checked, and so is one inside an HTML block that Markdown wouldn't render.
 */
import { posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

/** The public home of the repository: every URL a package publishes about itself points here. */
export const PUBLIC_REPOSITORY = 'https://github.com/alex-bello/loom-forms';

/** The only URL schemes a packaged Markdown file may link to. */
const ALLOWED_SCHEMES = new Set(['https:', 'mailto:']);

/** The `homepage`, `bugs` and `repository` fields each package's manifest must have. */
export function expectedMetadata(name) {
  return {
    homepage: `${PUBLIC_REPOSITORY}/tree/main/packages/${name}#readme`,
    bugs: `${PUBLIC_REPOSITORY}/issues`,
    repository: { type: 'git', url: `git+${PUBLIC_REPOSITORY}.git`, directory: `packages/${name}` },
  };
}

/**
 * Problems with the URLs in a published manifest: `homepage`, `bugs` (a
 * string) and `repository` must have exactly the values of
 * `expectedMetadata(name)`, in any key order, and no other field may contain
 * a URL.
 */
export function manifestUrlProblems(manifest, name) {
  const problems = [];
  const expected = expectedMetadata(name);
  for (const field of ['homepage', 'bugs']) {
    if (manifest[field] !== expected[field]) problems.push(`${field} is ${JSON.stringify(manifest[field])}, not ${JSON.stringify(expected[field])}`);
  }
  const repository = manifest.repository;
  if (typeof repository !== 'object' || repository === null || Array.isArray(repository)) {
    problems.push(`repository is ${JSON.stringify(repository)}, not ${JSON.stringify(expected.repository)}`);
  } else if (!isDeepStrictEqual(repository, expected.repository)) {
    for (const key of new Set([...Object.keys(expected.repository), ...Object.keys(repository)])) {
      if (repository[key] !== expected.repository[key]) {
        problems.push(`repository.${key} is ${JSON.stringify(repository[key])}, not ${JSON.stringify(expected.repository[key])}`);
      }
    }
  }
  const { homepage, bugs, repository: _repository, ...rest } = manifest;
  if (JSON.stringify(rest).includes('://')) problems.push('the published manifest has a URL outside homepage, bugs and repository');
  return problems;
}

/**
 * One paragraph with its code spans and complete inline HTML comments
 * removed, scanned left to right as CommonMark does: a run of backticks opens
 * a code span only if a run of the same length closes it, and `<!--` is a
 * comment only if `-->` follows; otherwise both are plain text.
 */
function withoutInlineCode(paragraph) {
  let out = '';
  let i = 0;
  while (i < paragraph.length) {
    if (paragraph[i] === '`') {
      let end = i;
      while (paragraph[end] === '`') end++;
      const run = end - i;
      const close = new RegExp(`(?<!\`)\`{${run}}(?!\`)`, 'g');
      close.lastIndex = end;
      const match = close.exec(paragraph);
      if (match) {
        out += ' ';
        i = match.index + run;
      } else {
        out += paragraph.slice(i, end);
        i = end;
      }
    } else if (paragraph.startsWith('<!--', i) && paragraph.indexOf('-->', i + 4) !== -1) {
      out += ' ';
      i = paragraph.indexOf('-->', i + 4) + 3;
    } else {
      out += paragraph[i++];
    }
  }
  return out;
}

/**
 * The text with fenced code, HTML comment blocks, code spans and inline
 * comments removed. An HTML comment block starts a line and runs to `-->` or
 * the end of the text; a code span or inline comment never crosses a blank
 * line (also a blank `>` line in a blockquote).
 */
function withoutCode(markdown) {
  return markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '')
    .replace(/^ {0,3}<!--[\s\S]*?(?:-->|(?![\s\S]))/gm, '')
    .split(/\n[ \t>]*\n/)
    .map(withoutInlineCode)
    .join('\n\n');
}

/** An HTML open tag, as CommonMark defines one; group 1 is its attributes. */
const HTML_TAG = /<[a-z][a-z0-9-]*((?:\s+[a-z_:][a-z0-9_.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/gi;
const HTML_ATTRIBUTE = /\s+([a-z_:][a-z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gi;

/**
 * Link targets in a Markdown text: inline links and images, reference
 * definitions (not footnotes), autolinks, bare URLs, and HTML `href`, `src`
 * and `srcset` attributes. A bare `www.` URL is returned as `https://www.…`.
 */
export function markdownLinkTargets(markdown) {
  const text = withoutCode(markdown);
  const targets = [];
  for (const match of text.matchAll(/\]\(\s*(<[^>\n]*>|[^)\s]+)/g)) targets.push(match[1].replace(/^<|>$/g, ''));
  for (const match of text.matchAll(/^ {0,3}\[(?!\^)[^\]\n]+\]:\s*(<[^>\n]*>|\S+)/gm)) targets.push(match[1].replace(/^<|>$/g, ''));
  for (const match of text.matchAll(/<([a-z][a-z0-9+.-]{1,31}:[^\s<>]*)>/gi)) targets.push(match[1]);
  for (const match of text.matchAll(/(?<![\w/.:@-])(?:(?:https?|ftp):\/\/|www\.)[^\s<>"'`()\[\]]+/gi)) {
    const url = match[0].replace(/[.,;:!?*_~]+$/, '');
    targets.push(/^www\./i.test(url) ? `https://${url}` : url);
  }
  for (const [, attributes] of text.matchAll(HTML_TAG)) {
    for (const [, name, double, single, bare] of attributes.matchAll(HTML_ATTRIBUTE)) {
      const value = double ?? single ?? bare;
      if (value === undefined) continue;
      const attribute = name.toLowerCase();
      if (attribute === 'href' || attribute === 'src') targets.push(value.trim());
      else if (attribute === 'srcset') targets.push(...value.split(',').map((candidate) => candidate.trim().split(/\s+/)[0]).filter(Boolean));
    }
  }
  return [...new Set(targets)];
}

/** Whether `host` is one of `forbidden` or a subdomain of one. Hosts are lower case, without a trailing dot. */
function isForbiddenHost(host, forbidden) {
  return forbidden.some((name) => host === name || host.endsWith(`.${name}`));
}

/** A host name in lower case, without the trailing dot of a fully qualified name. */
const normalHost = (host) => host.toLowerCase().replace(/\.$/, '');

/**
 * Problems with the links in a packaged Markdown file, which the registry's
 * page shows outside the repository:
 * - a URL must use `https:` or `mailto:`, and must not point at one of
 *   `forbiddenHosts` (such as a private git host) or a subdomain of one;
 * - any other link that isn't an anchor must point at a file in the same
 *   tarball (such as `LICENSE`).
 * `file` and `files` are paths inside the package.
 */
export function markdownLinkProblems(markdown, file, files, { forbiddenHosts = [] } = {}) {
  const problems = [];
  const forbidden = forbiddenHosts.map(normalHost);
  for (const target of markdownLinkTargets(markdown)) {
    if (target.startsWith('#')) continue;
    const scheme = target.match(/^[a-z][a-z0-9+.-]*:/i)?.[0].toLowerCase();
    if (scheme) {
      if (!ALLOWED_SCHEMES.has(scheme)) {
        problems.push(`${file} links to ${target}: only https: and mailto: links work for every reader`);
      } else if (scheme === 'https:') {
        let host;
        try {
          host = normalHost(new URL(target).hostname);
        } catch {
          problems.push(`${file} links to ${target}, which is not a valid URL`);
          continue;
        }
        if (isForbiddenHost(host, forbidden)) problems.push(`${file} links to ${target}, on ${host}, which is not public: use ${PUBLIC_REPOSITORY} instead`);
      }
      continue;
    }
    const path = target.split(/[?#]/)[0];
    let decoded;
    try {
      decoded = decodeURI(path);
    } catch {
      problems.push(`${file} links to ${target}, which is not a valid URL path`);
      continue;
    }
    const resolved = posix.normalize(posix.join(posix.dirname(file), decoded));
    if (!path || path.startsWith('/') || resolved.startsWith('../') || resolved === '..' || !files.includes(resolved)) {
      problems.push(`${file} links to ${target}, which is not in the package: use ${PUBLIC_REPOSITORY}/blob/main/… instead`);
    }
  }
  return problems;
}

/**
 * Hosts of the given git remote URLs (`https://host/…`, `ssh://git@host/…`
 * or the scp-like `git@host:…`), except the public repository's own host.
 * Local paths (`/srv/x.git`, `C:/x`, `file://…`) have no host. check-packages
 * passes these as `forbiddenHosts`, so no private host name is written into
 * this repository. Only host names are returned, never a user or token.
 */
export function privateRemoteHosts(remoteUrls) {
  const publicHost = new URL(PUBLIC_REPOSITORY).hostname;
  const hosts = new Set();
  for (const url of remoteUrls) {
    let host;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
      try {
        host = new URL(url).hostname;
      } catch {
        host = undefined;
      }
    } else {
      host = url.match(/^(?:[^@/\\]+@)?([^:/\\[\]@]{2,}):(?!\/\/)/)?.[1];
    }
    if (host) {
      const name = normalHost(host.replace(/^\[|\]$/g, ''));
      if (name && name !== publicHost) hosts.add(name);
    }
  }
  return [...hosts];
}
