/// <reference types="vitest/config" />
import { isAbsolute } from 'node:path';
import { defaultClientConditions, type UserConfig } from 'vite';
import type { ViteUserConfig } from 'vitest/config';

/**
 * Shared Vite config for the publishable packages in `packages/*`.
 *
 * - Builds `src/index.ts` as a single ES module in `dist/` (type declarations
 *   are emitted separately by `tsc -p tsconfig.build.json`).
 * - Every bare import (react, zod, @loom-forms/*) is treated as external, so
 *   the consumer's bundler dedupes them instead of us shipping a second copy.
 * - Resolves workspace packages through the "source" export condition, so tests
 *   run against sibling packages' TypeScript without building them first.
 */
export function libraryConfig(options: { test: ViteUserConfig['test'] }): UserConfig {
  return {
    resolve: { conditions: ['source', ...defaultClientConditions] },
    build: {
      lib: { entry: 'src/index.ts', formats: ['es'], fileName: 'index' },
      sourcemap: true,
      rolldownOptions: {
        external: (id) => !id.startsWith('.') && !isAbsolute(id),
      },
    },
    test: options.test,
  };
}
