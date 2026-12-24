import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { expectedMetadata, manifestUrlProblems, markdownLinkProblems, markdownLinkTargets, PUBLIC_REPOSITORY } from './package-links.mjs';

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

test('links inside code are not links', () => {
  const markdown = ['```md', '[a](../../docs/x.md)', '```', 'Inline `[b](../c.md)` too.', '~~~', '[c](../d.md)', '~~~'].join('\n');
  assert.deepEqual(markdownLinkTargets(markdown), []);
});

test('the manifest needs exactly the public homepage, bugs and repository', () => {
  assert.deepEqual(manifestUrlProblems({ name: '@loom-forms/react', ...expectedMetadata('react') }, 'react'), []);
  assert.equal(manifestUrlProblems({ name: '@loom-forms/react' }, 'react').length, 3);
  const wrongDirectory = { ...expectedMetadata('react'), repository: { ...expectedMetadata('react').repository, directory: 'packages/core' } };
  assert.match(manifestUrlProblems(wrongDirectory, 'react').join('\n'), /^repository is/);
  assert.match(manifestUrlProblems({ ...expectedMetadata('core'), funding: 'https://example.com' }, 'core').join('\n'), /outside homepage, bugs and repository/);
});

test("this repository's packaged README and CHANGELOG files pass", () => {
  for (const name of ['core', 'react', 'builder']) {
    const manifest = JSON.parse(readFileSync(join(repo, 'packages', name, 'package.json'), 'utf8'));
    assert.deepEqual(manifestUrlProblems(manifest, name), [], name);
    for (const file of ['README.md', 'CHANGELOG.md']) {
      assert.deepEqual(markdownLinkProblems(readFileSync(join(repo, 'packages', name, file), 'utf8'), file, files), [], `${name}/${file}`);
    }
  }
});
