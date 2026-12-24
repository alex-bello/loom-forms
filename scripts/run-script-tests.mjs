#!/usr/bin/env node
/**
 * Runs every `*.test.mjs` file under `scripts/` with `node --test`, and fails
 * if there is none, so a moved or renamed test file can't make `pnpm test`
 * pass without running it. Finding the files here, not with a shell glob,
 * works the same in every shell.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scripts = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(scripts, { recursive: true })
  .filter((path) => path.endsWith('.test.mjs') && !path.split(/[\\/]/).includes('node_modules'))
  .sort()
  .map((path) => join(scripts, path));
if (files.length === 0) {
  console.error('No *.test.mjs files under scripts/: nothing was tested.');
  process.exit(1);
}
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
if (result.error) console.error(`Could not run node --test: ${result.error.message}`);
process.exit(result.status ?? 1);
