import { z } from 'zod';
import type { FormDef } from './schema';
import { StorageError, type StorageAdapter } from './storage';

/** A web-standard request handler: what `fetch` does, run in-process. */
export type ContractHandler = (request: Request) => Promise<Response>;

export interface ContractHandlerOptions {
  /** The path the contract is mounted under, without a trailing slash: `/api` serves `/api/forms`. Default `''`. */
  basePath?: string;
  /** Called with every unexpected error (a 500), for logging. The response itself never carries the details. */
  onError?(error: unknown): void;
}

const saveBodySchema = z.strictObject({
  expectedVersion: z.number().int().positive().nullable(),
  definition: z.looseObject({}),
});

const VERSION_SEGMENT = /^[1-9][0-9]{0,14}$/;

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

const notFound = (message: string) => json(404, { error: 'not-found', message });
const methodNotAllowed = (allow: string) =>
  json(405, { error: 'method-not-allowed', message: `Use ${allow}` }, { Allow: allow });

/**
 * The storage REST contract (`docs/storage-http-contract.md`) as a
 * `(Request) => Response` handler over any `StorageAdapter`. It is the
 * executable reference for backend implementations, serves the HTTP store in
 * tests, and can be mounted in a dev server. It does no authentication,
 * CORS or rate limiting: those belong to the host.
 *
 * The version check and the write happen inside `store.save`, so the handler
 * is only as atomic as its store. The memory store is, within one process.
 */
export function createContractHandler(store: StorageAdapter, options: ContractHandlerOptions = {}): ContractHandler {
  const basePath = (options.basePath ?? '').replace(/\/+$/, '');

  async function route(request: Request): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    if (pathname !== basePath && !pathname.startsWith(`${basePath}/`)) return notFound('Unknown route');
    let segments: string[];
    try {
      segments = pathname.slice(basePath.length + 1).split('/').map(decodeURIComponent);
    } catch {
      return notFound('Unknown route');
    }
    if (segments[0] !== 'forms' || segments.length > 4 || segments.slice(1).some((segment) => segment === '')) {
      return notFound('Unknown route');
    }
    const [, formId, versions, versionSegment] = segments;
    const method = request.method.toUpperCase();

    // GET /forms
    if (formId === undefined) {
      if (method !== 'GET') return methodNotAllowed('GET');
      return json(200, await store.list());
    }

    // GET /forms/{id}
    if (versions === undefined) {
      if (method !== 'GET') return methodNotAllowed('GET');
      const definition = await store.load(formId);
      return definition ? json(200, definition) : notFound(`No form "${formId}"`);
    }
    if (versions !== 'versions') return notFound('Unknown route');

    // GET /forms/{id}/versions/{version}
    if (versionSegment !== undefined) {
      if (method !== 'GET') return methodNotAllowed('GET');
      const definition = VERSION_SEGMENT.test(versionSegment) ? await store.load(formId, Number(versionSegment)) : undefined;
      return definition ? json(200, definition) : notFound(`No version ${versionSegment} of "${formId}"`);
    }

    // GET /forms/{id}/versions
    if (method === 'GET') {
      const list = await store.listVersions(formId);
      return list.length > 0 ? json(200, list) : notFound(`No form "${formId}"`);
    }

    // POST /forms/{id}/versions
    if (method !== 'POST') return methodNotAllowed('GET, POST');
    let input: unknown;
    try {
      input = await request.json();
    } catch {
      return json(400, { error: 'bad-request', message: 'The body is not valid JSON' });
    }
    const body = saveBodySchema.safeParse(input);
    if (!body.success) {
      return json(400, {
        error: 'bad-request',
        message: 'The body must be { "expectedVersion": number | null, "definition": object }',
      });
    }
    if (body.data.definition.id !== formId) {
      return json(422, {
        error: 'invalid',
        message: `The definition's id does not match the URL ("${formId}")`,
        issues: [{ path: 'id', message: `Must be "${formId}", the id in the URL`, severity: 'error' }],
      });
    }
    const saved = await store.save(body.data.definition as unknown as FormDef, { expectedVersion: body.data.expectedVersion });
    return json(201, saved, { Location: `${basePath}/forms/${encodeURIComponent(formId)}/versions/${saved.version}` });
  }

  return async (request) => {
    try {
      return await route(request);
    } catch (error) {
      if (error instanceof StorageError && error.code === 'conflict') {
        return json(409, { error: 'conflict', message: error.message, actualVersion: error.actualVersion ?? null });
      }
      if (error instanceof StorageError && error.code === 'invalid') {
        return json(422, { error: 'invalid', message: error.message, issues: error.issues });
      }
      // Store failures are not the client's business beyond "try again later"; details stay on the server.
      options.onError?.(error);
      return json(500, { error: 'internal', message: 'The form store failed' });
    }
  };
}
