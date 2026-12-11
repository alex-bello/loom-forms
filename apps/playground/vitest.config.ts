import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';

// Tests for the playground's example field types, run like the packages' tests:
// jsdom, Testing Library, and workspace packages resolved to their source.
export default defineConfig({
  plugins: [react()],
  resolve: { conditions: ['source', ...defaultClientConditions] },
  // The renderer's stylesheet is read as text by a test of its slider and grid rules (`?inline`); other CSS stays stubbed. Remove with that test once browser-based checks exist.
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'], css: { include: [/react\/styles\.css/, /adapters\/baseui\.css/] } },
});
