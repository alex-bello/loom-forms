import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historyProblems } from './history.mjs';

const hosts = ['git.private.example'];

test('a private host in a message, email or tag message is found, in any case, subdomains included', () => {
  const commits = [
    { hash: 'a'.repeat(40), fields: { message: 'Fix it\n\nReviewed-on: https://Git.Private.Example/alex/x/pulls/9', 'author email': 'me@example.com' } },
    { hash: 'b'.repeat(40), fields: { message: 'Clean', 'committer email': 'ci@ci.git.private.example' } },
    { hash: 'tag v0.2.0', fields: { 'tag message': 'Release, see git.private.example' } },
  ];
  assert.deepEqual(historyProblems(commits, hosts), [
    'aaaaaaaaaa: its message contains a private host',
    'bbbbbbbbbb: its committer email contains a private host',
    'tag v0.2.0: its tag message contains a private host',
  ]);
});

test('clean commits and similar host names pass, and the host is never named', () => {
  const commits = [{ hash: 'c'.repeat(40), fields: { message: 'See https://github.com/alex-bello/loom-forms and private.example.org', 'author name': 'Alex' } }];
  assert.deepEqual(historyProblems(commits, hosts), []);
  const problems = historyProblems([{ hash: 'd'.repeat(40), fields: { message: 'git.private.example' } }], hosts);
  assert.ok(problems.every((problem) => !problem.includes('private.example')));
});
