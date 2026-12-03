import { getRequestListener } from '@hono/node-server';
import type { Plugin } from 'vite';

/**
 * Serves the API from the Vite dev server, so `pnpm dev` is one command with
 * hot reload for the client. The app is loaded through Vite so the loom-forms
 * packages resolve to their TypeScript source, like the client's. Server code
 * is loaded once: restart `pnpm dev` after changing it.
 */
export function supportDeskApi(): Plugin {
  return {
    name: 'support-desk:api',
    apply: 'serve',
    async configureServer(server) {
      const { startSupportDesk } = (await server.ssrLoadModule('/src/server/app.ts')) as typeof import('./app');
      const { app } = await startSupportDesk();
      const listener = getRequestListener(app.fetch);
      server.middlewares.use((req, res, next) => {
        if (req.url === '/api' || req.url?.startsWith('/api/') || req.url?.startsWith('/api?')) void listener(req, res);
        else next();
      });
    },
  };
}
