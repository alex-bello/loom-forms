/**
 * Rules for the links a published package carries: the URLs in its manifest
 * and the links in its Markdown files. Used by check-packages.mjs on each
 * tarball, and tested in package-links.test.mjs.
 *
 * Markdown links are found with patterns, not a full parser. They cover
 * inline links and images, reference definitions, and raw HTML `href` and
 * `src` attributes, and they skip fenced code, code spans and HTML comments.
 * A link inside an indented (4-space) code block is still checked, which can
 * only report a problem that isn't there, never miss one.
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

/** The text with fenced code, HTML comments and code spans removed. A code span never crosses a blank line. */
function withoutCode(markdown) {
  return markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '')
    .replace(/<!--[\s\S]*?(?:-->|(?![\s\S]))/g, '')
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.replace(/(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, ''))
    .join('\n\n');
}

/**
 * Link targets in a Markdown text: inline links and images, reference
 * definitions (not footnotes), and HTML `href` and `src` attributes.
 */
export function markdownLinkTargets(markdown) {
  const text = withoutCode(markdown);
  const targets = [];
  for (const match of text.matchAll(/\]\(\s*(<[^>\n]*>|[^)\s]+)/g)) targets.push(match[1]);
  for (const match of text.matchAll(/^ {0,3}\[(?!\^)[^\]\n]+\]:\s*(<[^>\n]*>|\S+)/gm)) targets.push(match[1]);
  for (const match of text.matchAll(/<[a-z][^>]*?\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) targets.push(match[1] ?? match[2] ?? match[3]);
  return targets.map((target) => target.replace(/^<|>$/g, ''));
}

/**
 * Problems with the links in a packaged Markdown file, which the registry's
 * page shows outside the repository:
 * - a URL must use `https:` or `mailto:`, and must not point at one of
 *   `forbiddenHosts` (such as a private git host);
 * - any other link that isn't an anchor must point at a file in the same
 *   tarball (such as `LICENSE`).
 * `file` and `files` are paths inside the package.
 */
export function markdownLinkProblems(markdown, file, files, { forbiddenHosts = [] } = {}) {
  const problems = [];
  const forbidden = new Set(forbiddenHosts.map((host) => host.toLowerCase()));
  for (const target of markdownLinkTargets(markdown)) {
    if (target.startsWith('#')) continue;
    const scheme = target.match(/^[a-z][a-z0-9+.-]*:/i)?.[0].toLowerCase();
    if (scheme) {
      if (!ALLOWED_SCHEMES.has(scheme)) {
        problems.push(`${file} links to ${target}: only https: and mailto: links work for every reader`);
      } else if (scheme === 'https:') {
        let host;
        try {
          host = new URL(target).hostname.toLowerCase();
        } catch {
          problems.push(`${file} links to ${target}, which is not a valid URL`);
          continue;
        }
        if (forbidden.has(host)) problems.push(`${file} links to ${target}, on ${host}, which is not public: use ${PUBLIC_REPOSITORY} instead`);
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
 * or `git@host:…`), except the public repository's own host. check-packages
 * passes these as `forbiddenHosts`, so no private host name is written into
 * this repository.
 */
export function privateRemoteHosts(remoteUrls) {
  const publicHost = new URL(PUBLIC_REPOSITORY).hostname;
  const hosts = new Set();
  for (const url of remoteUrls) {
    const host = /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? URL.parse(url)?.hostname : url.match(/^(?:[^@/]+@)?([^:/]+):/)?.[1];
    if (host && host.toLowerCase() !== publicHost) hosts.add(host.toLowerCase());
  }
  return [...hosts];
}
