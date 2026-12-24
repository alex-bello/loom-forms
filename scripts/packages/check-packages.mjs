#!/usr/bin/env node
/**
 * Checks what `pnpm publish` would publish, without publishing anything.
 *
 * For each package in `packages/`:
 *   1. `pnpm pack` (its `prepack` script builds it first);
 *   2. the tarball's file list and published `package.json`, and the
 *      links in its Markdown files and manifest (package-links.mjs);
 *   3. `publint --strict` and `attw --profile esm-only` on the tarball.
 * Then three throwaway consumer projects install the tarballs, never the
 * workspace, and use them:
 *   - core only, in Node, with React absent;
 *   - all three with React 19, then React 18: `tsc` (nodenext) on a usage
 *     file, and <Form> and <FormBuilder> rendered in jsdom.
 *
 * Installs prefer pnpm's local store; React 18 is fetched once if missing.
 * Usage: node scripts/packages/check-packages.mjs [--keep]
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestUrlProblems, markdownLinkProblems, privateRemoteHosts } from './package-links.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const fixtures = join(repo, 'scripts/packages/consumer');
const PACKAGES = ['core', 'react', 'builder'];
const keep = process.argv.includes('--keep');
const work = mkdtempSync(join(tmpdir(), 'loom-forms-packages-'));
const failures = [];

/**
 * Hosts of this checkout's git remotes other than the public one (fetch and
 * push URLs, after `insteadOf` rewrites): a packaged link to them would not
 * open for readers. If git can't be read, the rule is skipped with a warning.
 */
const forbiddenHosts = remoteHosts();

function remoteHosts() {
  const git = (args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  const names = git(['remote']);
  if (names.error || names.status !== 0) {
    console.warn(`warning: could not list the git remotes (${names.error?.code ?? `git exited with ${names.status}`}), so links to a private git host are not checked`);
    return [];
  }
  const urls = [];
  for (const name of names.stdout.split('\n').filter(Boolean)) {
    for (const args of [['remote', 'get-url', '--all', name], ['remote', 'get-url', '--all', '--push', name]]) {
      const result = git(args);
      if (result.status === 0) urls.push(...result.stdout.split('\n').filter(Boolean));
      else console.warn(`warning: could not read a URL of the git remote "${name}", so links to its host may not be checked`);
    }
  }
  return privateRemoteHosts(urls);
}

/** pnpm and Node settings inherited from `pnpm run` would point the consumers back at this workspace. */
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(npm|pnpm)_/i.test(key) && key !== 'NODE_OPTIONS'));

function run(command, args, cwd, { env = process.env, quiet = false } = {}) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} (in ${relative(repo, cwd) || cwd}) failed:\n${output}`);
  }
  if (!quiet && output) console.log(indent(output));
  return result.stdout ?? '';
}

const indent = (text) => text.replace(/^/gm, '    ');

function step(name, fn) {
  console.log(`\n▸ ${name}`);
  try {
    fn();
  } catch (error) {
    failures.push(name);
    console.error(indent(`✗ ${error.message}`));
  }
}

function check(condition, message, problems) {
  if (!condition) problems.push(message);
}

// 1. Pack.
const tarballs = {};
const manifests = {};
const tarballDir = join(work, 'tarballs');
mkdirSync(tarballDir);
for (const name of PACKAGES) {
  step(`pack @loom-forms/${name}`, () => {
    const before = new Set(readdirSync(tarballDir));
    run('pnpm', ['pack', '--pack-destination', tarballDir], join(repo, 'packages', name), { quiet: true });
    const [file] = readdirSync(tarballDir).filter((entry) => !before.has(entry));
    if (!file) throw new Error('pnpm pack wrote no tarball');
    tarballs[name] = join(tarballDir, file);
    manifests[name] = JSON.parse(run('tar', ['-xzOf', tarballs[name], 'package/package.json'], repo, { quiet: true }));
    console.log(indent(file));
  });
}
if (Object.keys(tarballs).length !== PACKAGES.length) finish();

// 2. Contents and published manifests.
const version = manifests.core.version;
for (const name of PACKAGES) {
  step(`contents of @loom-forms/${name}`, () => {
    const manifest = manifests[name];
    const files = run('tar', ['-tzf', tarballs[name]], repo, { quiet: true }).split('\n').filter(Boolean).map((path) => path.replace(/^package\//, ''));
    const problems = [];
    const allowed = /^(package\.json|README\.md|LICENSE|CHANGELOG\.md|styles\.css|dist\/.+\.(js|js\.map|d\.ts))$/;
    for (const file of files) check(allowed.test(file), `unexpected file in the tarball: ${file}`, problems);
    const required = ['package.json', 'README.md', 'LICENSE', 'CHANGELOG.md', 'dist/index.js', 'dist/index.d.ts'];
    if (manifest.exports?.['./styles.css']) required.push('styles.css');
    for (const file of required) check(files.includes(file), `missing from the tarball: ${file}`, problems);

    const text = JSON.stringify(manifest);
    check(!/"source"\s*:/.test(JSON.stringify(manifest.exports)), 'published exports still have the "source" condition', problems);
    check(!text.includes('src/'), 'the published manifest refers to src/', problems);
    check(!text.includes('workspace:'), 'the published manifest has a workspace: dependency', problems);
    problems.push(...manifestUrlProblems(manifest, name));
    for (const file of files.filter((path) => path.endsWith('.md'))) {
      const markdown = run('tar', ['-xzOf', tarballs[name], `package/${file}`], repo, { quiet: true });
      problems.push(...markdownLinkProblems(markdown, file, files, { forbiddenHosts }));
    }
    check(!('publishConfig' in manifest) || !manifest.publishConfig.exports, 'publishConfig.exports was not applied', problems);
    check(manifest.version === version, `version ${manifest.version} differs from core's ${version}; the packages share one version`, problems);
    for (const [dependency, range] of Object.entries(manifest.dependencies ?? {})) {
      if (dependency.startsWith('@loom-forms/')) check(range === version, `${dependency} is ${range}, not ${version}`, problems);
    }
    check(manifest.license === 'MIT' && manifest.type === 'module' && manifest.engines?.node, 'license, type or engines.node is missing', problems);
    if (problems.length) throw new Error(problems.join('\n'));
    console.log(indent(`${files.length} files: ${files.filter((file) => !file.startsWith('dist/')).join(', ')}, and dist/ (${files.filter((file) => file.startsWith('dist/')).length})`));
  });
}

// 3. publint and attw on each tarball.
for (const name of PACKAGES) {
  step(`publint @loom-forms/${name}`, () => run('pnpm', ['exec', 'publint', 'run', tarballs[name], '--strict'], repo));
  step(`attw @loom-forms/${name}`, () =>
    // A stylesheet has no types: attw would report it as unresolved, so it is checked by the consumers instead.
    run('pnpm', ['exec', 'attw', tarballs[name], '--profile', 'esm-only', '--exclude-entrypoints', 'styles.css', '--format', 'table-flipped', '--no-summary'], repo),
  );
}

// 4. Consumer projects.
const rootManifest = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
const reactManifest = JSON.parse(readFileSync(join(repo, 'packages/react/package.json'), 'utf8'));
const tooling = {
  jsdom: rootManifest.devDependencies.jsdom,
  typescript: rootManifest.devDependencies.typescript,
};
const tarballSpec = (name) => `file:${tarballs[name]}`;

function consumer(directory, dependencies, files) {
  const dir = join(work, directory);
  mkdirSync(dir);
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: `consumer-${directory}`, private: true, type: 'module', dependencies }, null, 2)}\n`);
  // Point the packages' own @loom-forms/* dependencies at the tarballs too, so nothing comes from a registry.
  const overrides = Object.fromEntries(PACKAGES.filter((name) => dependencies[`@loom-forms/${name}`]).map((name) => [`@loom-forms/${name}`, tarballSpec(name)]));
  writeFileSync(join(dir, 'pnpm-workspace.yaml'), `overrides:\n${Object.entries(overrides).map(([key, value]) => `  '${key}': '${value}'\n`).join('')}`);
  for (const file of files) cpSync(join(fixtures, file), join(dir, file));
  run('pnpm', ['install', '--prefer-offline', '--no-frozen-lockfile', '--reporter=append-only'], dir, { env: cleanEnv, quiet: true });
  const lockfile = readFileSync(join(dir, 'pnpm-lock.yaml'), 'utf8');
  if (/['\s/]@loom-forms\/[a-z-]+@\d/.test(lockfile)) throw new Error('a @loom-forms package was resolved from a registry instead of a tarball');
  return dir;
}

step('consumer: core in Node, without React', () => {
  const dir = consumer('core-node', { '@loom-forms/core': tarballSpec('core') }, ['core.mjs']);
  run('node', ['core.mjs'], dir, { env: cleanEnv });
});

const reactVersions = [
  { label: 'React 19', react: reactManifest.devDependencies.react, types: rootManifest.devDependencies['@types/react'], domTypes: rootManifest.devDependencies['@types/react-dom'] },
  { label: 'React 18', react: '^18.3.1', types: '^18.3.0', domTypes: '^18.3.0' },
];
for (const { label, react, types, domTypes } of reactVersions) {
  step(`consumer: all packages with ${label}`, () => {
    const dir = consumer(
      label.replace(/\s+/g, '').toLowerCase(),
      {
        '@loom-forms/core': tarballSpec('core'),
        '@loom-forms/react': tarballSpec('react'),
        '@loom-forms/builder': tarballSpec('builder'),
        react,
        'react-dom': react,
        '@types/react': types,
        '@types/react-dom': domTypes,
        ...tooling,
      },
      ['usage.tsx', 'tsconfig.json', 'render.mjs'],
    );
    typecheck(dir);
    run('node', ['render.mjs'], dir, { env: cleanEnv });
  });
}

finish();

/**
 * `tsc` with `skipLibCheck: false`, so the packages' own declarations are
 * checked too. Errors in other libraries' declarations are reported but do not
 * fail the check: they are not ours to fix, and `skipLibCheck: true` (the
 * usual setting) hides them from consumers as well.
 */
function typecheck(dir) {
  const result = spawnSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.json'], { cwd: dir, env: cleanEnv, encoding: 'utf8' });
  const errors = `${result.stdout}${result.stderr}`.split('\n').filter((line) => /\): error TS\d+/.test(line));
  const ours = (line) => !line.startsWith('node_modules/') || /@loom-forms[+/]/.test(line.split('(')[0]);
  const own = errors.filter(ours);
  if (own.length || (result.status !== 0 && errors.length === 0)) {
    throw new Error(`tsc failed:\n${(own.length ? own : [`${result.stdout}${result.stderr}`]).join('\n')}`);
  }
  console.log(indent('tsc: usage.tsx and the packages\' declarations type-check (module nodenext, skipLibCheck off)'));
  const others = [...new Set(errors.map((line) => line.match(/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/)?.[1] ?? line))];
  if (others.length) console.log(indent(`note: ${errors.length} error(s) in other libraries' declarations, not ours: ${others.join(', ')}`));
}

function finish() {
  if (keep) console.log(`\nKept ${work}`);
  else rmSync(work, { recursive: true, force: true });
  if (failures.length) {
    console.error(`\ncheck:packages failed: ${failures.join('; ')}`);
    process.exit(1);
  }
  console.log(`\ncheck:packages passed: ${PACKAGES.map((name) => `@loom-forms/${name}@${version}`).join(', ')}`);
  process.exit(0);
}
