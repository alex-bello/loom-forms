import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

/** Requests above this size are refused, so a stray upload cannot fill the dev server's memory. */
const MAX_BODY_BYTES = 1024 * 1024;

const BASE_PATH = '/api';

async function readBody(req: IncomingMessage): Promise<Buffer | 'too-large'> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return 'too-large';
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function send(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}

/**
 * Serves the loom-forms storage REST contract at `/api/forms` from an
 * in-memory store, so the playground can exercise `createHttpStore`. Dev
 * server only (`apply: 'serve'`): it is never part of `vite build` output.
 * Data lasts until the dev server restarts.
 */
export function devStorageApi(): Plugin {
  return {
    name: 'loom-forms:dev-storage-api',
    apply: 'serve',
    async configureServer(server) {
      // Loaded through Vite so the workspace package resolves to its TypeScript source, like the app does.
      const core = (await server.ssrLoadModule('@loom-forms/core')) as typeof import('@loom-forms/core');
      const handler = core.createContractHandler(core.createMemoryStore(), {
        basePath: BASE_PATH,
        onError: (error) => server.config.logger.error(`[dev storage api] ${error instanceof Error ? error.stack : String(error)}`),
      });

      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        if (url !== BASE_PATH && !url.startsWith(`${BASE_PATH}/`) && !url.startsWith(`${BASE_PATH}?`)) return next();
        void (async () => {
          const method = req.method ?? 'GET';
          const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
          if (body === 'too-large') {
            await send(res, Response.json({ error: 'too-large', message: `Bodies are limited to ${MAX_BODY_BYTES} bytes` }, { status: 413 }));
            return;
          }
          const headers = new Headers();
          for (const [name, value] of Object.entries(req.headers)) {
            if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
          }
          const request = new Request(`http://${req.headers.host ?? 'localhost'}${url}`, {
            method,
            headers,
            ...(body === undefined ? {} : { body: new Uint8Array(body) }),
          });
          await send(res, await handler(request));
        })().catch(next);
      });
    },
  };
}
