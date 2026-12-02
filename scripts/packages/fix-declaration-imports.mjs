#!/usr/bin/env node
/**
 * Adds `.js` to the relative imports in a package's emitted declarations.
 *
 * The sources import siblings without an extension (`./schema`), which the
 * `bundler` resolution accepts. `tsc` copies specifiers into `.d.ts` files as
 * written, and TypeScript's `node16`/`nodenext` resolution, which follows
 * Node's ESM rules, then cannot find them. Each relative specifier becomes the
 * runtime path of the declaration it names (`./schema.js`, `./fields/index.js`).
 * A specifier with no declaration behind it fails the build.
 *
 * Usage: node fix-declaration-imports.mjs <dist directory>
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'dist');

/** `from '…'`, `import '…'` and `import('…')`, with either quote. */
const SPECIFIER = /(\bfrom\s+|\bimport\s+|\bimport\s*\(\s*)(['"])(\.\.?\/[^'"]*|\.\.?)\2/g;

function declarations(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return declarations(path);
    return name.endsWith('.d.ts') ? [path] : [];
  });
}

function withExtension(file, specifier) {
  const base = resolve(dirname(file), specifier);
  if (specifier.endsWith('.js')) {
    if (existsSync(base.replace(/\.js$/, '.d.ts'))) return specifier;
  } else if (existsSync(`${base}.d.ts`)) {
    return `${specifier}.js`;
  } else if (existsSync(join(base, 'index.d.ts'))) {
    return `${specifier.replace(/\/$/, '')}/index.js`;
  }
  throw new Error(`${relative(process.cwd(), file)}: no declaration for "${specifier}"`);
}

if (!existsSync(root)) throw new Error(`${root} does not exist; build the package first`);
let changed = 0;
for (const file of declarations(root)) {
  const text = readFileSync(file, 'utf8');
  const next = text.replace(SPECIFIER, (_, lead, quote, specifier) => `${lead}${quote}${withExtension(file, specifier)}${quote}`);
  if (next !== text) {
    writeFileSync(file, next);
    changed += 1;
  }
}
console.log(`fix-declaration-imports: ${changed} declaration file(s) updated in ${relative(process.cwd(), root) || '.'}`);
