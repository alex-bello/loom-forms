import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { expectedMetadata, manifestUrlProblems, markdownLinkProblems, markdownLinkTargets, privateRemoteHosts, PUBLIC_REPOSITORY } from './package-links.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const files = ['package.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'dist/index.js'];

test('a relative link outside the package fails', () => {
  const problems = markdownLinkProblems('See [theming](../../docs/x.md).', 'README.md', files);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /README\.md links to \.\.\/\.\.\/docs\/x\.md, which is not in the package/);
});

test('a sibling package, an absolute path or a file left out of the tarball fails', () => {
  for (const target of ['../core/README.md#usage', '/docs/x.md', 'src/index.ts', './docs/x.md', 'CONTRIBUTING.md']) {
    assert.equal(markdownLinkProblems(`[a](${target})`, 'README.md', files).length, 1, target);
  }
});

test('reference definitions and images are checked too', () => {
  assert.equal(markdownLinkProblems('[a][x]\n\n[x]: ../../README.md\n', 'README.md', files).length, 1);
  assert.equal(markdownLinkProblems('![shot](../../docs/shot.png)', 'README.md', files).length, 1);
});

test('URLs, anchors and files in the tarball pass', () => {
  const markdown = [
    `[docs](${PUBLIC_REPOSITORY}/blob/main/docs/theming.md#tokens)`,
    '[mail](mailto:someone@example.com)',
    '[below](#install)',
    'MIT. See [LICENSE](LICENSE), [the log](./CHANGELOG.md "Changes") and [<the code>](<dist/index.js>).',
  ].join('\n');
  assert.deepEqual(markdownLinkProblems(markdown, 'README.md', files), []);
});

test('a stray backtick does not hide the links of later paragraphs', () => {
  const markdown = 'Use ` carefully.\n\n[x](../../docs/x.md)\n\nand `code`.';
  assert.deepEqual(markdownLinkTargets(markdown), ['../../docs/x.md']);
  assert.equal(markdownLinkProblems(markdown, 'README.md', files).length, 1);
  assert.deepEqual(markdownLinkTargets('A ` stray tick, then [a](../b.md) in the same paragraph.'), ['../b.md']);
  assert.deepEqual(markdownLinkTargets('Double ``a ` b`` code, then [a](../b.md).'), ['../b.md']);
});

test('footnote definitions are not links', () => {
  assert.deepEqual(markdownLinkProblems('Text.[^1]\n\n[^1]: See the docs.\n', 'README.md', files), []);
});

test('a malformed escape is reported, not thrown', () => {
  const problems = markdownLinkProblems('[x](%E0%A4%A)', 'README.md', files);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /not a valid URL path/);
  assert.match(markdownLinkProblems('[x](https://[bad/)', 'README.md', files).join(''), /not a valid URL/);
});

test('only https: and mailto: links pass, and never to a private host', () => {
  assert.equal(markdownLinkProblems('[a](http://example.com/)', 'README.md', files).length, 1);
  assert.equal(markdownLinkProblems('[a](file:///etc/passwd)', 'README.md', files).length, 1);
  const options = { forbiddenHosts: ['Git.Private.Example'] };
  assert.match(markdownLinkProblems('[a](https://git.private.example/alex/x)', 'README.md', files, options).join(''), /git\.private\.example, which is not public/);
  assert.deepEqual(markdownLinkProblems(`[a](${PUBLIC_REPOSITORY}/issues)`, 'README.md', files, options), []);
});

test('HTML links are checked, and links in HTML comments are not links', () => {
  assert.deepEqual(markdownLinkTargets('<a href="../../docs/x.md">x</a> <img alt="" src=\'../shot.png\'> <a class=x href=LICENSE>l</a>'), ['../../docs/x.md', '../shot.png', 'LICENSE']);
  assert.deepEqual(markdownLinkTargets('<!-- [old](../../docs/old.md) -->\nText.'), []);
});

test('private remote hosts come from the git remotes, without the public host', () => {
  const remotes = ['https://git.private.example/alex/loom-forms.git', 'git@Other.Example:alex/loom-forms.git', 'ssh://git@third.example:2222/x.git', `${PUBLIC_REPOSITORY}.git`, 'git@github.com:alex-bello/loom-forms.git'];
  assert.deepEqual(privateRemoteHosts(remotes), ['git.private.example', 'other.example', 'third.example']);
});

test('links inside code are not links', () => {
  const markdown = ['```md', '[a](../../docs/x.md)', '```', 'Inline `[b](../c.md)` too.', '~~~', '[c](../d.md)', '~~~'].join('\n');
  assert.deepEqual(markdownLinkTargets(markdown), []);
});

test('the manifest needs exactly the public homepage, bugs and repository', () => {
  assert.deepEqual(manifestUrlProblems({ name: '@loom-forms/react', ...expectedMetadata('react') }, 'react'), []);
  assert.equal(manifestUrlProblems({ name: '@loom-forms/react' }, 'react').length, 3);
  const wrongDirectory = { ...expectedMetadata('react'), repository: { ...expectedMetadata('react').repository, directory: 'packages/core' } };
  assert.deepEqual(manifestUrlProblems(wrongDirectory, 'react'), ['repository.directory is "packages/core", not "packages/react"']);
  const { type, url, directory } = expectedMetadata('react').repository;
  assert.deepEqual(manifestUrlProblems({ ...expectedMetadata('react'), repository: { directory, url, type } }, 'react'), []);
  assert.match(manifestUrlProblems({ ...expectedMetadata('react'), repository: `${PUBLIC_REPOSITORY}.git` }, 'react').join(''), /^repository is/);
  assert.match(manifestUrlProblems({ ...expectedMetadata('react'), bugs: { url: `${PUBLIC_REPOSITORY}/issues` } }, 'react').join(''), /^bugs is/);
  assert.match(manifestUrlProblems({ ...expectedMetadata('core'), funding: 'https://example.com' }, 'core').join('\n'), /outside homepage, bugs and repository/);
});

// The file list here is a stand-in: check:packages runs the same rules on each real tarball's contents.
test("this repository's packaged README and CHANGELOG files pass", () => {
  for (const name of ['core', 'react', 'builder']) {
    const manifest = JSON.parse(readFileSync(join(repo, 'packages', name, 'package.json'), 'utf8'));
    assert.deepEqual(manifestUrlProblems(manifest, name), [], name);
    for (const file of ['README.md', 'CHANGELOG.md']) {
      assert.deepEqual(markdownLinkProblems(readFileSync(join(repo, 'packages', name, file), 'utf8'), file, files), [], `${name}/${file}`);
    }
  }
});
