#!/usr/bin/env node
/**
 * Checks that the history about to be pushed to the public repository never
 * names a private git host (the hosts of this checkout's other remotes, as
 * `gitRemoteHosts` finds them, subdomains included). It reads the raw git
 * objects every given ref reaches: each commit (its message, author,
 * committer and every other header, such as a merged tag's `mergetag`), each
 * annotated tag, each tree (so file and directory names) and each file's
 * content, binary or not, merges included. A public commit can't be taken
 * back, so run this before every push to GitHub (docs/releasing.md, step 8).
 *
 * Usage: node scripts/check-history.mjs [--repo <dir>] [ref…]   (default ref: main)
 * Exits 0 if no object names a private host (also when the checkout has no
 * private remote, so there is nothing to look for), 1 if one does, and 2 if
 * a ref isn't a commit or git can't be read or gives unexpected output.
 * Findings name objects and commits, never the host. Needs git 2.31 or later.
 */
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { objectsNamingHost, parseCatFileBatch } from './history.mjs';
import { gitEnvironment, gitRemoteHosts } from './packages/package-links.mjs';
import { redactConsole } from './host-names.mjs';

const args = process.argv.slice(2);
let repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoFlag = args.indexOf('--repo');
if (repoFlag !== -1) {
  if (!args[repoFlag + 1]) fail('--repo needs a directory');
  repo = resolve(args[repoFlag + 1]);
  args.splice(repoFlag, 2);
}
const refs = args.length ? args : ['main'];

function fail(message) {
  console.error(`check:history: ${message}`);
  process.exit(2);
}

function git(gitArgs, { input, allowFailure = false } = {}) {
  const result = spawnSync('git', gitArgs, { cwd: repo, input, env: gitEnvironment(), maxBuffer: 1024 * 1024 * 1024 });
  if (result.error || (result.status !== 0 && !allowFailure)) fail(`git ${gitArgs[0]} failed (${result.error?.code ?? `exit ${result.status}`})`);
  return result;
}
const text = (result) => result.stdout.toString('utf8');

let unreadable = false;
const hosts = gitRemoteHosts(repo, { warn: (message) => { unreadable = true; console.error(`check:history: ${message}`); } });
if (unreadable) process.exit(2);
redactConsole(hosts);
if (hosts.length === 0) {
  console.log('check:history: no private git remote in this checkout, so there is no host to look for.');
  process.exit(0);
}

try {
  run();
} catch (error) {
  // Unexpected git output: exit 2, like any other failure to read git, never 1 ("names a private host").
  fail(`could not read the git objects (${error.message})`);
}

function run() {
  // The commits to check, and every annotated tag a ref names (a tag of a tag included).
  const tags = [];
  for (const ref of refs) {
    if (git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], { allowFailure: true }).status !== 0) {
      fail(`${ref} is not a commit or a tag of one`);
    }
    let oid = text(git(['rev-parse', '--verify', '--end-of-options', ref])).trim();
    while (text(git(['cat-file', '-t', oid])).trim() === 'tag') {
      tags.push(oid);
      oid = text(git(['cat-file', '-p', oid])).match(/^object ([0-9a-f]+)$/m)[1];
    }
  }
  const oids = [...new Set([...tags, ...text(git(['rev-list', '--objects', '--no-object-names', '--end-of-options', ...refs])).split('\n').filter(Boolean)])];

  // Read the objects in batches, so no single git call holds the whole history.
  const found = [];
  for (let start = 0; start < oids.length; start += 2000) {
    const batch = oids.slice(start, start + 2000);
    found.push(...objectsNamingHost(parseCatFileBatch(git(['cat-file', '--batch'], { input: `${batch.join('\n')}\n` }).stdout), hosts));
  }

  let rootTrees;
  // Each commit's root tree, read once: tree oid -> short commit hashes.
  const rootTreeCommits = () => {
    if (!rootTrees) {
      rootTrees = new Map();
      for (const line of text(git(['log', '--format=%h %T', '--end-of-options', ...refs])).split('\n')) {
        const [commit, tree] = line.split(' ');
        if (/^[0-9a-f]+$/.test(commit ?? '') && /^[0-9a-f]+$/.test(tree ?? '')) rootTrees.set(tree, [...(rootTrees.get(tree) ?? []), commit]);
      }
    }
    return rootTrees;
  };

  if (found.length) {
    const lines = found.map(({ oid, type }) => {
      const short = oid.slice(0, 10);
      if (type === 'commit') return `commit ${short}: its message, author, committer or another header names a private host`;
      if (type === 'tag') return `tag object ${short}: its message or tagger names a private host`;
      // --no-patch, and only lines that are hashes: a diff header would print paths, which can name the host. -t looks
      // into subtrees; a root tree is in no diff, so it is matched to the commits whose tree it is.
      const changed = text(git(['log', '--no-patch', '-t', '--format=%h', '--diff-merges=separate', `--find-object=${oid}`, '--end-of-options', ...refs])).split('\n').filter((line) => /^[0-9a-f]+$/.test(line));
      const commits = [...new Set([...changed, ...(type === 'tree' ? rootTreeCommits().get(oid) ?? [] : [])])];
      const where = commits.length ? `added or removed in commit${commits.length > 1 ? 's' : ''} ${commits.slice(0, 5).join(', ')}` : 'reached by the given refs';
      return type === 'tree' ? `a file or directory name in tree ${short} (${where}) names a private host` : `file content ${short} (${where}) names a private host`;
    });
    console.error(`check:history failed:\n  ${lines.join('\n  ')}`);
    console.error('Rewrite those commits before pushing them to the public repository.');
    process.exit(1);
  }
  console.log(`check:history passed: ${oids.length} objects reached by ${refs.join(', ')} name no private host`);
}
