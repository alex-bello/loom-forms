import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { expectedMetadata, manifestUrlProblems, markdownLinkProblems, markdownLinkTargets, privateRemoteHosts, PUBLIC_REPOSITORY, srcsetUrls, textHostProblems } from './package-links.mjs';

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
  const problems = markdownLinkProblems('[a](https://git.private.example/alex/x)', 'README.md', files, options);
  assert.deepEqual(problems, [`README.md links to a URL on a private git host, which readers can't open: use ${PUBLIC_REPOSITORY} instead`]);
  assert.deepEqual(markdownLinkProblems(`[a](${PUBLIC_REPOSITORY}/issues)`, 'README.md', files, options), []);
});

test('HTML links are checked, and links in HTML comments are not links', () => {
  assert.deepEqual(markdownLinkTargets('<a href="../../docs/x.md">x</a> <img alt="" src=\'../shot.png\'> <a class=x href=LICENSE>l</a>'), ['../../docs/x.md', '../shot.png', 'LICENSE']);
  assert.deepEqual(markdownLinkTargets('<!-- [old](../../docs/old.md) -->\nText.'), []);
});

test('private remote hosts come from the git remotes, without the public host', () => {
  const remotes = ['https://git.private.example/alex/loom-forms.git', 'git@Other.Example:alex/loom-forms.git', 'ssh://git@third.example:2222/x.git', `${PUBLIC_REPOSITORY}.git`, 'git@github.com:alex-bello/loom-forms.git'];
  assert.deepEqual(privateRemoteHosts(remotes), ['git.private.example', 'other.example', 'third.example']);
  assert.deepEqual(privateRemoteHosts(['https://user:token@Priv.Example./x.git', 'git@[::1]:x.git']), ['priv.example']);
  assert.deepEqual(privateRemoteHosts(['C:/repos/x', 'C:\\repos\\x', '/srv/x.git', './x', 'file:///srv/x.git', 'not a url']), []);
});

test('a code span or comment opener that never closes does not hide later links', () => {
  assert.deepEqual(markdownLinkTargets('Use `<!--` to open a comment.\n\n[a](../x.md)'), ['../x.md']);
  assert.deepEqual(markdownLinkTargets('Text <!-- open\n\n[a](../x.md)'), ['../x.md']);
  assert.deepEqual(markdownLinkTargets('Text <!-- open, then [a](../x.md) in the same paragraph.'), ['../x.md']);
  assert.deepEqual(markdownLinkTargets('`` [a](../x.md) `'), ['../x.md']);
  assert.deepEqual(markdownLinkTargets('> `a\n>\n> [a](../x.md)'), ['../x.md']);
  assert.deepEqual(markdownLinkTargets('A `code [x](../in.md)` then [y](../out.md).'), ['../out.md']);
});

test('an HTML comment block runs to its end, across blank lines', () => {
  assert.deepEqual(markdownLinkTargets('<!-- old notes\n\n[hidden](../h.md)\n-->\n[shown](../s.md)'), ['../s.md']);
  assert.deepEqual(markdownLinkTargets('Inline <!-- [hidden](../h.md) --> and [shown](../s.md).'), ['../s.md']);
});

test('autolinks and bare URLs are checked like other links', () => {
  assert.deepEqual(markdownLinkTargets('<https://priv.example/x>, https://priv.example/y. See www.priv.example.'), ['https://priv.example/x', 'https://priv.example/y', 'http://www.priv.example']);
  // GFM renders a bare www. link as http://, so it fails like any http: link: write https://www.… instead.
  assert.match(markdownLinkProblems('See www.example.com.', 'README.md', files).join(''), /only https: and mailto:/);
  assert.deepEqual(markdownLinkProblems('See https://www.example.com.', 'README.md', files), []);
  assert.equal(markdownLinkProblems('<http://example.com/x>', 'README.md', files).length, 1);
  assert.equal(markdownLinkProblems('Plain http://example.com/x in text.', 'README.md', files).length, 1);
  assert.equal(markdownLinkProblems('<HTTP://EXAMPLE.COM/x>', 'README.md', files).length, 1);
  const options = { forbiddenHosts: ['priv.example'] };
  assert.equal(markdownLinkProblems('<https://priv.example/x> and https://priv.example/y', 'README.md', files, options).length, 2);
});

test('HTML attributes are read one by one, including srcset', () => {
  assert.deepEqual(markdownLinkTargets('<a title="see href=../q.md" href="LICENSE">x</a>'), ['LICENSE']);
  assert.deepEqual(markdownLinkTargets('<img alt="" srcset="a.png 1x, ../b.png 2x">'), ['a.png', '../b.png']);
});

test('subdomains and fully qualified names of a private host fail too', () => {
  const options = { forbiddenHosts: ['Priv.Example.'] };
  for (const url of ['https://priv.example/x', 'https://PRIV.example./x', 'https://pages.priv.example/x']) {
    assert.equal(markdownLinkProblems(`[a](${url})`, 'README.md', files, options).length, 1, url);
  }
  assert.deepEqual(markdownLinkProblems('[a](https://notpriv.example/x)', 'README.md', files, options), []);
});

test('CommonMark containers, escapes and comments decide what is a link (pass-2 review cases)', () => {
  // G3-1: an unclosed comment or fence inside a list item ends with the item.
  assert.deepEqual(markdownLinkTargets('- a\n\n  <!-- unclosed\n\n[c](../lc.md)'), ['../lc.md']);
  assert.deepEqual(markdownLinkTargets('- a\n\n  ```\n  code\n\n[c](../lf.md)'), ['../lf.md']);
  // G3-2: a backtick or <!-- inside a raw HTML tag, after a backslash or inside a link target opens nothing.
  assert.deepEqual(markdownLinkTargets('<a title="`" href="../ba.md">x</a> and `y`'), ['../ba.md']);
  assert.deepEqual(markdownLinkTargets('<a title="<!--" href="../ca.md">x</a> -->'), ['../ca.md']);
  assert.deepEqual(markdownLinkTargets('\\` [x](../eb.md) `'), ['../eb.md']);
  assert.deepEqual(markdownLinkTargets('[a](../x.md#<!--) and [b](../y.md#-->)'), ['../x.md#%3C!--', '../y.md#--%3E']);
  // G3-3: <!--> and <!---> are complete comments.
  assert.deepEqual(markdownLinkTargets('<!-->\n\n[b](../ecb.md)'), ['../ecb.md']);
  assert.deepEqual(markdownLinkTargets('x <!---> [b](../eci.md)'), ['../eci.md']);
  // G3-4: a bare URL right after _ is a link.
  assert.deepEqual(markdownLinkTargets('_https://ub.example/x_'), ['https://ub.example/x']);
  // G3-5: a backtick fence whose info string has a backtick is not a fence.
  assert.deepEqual(markdownLinkTargets('```a`b\n[a](../notfence.md)'), ['../notfence.md']);
  // G3-6: reference labels with an escaped ] or over two lines.
  assert.deepEqual(markdownLinkTargets('[a\\]b]\n\n[a\\]b]: ../../docs/x.md'), ['../../docs/x.md']);
  assert.deepEqual(markdownLinkTargets('[foo\nbar]\n\n[foo\nbar]: ../../docs/y.md'), ['../../docs/y.md']);
});

test('an unclosed comment block hides no tag from the check', () => {
  // A comment block that never closes runs to the end of the text, so Markdown after it is not rendered as links;
  // a raw tag after it still reaches the page, and is checked.
  assert.deepEqual(markdownLinkTargets('<!-- never closed\n\n[a](../x.md) <a href="../y.md">y</a>'), ['../y.md']);
});

test('entities in HTML attributes are decoded', () => {
  assert.deepEqual(markdownLinkTargets('<a href="../a&amp;b.md">x</a> <img src="&#x2e;&#46;/c.png">'), ['../a&b.md', '../c.png']);
});

test('HTML is read as a browser reads it: every entity, loose attributes, and --!> comments (pass-3 review cases)', () => {
  const options = { forbiddenHosts: ['priv.example'] };
  for (const href of ['https:&sol;&sol;priv.example/x', 'https:&#47&#47priv.example/x', 'https://priv&period;example/x']) {
    assert.equal(markdownLinkProblems(`<div>\n<a href="${href}">x</a>\n</div>`, 'README.md', files, options).length, 1, href);
  }
  for (const tag of ['<a href="../x.md" 1bad>', "<a href=../x.md title=it's>", '<a href="../x.md" @click="y">', '<a href="../x.md"title="t">']) {
    assert.deepEqual(markdownLinkTargets(`<div>\n${tag}y</a>\n</div>`), ['../x.md'], tag);
  }
  assert.deepEqual(markdownLinkTargets('<div>\n<!-- a --!>\n<a href="../x.md">y</a>\n<!-- b -->\n</div>'), ['../x.md']);
  assert.deepEqual(markdownLinkTargets('<template><a href="../t.md">t</a></template>'), ['../t.md']);
});

test('srcset is split by the HTML candidate rules, so a data: URL stays whole', () => {
  assert.deepEqual(srcsetUrls('data:image/png;base64,AAA= 1x, b.png 2x,c.png, d.png (w),'), ['data:image/png;base64,AAA=', 'b.png', 'c.png', 'd.png']);
  assert.deepEqual(srcsetUrls('  a.png,,  ,b.png 100w'), ['a.png', 'b.png']);
});

test('a private host in any packaged file text is found, binary included, and never named', () => {
  const hosts = ['priv.example'];
  assert.deepEqual(textHostProblems('README.md', '<!-- see https://PRIV.example/x -->', hosts), ['README.md contains the name of a private git host']);
  assert.equal(textHostProblems('dist/index.js.map', Buffer.from([0, 0xff, ...Buffer.from('ci.priv.example')]), hosts).length, 1);
  assert.deepEqual(textHostProblems('dist/index.js', 'const host = "github.com";', hosts), []);
  assert.equal(textHostProblems('notes.txt', Buffer.from('see ci.priv.example', 'utf16le'), hosts).length, 1);
  assert.deepEqual(textHostProblems('dist/priv.example.js', 'clean', hosts), ['a packaged file name contains the name of a private git host']);
});

test('no message names a private host, whatever rule the link or field breaks (pass-4 review, R5-1)', () => {
  const options = { forbiddenHosts: ['priv.example'] };
  const markdown = ['[a](http://priv.example/x)', '[b](ftp://ci.priv.example/x)', '[c](https://[priv.example/x)', '[d](../priv.example/x.md)', '[e](https://x.example/priv%2Eexample)'].join(' ');
  const problems = markdownLinkProblems(markdown, 'README.md', files, options);
  assert.equal(problems.length, 4);
  assert.ok(problems.every((problem) => !problem.toLowerCase().includes('priv.example')), problems.join('\n'));
  assert.match(problems.join('\n'), /a URL on a private git host: only https:/);
  const manifest = { ...expectedMetadata('core'), homepage: 'https://priv.example/x', repository: { ...expectedMetadata('core').repository, url: 'git+https://PRIV.example/x.git' } };
  const manifestProblems = manifestUrlProblems(manifest, 'core', options);
  assert.deepEqual(manifestProblems, [
    `homepage is a value naming a private git host, not "${expectedMetadata('core').homepage}"`,
    `repository.url is a value naming a private git host, not "${expectedMetadata('core').repository.url}"`,
  ]);
});

test('deeply nested unclosed comments neither overflow the stack nor hide a tag', () => {
  assert.deepEqual(markdownLinkTargets(`${'x\n\n<!--\n'.repeat(3000)}<a href="../deep.md">d</a>`), ['../deep.md']);
});

test('links inside <noscript> are read too', () => {
  assert.deepEqual(markdownLinkTargets('<noscript><a href="../n.md">n</a></noscript>'), ['../n.md']);
  // Read with scripting off, this is a comment; a browser with scripts on reads the <noscript> as text and shows the link (pass-5 review, G6-1).
  assert.deepEqual(markdownLinkTargets('<noscript><!--</noscript><a href="http://evil.test/">x</a>--></noscript>'), ['http://evil.test/']);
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
  const extraKey = { ...expectedMetadata('react'), repository: { ...expectedMetadata('react').repository, branch: 'main' } };
  assert.deepEqual(manifestUrlProblems(extraKey, 'react'), ['repository.branch is "main", not undefined']);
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

test('redact replaces every name of a private host in printed text (pass-5 review, R6-1)', async () => {
  const { redact } = await import('../host-names.mjs');
  assert.equal(redact('unexpected file in the tarball: docs/CI.Priv.Example.md', ['priv.example']), 'unexpected file in the tarball: docs/a private git host.md');
  assert.equal(redact('nothing here', ['priv.example']), 'nothing here');
  assert.equal(redact('privXexample', ['priv.example']), 'privXexample');
  assert.equal(redact('priv.example', []), 'priv.example');
});
