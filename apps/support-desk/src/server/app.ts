import { createContractHandler, type StorageAdapter } from '@loom-forms/core';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { openDatabase, type Database } from './db';
import { DEFAULT_MAX_FILE_BYTES, fileRoutes, maxFileBytesFromEnv } from './files';
import { allowHosts, LOCAL_HOSTNAMES, type AllowedHosts } from './hosts';
import { serverRegistry } from './registry';
import { requireRole } from './roles';
import { seedIfEmpty } from './seed';
import { createSqliteStore } from './sqliteStore';
import { ticketRoutes } from './tickets';
import { userRoutes } from './users';

export const MAX_BODY_BYTES = 1024 * 1024;

export interface SupportDesk {
  app: Hono;
  db: Database;
  store: StorageAdapter;
}

/**
 * The whole API as one Hono app. It only speaks web-standard Request and
 * Response, so it runs under Vite in development (devServer.ts), under Node
 * in production (main.ts), and in tests through `app.request()`.
 */
export interface AppOptions {
  db: Database;
  logError?: (error: unknown) => void;
  /** Host headers to answer; anything else gets 403 (see hosts.ts). Defaults to this machine's own names, any port. */
  allowedHosts?: AllowedHosts;
  /** The size limit of one uploaded file, in bytes. Defaults to 5 MiB. */
  maxFileBytes?: number;
}

export function createApp({ db, logError = console.error, allowedHosts = { hostnames: LOCAL_HOSTNAMES }, maxFileBytes = DEFAULT_MAX_FILE_BYTES }: AppOptions): SupportDesk {
  const store = createSqliteStore(db);
  const app = new Hono();

  // First, so it covers every route, including the static files main.ts adds.
  app.use('*', allowHosts(allowedHosts));

  const jsonLimit = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json({ error: 'too-large', message: `Bodies are limited to ${MAX_BODY_BYTES} bytes` }, 413),
  });
  // Every API body is small, except a file upload, which has its own (larger) limit in fileRoutes.
  app.use('/api/*', (c, next) => (c.req.method === 'POST' && c.req.path === '/api/files' ? next() : jsonLimit(c, next)));

  // Form definitions: the library's storage contract over the SQLite store.
  // Anyone may read them (requesters need them to fill in a form); only admins may save.
  const forms = createContractHandler(store, { basePath: '/api', onError: logError });
  app.on(['POST', 'PUT', 'PATCH', 'DELETE'], ['/api/forms', '/api/forms/*'], requireRole('admin'));
  app.all('/api/forms', (c) => forms(c.req.raw));
  app.all('/api/forms/*', (c) => forms(c.req.raw));

  // The user picker's directory: staff and admins only.
  app.route('/api/users', userRoutes({ db }));

  app.route('/api/files', fileRoutes({ db, maxFileBytes }));

  app.route('/api/tickets', ticketRoutes({ db, store, registry: serverRegistry }));

  app.notFound((c) => c.json({ error: 'not-found', message: 'Unknown route' }, 404));
  app.onError((error, c) => {
    logError(error);
    return c.json({ error: 'internal', message: 'Something went wrong on the server' }, 500);
  });

  return { app, db, store };
}

/** Opens the database, seeds it on first run, and builds the app. */
export async function startSupportDesk({ databasePath, allowedHosts, maxFileBytes = maxFileBytesFromEnv() }: { databasePath?: string; allowedHosts?: AllowedHosts; maxFileBytes?: number } = {}): Promise<SupportDesk> {
  const db = openDatabase(databasePath);
  const desk = createApp({ db, allowedHosts, maxFileBytes });
  await seedIfEmpty(db, desk.store, serverRegistry);
  return desk;
}
