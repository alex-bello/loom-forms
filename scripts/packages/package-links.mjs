/**
 * Rules for the links a published package carries: the URLs in its manifest
 * and the links in its Markdown files. Used by check-packages.mjs on each
 * tarball, and tested in package-links.test.mjs.
 *
 * Markdown is rendered with micromark and its GitHub-flavoured extension
 * (the same CommonMark and GFM rules GitHub and the npm registry follow), with
 * raw HTML kept, and the links are read from the HTML: every `href`, `src`
 * and `srcset` of a tag outside a complete HTML comment. So inline and
 * reference links, images, autolinks, bare `https://` and `www.` URLs and
 * raw HTML tags are all checked, and code is not. Text after a comment that
 * never closes is still checked, which can only report a problem that a
 * reader wouldn't see, never miss one.
 */
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { spawnSync } from 'node:child_process';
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

/** An HTML open tag; group 1 is its attributes. */
const HTML_TAG = /<[a-z][a-z0-9-]*((?:\s+[a-z_:][a-z0-9_.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/gi;
const HTML_ATTRIBUTE = /\s+([a-z_:][a-z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gi;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** An HTML attribute value with its character references decoded. */
function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (reference, name) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? reference;
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : reference;
  });
}

/** The HTML a Markdown text renders to, as GitHub and the registry render it (raw HTML kept, nothing sanitized). */
export function renderMarkdown(markdown) {
  return micromark(markdown, { allowDangerousHtml: true, allowDangerousProtocol: true, extensions: [gfm()], htmlExtensions: [gfmHtml()] });
}

/**
 * Link targets in a Markdown text, in order: the `href`, `src` and `srcset`
 * URLs of its rendered HTML, outside complete HTML comments. Footnote and
 * other in-page links come back as `#…`.
 */
export function markdownLinkTargets(markdown) {
  const html = renderMarkdown(markdown).replace(/<!--(?:-?>|[\s\S]*?-->)/g, ' ');
  const targets = [];
  for (const [, attributes] of html.matchAll(HTML_TAG)) {
    for (const [, name, double, single, bare] of attributes.matchAll(HTML_ATTRIBUTE)) {
      const raw = double ?? single ?? bare;
      if (raw === undefined) continue;
      const value = decodeEntities(raw).trim();
      const attribute = name.toLowerCase();
      if (attribute === 'href' || attribute === 'src') targets.push(value);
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

/**
 * The private hosts of the git checkout at `cwd`: `privateRemoteHosts` of
 * every remote's fetch and push URLs, after `insteadOf` rewrites. If git
 * can't be read, `warn` gets a message naming the cause (never a URL) and
 * the result is empty or partial.
 */
export function gitRemoteHosts(cwd, { warn = () => {} } = {}) {
  const git = (args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
  const names = git(['remote']);
  if (names.error || names.status !== 0) {
    warn(`could not list the git remotes (${names.error?.code ?? `git exited with ${names.status}`})`);
    return [];
  }
  const urls = [];
  for (const name of names.stdout.split('\n').filter(Boolean)) {
    for (const args of [['remote', 'get-url', '--all', name], ['remote', 'get-url', '--all', '--push', name]]) {
      const result = git(args);
      if (result.status === 0) urls.push(...result.stdout.split('\n').filter(Boolean));
      else warn(`could not read a URL of the git remote "${name}"`);
    }
  }
  return privateRemoteHosts(urls);
}
