#!/usr/bin/env node
/**
 * Checks that the history about to be pushed to the public repository never
 * names a private git host (the hosts of this checkout's other remotes, as
 * `gitRemoteHosts` finds them): in a commit message (a `Reviewed-on:`
 * trailer, say), an author or committer, an annotated tag's message, or any
 * file in any commit. A public commit can't be taken back, so run this
 * before every push to GitHub (docs/releasing.md, step 8).
 *
 * Usage: node scripts/check-history.mjs [ref…]   (default: main)
 * Exits 1 if a private host is found, 2 if git can't be read. Findings name
 * the commit and where the host is, never the host itself.
 */
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitRemoteHosts } from './packages/package-links.mjs';
import { historyProblems } from './history.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const refs = process.argv.slice(2).length ? process.argv.slice(2) : ['main'];

function git(args) {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    console.error(`check:history: git ${args[0]} failed (${result.error?.code ?? `exit ${result.status}`})`);
    process.exit(2);
  }
  return result.stdout;
}

let gitFailed = false;
const hosts = gitRemoteHosts(repo, { warn: (message) => { gitFailed = true; console.error(`check:history: ${message}`); } });
if (gitFailed) process.exit(2);
if (hosts.length === 0) {
  console.log('check:history: no private git remote in this checkout, so there is no host to look for.');
  process.exit(0);
}
for (const ref of refs) git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);

const SEP = '\x1f';
const commits = git(['log', '-z', `--format=%H${SEP}%an${SEP}%ae${SEP}%cn${SEP}%ce${SEP}%B`, ...refs])
  .split('\0')
  .filter(Boolean)
  .map((record) => {
    const [hash, authorName, authorEmail, committerName, committerEmail, message] = record.split(SEP);
    return { hash, fields: { 'author name': authorName, 'author email': authorEmail, 'committer name': committerName, 'committer email': committerEmail, message } };
  });
for (const ref of refs) {
  if (git(['cat-file', '-t', ref]).trim() === 'tag') commits.push({ hash: `tag ${ref}`, fields: { 'tag message': git(['cat-file', '-p', ref]) } });
}

const problems = historyProblems(commits, hosts);
for (const host of hosts) {
  // Any commit that adds or removes the host in a file. -G with -i matches case-insensitively.
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const hash of git(['log', '-i', `-G${escaped}`, '--format=%H', ...refs]).split('\n').filter(Boolean)) {
    problems.push(`${hash.slice(0, 10)}: a file changed in this commit contains a private host`);
  }
}

if (problems.length) {
  console.error(`check:history failed: ${[...new Set(problems)].join('\n  ')}`);
  console.error('Rewrite those commits before pushing them to the public repository.');
  process.exit(1);
}
console.log(`check:history passed: ${commits.length} commits of ${refs.join(', ')} name no private host`);
