/**
 * Rules for the links a published package carries: the URLs in its manifest
 * and the links in its Markdown files. Used by check-packages.mjs on each
 * tarball, and tested in package-links.test.mjs.
 */
import { posix } from 'node:path';

/** The public home of the repository: every URL a package publishes about itself points here. */
export const PUBLIC_REPOSITORY = 'https://github.com/alex-bello/loom-forms';

/** The `homepage`, `bugs` and `repository` fields each package's manifest must have. */
export function expectedMetadata(name) {
  return {
    homepage: `${PUBLIC_REPOSITORY}/tree/main/packages/${name}#readme`,
    bugs: `${PUBLIC_REPOSITORY}/issues`,
    repository: { type: 'git', url: `git+${PUBLIC_REPOSITORY}.git`, directory: `packages/${name}` },
  };
}

/**
 * Problems with the URLs in a published manifest: `homepage`, `bugs` and
 * `repository` must be exactly `expectedMetadata(name)`, and no other field
 * may contain a URL.
 */
export function manifestUrlProblems(manifest, name) {
  const problems = [];
  for (const [field, value] of Object.entries(expectedMetadata(name))) {
    if (JSON.stringify(manifest[field]) !== JSON.stringify(value)) {
      problems.push(`${field} is ${JSON.stringify(manifest[field])}, not ${JSON.stringify(value)}`);
    }
  }
  const { homepage, bugs, repository, ...rest } = manifest;
  if (JSON.stringify(rest).includes('://')) problems.push('the published manifest has a URL outside homepage, bugs and repository');
  return problems;
}

/** Link targets in a Markdown text: inline links and images, and reference definitions. Code is skipped. */
export function markdownLinkTargets(markdown) {
  const text = markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '')
    .replace(/(`+)(?:(?!\1)[\s\S])*?\1/g, '');
  const targets = [];
  for (const match of text.matchAll(/\]\(\s*(<[^>\n]*>|[^)\s]+)/g)) targets.push(match[1]);
  for (const match of text.matchAll(/^ {0,3}\[[^\]\n]+\]:\s*(<[^>\n]*>|\S+)/gm)) targets.push(match[1]);
  return targets.map((target) => target.replace(/^<|>$/g, ''));
}

/**
 * Problems with the links in a packaged Markdown file: a link that isn't a
 * URL or an anchor must point at a file in the same tarball (such as
 * `LICENSE`), because the registry's page can't follow it anywhere else.
 * `file` and `files` are paths inside the package.
 */
export function markdownLinkProblems(markdown, file, files) {
  const problems = [];
  for (const target of markdownLinkTargets(markdown)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) continue;
    const path = target.split(/[?#]/)[0];
    const resolved = posix.normalize(posix.join(posix.dirname(file), decodeURI(path)));
    if (!path || path.startsWith('/') || resolved.startsWith('../') || resolved === '..' || !files.includes(resolved)) {
      problems.push(`${file} links to ${target}, which is not in the package: use ${PUBLIC_REPOSITORY}/blob/main/… instead`);
    }
  }
  return problems;
}
