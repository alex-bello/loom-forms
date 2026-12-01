import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Resolve workspace packages to their TypeScript source (the "source" export
  // condition) so edits in packages/* hot-reload without a rebuild.
  resolve: { conditions: ['source', ...defaultClientConditions] },
});
