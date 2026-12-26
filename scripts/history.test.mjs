import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { objectsNamingHost, parseCatFileBatch } from './history.mjs';
import { gitEnvironment } from './packages/package-links.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'check-history.mjs');
const HOST = 'git.priv.example';

test('cat-file --batch output is split into objects, binary content included', () => {
  const blob = Buffer.from([0x00, 0x0a, 0x41]);
  const output = Buffer.concat([Buffer.from(`aaa blob ${blob.length}\n`), blob, Buffer.from('\nccc commit 2\nhi\nddd blob 0\n\n')]);
  assert.deepEqual(
    parseCatFileBatch(output).map(({ oid, type, content }) => [oid, type, [...content]]),
    [['aaa', 'blob', [0, 10, 65]], ['ccc', 'commit', [104, 105]], ['ddd', 'blob', []]],
  );
  assert.throws(() => parseCatFileBatch(Buffer.from('aaa blob 10\nshort')), /expected form/);
  // An object git can't read must fail the check, not be skipped.
  assert.throws(() => parseCatFileBatch(Buffer.from('bbb missing\n')), /could not read an object \(missing\)/);
  assert.throws(() => parseCatFileBatch(Buffer.from('bb ambiguous\n')), /\(ambiguous\)/);
});

test('an object names a host in any case, subdomains included, but not a similar name', () => {
  const objects = [
    { oid: '1', content: Buffer.from('Reviewed-on: https://GIT.PRIV.EXAMPLE/x') },
    { oid: '2', content: Buffer.from('ci@ci.git.priv.example') },
    { oid: '3', content: Buffer.from('priv.example.org and github.com') },
  ];
  assert.deepEqual(objectsNamingHost(objects, [`${HOST}.`]).map(({ oid }) => oid), ['1', '2']);
  assert.equal(objectsNamingHost([{ oid: '4', content: Buffer.from(`see ${HOST}`, 'utf16le') }], [HOST]).length, 1);
});

// The git side, on a throwaway repository whose origin is a made-up private host.
let repo;
// gitEnvironment drops GIT_DIR and the like (set inside git hooks), so these git commands can only act on the throwaway repository.
const { GIT_NO_REPLACE_OBJECTS: _noReplace, ...cleanEnvironment } = gitEnvironment();
// Without GIT_NO_REPLACE_OBJECTS, as a user's shell has it, so the script must set it itself.
const env = { ...cleanEnvironment, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' };
const git = (...args) => {
  assert.ok(repo, 'the throwaway repository was not created');
  const result = spawnSync('git', args, { cwd: repo, env, encoding: 'utf8' });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
};
const commitFile = (path, content, message) => {
  writeFileSync(join(repo, path), content);
  git('add', '--', path);
  git('commit', '-q', '-m', message);
};
const check = (...refs) => {
  // GIT_DIR is set to the real repository on purpose: --repo must still win, because the script drops it.
  const result = spawnSync(process.execPath, [script, '--repo', repo, ...refs], { env: { ...env, GIT_DIR: join(dirname(script), '..', '.git') }, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

before(() => {
  repo = mkdtempSync(join(tmpdir(), 'loom-forms-history-'));
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', `https://user:token@${HOST}/alex/loom-forms.git`);
  commitFile('README.md', 'Clean\n', 'Start');
});
after(() => {
  if (repo) rmSync(repo, { recursive: true, force: true });
});

test('a clean history passes, and a bad ref exits 2 naming it', () => {
  assert.equal(check('main').status, 0);
  const bad = check('no-such-ref');
  assert.equal(bad.status, 2);
  assert.match(bad.output, /no-such-ref is not a commit/);
  // A ref that looks like an option is a ref, not an option.
  assert.equal(check('--all').status, 2);
});

test('a host after a \\x1f byte in a message is found', () => {
  git('switch', '-q', '-c', 'separator', 'main');
  writeFileSync(join(repo, 'a.txt'), 'a\n');
  git('add', 'a.txt');
  git('commit', '-q', '-m', `Squash\x1f\n\nReviewed-on: https://${HOST.toUpperCase()}/alex/loom-forms/pulls/1`);
  const result = check('separator');
  assert.equal(result.status, 1);
  assert.match(result.output, /commit [0-9a-f]{10}: its message/);
});

test('a host in a binary file or a file name is found, and named by commit', () => {
  git('switch', '-q', '-c', 'binary', 'main');
  commitFile('logo.bin', Buffer.concat([Buffer.from([0, 1, 2, 0]), Buffer.from(`https://${HOST}/x`), Buffer.from([0])]), 'Add a logo');
  const binary = check('binary');
  assert.equal(binary.status, 1);
  assert.match(binary.output, /file content [0-9a-f]{10} \(added or removed in commit [0-9a-f]+\)/);

  git('switch', '-q', '-c', 'filename', 'main');
  commitFile(`notes-${HOST}.txt`, 'clean\n', 'Add notes');
  const name = check('filename');
  assert.equal(name.status, 1);
  // A file at the top level is in the root tree, which no diff contains: it is matched to its commit by tree.
  assert.match(name.output, /a file or directory name in tree [0-9a-f]{10} \(added or removed in commit [0-9a-f]+\)/);

  git('switch', '-q', '-c', 'subdirectory', 'main');
  mkdirSync(join(repo, `docs-${HOST}`));
  commitFile(`docs-${HOST}/a.txt`, 'clean\n', 'Add a folder');
  const folder = check('subdirectory');
  assert.equal(folder.status, 1);
  assert.match(folder.output, /a file or directory name in tree [0-9a-f]{10} \(added or removed in commit [0-9a-f]+\)/);
});

test('a host added only while resolving a merge is found', () => {
  git('switch', '-q', '-c', 'side', 'main');
  commitFile('side.txt', 'side\n', 'Side');
  git('switch', '-q', '-c', 'merged', 'main');
  commitFile('main.txt', 'main\n', 'Main');
  git('merge', '-q', '--no-ff', '--no-commit', 'side');
  writeFileSync(join(repo, 'evil.txt'), `see ${HOST}\n`);
  git('add', 'evil.txt');
  git('commit', '-q', '-m', 'Merge side');
  const result = check('merged');
  assert.equal(result.status, 1);
  // One commit, named once: the merge diff against each parent is the same commit.
  assert.match(result.output, /file content [0-9a-f]{10} \(added or removed in commit [0-9a-f]+\)/);
});

test('a commit hidden behind a replace ref is still found, since a push sends the original (pass-5 review, G6-2)', () => {
  git('switch', '-q', '-c', 'replaced', 'main');
  writeFileSync(join(repo, 'r.txt'), 'r\n');
  git('add', 'r.txt');
  git('commit', '-q', '-m', `Add r\n\nReviewed-on: https://${HOST}/alex/loom-forms/pulls/2`);
  const bad = git('rev-parse', 'HEAD');
  const clean = git('commit-tree', `${bad}^{tree}`, '-p', `${bad}^`, '-m', 'Add r');
  git('replace', bad, clean);
  assert.equal(git('log', '-1', '--format=%s%n%b', bad), 'Add r', 'the replace ref should hide the message from plain git');
  const result = check('replaced');
  assert.equal(result.status, 1);
  assert.match(result.output, /commit [0-9a-f]{10}: its message/);
  git('replace', '-d', bad);
});

test("an annotated tag's message is checked when the tag is given, and the host is never printed", () => {
  git('switch', '-q', 'main');
  git('tag', '-a', 'v0.2.0', '-m', `Release, built on ${HOST}`);
  assert.equal(check('main').status, 0);
  const result = check('main', 'v0.2.0');
  assert.equal(result.status, 1);
  assert.match(result.output, /tag object [0-9a-f]{10}/);
  // A tag of a tag: both tag objects are read.
  git('tag', '-a', 'v0.2.0-signed', '-m', 'Clean wrapper', 'v0.2.0');
  assert.equal(check('v0.2.0-signed').status, 1);
  for (const ref of ['separator', 'replaced', 'binary', 'filename', 'subdirectory', 'merged', 'v0.2.0-signed']) {
    const { output } = check(ref);
    assert.ok(!output.toLowerCase().includes('priv.example') && !output.includes('token'), ref);
  }
});

test('a checkout with no private remote passes, saying there is nothing to look for', () => {
  git('remote', 'set-url', 'origin', 'https://github.com/alex-bello/loom-forms.git');
  const result = check('separator');
  assert.equal(result.status, 0);
  assert.match(result.output, /no private git remote/);
  git('remote', 'set-url', 'origin', `https://${HOST}/alex/loom-forms.git`);
});
