import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { startSupportDesk } from './app';
import { allowedHostsFor } from './hosts';

/**
 * Production entry point (`pnpm build && pnpm start`): one Node process
 * serving the API and the built client. Vite bundles this file, with the
 * loom-forms packages inlined, into dist/server/main.js.
 */
// Only this machine by default: roles come from a header anyone can send (see README). Set HOST to share it.
const hostname = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);
// Other websites can reach a local server through DNS rebinding, so also refuse requests for other host names.
const allowedHosts = allowedHostsFor({ port, host: process.env.HOST, extra: process.env.ALLOWED_HOSTS });
const { app } = await startSupportDesk({ allowedHosts });

// serveStatic resolves `root` from the working directory, so point it at dist/client wherever we were started.
const clientDir = relative(process.cwd(), fileURLToPath(new URL('../client', import.meta.url))) || '.';
app.use('/*', serveStatic({ root: clientDir }));
// Client-side routes (/new/bug-report, …) all load index.html; unknown /api routes stay JSON 404s.
app.get('*', (c, next) => (c.req.path.startsWith('/api/') ? next() : serveStatic({ root: clientDir, path: 'index.html' })(c, next)));

serve({ fetch: app.fetch, hostname, port }, ({ port }) => console.log(`Support desk running at http://${hostname}:${port}`));
