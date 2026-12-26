/**
 * Rules for the links a published package carries: the URLs in its manifest
 * and the links in its Markdown files, plus a plain-text check that no
 * packaged file names a private host. Used by check-packages.mjs on each
 * tarball, and tested in package-links.test.mjs.
 *
 * Markdown is rendered with micromark and its GitHub-flavoured extension
 * (the CommonMark and GFM rules GitHub and the npm registry follow), with
 * raw HTML kept. The HTML is then parsed with parse5, the HTML standard's
 * parser (the one browsers follow, so its entities, comments and attribute
 * rules are a browser's), and the links are the `href`, `src` and `srcset`
 * of every element. So inline and reference links, images, autolinks, bare
 * URLs and raw HTML tags are all checked; code and complete comments are not
 * links. A comment that never closes is read as HTML too, so it hides nothing.
 */
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { parse } from 'parse5';
import { namesHost, normalHost } from '../host-names.mjs';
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
 * a URL. A value that names one of `forbiddenHosts` is never shown.
 */
export function manifestUrlProblems(manifest, name, { forbiddenHosts = [] } = {}) {
  const problems = [];
  const expected = expectedMetadata(name);
  const show = (value) => (namesHost(JSON.stringify(value) ?? '', forbiddenHosts) ? 'a value naming a private git host' : JSON.stringify(value));
  for (const field of ['homepage', 'bugs']) {
    if (manifest[field] !== expected[field]) problems.push(`${field} is ${show(manifest[field])}, not ${JSON.stringify(expected[field])}`);
  }
  const repository = manifest.repository;
  if (typeof repository !== 'object' || repository === null || Array.isArray(repository)) {
    problems.push(`repository is ${show(repository)}, not ${JSON.stringify(expected.repository)}`);
  } else if (!isDeepStrictEqual(repository, expected.repository)) {
    for (const key of new Set([...Object.keys(expected.repository), ...Object.keys(repository)])) {
      if (repository[key] !== expected.repository[key]) {
        problems.push(`repository.${key} is ${show(repository[key])}, not ${JSON.stringify(expected.repository[key])}`);
      }
    }
  }
  const { homepage, bugs, repository: _repository, ...rest } = manifest;
  if (JSON.stringify(rest).includes('://')) problems.push('the published manifest has a URL outside homepage, bugs and repository');
  return problems;
}

/** The HTML a Markdown text renders to, as GitHub and the registry render it (raw HTML kept, nothing sanitized). */
export function renderMarkdown(markdown) {
  return micromark(markdown, { allowDangerousHtml: true, allowDangerousProtocol: true, extensions: [gfm()], htmlExtensions: [gfmHtml()] });
}

/**
 * The URLs of a `srcset` value, by the HTML standard's candidate rules: a
 * URL runs to the next whitespace (a comma inside it, as in a `data:` URL,
 * is kept unless it ends the URL), and its descriptors run to the next comma
 * outside parentheses.
 */
export function srcsetUrls(value) {
  const urls = [];
  let i = 0;
  while (i < value.length) {
    while (i < value.length && /[\s,]/.test(value[i])) i++;
    if (i >= value.length) break;
    let end = i;
    while (end < value.length && !/\s/.test(value[end])) end++;
    let url = value.slice(i, end);
    i = end;
    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
    } else {
      let depth = 0;
      while (i < value.length && (value[i] !== ',' || depth > 0)) {
        if (value[i] === '(') depth++;
        else if (value[i] === ')') depth = Math.max(0, depth - 1);
        i++;
      }
    }
    if (url) urls.push(url);
  }
  return urls;
}

/**
 * Link targets in a Markdown text, in document order: the `href`, `src` and
 * `srcset` URLs of every element of its rendered HTML, as a browser parses
 * it. Footnote and other in-page links come back as `#…`.
 */
export function markdownLinkTargets(markdown) {
  const targets = [];
  // Explicit work lists, not recursion, so deeply nested input can't exhaust the stack. Each text is parsed twice:
  // with scripting on (as a browser with scripts on reads <noscript>: raw text) and off (as markup), so a link can hide
  // from neither reading. Each distinct text is queued once, so the two readings don't double the work at every level.
  const documents = [renderMarkdown(markdown)];
  const queued = new Set(documents);
  while (documents.length) {
    const html = documents.pop();
    for (const scriptingEnabled of [true, false]) {
      const nodes = [parse(html, { sourceCodeLocationInfo: true, scriptingEnabled })];
      while (nodes.length) {
        const node = nodes.pop();
        // A comment that never closes runs to the end of the text and hides everything after it; how a renderer treats
        // that varies, so the check reads what it hides as HTML too, rather than miss a link a reader might see.
        if (node.nodeName === '#comment') {
          const { startOffset, endOffset } = node.sourceCodeLocation ?? {};
          if (endOffset >= html.length && !/--!?>$/.test(html.slice(startOffset, endOffset)) && !queued.has(node.data)) {
            queued.add(node.data);
            documents.push(node.data);
          }
          continue;
        }
        for (const { name, value } of node.attrs ?? []) {
          const attribute = name.toLowerCase();
          if (attribute === 'href' || attribute === 'src') targets.push(value.trim());
          else if (attribute === 'srcset') targets.push(...srcsetUrls(value));
        }
        if (node.content) nodes.push(node.content);
        // Children are pushed in reverse, so they are visited in document order.
        for (const child of [...(node.childNodes ?? [])].reverse()) nodes.push(child);
      }
    }
  }
  return [...new Set(targets)];
}

/**
 * Problems for a packaged file whose name or raw content (see `namesHost`:
 * binary and UTF-16 content included) names one of `hosts`, a subdomain
 * included, in any letter case: a link check alone would miss one in a
 * comment, an unused reference definition, a source map or a bundle. The
 * message names the file (unless its name is the problem), never the host.
 */
export function textHostProblems(file, content, hosts) {
  const problems = [];
  if (namesHost(file, hosts)) problems.push('a packaged file name contains the name of a private git host');
  else if (namesHost(content, hosts)) problems.push(`${file} contains the name of a private git host`);
  return problems;
}

/** Whether `host` is one of `forbidden` or a subdomain of one. Hosts are lower case, without a trailing dot. */
function isForbiddenHost(host, forbidden) {
  return forbidden.some((name) => host === name || host.endsWith(`.${name}`));
}


/**
 * Problems with the links in a packaged Markdown file, which the registry's
 * page shows outside the repository:
 * - a URL must use `https:` or `mailto:`, and must not point at one of
 *   `forbiddenHosts` (such as a private git host) or a subdomain of one;
 * - any other link that isn't an anchor must point at a file in the same
 *   tarball (such as `LICENSE`).
 * `file` and `files` are paths inside the package. A target that names a
 * forbidden host is never shown in a message.
 */
export function markdownLinkProblems(markdown, file, files, { forbiddenHosts = [] } = {}) {
  const problems = [];
  const forbidden = forbiddenHosts.map(normalHost);
  // A target that names a private host is never shown: the output may be pasted somewhere public.
  const show = (target) => {
    let decoded = target;
    try {
      decoded = decodeURIComponent(target);
    } catch {}
    return namesHost(target, forbidden) || namesHost(decoded, forbidden) ? 'a URL on a private git host' : target;
  };
  for (const target of markdownLinkTargets(markdown)) {
    if (target.startsWith('#')) continue;
    const scheme = target.match(/^[a-z][a-z0-9+.-]*:/i)?.[0].toLowerCase();
    if (scheme) {
      if (!ALLOWED_SCHEMES.has(scheme)) {
        problems.push(`${file} links to ${show(target)}: only https: and mailto: links work for every reader`);
      } else if (scheme === 'https:') {
        let host;
        try {
          host = normalHost(new URL(target).hostname);
        } catch {
          problems.push(`${file} links to ${show(target)}, which is not a valid URL`);
          continue;
        }
        if (isForbiddenHost(host, forbidden)) problems.push(`${file} links to a URL on a private git host, which readers can't open: use ${PUBLIC_REPOSITORY} instead`);
      }
      continue;
    }
    const path = target.split(/[?#]/)[0];
    let decoded;
    try {
      decoded = decodeURI(path);
    } catch {
      problems.push(`${file} links to ${show(target)}, which is not a valid URL path`);
      continue;
    }
    const resolved = posix.normalize(posix.join(posix.dirname(file), decoded));
    if (!path || path.startsWith('/') || resolved.startsWith('../') || resolved === '..' || !files.includes(resolved)) {
      problems.push(`${file} links to ${show(target)}, which is not in the package: use ${PUBLIC_REPOSITORY}/blob/main/… instead`);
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
  const git = (args) => spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnvironment() });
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

/**
 * The environment for git commands that must act on a given directory: the
 * current one without the variables (set inside git hooks, say) that would
 * point git at another repository, index or object store, and with replace
 * refs ignored, so git reads the objects a push would send.
 */
export function gitEnvironment(base = process.env) {
  const env = { ...base };
  // Replace refs change what git reads but not what `git push` sends, so they must not hide an object from a check.
  env.GIT_NO_REPLACE_OBJECTS = '1';
  for (const key of ['GIT_REPLACE_REF_BASE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE', 'GIT_COMMON_DIR', 'GIT_PREFIX']) delete env[key];
  return env;
}
