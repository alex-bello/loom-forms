import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defaultServerConditions, defineConfig } from 'vite';
import { supportDeskApi } from './src/server/devServer.ts';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss(), supportDeskApi()],
  // Workspace packages resolve to their TypeScript source (the "source" export
  // condition), in the browser and on the server, so no package build is needed.
  resolve: { conditions: ['source', ...defaultClientConditions] },
  ssr: {
    resolve: { conditions: ['source', ...defaultServerConditions] },
    // Inline the workspace packages (their TypeScript source) into the server
    // bundle; everything else (hono, …) is imported from node_modules as usual.
    noExternal: [/^@loom-forms\//],
  },
  server: { port: 5174 },
  preview: { port: 5174 },
  build: { outDir: isSsrBuild ? 'dist/server' : 'dist/client', emptyOutDir: true, target: isSsrBuild ? 'node22' : undefined },
}));
