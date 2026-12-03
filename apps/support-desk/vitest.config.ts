import react from '@vitejs/plugin-react';
import { defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

// Server tests run in Node (`// @vitest-environment node`). Client tests run
// in jsdom, against the real server app in the same process (see
// src/test/jsdomServerEnvironment.ts). Both resolve the workspace packages to
// their TypeScript source.
export default defineConfig({
  plugins: [react()],
  ssr: { resolve: { conditions: ['source', ...defaultServerConditions] } },
  test: { environment: './src/test/jsdomServerEnvironment.ts', setupFiles: ['./src/test/setup.ts'] },
});
