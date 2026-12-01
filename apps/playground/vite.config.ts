import react from '@vitejs/plugin-react';
import { defaultClientConditions, defaultServerConditions, defineConfig } from 'vite';
import { devStorageApi } from './devStorageApi.ts';

export default defineConfig({
  plugins: [react(), devStorageApi()],
  // Resolve workspace packages to their TypeScript source (the "source" export
  // condition) so edits in packages/* hot-reload without a rebuild. The dev
  // storage API loads @loom-forms/core server-side, hence the ssr conditions.
  resolve: { conditions: ['source', ...defaultClientConditions] },
  ssr: { resolve: { conditions: ['source', ...defaultServerConditions] } },
});
