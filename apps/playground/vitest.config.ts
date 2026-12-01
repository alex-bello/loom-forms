import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';

// Tests for the playground's example field types, run like the packages' tests:
// jsdom, Testing Library, and workspace packages resolved to their source.
export default defineConfig({
  plugins: [react()],
  resolve: { conditions: ['source', ...defaultClientConditions] },
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'] },
});
